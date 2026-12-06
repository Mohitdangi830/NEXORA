import 'dotenv/config';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import cookieParser from 'cookie-parser';
import crypto from 'crypto';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';
import { Storage } from '@google-cloud/storage';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

// Load public Firebase config for server-side ID token, Firestore RBAC & Cloud Storage bucket resolution
const firebaseAppletConfig = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, 'firebase-applet-config.json'), 'utf-8')
) as { projectId: string; apiKey: string; storageBucket?: string; firestoreDatabaseId?: string };
const FIRESTORE_DB_ID =
  firebaseAppletConfig.firestoreDatabaseId || 'ai-studio-05774744-7e56-4b01-bf77-735df849506a';
const STORAGE_BUCKET_NAME = (
  process.env.FIREBASE_STORAGE_BUCKET ||
  firebaseAppletConfig.storageBucket ||
  `${firebaseAppletConfig.projectId}.firebasestorage.app`
).trim();

// Persistent cloud object storage via Application Default Credentials (no private keys in code/env)
const gcsStorage = new Storage({ projectId: firebaseAppletConfig.projectId });
const vaultBucket = gcsStorage.bucket(STORAGE_BUCKET_NAME);

const MAX_VAULT_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MB
const SAFE_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const SAFE_STORED_NAME_RE = /^[a-zA-Z0-9._-]{1,220}$/;

const ALLOWED_VAULT_EXTENSIONS = new Set([
  // Documents & office
  '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.odt', '.ods', '.odp', '.rtf',
  // Plain text, docs, data & configs
  '.txt', '.md', '.csv', '.tsv', '.json', '.yaml', '.yml', '.xml', '.toml', '.ini', '.log',
  // Safe raster images (SVG intentionally excluded to prevent script execution)
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.avif', '.bmp', '.ico',
  // Audio / video
  '.mp4', '.webm', '.mov', '.mp3', '.wav', '.ogg',
  // Archives & design assets
  '.zip', '.tar', '.gz', '.tgz', '.7z', '.rar', '.fig', '.sketch', '.psd', '.ai', '.xd',
  // Source code
  '.ts', '.tsx', '.js', '.jsx', '.py', '.go', '.rs', '.java', '.kt', '.swift',
  '.c', '.cpp', '.h', '.hpp', '.cs', '.rb', '.sql', '.css', '.scss', '.less', '.graphql',
]);

function isAllowedVaultFilename(filename: string): boolean {
  const ext = path.extname(filename).toLowerCase();
  if (!ext) return false;
  return ALLOWED_VAULT_EXTENSIONS.has(ext);
}

function classifyStorageError(err: unknown): {
  httpStatus: number;
  reason: 'bucket_not_found' | 'permission_denied' | 'credentials_missing' | 'storage_error';
  message: string;
} {
  const code = (err as { code?: number | string })?.code;
  const msg = err instanceof Error ? err.message : String(err);
  const lower = msg.toLowerCase();

  if (code === 404 || lower.includes('bucket does not exist') || lower.includes('not found')) {
    return {
      httpStatus: 503,
      reason: 'bucket_not_found',
      message: `Firebase Cloud Storage bucket "${STORAGE_BUCKET_NAME}" is not provisioned yet. Enable Storage in Firebase Console for project "${firebaseAppletConfig.projectId}".`,
    };
  }
  if (
    code === 403 ||
    lower.includes('permission') ||
    lower.includes('forbidden') ||
    lower.includes('caller does not have storage')
  ) {
    return {
      httpStatus: 503,
      reason: 'permission_denied',
      message: `Cloud Storage access denied for bucket "${STORAGE_BUCKET_NAME}". Grant Storage Object Admin to the server service account in Google Cloud IAM.`,
    };
  }
  if (
    code === 401 ||
    lower.includes('could not load the default credentials') ||
    lower.includes('unauthenticated')
  ) {
    return {
      httpStatus: 503,
      reason: 'credentials_missing',
      message: `Server cloud credentials are not available for bucket "${STORAGE_BUCKET_NAME}".`,
    };
  }
  return {
    httpStatus: 502,
    reason: 'storage_error',
    message: 'Cloud object storage is temporarily unavailable.',
  };
}

async function verifyFirebaseUser(
  authHeader: string | undefined
): Promise<{ uid: string; idToken: string; emailVerified: boolean } | null> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const idToken = authHeader.slice(7).trim();
  if (!idToken) return null;

  try {
    const lookupRes = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseAppletConfig.apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );
    if (!lookupRes.ok) return null;
    const lookupData = (await lookupRes.json()) as {
      users?: Array<{ localId?: string; emailVerified?: boolean }>;
    };
    const u = lookupData.users?.[0];
    const uid = u?.localId;
    if (!uid || !SAFE_ID_RE.test(uid)) return null;
    return { uid, idToken, emailVerified: Boolean(u?.emailVerified) };
  } catch {
    return null;
  }
}

async function verifyWorkspaceMember(
  authHeader: string | undefined,
  workspaceId: string,
  allowedRoles: string[] = ['owner', 'admin', 'editor', 'viewer']
): Promise<{ uid: string; role: string; idToken: string } | null> {
  if (!SAFE_ID_RE.test(workspaceId)) return null;
  const authUser = await verifyFirebaseUser(authHeader);
  if (!authUser || !authUser.emailVerified) return null;

  try {
    const memberUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      firebaseAppletConfig.projectId
    )}/databases/${encodeURIComponent(FIRESTORE_DB_ID)}/documents/workspaces/${encodeURIComponent(
      workspaceId
    )}/members/${encodeURIComponent(authUser.uid)}`;
    const memberRes = await fetch(memberUrl, {
      headers: { Authorization: `Bearer ${authUser.idToken}` },
    });
    if (!memberRes.ok) return null;
    const memberDoc = (await memberRes.json()) as { fields?: { role?: { stringValue?: string } } };
    const role = memberDoc.fields?.role?.stringValue || '';
    if (!allowedRoles.includes(role)) return null;
    return { uid: authUser.uid, role, idToken: authUser.idToken };
  } catch {
    return null;
  }
}

async function verifyWorkspaceEditor(
  authHeader: string | undefined,
  workspaceId: string
): Promise<{ uid: string; role: string; idToken: string } | null> {
  return verifyWorkspaceMember(authHeader, workspaceId, ['owner', 'admin', 'editor']);
}

async function fetchProjectFileOwner(
  workspaceId: string,
  fileId: string,
  idToken: string
): Promise<{ exists: boolean; ownerId: string | null }> {
  if (!SAFE_ID_RE.test(workspaceId) || !SAFE_ID_RE.test(fileId)) {
    return { exists: false, ownerId: null };
  }
  try {
    const fileDocUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      firebaseAppletConfig.projectId
    )}/databases/${encodeURIComponent(FIRESTORE_DB_ID)}/documents/workspaces/${encodeURIComponent(
      workspaceId
    )}/projectFiles/${encodeURIComponent(fileId)}`;
    const res = await fetch(fileDocUrl, {
      headers: { Authorization: `Bearer ${idToken}` },
    });
    if (res.status === 404) return { exists: false, ownerId: null };
    if (!res.ok) return { exists: true, ownerId: null };
    const docData = (await res.json()) as { fields?: { ownerId?: { stringValue?: string } } };
    return { exists: true, ownerId: docData.fields?.ownerId?.stringValue || null };
  } catch {
    return { exists: true, ownerId: null };
  }
}

function getSafeMimeForExtension(filename: string): { mime: string; inline: boolean } {
  const ext = path.extname(filename).toLowerCase();
  const inlineMap: Record<string, string> = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
    '.avif': 'image/avif',
    '.pdf': 'application/pdf',
    '.txt': 'text/plain; charset=utf-8',
    '.md': 'text/plain; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.csv': 'text/csv; charset=utf-8',
  };
  if (inlineMap[ext]) {
    return { mime: inlineMap[ext], inline: true };
  }
  return { mime: 'application/octet-stream', inline: false };
}

// Sliding-window rate limiter per IP for /api routes
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
function apiRateLimit(req: Request, res: Response, next: NextFunction) {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const bucket = rateBuckets.get(ip);
  if (!bucket || now > bucket.resetAt) {
    rateBuckets.set(ip, { count: 1, resetAt: now + 60_000 });
    return next();
  }
  if (bucket.count >= 80) {
    return res.status(429).json({ error: 'Rate limit exceeded. Please wait a moment.' });
  }
  bucket.count += 1;
  return next();
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in the server environment.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function formatGeminiError(err: unknown): { status: number; message: string } {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED') || msg.includes('403')) {
    return {
      status: 403,
      message: 'Gemini API access denied. Check your API key in Settings > Secrets.',
    };
  }
  if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
    return {
      status: 429,
      message: 'Gemini API quota temporarily reached. Please retry shortly.',
    };
  }
  return { status: 500, message: msg || 'Gemini request failed.' };
}

function getAppBaseUrl(): string {
  return (process.env.APP_URL || `http://localhost:${PORT}`).replace(/\/+$/, '');
}

function setSecureCookie(res: Response, name: string, value: string, maxAgeMs: number) {
  res.cookie(name, value, {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    partitioned: true,
    maxAge: maxAgeMs,
    path: '/',
  });
}

function parseGitHubRepoSlug(input: string): { owner: string; repo: string } | null {
  const trimmed = input.trim().replace(/\.git$/i, '');
  let slug = trimmed;
  try {
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
      const parsed = new URL(trimmed);
      if (parsed.hostname !== 'github.com' && parsed.hostname !== 'www.github.com') {
        return null;
      }
      slug = parsed.pathname.replace(/^\/+|\/+$/g, '');
    }
  } catch {
    return null;
  }
  const parts = slug.split('/');
  if (parts.length < 2) return null;
  const owner = parts[0];
  const repo = parts[1];
  const validPart = /^[a-zA-Z0-9._-]+$/;
  if (!validPart.test(owner) || !validPart.test(repo)) return null;
  return { owner, repo };
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(cookieParser());
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'nexora', timestamp: new Date().toISOString() });
  });

  app.use('/api', apiRateLimit);

  // ==================== NEXORA PERSISTENT CLOUD FILE VAULT ====================

  app.get('/api/vault/status', async (req: Request, res: Response) => {
    const authUser = await verifyFirebaseUser(req.headers.authorization);
    if (!authUser || !authUser.emailVerified) {
      return res.status(401).json({ error: 'Sign in with a verified NEXORA account.' });
    }
    try {
      const [exists] = await vaultBucket.exists();
      if (!exists) {
        return res.json({
          provider: 'firebase-cloud-storage',
          bucket: STORAGE_BUCKET_NAME,
          ready: false,
          reason: 'bucket_not_found',
          message: `Firebase Cloud Storage bucket "${STORAGE_BUCKET_NAME}" is not provisioned yet. Enable Storage in Firebase Console for project "${firebaseAppletConfig.projectId}".`,
        });
      }
      return res.json({
        provider: 'firebase-cloud-storage',
        bucket: STORAGE_BUCKET_NAME,
        ready: true,
      });
    } catch (err) {
      const classified = classifyStorageError(err);
      return res.json({
        provider: 'firebase-cloud-storage',
        bucket: STORAGE_BUCKET_NAME,
        ready: false,
        reason: classified.reason,
        message: classified.message,
      });
    }
  });

  app.post(
    '/api/vault/upload',
    express.raw({ type: 'application/octet-stream', limit: '25mb' }),
    async (req: Request, res: Response) => {
      try {
        const workspaceId = String(req.headers['x-workspace-id'] || '').trim();
        const fileId = String(req.headers['x-file-id'] || '').trim();
        let rawName = 'file';
        try {
          rawName = decodeURIComponent(String(req.headers['x-file-name'] || 'file')).trim();
        } catch {
          return res.status(400).json({ error: 'Malformed filename header.' });
        }

        if (!SAFE_ID_RE.test(workspaceId) || !SAFE_ID_RE.test(fileId)) {
          return res.status(400).json({ error: 'Invalid workspace or file identifier.' });
        }

        const verified = await verifyWorkspaceEditor(req.headers.authorization, workspaceId);
        if (!verified) {
          return res.status(403).json({ error: 'Unauthorized workspace upload request.' });
        }

        const body = req.body;
        if (!Buffer.isBuffer(body) || body.length === 0) {
          return res.status(400).json({ error: 'Empty file upload payload.' });
        }
        if (body.length > MAX_VAULT_UPLOAD_BYTES) {
          return res.status(413).json({ error: 'File exceeds the 25 MB limit.' });
        }

        const safeBase = path.basename(rawName).replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120) || 'file';
        if (!isAllowedVaultFilename(safeBase)) {
          return res.status(415).json({
            error: 'Unsupported or restricted file type. Allowed formats include PDF, Office docs, images (PNG/JPG/WebP), archives, and source code files.',
          });
        }

        const storedName = `${fileId}_${safeBase}`;
        if (!SAFE_STORED_NAME_RE.test(storedName) || storedName.includes('..')) {
          return res.status(400).json({ error: 'Invalid filename.' });
        }

        const objectKey = `workspaces/${workspaceId}/${storedName}`;
        const { mime } = getSafeMimeForExtension(safeBase);
        const cloudFile = vaultBucket.file(objectKey);

        await cloudFile.save(body, {
          resumable: false,
          contentType: mime,
          metadata: {
            cacheControl: 'private, no-store',
            metadata: {
              workspaceId,
              fileId,
              ownerId: verified.uid,
              originalName: safeBase,
            },
          },
        });

        const downloadUrl = `/api/vault/files/${encodeURIComponent(workspaceId)}/${encodeURIComponent(storedName)}`;
        return res.json({
          storagePath: objectKey,
          downloadUrl,
          size: body.length,
          contentType: mime,
        });
      } catch (err) {
        const classified = classifyStorageError(err);
        console.error('Cloud vault upload error:', classified.reason, err instanceof Error ? err.message : err);
        return res.status(classified.httpStatus).json({ error: classified.message, reason: classified.reason });
      }
    }
  );

  app.get('/api/vault/files/:workspaceId/:storedName', async (req: Request, res: Response) => {
    const workspaceId = String(req.params.workspaceId || '');
    const storedName = String(req.params.storedName || '');
    if (
      !SAFE_ID_RE.test(workspaceId) ||
      !SAFE_STORED_NAME_RE.test(storedName) ||
      storedName.includes('..') ||
      storedName.includes('/') ||
      storedName.includes('\\')
    ) {
      return res.status(400).json({ error: 'Invalid file path.' });
    }

    const member = await verifyWorkspaceMember(req.headers.authorization, workspaceId);
    if (!member) {
      return res.status(403).json({ error: 'Unauthorized workspace file access.' });
    }

    const objectKey = `workspaces/${workspaceId}/${storedName}`;
    const cloudFile = vaultBucket.file(objectKey);

    try {
      const [exists] = await cloudFile.exists();
      if (!exists) {
        return res.status(404).json({ error: 'File not found in cloud storage.' });
      }

      const { mime, inline } = getSafeMimeForExtension(storedName);
      const displayName = storedName.replace(/^fil_[a-zA-Z0-9]+_/, '').replace(/["\r\n]/g, '');
      res.setHeader('Content-Type', mime);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader(
        'Content-Disposition',
        `${inline ? 'inline' : 'attachment'}; filename="${displayName || 'download'}"`
      );

      const readStream = cloudFile.createReadStream();
      readStream.on('error', (streamErr) => {
        const classified = classifyStorageError(streamErr);
        console.error('Cloud vault read stream error:', classified.reason);
        if (!res.headersSent) {
          res.status(classified.httpStatus).json({ error: classified.message });
        } else {
          res.end();
        }
      });
      readStream.pipe(res);
    } catch (err) {
      const classified = classifyStorageError(err);
      console.error('Cloud vault download error:', classified.reason, err instanceof Error ? err.message : err);
      return res.status(classified.httpStatus).json({ error: classified.message, reason: classified.reason });
    }
  });

  app.delete('/api/vault/files/:workspaceId/:storedName', async (req: Request, res: Response) => {
    const workspaceId = String(req.params.workspaceId || '');
    const storedName = String(req.params.storedName || '');
    if (
      !SAFE_ID_RE.test(workspaceId) ||
      !SAFE_STORED_NAME_RE.test(storedName) ||
      storedName.includes('..') ||
      storedName.includes('/') ||
      storedName.includes('\\')
    ) {
      return res.status(400).json({ error: 'Invalid file path.' });
    }

    const verified = await verifyWorkspaceEditor(req.headers.authorization, workspaceId);
    if (!verified) {
      return res.status(403).json({ error: 'Unauthorized file delete request.' });
    }

    const objectKey = `workspaces/${workspaceId}/${storedName}`;
    const cloudFile = vaultBucket.file(objectKey);

    try {
      // Match Firestore RBAC: owners & admins can delete any workspace file; editors can only delete their own uploads.
      if (verified.role === 'editor') {
        const fileIdMatch = storedName.match(/^(fil_[a-zA-Z0-9]+)_/);
        const fileId = fileIdMatch ? fileIdMatch[1] : '';
        if (fileId) {
          const docOwnership = await fetchProjectFileOwner(workspaceId, fileId, verified.idToken);
          if (docOwnership.exists && docOwnership.ownerId !== verified.uid) {
            return res.status(403).json({ error: 'Editors can only delete files they uploaded.' });
          }
        }
        try {
          const [meta] = await cloudFile.getMetadata();
          const metaOwner = meta?.metadata?.ownerId;
          if (typeof metaOwner === 'string' && metaOwner && metaOwner !== verified.uid) {
            return res.status(403).json({ error: 'Editors can only delete files they uploaded.' });
          }
        } catch (metaErr) {
          const metaCode = (metaErr as { code?: number })?.code;
          if (metaCode !== 404) {
            throw metaErr;
          }
        }
      }

      await cloudFile.delete({ ignoreNotFound: true });
      return res.json({ deleted: true });
    } catch (err) {
      const classified = classifyStorageError(err);
      console.error('Cloud vault delete error:', classified.reason, err instanceof Error ? err.message : err);
      return res.status(classified.httpStatus).json({ error: classified.message, reason: classified.reason });
    }
  });

  // ==================== GEMINI AI ROUTES ====================

  app.use('/api/ai', async (req: Request, res: Response, next: NextFunction) => {
    const authUser = await verifyFirebaseUser(req.headers.authorization);
    if (!authUser || !authUser.emailVerified) {
      return res.status(401).json({ error: 'Sign in with a verified NEXORA account to use AI features.' });
    }
    return next();
  });

  app.post('/api/ai/chat', async (req: Request, res: Response) => {
    try {
      const { prompt, contextType, workspaceContext, history } = req.body ?? {};
      if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 6000) {
        return res.status(400).json({ error: 'Prompt must be a non-empty string under 6000 characters.' });
      }

      const ai = getGeminiClient();
      const safeContext = typeof workspaceContext === 'string' ? workspaceContext.slice(0, 12000) : '';
      const safeHistory = Array.isArray(history)
        ? history
            .slice(-10)
            .filter((m) => m && typeof m.role === 'string' && typeof m.content === 'string')
            .map((m) => `${m.role === 'user' ? 'User' : 'NEXORA AI'}: ${m.content.slice(0, 1500)}`)
            .join('\n')
        : '';

      const systemInstruction = [
        'You are NEXORA AI, the workspace intelligence assistant inside NEXORA Team Operating System.',
        'Strict operational rules:',
        '1. Rely ONLY on the verified workspace records provided in the prompt context. Never invent projects, deadlines, members, or metrics.',
        '2. Clearly label any recommendations or ideas as "AI Suggestion" vs "Verified Workspace Data".',
        '3. Never claim to have directly modified or deleted database records; instead provide actionable plans the user can confirm and save.',
        '4. Format responses clearly with concise markdown headings and bullet points.',
      ].join('\n');

      const composedPrompt = [
        `Active module focus: ${typeof contextType === 'string' ? contextType : 'Workspace General'}`,
        safeContext ? `\nVerified Workspace Data:\n${safeContext}` : '\nVerified Workspace Data: None provided.',
        safeHistory ? `\nRecent Conversation:\n${safeHistory}` : '',
        `\nUser Request:\n${prompt.trim()}`,
      ].join('\n');

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: composedPrompt,
        config: {
          systemInstruction,
        },
      });

      res.json({
        reply: response.text ?? 'No response generated.',
        model: 'gemini-4-hydrogen',
      });
    } catch (err) {
      const { status, message } = formatGeminiError(err);
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/ai/meeting-notes', async (req: Request, res: Response) => {
    try {
      const { title, rawNotes, teamMembers } = req.body ?? {};
      if (typeof rawNotes !== 'string' || !rawNotes.trim() || rawNotes.length > 20000) {
        return res.status(400).json({ error: 'Meeting notes or transcript must be non-empty and under 20,000 characters.' });
      }

      const ai = getGeminiClient();
      const membersStr = Array.isArray(teamMembers)
        ? teamMembers.slice(0, 30).map(String).join(', ')
        : 'Not specified';

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: [
          `Meeting Title: ${typeof title === 'string' ? title.slice(0, 160) : 'Team Sync'}`,
          `Known Team Members: ${membersStr}`,
          `Meeting Notes / Transcript:\n${rawNotes.trim()}`,
          'Extract a concise summary, key decisions, concrete action items (with assignee if mentioned and suggested ISO YYYY-MM-DD deadline if implied), and follow-up reminders. Do not fabricate facts not present in the notes.',
        ].join('\n\n'),
        config: {
          systemInstruction:
            'You analyze team meeting notes accurately and extract structured, reviewable summaries, decisions, tasks, and follow-up reminders.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              summary: { type: Type.STRING, description: 'Concise 2-4 sentence summary of the discussion.' },
              decisions: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: 'Concrete decisions made during the meeting.',
              },
              actionItems: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    assignee: { type: Type.STRING },
                    suggestedDeadline: { type: Type.STRING },
                    priority: { type: Type.STRING },
                  },
                },
              },
              followUpReminders: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    suggestedDate: { type: Type.STRING },
                  },
                },
              },
            },
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim());
      res.json(parsed);
    } catch (err) {
      const { status, message } = formatGeminiError(err);
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/ai/idea-expand', async (req: Request, res: Response) => {
    try {
      const { title, description, category } = req.body ?? {};
      if (typeof title !== 'string' || !title.trim()) {
        return res.status(400).json({ error: 'Idea title is required.' });
      }

      const ai = getGeminiClient();
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: [
          `Idea Title: ${title.slice(0, 160)}`,
          `Category: ${typeof category === 'string' ? category.slice(0, 60) : 'General'}`,
          `Rough Notes: ${typeof description === 'string' ? description.slice(0, 3000) : ''}`,
          'Expand this idea into a structured product concept, realistic MVP plan, recommended tech stack, complexity rating (Low/Medium/High), 3-5 project milestones, and 4-6 starter engineering/product tasks.',
        ].join('\n'),
        config: {
          systemInstruction:
            'You are a startup product architect helping a builder team turn raw ideas into clear MVP execution plans.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              productConcept: { type: Type.STRING },
              mvpPlan: { type: Type.STRING },
              complexity: { type: Type.STRING },
              suggestedTechnologies: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              milestones: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    targetOffsetDays: { type: Type.INTEGER },
                  },
                },
              },
              starterTasks: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    priority: { type: Type.STRING },
                  },
                },
              },
            },
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim());
      res.json(parsed);
    } catch (err) {
      const { status, message } = formatGeminiError(err);
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/ai/email-extract', async (req: Request, res: Response) => {
    try {
      const { subject, from, date, snippet } = req.body ?? {};
      if (typeof subject !== 'string' && typeof snippet !== 'string') {
        return res.status(400).json({ error: 'Email subject or content is required.' });
      }

      const ai = getGeminiClient();
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: [
          `From: ${String(from || '').slice(0, 200)}`,
          `Date: ${String(date || '').slice(0, 100)}`,
          `Subject: ${String(subject || '').slice(0, 300)}`,
          `Body / Snippet: ${String(snippet || '').slice(0, 4000)}`,
          'Determine if this email announces a hackathon, event, meeting, competition, or deadline. Extract ONLY verifiable details present in the text. Leave fields empty if not stated.',
        ].join('\n'),
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              classification: { type: Type.STRING, description: 'Event, Hackathon, Meeting, Deadline, or General' },
              title: { type: Type.STRING },
              organizer: { type: Type.STRING },
              date: { type: Type.STRING, description: 'YYYY-MM-DD if stated, else empty' },
              deadline: { type: Type.STRING, description: 'YYYY-MM-DD if stated, else empty' },
              registrationUrl: { type: Type.STRING },
              summary: { type: Type.STRING },
              suggestedFollowUp: { type: Type.STRING },
            },
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim());
      res.json(parsed);
    } catch (err) {
      const { status, message } = formatGeminiError(err);
      res.status(status).json({ error: message });
    }
  });

  // ==================== GITHUB OAUTH & REPO API ====================

  app.get('/api/github/status', (req: Request, res: Response) => {
    const configured = Boolean(process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CLIENT_SECRET);
    const connected = Boolean(req.cookies?.nexora_gh_token);
    const baseUrl = getAppBaseUrl();
    res.json({
      configured,
      connected,
      callbackUrl: `${baseUrl}/api/github/callback`,
    });
  });

  app.get('/api/github/auth-url', (_req: Request, res: Response) => {
    const clientId = process.env.GITHUB_CLIENT_ID;
    const clientSecret = process.env.GITHUB_CLIENT_SECRET;
    if (!clientId || !clientSecret) {
      return res.status(400).json({
        error: 'GitHub OAuth is not configured yet. Add GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET in Settings > Secrets.',
      });
    }
    const state = crypto.randomBytes(16).toString('hex');
    setSecureCookie(res, 'nexora_gh_state', state, 10 * 60 * 1000);
    const redirectUri = `${getAppBaseUrl()}/api/github/callback`;
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      scope: 'read:user repo',
      state,
    });
    res.json({ url: `https://github.com/login/oauth/authorize?${params.toString()}` });
  });

  app.get(['/api/github/callback', '/api/github/callback/'], async (req: Request, res: Response) => {
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    const expectedState = req.cookies?.nexora_gh_state;

    if (!code || !state || !expectedState || state !== expectedState) {
      return res.status(400).send('<html><body><p>Invalid GitHub OAuth state. Please close this window and retry.</p></body></html>');
    }

    const clientId = process.env.GITHUB_CLIENT_ID;
    const clientSecret = process.env.GITHUB_CLIENT_SECRET;
    if (!clientId || !clientSecret) {
      return res.status(500).send('<html><body><p>GitHub OAuth credentials missing on server.</p></body></html>');
    }

    try {
      const tokenResp = await fetch('https://github.com/login/oauth/access_token', {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          client_id: clientId,
          client_secret: clientSecret,
          code,
          redirect_uri: `${getAppBaseUrl()}/api/github/callback`,
        }),
      });

      const tokenData = (await tokenResp.json()) as { access_token?: string; error_description?: string };
      if (!tokenData.access_token) {
        return res.status(400).send(`<html><body><p>GitHub token exchange failed.</p></body></html>`);
      }

      setSecureCookie(res, 'nexora_gh_token', tokenData.access_token, 7 * 24 * 60 * 60 * 1000);
      res.clearCookie('nexora_gh_state', { path: '/' });

      res.send(`<!doctype html>
<html>
  <body style="font-family: system-ui, sans-serif; background: #0B0D11; color: #F4F5F8; display: flex; align-items: center; justify-content: center; height: 100vh;">
    <p>GitHub connected. Returning to NEXORA...</p>
    <script>
      if (window.opener) {
        window.opener.postMessage({ type: 'NEXORA_GITHUB_AUTH_SUCCESS' }, window.location.origin);
        window.close();
      } else {
        window.location.href = '/';
      }
    </script>
  </body>
</html>`);
    } catch {
      res.status(500).send('<html><body><p>Unexpected error completing GitHub OAuth.</p></body></html>');
    }
  });

  app.post('/api/github/disconnect', (req: Request, res: Response) => {
    if (req.headers['x-requested-with'] !== 'NEXORA') {
      return res.status(403).json({ error: 'Missing required request header.' });
    }
    res.clearCookie('nexora_gh_token', { path: '/', secure: true, sameSite: 'none', partitioned: true });
    res.json({ disconnected: true });
  });

  app.get('/api/github/repos', async (req: Request, res: Response) => {
    const token = req.cookies?.nexora_gh_token;
    if (!token) {
      return res.status(401).json({ error: 'GitHub account not connected.' });
    }
    try {
      const ghRes = await fetch('https://api.github.com/user/repos?sort=updated&per_page=30', {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/vnd.github+json',
          'User-Agent': 'NEXORA-App',
        },
      });
      if (!ghRes.ok) {
        return res.status(ghRes.status).json({ error: 'Failed to fetch GitHub repositories.' });
      }
      const repos = (await ghRes.json()) as Array<Record<string, unknown>>;
      const trimmed = repos.map((r) => ({
        id: r.id,
        full_name: r.full_name,
        name: r.name,
        description: r.description || '',
        language: r.language || 'Unknown',
        default_branch: r.default_branch || 'main',
        html_url: r.html_url,
        stargazers_count: r.stargazers_count || 0,
        open_issues_count: r.open_issues_count || 0,
        updated_at: r.updated_at,
        private: Boolean(r.private),
      }));
      res.json({ repos: trimmed });
    } catch {
      res.status(500).json({ error: 'Unable to reach GitHub API.' });
    }
  });

  app.get('/api/github/repo-info', async (req: Request, res: Response) => {
    const urlParam = typeof req.query.url === 'string' ? req.query.url : '';
    const parsed = parseGitHubRepoSlug(urlParam);
    if (!parsed) {
      return res.status(400).json({ error: 'Enter a valid GitHub repository URL (e.g. https://github.com/owner/repo).' });
    }

    const token = req.cookies?.nexora_gh_token;
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'NEXORA-App',
    };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    try {
      const base = `https://api.github.com/repos/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}`;
      const [repoResp, commitsResp] = await Promise.all([
        fetch(base, { headers }),
        fetch(`${base}/commits?per_page=5`, { headers }),
      ]);

      if (!repoResp.ok) {
        return res.status(repoResp.status).json({
          error: repoResp.status === 404
            ? 'Repository not found (if private, connect GitHub OAuth first).'
            : 'GitHub API request failed.',
        });
      }

      const repoData = (await repoResp.json()) as Record<string, unknown>;
      const commitsRaw = commitsResp.ok ? ((await commitsResp.json()) as Array<Record<string, any>>) : [];

      res.json({
        name: repoData.name,
        fullName: repoData.full_name,
        description: repoData.description || '',
        language: repoData.language || 'Unknown',
        defaultBranch: repoData.default_branch || 'main',
        stars: repoData.stargazers_count || 0,
        openIssues: repoData.open_issues_count || 0,
        htmlUrl: repoData.html_url,
        issuesUrl: `${repoData.html_url}/issues`,
        pullsUrl: `${repoData.html_url}/pulls`,
        updatedAt: repoData.updated_at,
        recentCommits: commitsRaw.slice(0, 5).map((c) => ({
          sha: String(c.sha || '').slice(0, 7),
          message: String(c.commit?.message || '').split('\n')[0].slice(0, 120),
          author: String(c.commit?.author?.name || c.author?.login || 'Unknown'),
          date: String(c.commit?.author?.date || ''),
          url: String(c.html_url || ''),
        })),
      });
    } catch {
      res.status(500).json({ error: 'Unable to fetch repository metadata from GitHub.' });
    }
  });

  // ==================== VERIFIED OPPORTUNITY DISCOVERY ====================

  app.get('/api/opportunities/discover', async (_req: Request, res: Response) => {
    // Queries verified public Codeforces upcoming contests API (official, no fake data).
    const liveItems: Array<Record<string, unknown>> = [];
    let liveSourceStatus = 'connected';
    try {
      const cfResp = await fetch('https://codeforces.com/api/contest.list?gym=false', {
        headers: { 'User-Agent': 'NEXORA-App' },
      });
      if (cfResp.ok) {
        const cfJson = (await cfResp.json()) as { status?: string; result?: Array<Record<string, any>> };
        if (cfJson.status === 'OK' && Array.isArray(cfJson.result)) {
          const upcoming = cfJson.result
            .filter((c) => c.phase === 'BEFORE' && typeof c.startTimeSeconds === 'number')
            .sort((a, b) => a.startTimeSeconds - b.startTimeSeconds)
            .slice(0, 8);
          for (const c of upcoming) {
            const startDate = new Date(c.startTimeSeconds * 1000).toISOString().split('T')[0];
            liveItems.push({
              externalId: `cf-${c.id}`,
              name: String(c.name),
              category: 'Coding Competition',
              organizer: 'Codeforces',
              description: `Verified upcoming competitive programming round (${Math.round((c.durationSeconds || 7200) / 60)} min duration).`,
              website: `https://codeforces.com/contests/${c.id}`,
              registrationUrl: `https://codeforces.com/contestRegistration/${c.id}`,
              deadline: startDate,
              eventDates: startDate,
              location: 'Online',
              mode: 'Online',
              eligibility: 'Open to registered Codeforces participants',
              teamSize: 'Individual',
              source: 'Codeforces Official API',
            });
          }
        }
      } else {
        liveSourceStatus = 'unavailable';
      }
    } catch {
      liveSourceStatus = 'unavailable';
    }

    const verifiedPortals = [
      { name: 'Devpost Hackathons', category: 'Hackathons', url: 'https://devpost.com/hackathons', description: 'Global online & in-person hackathons directory.' },
      { name: 'Major League Hacking (MLH)', category: 'Student Hackathons', url: 'https://mlh.io/seasons', description: 'Official student hackathon league schedule.' },
      { name: 'Kaggle Competitions', category: 'AI & Data Science', url: 'https://www.kaggle.com/competitions', description: 'Verified machine learning & data science challenges.' },
      { name: 'Devfolio', category: 'Builder Hackathons', url: 'https://devfolio.co/hackathons', description: 'University and developer builder hackathons.' },
      { name: 'Google Summer of Code', category: 'Developer Programs', url: 'https://summerofcode.withgoogle.com/', description: 'Global open-source mentorship program.' },
      { name: 'Y Combinator Startup School', category: 'Startup Programs', url: 'https://www.startupschool.org/', description: 'Free startup founder curriculum and community.' },
    ];

    res.json({
      liveSourceStatus,
      liveItems,
      verifiedPortals,
      fetchedAt: new Date().toISOString(),
    });
  });

  app.all('/api/*', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // ==================== VITE / STATIC SERVING ====================

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, ws: false, hmr: false },
      appType: 'spa',
    });

    // Serve a WebSocket-free Vite client shim so CSS/HMR hooks work cleanly
    // without attempting a blocked WebSocket connection behind the Cloud Run proxy.
    app.get('/@vite/client', (_req: Request, res: Response) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(`
const sheetsMap = new Map();
const linkSheetsMap = new Map();
if ("document" in globalThis) {
  document.querySelectorAll("style[data-vite-dev-id]").forEach((el) => {
    sheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
  document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id]').forEach((el) => {
    linkSheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
}
let lastInsertedStyle;
export function updateStyle(id, content) {
  if (linkSheetsMap.has(id)) return;
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement("style");
    style.setAttribute("type", "text/css");
    style.setAttribute("data-vite-dev-id", id);
    style.textContent = content;
    if (!lastInsertedStyle) {
      document.head.appendChild(style);
      setTimeout(() => { lastInsertedStyle = undefined; }, 0);
    } else {
      lastInsertedStyle.insertAdjacentElement("afterend", style);
    }
    lastInsertedStyle = style;
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
export function removeStyle(id) {
  if (linkSheetsMap.has(id)) {
    document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id="' + CSS.escape(id) + '"]').forEach((el) => el.remove());
    linkSheetsMap.delete(id);
  }
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== "." && url[0] !== "/") return url;
  const pathname = url.replace(/[?#].*$/, "");
  const { search, hash } = new URL(url, "http://vite.dev");
  return pathname + "?" + queryToInject + (search ? "&" + search.slice(1) : "") + (hash || "");
}
export class ErrorOverlay extends HTMLElement {}
`);
    });

    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`NEXORA server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start NEXORA server:', err);
  process.exit(1);
});
