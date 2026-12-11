import 'dotenv/config';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import cookieParser from 'cookie-parser';
import crypto from 'crypto';
import path from 'path';
import fs from 'fs';
import { Readable } from 'stream';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';
import { Storage } from '@google-cloud/storage';
import { put as putBlob, get as getBlob, del as delBlob, list as listBlobs } from '@vercel/blob';
import { generateClientTokenFromReadWriteToken } from '@vercel/blob/client';
import { composeLocationDisplay, extractLocationParts, resolveCoords } from '../shared/geo.ts';
import { requireFirebaseAuth, type AuthenticatedRequest } from '../src/middleware/auth.ts';
import { isSqlConfigured } from '../src/db/index.ts';
import {
  getOrCreateSqlUser,
  listChatSessions,
  getChatSessionWithMessages,
  createChatSession,
  updateChatSessionMeta,
  appendChatMessages,
  deleteChatSession,
  createDeepResearchJob,
  listDeepResearchJobs,
  getDeepResearchJobByInteractionId,
  updateDeepResearchJob,
  createDocumentAnalysis,
  listDocumentAnalyses,
  deleteDocumentAnalysis,
} from '../src/db/aiStore.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_VERCEL = process.env.VERCEL === '1';

function loadFirebaseAppletConfig(): {
  projectId: string;
  apiKey: string;
  storageBucket?: string;
  firestoreDatabaseId?: string;
} {
  const candidates = [
    path.resolve(__dirname, '../firebase-applet-config.json'),
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return JSON.parse(fs.readFileSync(candidate, 'utf-8'));
    }
  }
  throw new Error('firebase-applet-config.json not found.');
}

// Load public Firebase config for server-side ID token, Firestore RBAC & Cloud Storage bucket resolution
const firebaseAppletConfig = loadFirebaseAppletConfig();
const FIRESTORE_DB_ID =
  firebaseAppletConfig.firestoreDatabaseId || 'ai-studio-05774744-7e56-4b01-bf77-735df849506a';
const STORAGE_BUCKET_NAME = (
  process.env.FIREBASE_STORAGE_BUCKET ||
  firebaseAppletConfig.storageBucket ||
  `${firebaseAppletConfig.projectId}.firebasestorage.app`
).trim();

function isVercelBlobConfigured(): boolean {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN && process.env.BLOB_READ_WRITE_TOKEN.trim());
}

// Lazy GCS client (only used when BLOB_READ_WRITE_TOKEN is not set)
let cachedVaultBucket: ReturnType<Storage['bucket']> | null = null;
function getGcsVaultBucket() {
  if (!cachedVaultBucket) {
    const gcsStorage = new Storage({ projectId: firebaseAppletConfig.projectId });
    cachedVaultBucket = gcsStorage.bucket(STORAGE_BUCKET_NAME);
  }
  return cachedVaultBucket;
}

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

  if (isVercelBlobConfigured()) {
    if (lower.includes('forbidden') || lower.includes('unauthorized') || lower.includes('token') || code === 403 || code === 401) {
      return {
        httpStatus: 503,
        reason: 'permission_denied',
        message: 'Vercel Blob store token is invalid or lacks access. Reconnect your Private Blob store in Vercel Dashboard > Storage.',
      };
    }
    if (lower.includes('not found') || code === 404) {
      return {
        httpStatus: 503,
        reason: 'bucket_not_found',
        message: 'Vercel Blob store was not found. Create and link a Private Blob store in Vercel Dashboard > Storage.',
      };
    }
    return {
      httpStatus: 502,
      reason: 'storage_error',
      message: 'Vercel Blob storage is temporarily unavailable.',
    };
  }

  if (IS_VERCEL) {
    return {
      httpStatus: 503,
      reason: 'credentials_missing',
      message: 'Connect a Private Vercel Blob store in Vercel Dashboard > Storage to enable persistent file storage (sets BLOB_READ_WRITE_TOKEN automatically).',
    };
  }

  if (code === 404 || lower.includes('bucket does not exist') || lower.includes('not found')) {
    return {
      httpStatus: 503,
      reason: 'bucket_not_found',
      message: `Firebase Cloud Storage bucket "${STORAGE_BUCKET_NAME}" is not provisioned yet. Enable Storage in Firebase Console for project "${firebaseAppletConfig.projectId}", or connect a Vercel Private Blob store (BLOB_READ_WRITE_TOKEN).`,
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
      message: `Server cloud credentials are not available. Connect a Private Vercel Blob store (BLOB_READ_WRITE_TOKEN) or configure Google Cloud credentials for "${STORAGE_BUCKET_NAME}".`,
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
  if (rateBuckets.size > 1000) {
    for (const [key, entry] of rateBuckets) {
      if (now > entry.resetAt) rateBuckets.delete(key);
    }
  }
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

function safeParseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw || typeof raw !== 'string') return fallback;
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  if (!cleaned) return fallback;
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    return fallback;
  }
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
  const lower = msg.toLowerCase();
  if (lower.includes('billing') || lower.includes('paid') || lower.includes('tier')) {
    return {
      status: 403,
      message: 'This model or agent requires a billing-enabled Gemini API key. Select a paid key in Settings > Secrets, or switch to Gemini 4 Hydrogen / 3.5 Flash Lite.',
    };
  }
  if (msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED') || msg.includes('403')) {
    return {
      status: 403,
      message: 'Gemini API access denied. Check your GEMINI_API_KEY (or select a paid key in Settings > Secrets for paid-tier models).',
    };
  }
  if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
    return {
      status: 429,
      message: 'Gemini API quota temporarily reached. Please retry shortly or switch to a free-tier model.',
    };
  }
  return { status: 500, message: msg || 'Gemini request failed.' };
}

function getAppBaseUrl(req?: Request): string {
  const envUrl = (process.env.APP_URL || '').trim();
  if (envUrl && envUrl !== 'MY_APP_URL' && /^https?:\/\//i.test(envUrl)) {
    return envUrl.replace(/\/+$/, '');
  }
  if (IS_VERCEL && req) {
    const forwardedHost = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim();
    if (forwardedHost && /^[a-zA-Z0-9.-]+(?::\d+)?$/.test(forwardedHost)) {
      return `https://${forwardedHost}`;
    }
  }
  const vercelHost = (process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL || '').trim();
  if (vercelHost) {
    const clean = vercelHost.replace(/^https?:\/\//i, '').replace(/\/+$/, '');
    return `https://${clean}`;
  }
  return `http://localhost:${PORT}`;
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

export function createApiApp(): express.Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(cookieParser());
  const standardJsonParser = express.json({ limit: '2mb' });
  const docJsonParser = express.json({ limit: '24mb' });
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.path === '/api/ai/analyze-doc') {
      return docJsonParser(req, res, next);
    }
    return standardJsonParser(req, res, next);
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'nexora',
      runtime: IS_VERCEL ? 'vercel' : 'node',
      storageProvider: isVercelBlobConfigured() ? 'vercel-blob' : 'firebase-cloud-storage',
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/api', apiRateLimit);

  // ==================== NEXORA PERSISTENT CLOUD FILE VAULT ====================

  app.get('/api/vault/status', async (req: Request, res: Response) => {
    const authUser = await verifyFirebaseUser(req.headers.authorization);
    if (!authUser || !authUser.emailVerified) {
      return res.status(401).json({ error: 'Sign in with a verified NEXORA account.' });
    }

    if (isVercelBlobConfigured()) {
      try {
        await listBlobs({ limit: 1 });
        return res.json({
          provider: 'vercel-blob',
          bucket: 'Vercel Private Blob',
          ready: true,
          directUpload: true,
          maxUploadBytes: MAX_VAULT_UPLOAD_BYTES,
        });
      } catch (err) {
        const classified = classifyStorageError(err);
        return res.json({
          provider: 'vercel-blob',
          bucket: 'Vercel Private Blob',
          ready: false,
          directUpload: true,
          reason: classified.reason,
          message: classified.message,
        });
      }
    }

    if (IS_VERCEL) {
      return res.json({
        provider: 'vercel-blob',
        bucket: 'Vercel Private Blob',
        ready: false,
        directUpload: true,
        reason: 'credentials_missing',
        message: 'Connect a Private Vercel Blob store in Vercel Dashboard > Storage to enable persistent file uploads.',
      });
    }

    try {
      const [exists] = await getGcsVaultBucket().exists();
      if (!exists) {
        return res.json({
          provider: 'firebase-cloud-storage',
          bucket: STORAGE_BUCKET_NAME,
          ready: false,
          directUpload: false,
          reason: 'bucket_not_found',
          message: `Firebase Cloud Storage bucket "${STORAGE_BUCKET_NAME}" is not provisioned yet. Enable Storage in Firebase Console for project "${firebaseAppletConfig.projectId}", or deploy on Vercel with a Private Blob store.`,
        });
      }
      return res.json({
        provider: 'firebase-cloud-storage',
        bucket: STORAGE_BUCKET_NAME,
        ready: true,
        directUpload: false,
        maxUploadBytes: MAX_VAULT_UPLOAD_BYTES,
      });
    } catch (err) {
      const classified = classifyStorageError(err);
      return res.json({
        provider: 'firebase-cloud-storage',
        bucket: STORAGE_BUCKET_NAME,
        ready: false,
        directUpload: false,
        reason: classified.reason,
        message: classified.message,
      });
    }
  });

  // Direct-to-Vercel-Private-Blob scoped upload token (supports full 25 MB uploads on Vercel, bypassing 4.5 MB function payload limits)
  app.post('/api/vault/upload-token', async (req: Request, res: Response) => {
    try {
      if (!isVercelBlobConfigured()) {
        return res.status(503).json({
          error: 'Direct cloud upload token requires a connected Private Vercel Blob store (BLOB_READ_WRITE_TOKEN).',
          reason: 'credentials_missing',
        });
      }

      const { workspaceId, fileId, fileName, fileSize } = req.body ?? {};
      const wsId = String(workspaceId || '').trim();
      const fId = String(fileId || '').trim();
      const rawName = String(fileName || '').trim();
      const sizeNum = Number(fileSize || 0);

      if (!SAFE_ID_RE.test(wsId) || !SAFE_ID_RE.test(fId)) {
        return res.status(400).json({ error: 'Invalid workspace or file identifier.' });
      }
      if (!Number.isFinite(sizeNum) || sizeNum <= 0) {
        return res.status(400).json({ error: 'Invalid file size.' });
      }
      if (sizeNum > MAX_VAULT_UPLOAD_BYTES) {
        return res.status(413).json({ error: 'File exceeds the 25 MB limit.' });
      }

      const verified = await verifyWorkspaceEditor(req.headers.authorization, wsId);
      if (!verified) {
        return res.status(403).json({ error: 'Unauthorized workspace upload request.' });
      }

      const safeBase = path.basename(rawName).replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120) || 'file';
      if (!isAllowedVaultFilename(safeBase)) {
        return res.status(415).json({
          error: 'Unsupported or restricted file type. Allowed formats include PDF, Office docs, images (PNG/JPG/WebP), archives, and source code files.',
        });
      }

      const storedName = `${fId}_${safeBase}`;
      if (!SAFE_STORED_NAME_RE.test(storedName) || storedName.includes('..')) {
        return res.status(400).json({ error: 'Invalid filename.' });
      }

      const objectKey = `workspaces/${wsId}/${storedName}`;
      const { mime } = getSafeMimeForExtension(safeBase);
      const baseMime = mime.split(';')[0].trim();

      const clientToken = await generateClientTokenFromReadWriteToken({
        pathname: objectKey,
        maximumSizeInBytes: MAX_VAULT_UPLOAD_BYTES,
        allowedContentTypes: Array.from(new Set([baseMime, 'application/octet-stream'])),
        addRandomSuffix: false,
        allowOverwrite: false,
        validUntil: Date.now() + 5 * 60 * 1000, // 5-minute single-path upload window
      });

      const downloadUrl = `/api/vault/files/${encodeURIComponent(wsId)}/${encodeURIComponent(storedName)}`;
      return res.json({
        clientToken,
        storagePath: objectKey,
        downloadUrl,
        contentType: baseMime,
      });
    } catch (err) {
      const classified = classifyStorageError(err);
      console.error('Vault upload-token error:', classified.reason, err instanceof Error ? err.message : err);
      return res.status(classified.httpStatus).json({ error: classified.message, reason: classified.reason });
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

        if (isVercelBlobConfigured()) {
          await putBlob(objectKey, body, {
            access: 'private',
            addRandomSuffix: false,
            contentType: mime.split(';')[0].trim(),
          });
        } else {
          const cloudFile = getGcsVaultBucket().file(objectKey);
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
        }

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
    const { mime, inline } = getSafeMimeForExtension(storedName);
    const displayName = storedName.replace(/^fil_[a-zA-Z0-9]+_/, '').replace(/["\r\n]/g, '');

    try {
      if (isVercelBlobConfigured()) {
        const blobResult = await getBlob(objectKey, { access: 'private', useCache: false });
        if (!blobResult || blobResult.statusCode !== 200 || !blobResult.stream) {
          return res.status(404).json({ error: 'File not found in cloud storage.' });
        }

        res.setHeader('Content-Type', mime);
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
        res.setHeader('Cache-Control', 'private, no-store');
        res.setHeader(
          'Content-Disposition',
          `${inline ? 'inline' : 'attachment'}; filename="${displayName || 'download'}"`
        );

        const nodeStream = Readable.fromWeb(blobResult.stream as unknown as Parameters<typeof Readable.fromWeb>[0]);
        nodeStream.on('error', () => {
          if (!res.headersSent) {
            res.status(502).json({ error: 'Error streaming file from Vercel Blob.' });
          } else {
            res.end();
          }
        });
        nodeStream.pipe(res);
        return;
      }

      const cloudFile = getGcsVaultBucket().file(objectKey);
      const [exists] = await cloudFile.exists();
      if (!exists) {
        return res.status(404).json({ error: 'File not found in cloud storage.' });
      }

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
      }

      if (isVercelBlobConfigured()) {
        await delBlob(objectKey);
        return res.json({ deleted: true });
      }

      const cloudFile = getGcsVaultBucket().file(objectKey);
      if (verified.role === 'editor') {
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

  app.use('/api/ai', requireFirebaseAuth);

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

      const parsed = safeParseJson<Record<string, unknown>>(response.text, {});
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

      const parsed = safeParseJson<Record<string, unknown>>(response.text, {});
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

      const parsed = safeParseJson<Record<string, unknown>>(response.text, {});
      res.json(parsed);
    } catch (err) {
      const { status, message } = formatGeminiError(err);
      res.status(status).json({ error: message });
    }
  });

  // ==================== MULTI-TURN GEMINI CHATBOT + SEARCH & MAPS GROUNDING (CLOUD SQL) ====================

  const ALLOWED_CHATBOT_MODELS = new Set([
    'gemini-4-hydrogen',
    'gemini-3.5-flash-lite',
    'gemini-4-neon',
    'gemini-4-carbon',
  ]);

  const ALLOWED_DOC_MIMES = new Set([
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'text/plain',
    'text/csv',
  ]);

  interface GroundingSourcesPayload {
    web: Array<{ title: string; uri: string }>;
    maps: Array<{
      title: string;
      uri: string;
      reviewSnippets: Array<{ text: string; uri: string }>;
    }>;
  }

  function extractGroundingSources(response: any): GroundingSourcesPayload {
    const web: GroundingSourcesPayload['web'] = [];
    const maps: GroundingSourcesPayload['maps'] = [];
    const seenWeb = new Set<string>();
    const seenMaps = new Set<string>();

    const chunks = response?.candidates?.[0]?.groundingMetadata?.groundingChunks;
    if (Array.isArray(chunks)) {
      for (const chunk of chunks) {
        if (chunk?.web?.uri && typeof chunk.web.uri === 'string') {
          const uri = chunk.web.uri.trim();
          if (/^https?:\/\//i.test(uri) && !seenWeb.has(uri)) {
            seenWeb.add(uri);
            web.push({
              title: typeof chunk.web.title === 'string' && chunk.web.title.trim() ? chunk.web.title.trim() : uri,
              uri,
            });
          }
        }
        if (chunk?.maps?.uri && typeof chunk.maps.uri === 'string') {
          const uri = chunk.maps.uri.trim();
          if (/^https?:\/\//i.test(uri) && !seenMaps.has(uri)) {
            seenMaps.add(uri);
            const reviewSnippets: Array<{ text: string; uri: string }> = [];
            const snippets = chunk.maps.placeAnswerSources?.reviewSnippets;
            if (Array.isArray(snippets)) {
              for (const s of snippets) {
                const sUri = typeof s?.googleMapsUri === 'string' ? s.googleMapsUri.trim() : '';
                const sText = typeof s?.content === 'string' ? s.content.trim() : typeof s?.text === 'string' ? s.text.trim() : '';
                if (sUri && /^https?:\/\//i.test(sUri)) {
                  reviewSnippets.push({ text: sText || 'View review on Google Maps', uri: sUri });
                }
              }
            }
            maps.push({
              title: typeof chunk.maps.title === 'string' && chunk.maps.title.trim() ? chunk.maps.title.trim() : 'Google Maps Place',
              uri,
              reviewSnippets,
            });
          }
        }
      }
    }

    return { web, maps };
  }

  function parseDeepResearchInteraction(interaction: any) {
    const rawSteps = Array.isArray(interaction?.steps) ? interaction.steps : [];
    const steps: Array<{
      type: string;
      text?: string;
      queries?: string[];
      urls?: string[];
    }> = [];
    const modelOutputParts: string[] = [];
    const citationSet = new Set<string>();

    for (const step of rawSteps) {
      if (!step || typeof step !== 'object') continue;
      if (step.type === 'thought') {
        const thoughtText = Array.isArray(step.summary)
          ? step.summary
              .map((c: any) => (typeof c?.text === 'string' ? c.text : ''))
              .filter(Boolean)
              .join('')
          : typeof step.summary === 'string'
            ? step.summary
            : '';
        if (thoughtText.trim()) {
          steps.push({ type: 'thought', text: thoughtText.trim() });
        }
      } else if (step.type === 'google_search_call') {
        const queries = Array.isArray(step.arguments?.queries)
          ? step.arguments.queries.filter((q: unknown): q is string => typeof q === 'string' && q.trim().length > 0)
          : [];
        if (queries.length > 0) {
          steps.push({ type: 'google_search_call', queries });
        }
      } else if (step.type === 'url_context_call') {
        const urls = Array.isArray(step.arguments?.urls)
          ? step.arguments.urls.filter((u: unknown): u is string => typeof u === 'string' && /^https?:\/\//i.test(u))
          : [];
        if (urls.length > 0) {
          for (const u of urls) citationSet.add(u);
          steps.push({ type: 'url_context_call', urls });
        }
      } else if (step.type === 'model_output') {
        if (Array.isArray(step.content)) {
          const text = step.content
            .map((part: any) => (part?.type === 'text' && typeof part.text === 'string' ? part.text : ''))
            .filter(Boolean)
            .join('');
          if (text.trim()) modelOutputParts.push(text.trim());
        } else if (typeof step.content === 'string' && step.content.trim()) {
          modelOutputParts.push(step.content.trim());
        } else if (typeof step.text === 'string' && step.text.trim()) {
          modelOutputParts.push(step.text.trim());
        }
      }
    }

    let reportMarkdown = modelOutputParts.join('\n\n').trim();
    if (!reportMarkdown && Array.isArray(interaction?.outputs) && interaction.outputs.length > 0) {
      const outputTexts = interaction.outputs
        .map((o: any) => (typeof o?.text === 'string' ? o.text.trim() : ''))
        .filter(Boolean);
      reportMarkdown = outputTexts.join('\n\n');
    }

    // Extract markdown/raw URLs from final report for quick citation links
    if (reportMarkdown) {
      const matches = reportMarkdown.match(/https?:\/\/[^\s)\]>"]+/g) || [];
      for (const m of matches.slice(0, 40)) {
        const cleaned = m.replace(/[.,;]+$/, '');
        if (/^https?:\/\//i.test(cleaned)) citationSet.add(cleaned);
      }
    }

    const status = typeof interaction?.status === 'string' ? interaction.status : 'in_progress';
    const errorMessage =
      typeof interaction?.error === 'string'
        ? interaction.error
        : typeof interaction?.error?.message === 'string'
          ? interaction.error.message
          : null;

    return {
      status,
      steps,
      reportMarkdown,
      citations: Array.from(citationSet).slice(0, 30),
      errorMessage,
    };
  }

  app.get('/api/ai/sql-sessions', async (req: AuthenticatedRequest, res: Response) => {
    try {
      const workspaceId = typeof req.query.workspaceId === 'string' ? req.query.workspaceId.trim() : '';
      if (!SAFE_ID_RE.test(workspaceId)) {
        return res.status(400).json({ error: 'Valid workspaceId is required.' });
      }
      if (!isSqlConfigured() || !req.user) {
        return res.json({ sessions: [] });
      }
      const sqlUser = await getOrCreateSqlUser({
        uid: req.user.uid,
        email: req.user.email,
        displayName: req.user.name,
      });
      const sessions = await listChatSessions(sqlUser.id, workspaceId);
      return res.json({ sessions });
    } catch (err) {
      console.error('Error listing SQL chat sessions:', err);
      return res.status(500).json({ error: 'Unable to load saved chat sessions.' });
    }
  });

  app.get('/api/ai/sql-sessions/:sessionId', async (req: AuthenticatedRequest, res: Response) => {
    try {
      const sessionId = Number(req.params.sessionId);
      if (!Number.isInteger(sessionId) || sessionId <= 0) {
        return res.status(400).json({ error: 'Invalid session ID.' });
      }
      if (!isSqlConfigured() || !req.user) {
        return res.status(404).json({ error: 'Session not found.' });
      }
      const sqlUser = await getOrCreateSqlUser({
        uid: req.user.uid,
        email: req.user.email,
        displayName: req.user.name,
      });
      const data = await getChatSessionWithMessages(sqlUser.id, sessionId);
      if (!data) {
        return res.status(404).json({ error: 'Chat session not found.' });
      }
      const formattedMessages = data.messages.map((m) => ({
        id: m.id,
        role: m.role,
        content: m.content,
        model: m.model,
        sources: m.sourcesJson ? safeParseJson(m.sourcesJson, undefined) : undefined,
        createdAt: m.createdAt,
      }));
      return res.json({ session: data.session, messages: formattedMessages });
    } catch (err) {
      console.error('Error fetching SQL chat session:', err);
      return res.status(500).json({ error: 'Unable to load chat session.' });
    }
  });

  app.delete('/api/ai/sql-sessions/:sessionId', async (req: AuthenticatedRequest, res: Response) => {
    try {
      const sessionId = Number(req.params.sessionId);
      if (!Number.isInteger(sessionId) || sessionId <= 0) {
        return res.status(400).json({ error: 'Invalid session ID.' });
      }
      if (!isSqlConfigured() || !req.user) {
        return res.json({ deleted: true });
      }
      const sqlUser = await getOrCreateSqlUser({
        uid: req.user.uid,
        email: req.user.email,
        displayName: req.user.name,
      });
      const deleted = await deleteChatSession(sqlUser.id, sessionId);
      if (!deleted) {
        return res.status(404).json({ error: 'Chat session not found.' });
      }
      return res.json({ deleted: true });
    } catch (err) {
      console.error('Error deleting SQL chat session:', err);
      return res.status(500).json({ error: 'Unable to delete chat session.' });
    }
  });

  app.post('/api/ai/chatbot', async (req: AuthenticatedRequest, res: Response) => {
    try {
      const {
        sessionId,
        workspaceId,
        message,
        model,
        systemRole,
        systemInstruction,
        groundingMode,
        userLatLng,
        history,
      } = req.body ?? {};

      if (typeof message !== 'string' || !message.trim() || message.length > 8000) {
        return res.status(400).json({ error: 'Message must be a non-empty string under 8,000 characters.' });
      }
      if (typeof workspaceId !== 'string' || !SAFE_ID_RE.test(workspaceId)) {
        return res.status(400).json({ error: 'Valid workspaceId is required.' });
      }

      const mode: 'none' | 'search' | 'maps' =
        groundingMode === 'search' || groundingMode === 'maps' ? groundingMode : 'none';
      const requestedModel =
        typeof model === 'string' && ALLOWED_CHATBOT_MODELS.has(model) ? model : 'gemini-4-hydrogen';
      // Grounding modes default to gemini-4-hydrogen for reliable tool support and free-tier compatibility
      const effectiveModel = mode === 'maps' || mode === 'search' ? 'gemini-4-hydrogen' : requestedModel;

      const safeRole = typeof systemRole === 'string' && systemRole.trim() ? systemRole.trim().slice(0, 80) : 'General Assistant';
      const safeSystemInstruction =
        typeof systemInstruction === 'string' && systemInstruction.trim()
          ? systemInstruction.trim().slice(0, 2000)
          : 'You are a helpful, accurate AI assistant inside NEXORA Team Operating System. Format responses clearly with concise structure.';

      // Resolve Cloud SQL user & prior conversation history if persisted
      let sqlUserId: number | null = null;
      let activeSessionId: number | null = null;
      let priorTurns: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> = [];

      if (isSqlConfigured() && req.user) {
        const sqlUser = await getOrCreateSqlUser({
          uid: req.user.uid,
          email: req.user.email,
          displayName: req.user.name,
        });
        sqlUserId = sqlUser.id;

        if (typeof sessionId === 'number' && Number.isInteger(sessionId) && sessionId > 0) {
          const existing = await getChatSessionWithMessages(sqlUser.id, sessionId);
          if (existing) {
            activeSessionId = existing.session.id;
            priorTurns = existing.messages.slice(-20).map((m) => ({
              role: m.role === 'user' ? 'user' : 'model',
              parts: [{ text: m.content.slice(0, 4000) }],
            }));
          }
        }
      }

      if (priorTurns.length === 0 && Array.isArray(history)) {
        priorTurns = history
          .slice(-16)
          .filter((h: any) => h && typeof h.content === 'string' && (h.role === 'user' || h.role === 'assistant' || h.role === 'model'))
          .map((h: any) => ({
            role: h.role === 'user' ? ('user' as const) : ('model' as const),
            parts: [{ text: h.content.slice(0, 4000) }],
          }));
      }

      const ai = getGeminiClient();
      const contents = [
        ...priorTurns,
        { role: 'user' as const, parts: [{ text: message.trim() }] },
      ];

      const config: Record<string, unknown> = {
        systemInstruction: safeSystemInstruction,
      };

      if (mode === 'search') {
        config.tools = [{ googleSearch: {} }];
      } else if (mode === 'maps') {
        // Strictly never combine googleMaps with googleSearch or responseMimeType/responseSchema
        config.tools = [{ googleMaps: {} }];
        const lat = Number(userLatLng?.latitude);
        const lng = Number(userLatLng?.longitude);
        if (Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
          config.toolConfig = {
            retrievalConfig: {
              latLng: { latitude: lat, longitude: lng },
            },
          };
        }
      }

      const response = await ai.models.generateContent({
        model: effectiveModel,
        contents,
        config,
      });

      const replyText = response.text?.trim() || 'No response generated.';
      const sources = extractGroundingSources(response);
      const hasSources = sources.web.length > 0 || sources.maps.length > 0;
      const sourcesJson = hasSources ? JSON.stringify(sources) : null;

      let persistedSession: any = null;
      if (sqlUserId !== null) {
        if (!activeSessionId) {
          persistedSession = await createChatSession({
            userId: sqlUserId,
            workspaceId,
            title: message.trim().slice(0, 100),
            model: effectiveModel,
            systemRole: safeRole,
            systemInstruction: safeSystemInstruction,
            groundingMode: mode,
          });
          activeSessionId = persistedSession.id;
        } else {
          await updateChatSessionMeta(sqlUserId, activeSessionId, {
            model: effectiveModel,
            systemRole: safeRole,
            systemInstruction: safeSystemInstruction,
            groundingMode: mode,
          });
        }

        if (activeSessionId !== null) {
          await appendChatMessages(activeSessionId, [
            { role: 'user', content: message.trim(), model: effectiveModel },
            { role: 'assistant', content: replyText, model: effectiveModel, sourcesJson },
          ]);
        }
      }

      return res.json({
        sessionId: activeSessionId,
        session: persistedSession,
        reply: replyText,
        model: effectiveModel,
        groundingMode: mode,
        sources: hasSources ? sources : undefined,
      });
    } catch (err) {
      const { status, message } = formatGeminiError(err);
      return res.status(status).json({ error: message });
    }
  });

  // ==================== ANALYZE DOCS & FILES (PDF, DOCX, XLSX, PPTX) ====================

  app.get('/api/ai/doc-analyses', async (req: AuthenticatedRequest, res: Response) => {
    try {
      const workspaceId = typeof req.query.workspaceId === 'string' ? req.query.workspaceId.trim() : '';
      if (!SAFE_ID_RE.test(workspaceId)) {
        return res.status(400).json({ error: 'Valid workspaceId is required.' });
      }
      if (!isSqlConfigured() || !req.user) {
        return res.json({ analyses: [] });
      }
      const sqlUser = await getOrCreateSqlUser({
        uid: req.user.uid,
        email: req.user.email,
        displayName: req.user.name,
      });
      const rows = await listDocumentAnalyses(sqlUser.id, workspaceId);
      const analyses = rows.map((r) => ({
        id: r.id,
        fileName: r.fileName,
        mimeType: r.mimeType,
        fileSize: r.fileSize,
        mode: r.mode,
        prompt: r.prompt,
        reply: r.reply,
        structuredData: r.structuredJson ? safeParseJson(r.structuredJson, null) : null,
        createdAt: r.createdAt,
      }));
      return res.json({ analyses });
    } catch (err) {
      console.error('Error listing document analyses:', err);
      return res.status(500).json({ error: 'Unable to load saved document analyses.' });
    }
  });

  app.delete('/api/ai/doc-analyses/:id', async (req: AuthenticatedRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ error: 'Invalid analysis ID.' });
      }
      if (!isSqlConfigured() || !req.user) {
        return res.json({ deleted: true });
      }
      const sqlUser = await getOrCreateSqlUser({
        uid: req.user.uid,
        email: req.user.email,
        displayName: req.user.name,
      });
      const deleted = await deleteDocumentAnalysis(sqlUser.id, id);
      if (!deleted) {
        return res.status(404).json({ error: 'Document analysis not found.' });
      }
      return res.json({ deleted: true });
    } catch (err) {
      console.error('Error deleting document analysis:', err);
      return res.status(500).json({ error: 'Unable to delete document analysis.' });
    }
  });

  app.post('/api/ai/analyze-doc', async (req: AuthenticatedRequest, res: Response) => {
    try {
      const { workspaceId, fileName, mimeType, dataBase64, mode, prompt, followUpHistory } = req.body ?? {};
      if (typeof workspaceId !== 'string' || !SAFE_ID_RE.test(workspaceId)) {
        return res.status(400).json({ error: 'Valid workspaceId is required.' });
      }
      if (typeof fileName !== 'string' || !fileName.trim()) {
        return res.status(400).json({ error: 'File name is required.' });
      }
      if (typeof mimeType !== 'string' || !ALLOWED_DOC_MIMES.has(mimeType)) {
        return res.status(400).json({
          error: 'Unsupported document type. Upload a .pdf, .docx, .xlsx, .pptx, .csv, or .txt file.',
        });
      }
      if (typeof dataBase64 !== 'string' || !dataBase64.trim()) {
        return res.status(400).json({ error: 'Encoded document payload is required.' });
      }
      const cleanedBase64 = dataBase64.replace(/^data:[^;]+;base64,/, '').trim();
      const approxBytes = Math.floor((cleanedBase64.length * 3) / 4);
      const maxDocBytes = 15 * 1024 * 1024;
      if (approxBytes <= 0 || approxBytes > maxDocBytes) {
        return res.status(413).json({ error: 'Document exceeds the 15 MB analysis limit.' });
      }

      const analysisMode: 'summary' | 'extract' | 'qa' =
        mode === 'extract' || mode === 'qa' ? mode : 'summary';
      const userQuestion =
        typeof prompt === 'string' && prompt.trim()
          ? prompt.trim().slice(0, 2000)
          : analysisMode === 'extract'
            ? 'Extract structured key points, entities, metrics, dates, and action items from this document.'
            : 'Provide a clear executive summary, key takeaways, and notable figures from this document.';

      const ai = getGeminiClient();

      let replyText = '';
      let structuredData: Record<string, unknown> | null = null;

      if (analysisMode === 'extract') {
        const response = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: [
            {
              role: 'user',
              parts: [
                { inlineData: { mimeType, data: cleanedBase64 } },
                { text: `${userQuestion}\nRely strictly on facts present in the attached document.` },
              ],
            },
          ],
          config: {
            systemInstruction:
              'You are a precision document analyst. Extract verifiable structured information from uploaded PDF, Word, Excel, and PowerPoint files without inventing facts.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                documentType: { type: Type.STRING },
                summary: { type: Type.STRING },
                keyPoints: { type: Type.ARRAY, items: { type: Type.STRING } },
                entities: { type: Type.ARRAY, items: { type: Type.STRING } },
                metrics: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      label: { type: Type.STRING },
                      value: { type: Type.STRING },
                    },
                  },
                },
                actionItems: { type: Type.ARRAY, items: { type: Type.STRING } },
                importantDates: { type: Type.ARRAY, items: { type: Type.STRING } },
              },
            },
          },
        });
        structuredData = safeParseJson<Record<string, unknown> | null>(response.text, null);
        replyText =
          typeof structuredData?.summary === 'string' && structuredData.summary.trim()
            ? structuredData.summary
            : 'Structured data extracted from document.';
      } else {
        const priorContext = Array.isArray(followUpHistory)
          ? followUpHistory
              .slice(-8)
              .filter((m: any) => m && typeof m.content === 'string')
              .map((m: any) => `${m.role === 'user' ? 'User' : 'Analyst'}: ${m.content.slice(0, 1500)}`)
              .join('\n')
          : '';
        const textPrompt = priorContext
          ? `Prior Q&A on this document:\n${priorContext}\n\nNew question:\n${userQuestion}`
          : userQuestion;

        const response = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: [
            {
              role: 'user',
              parts: [
                { inlineData: { mimeType, data: cleanedBase64 } },
                { text: textPrompt },
              ],
            },
          ],
          config: {
            systemInstruction:
              'You are a thorough document analyst. Answer strictly grounded in the uploaded file. Cite section headings, slide numbers, or sheet names when visible, and clearly state if a detail is not in the document.',
          },
        });
        replyText = response.text?.trim() || 'No analysis generated.';
      }

      let savedId: number | null = null;
      if (isSqlConfigured() && req.user) {
        const sqlUser = await getOrCreateSqlUser({
          uid: req.user.uid,
          email: req.user.email,
          displayName: req.user.name,
        });
        const saved = await createDocumentAnalysis({
          userId: sqlUser.id,
          workspaceId,
          fileName: fileName.trim(),
          mimeType,
          fileSize: approxBytes,
          mode: analysisMode,
          prompt: userQuestion,
          reply: replyText,
          structuredJson: structuredData ? JSON.stringify(structuredData) : null,
        });
        savedId = saved.id;
      }

      return res.json({
        id: savedId,
        fileName: fileName.trim(),
        mimeType,
        fileSize: approxBytes,
        mode: analysisMode,
        reply: replyText,
        structuredData,
        model: 'gemini-4-hydrogen',
      });
    } catch (err) {
      const { status, message } = formatGeminiError(err);
      return res.status(status).json({ error: message });
    }
  });

  // ==================== AUTONOMOUS DEEP RESEARCH (INTERACTIONS API + CLOUD SQL) ====================

  app.get('/api/ai/deep-research', async (req: AuthenticatedRequest, res: Response) => {
    try {
      const workspaceId = typeof req.query.workspaceId === 'string' ? req.query.workspaceId.trim() : '';
      if (!SAFE_ID_RE.test(workspaceId)) {
        return res.status(400).json({ error: 'Valid workspaceId is required.' });
      }
      if (!isSqlConfigured() || !req.user) {
        return res.json({ jobs: [] });
      }
      const sqlUser = await getOrCreateSqlUser({
        uid: req.user.uid,
        email: req.user.email,
        displayName: req.user.name,
      });
      const rows = await listDeepResearchJobs(sqlUser.id, workspaceId);
      const jobs = rows.map((r) => ({
        id: r.id,
        interactionId: r.interactionId,
        prompt: r.prompt,
        status: r.status,
        steps: safeParseJson(r.stepsJson, []),
        reportMarkdown: r.reportMarkdown || '',
        citations: safeParseJson(r.citationsJson, []),
        errorMessage: r.errorMessage || null,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
      }));
      return res.json({ jobs });
    } catch (err) {
      console.error('Error listing deep research jobs:', err);
      return res.status(500).json({ error: 'Unable to load saved research jobs.' });
    }
  });

  app.post('/api/ai/deep-research', async (req: AuthenticatedRequest, res: Response) => {
    try {
      const { workspaceId, prompt } = req.body ?? {};
      if (typeof workspaceId !== 'string' || !SAFE_ID_RE.test(workspaceId)) {
        return res.status(400).json({ error: 'Valid workspaceId is required.' });
      }
      if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 4000) {
        return res.status(400).json({ error: 'Research prompt must be non-empty and under 4,000 characters.' });
      }

      const ai = getGeminiClient();
      const interaction = await (ai as any).interactions.create({
        input: prompt.trim(),
        agent: 'deep-research-preview-04-2026',
        background: true,
        agent_config: {
          type: 'deep-research',
          thinking_summaries: 'auto',
        },
      });

      const interactionId = typeof interaction?.id === 'string' ? interaction.id : '';
      if (!interactionId) {
        return res.status(502).json({ error: 'Deep Research agent did not return an interaction ID.' });
      }
      const status = typeof interaction?.status === 'string' ? interaction.status : 'in_progress';

      let jobId: number | null = null;
      if (isSqlConfigured() && req.user) {
        const sqlUser = await getOrCreateSqlUser({
          uid: req.user.uid,
          email: req.user.email,
          displayName: req.user.name,
        });
        const saved = await createDeepResearchJob({
          userId: sqlUser.id,
          workspaceId,
          prompt: prompt.trim(),
          interactionId,
          status,
        });
        jobId = saved.id;
      }

      return res.json({
        jobId,
        interactionId,
        status,
        prompt: prompt.trim(),
      });
    } catch (err) {
      const { status, message } = formatGeminiError(err);
      return res.status(status).json({ error: message });
    }
  });

  app.get('/api/ai/deep-research/:interactionId', async (req: AuthenticatedRequest, res: Response) => {
    try {
      const interactionId = String(req.params.interactionId || '').trim();
      if (!interactionId || interactionId.length > 200 || !/^[a-zA-Z0-9._:-]+$/.test(interactionId)) {
        return res.status(400).json({ error: 'Invalid research interaction ID.' });
      }

      let sqlUserId: number | null = null;
      if (isSqlConfigured() && req.user) {
        const sqlUser = await getOrCreateSqlUser({
          uid: req.user.uid,
          email: req.user.email,
          displayName: req.user.name,
        });
        sqlUserId = sqlUser.id;
        const owned = await getDeepResearchJobByInteractionId(sqlUser.id, interactionId);
        if (!owned) {
          return res.status(404).json({ error: 'Research job not found.' });
        }
      }

      const ai = getGeminiClient();
      const interaction = await (ai as any).interactions.get(interactionId);
      const parsed = parseDeepResearchInteraction(interaction);

      if (sqlUserId !== null) {
        await updateDeepResearchJob(sqlUserId, interactionId, {
          status: parsed.status,
          stepsJson: JSON.stringify(parsed.steps),
          reportMarkdown: parsed.reportMarkdown || null,
          citationsJson: JSON.stringify(parsed.citations),
          errorMessage: parsed.errorMessage,
        });
      }

      return res.json({
        interactionId,
        ...parsed,
      });
    } catch (err) {
      const { status, message } = formatGeminiError(err);
      return res.status(status).json({ error: message });
    }
  });

  // ==================== GITHUB OAUTH & REPO API ====================

  app.get('/api/github/status', (req: Request, res: Response) => {
    const configured = Boolean(process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CLIENT_SECRET);
    const connected = Boolean(req.cookies?.nexora_gh_token);
    const baseUrl = getAppBaseUrl(req);
    res.json({
      configured,
      connected,
      callbackUrl: `${baseUrl}/api/github/callback`,
    });
  });

  app.get('/api/github/auth-url', (req: Request, res: Response) => {
    const clientId = process.env.GITHUB_CLIENT_ID;
    const clientSecret = process.env.GITHUB_CLIENT_SECRET;
    if (!clientId || !clientSecret) {
      return res.status(400).json({
        error: 'GitHub OAuth is not configured yet. Add GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET in your deployment environment variables.',
      });
    }
    const state = crypto.randomBytes(16).toString('hex');
    setSecureCookie(res, 'nexora_gh_state', state, 10 * 60 * 1000);
    const redirectUri = `${getAppBaseUrl(req)}/api/github/callback`;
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
          redirect_uri: `${getAppBaseUrl(req)}/api/github/callback`,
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

  // ==================== VERIFIED WORLDWIDE HACKATHON DISCOVERY ====================

  interface LiveDiscoveryItem {
    externalId: string;
    name: string;
    category: string;
    organizer: string;
    description: string;
    website: string;
    registrationUrl: string;
    deadline: string;
    eventDates: string;
    location: string;
    country: string;
    state: string;
    city: string;
    latitude: number | null;
    longitude: number | null;
    mode: 'Online' | 'Offline' | 'Hybrid';
    eligibility: string;
    teamSize: string;
    prizeDetails: string;
    skills: string[];
    source: string;
    region?: string;
  }

  let discoveryCache: {
    expiresAt: number;
    payload: {
      liveSourceStatus: string;
      sources: Array<{ name: string; count: number; status: 'ok' | 'unavailable' }>;
      liveItems: LiveDiscoveryItem[];
      verifiedPortals: Array<{ name: string; category: string; url: string; description: string }>;
      fetchedAt: string;
    };
  } | null = null;

  const safeHttpUrl = (raw?: unknown): string => {
    if (typeof raw !== 'string') return '';
    const trimmed = raw.trim();
    if (!trimmed) return '';
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.toString();
      }
      return '';
    } catch {
      return '';
    }
  };

  const stripHtmlText = (raw?: unknown): string => {
    if (typeof raw !== 'string') return '';
    return raw.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
  };

  const formatIsoDateRange = (startsAt?: unknown, endsAt?: unknown): string => {
    const startStr = typeof startsAt === 'string' && startsAt ? startsAt.slice(0, 10) : '';
    const endStr = typeof endsAt === 'string' && endsAt ? endsAt.slice(0, 10) : '';
    if (startStr && endStr && startStr !== endStr) return `${startStr} to ${endStr}`;
    return startStr || endStr || '';
  };

  app.get('/api/opportunities/discover', async (req: Request, res: Response) => {
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    if (!forceRefresh && discoveryCache && Date.now() < discoveryCache.expiresAt) {
      res.json(discoveryCache.payload);
      return;
    }

    const fetchMlh = async (): Promise<LiveDiscoveryItem[]> => {
      const seasonYear = new Date().getUTCFullYear() + (new Date().getUTCMonth() >= 6 ? 1 : 0);
      const mlhUrl = `https://mlh.io/seasons/${seasonYear}/events`;
      const resp = await fetch(mlhUrl, {
        headers: { 'User-Agent': 'NEXORA-App/1.0', Accept: 'text/html' },
        signal: AbortSignal.timeout(6500),
      });
      if (!resp.ok) throw new Error(`MLH HTTP ${resp.status}`);
      const html = await resp.text();
      const match = html.match(/<script[^>]*data-page="app"[^>]*>([\s\S]*?)<\/script>/);
      if (!match) return [];
      const parsed = JSON.parse(match[1]) as {
        props?: { upcomingEvents?: Array<Record<string, any>> };
      };
      const upcoming = Array.isArray(parsed?.props?.upcomingEvents) ? parsed.props.upcomingEvents : [];
      const out: LiveDiscoveryItem[] = [];
      for (const ev of upcoming.slice(0, 40)) {
        const venue = (ev.venueAddress || {}) as { city?: string; state?: string; country?: string };
        const rawFormat = String(ev.formatType || ev.formatLabel || '').toLowerCase();
        const mode: 'Online' | 'Offline' | 'Hybrid' = rawFormat.includes('hybrid')
          ? 'Hybrid'
          : rawFormat.includes('digital') || rawFormat.includes('online') || rawFormat.includes('virtual')
            ? 'Online'
            : 'Offline';

        const geo = extractLocationParts({
          city: venue.city,
          state: venue.state,
          country: venue.country,
          location: typeof ev.location === 'string' ? ev.location : '',
        });
        const coords =
          mode === 'Online' && !geo.city && !geo.country
            ? null
            : resolveCoords({
                city: geo.city,
                state: geo.state,
                country: geo.country,
                location: typeof ev.location === 'string' ? ev.location : '',
              });

        const website =
          safeHttpUrl(ev.websiteUrl) ||
          (typeof ev.url === 'string' && ev.url.startsWith('/') ? `https://mlh.io${ev.url}` : 'https://mlh.io/seasons');
        const focusTags = Array.isArray(ev.customFields?.hackathon_focus)
          ? ev.customFields.hackathon_focus.map((x: unknown) => stripHtmlText(x)).filter(Boolean).slice(0, 5)
          : [];
        const startDate = typeof ev.startsAt === 'string' ? ev.startsAt.slice(0, 10) : '';
        const dateLabel = stripHtmlText(ev.dateRange) || formatIsoDateRange(ev.startsAt, ev.endsAt);

        out.push({
          externalId: `mlh-${String(ev.id || ev.slug || ev.name)}`,
          name: stripHtmlText(ev.name).slice(0, 160),
          category: 'Hackathon',
          organizer: stripHtmlText(ev.organizationName) || 'Major League Hacking (MLH)',
          description: `${ev.formatLabel ? `${stripHtmlText(ev.formatLabel)} ` : ''}MLH Official Season Hackathon${
            ev.region ? ` (${stripHtmlText(ev.region)} Region)` : ''
          }.`,
          website,
          registrationUrl: website,
          deadline: startDate,
          eventDates: dateLabel,
          location:
            mode === 'Online' && !geo.city
              ? 'Online (Global)'
              : composeLocationDisplay(geo.city, geo.state, geo.country, stripHtmlText(ev.location)),
          country: geo.country,
          state: geo.state,
          city: geo.city,
          latitude: coords ? coords.lat : null,
          longitude: coords ? coords.lng : null,
          mode,
          eligibility:
            Array.isArray(ev.customFields?.underserved_types) && ev.customFields.underserved_types.length > 0
              ? ev.customFields.underserved_types.map((x: unknown) => stripHtmlText(x)).join(', ')
              : 'Open to students & eligible builders',
          teamSize: '1-4 builders',
          prizeDetails: 'Official MLH Season Prizes & Tracks',
          skills: focusTags.length > 0 ? focusTags : ['Hackathon', 'Software'],
          source: 'MLH Official',
          region: stripHtmlText(ev.region) || undefined,
        });
      }
      return out;
    };

    const fetchDevfolio = async (): Promise<LiveDiscoveryItem[]> => {
      const queryTypes = ['application_open', 'upcoming'] as const;
      const responses = await Promise.allSettled(
        queryTypes.map(async (qType) => {
          const resp = await fetch('https://api.devfolio.co/api/search/hackathons', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'User-Agent': 'NEXORA-App/1.0' },
            body: JSON.stringify({ type: qType, from: 0, size: 25 }),
            signal: AbortSignal.timeout(6500),
          });
          if (!resp.ok) throw new Error(`Devfolio HTTP ${resp.status}`);
          return (await resp.json()) as { hits?: { hits?: Array<{ _source?: Record<string, any> }> } };
        })
      );

      const seenUuid = new Set<string>();
      const out: LiveDiscoveryItem[] = [];

      for (const settled of responses) {
        if (settled.status !== 'fulfilled') continue;
        const hits = Array.isArray(settled.value?.hits?.hits) ? settled.value.hits.hits : [];
        for (const hit of hits) {
          const s = hit?._source;
          if (!s || !s.name || s.private === true) continue;
          const uid = String(s.uuid || s.slug || s.name);
          if (seenUuid.has(uid)) continue;
          seenUuid.add(uid);

          const isOnline = Boolean(s.is_online);
          const geo = extractLocationParts({
            city: s.city,
            state: s.state,
            country: s.country,
            location: s.location,
          });
          const mode: 'Online' | 'Offline' | 'Hybrid' = isOnline
            ? geo.city || geo.country
              ? 'Hybrid'
              : 'Online'
            : 'Offline';
          const coords =
            mode === 'Online' && !geo.city && !geo.country
              ? null
              : resolveCoords({
                  city: geo.city,
                  state: geo.state,
                  country: geo.country,
                  location: s.location,
                });

          const slug = typeof s.slug === 'string' && /^[a-zA-Z0-9_-]+$/.test(s.slug) ? s.slug : '';
          const website = slug ? `https://${slug}.devfolio.co/` : 'https://devfolio.co/hackathons';
          const firstPrize =
            Array.isArray(s.prizes) && s.prizes.length > 0 && s.prizes[0]?.name
              ? stripHtmlText(s.prizes[0].name).slice(0, 120)
              : '';
          const themes = Array.isArray(s.themes)
            ? s.themes
                .map((t: any) => stripHtmlText(typeof t === 'string' ? t : t?.name))
                .filter(Boolean)
                .slice(0, 6)
            : [];
          const teamSizeStr =
            typeof s.team_min === 'number' && typeof s.team_size === 'number'
              ? `${s.team_min}-${s.team_size} builders`
              : typeof s.team_size === 'number'
                ? `Up to ${s.team_size} builders`
                : '1-4 builders';

          const displayPlace =
            mode === 'Online' && !geo.city && !geo.country
              ? 'Online (Global)'
              : composeLocationDisplay(geo.city, geo.state, geo.country, stripHtmlText(s.location));

          out.push({
            externalId: `devfolio-${uid}`,
            name: stripHtmlText(s.name).slice(0, 160),
            category: 'Hackathon',
            organizer: stripHtmlText(s.hosted_by) || 'Devfolio Community',
            description: stripHtmlText(s.tagline || s.desc || 'Verified live builder hackathon on Devfolio.').slice(0, 400),
            website,
            registrationUrl: website,
            deadline: typeof s.starts_at === 'string' ? s.starts_at.slice(0, 10) : '',
            eventDates: formatIsoDateRange(s.starts_at, s.ends_at),
            location: displayPlace.slice(0, 160),
            country: geo.country,
            state: geo.state,
            city: geo.city,
            latitude: coords ? coords.lat : null,
            longitude: coords ? coords.lng : null,
            mode,
            eligibility: 'Open to builders & students via Devfolio',
            teamSize: teamSizeStr,
            prizeDetails: firstPrize,
            skills: themes.length > 0 ? themes : ['Web3', 'AI', 'Full-Stack'],
            source: 'Devfolio Official',
          });
        }
      }
      return out;
    };

    const fetchDevpost = async (): Promise<LiveDiscoveryItem[]> => {
      const endpoints = [
        'https://devpost.com/api/hackathons?status[]=upcoming&status[]=open&challenge_type[]=in-person&page=1',
        'https://devpost.com/api/hackathons?status[]=upcoming&status[]=open&challenge_type[]=in-person&page=2',
        'https://devpost.com/api/hackathons?status[]=upcoming&status[]=open&page=1',
      ];
      const settledList = await Promise.allSettled(
        endpoints.map(async (url) => {
          const resp = await fetch(url, {
            headers: { 'User-Agent': 'NEXORA-App/1.0', Accept: 'application/json' },
            signal: AbortSignal.timeout(6500),
          });
          if (!resp.ok) throw new Error(`Devpost HTTP ${resp.status}`);
          return (await resp.json()) as { hackathons?: Array<Record<string, any>> };
        })
      );

      const seenId = new Set<string>();
      const out: LiveDiscoveryItem[] = [];
      for (const settled of settledList) {
        if (settled.status !== 'fulfilled') continue;
        const rows = Array.isArray(settled.value?.hackathons) ? settled.value.hackathons : [];
        for (const h of rows) {
          const idKey = String(h.id || h.title || '');
          if (!idKey || seenId.has(idKey)) continue;
          seenId.add(idKey);

          const rawLoc = stripHtmlText(h.displayed_location?.location || 'Online');
          const lowerLoc = rawLoc.toLowerCase();
          const isOnlineOnly = lowerLoc === 'online' || lowerLoc === 'virtual' || !rawLoc;
          const isHybrid = !isOnlineOnly && (lowerLoc.includes('+ online') || lowerLoc.includes('hybrid'));
          const mode: 'Online' | 'Offline' | 'Hybrid' = isOnlineOnly ? 'Online' : isHybrid ? 'Hybrid' : 'Offline';

          const geo = isOnlineOnly ? { country: '', state: '', city: '' } : extractLocationParts({ location: rawLoc });
          const coords = isOnlineOnly
            ? null
            : resolveCoords({
                city: geo.city,
                state: geo.state,
                country: geo.country,
                location: rawLoc,
              });

          const prizeClean = stripHtmlText(h.prize_amount);
          const prizeDisplay = prizeClean && prizeClean !== '$0' ? `${prizeClean} in prizes` : '';
          const themes = Array.isArray(h.themes)
            ? h.themes.map((t: any) => stripHtmlText(t?.name)).filter(Boolean).slice(0, 6)
            : [];
          const website = safeHttpUrl(h.url) || 'https://devpost.com/hackathons';

          out.push({
            externalId: `devpost-${idKey}`,
            name: stripHtmlText(h.title).slice(0, 160),
            category: 'Hackathon',
            organizer: stripHtmlText(h.organization_name) || 'Devpost Organizer',
            description: `${stripHtmlText(h.time_left_to_submission) ? `${stripHtmlText(h.time_left_to_submission)} · ` : ''}${
              typeof h.registrations_count === 'number' && h.registrations_count > 0
                ? `${h.registrations_count.toLocaleString()} participants registered`
                : 'Verified public hackathon on Devpost'
            }.`,
            website,
            registrationUrl: website,
            deadline: '',
            eventDates: stripHtmlText(h.submission_period_dates),
            location: isOnlineOnly
              ? 'Online (Global)'
              : composeLocationDisplay(geo.city, geo.state, geo.country, rawLoc).slice(0, 160),
            country: geo.country,
            state: geo.state,
            city: geo.city,
            latitude: coords ? coords.lat : null,
            longitude: coords ? coords.lng : null,
            mode,
            eligibility: stripHtmlText(h.eligibility_requirement_invite_only_description) || 'Open to public participants',
            teamSize: '1-4 builders',
            prizeDetails: prizeDisplay,
            skills: themes.length > 0 ? themes : ['Innovation', 'Software'],
            source: 'Devpost Official',
          });
        }
      }
      return out;
    };

    const fetchCodeforces = async (): Promise<LiveDiscoveryItem[]> => {
      const cfResp = await fetch('https://codeforces.com/api/contest.list?gym=false', {
        headers: { 'User-Agent': 'NEXORA-App/1.0' },
        signal: AbortSignal.timeout(6500),
      });
      if (!cfResp.ok) throw new Error(`Codeforces HTTP ${cfResp.status}`);
      const cfJson = (await cfResp.json()) as { status?: string; result?: Array<Record<string, any>> };
      if (cfJson.status !== 'OK' || !Array.isArray(cfJson.result)) return [];
      const upcoming = cfJson.result
        .filter((c) => c.phase === 'BEFORE' && typeof c.startTimeSeconds === 'number')
        .sort((a, b) => a.startTimeSeconds - b.startTimeSeconds)
        .slice(0, 6);

      return upcoming.map((c) => {
        const startDate = new Date(c.startTimeSeconds * 1000).toISOString().split('T')[0];
        return {
          externalId: `cf-${c.id}`,
          name: stripHtmlText(c.name).slice(0, 160),
          category: 'Coding Competition',
          organizer: 'Codeforces',
          description: `Verified upcoming competitive programming round (${Math.round((c.durationSeconds || 7200) / 60)} min duration).`,
          website: `https://codeforces.com/contests/${c.id}`,
          registrationUrl: `https://codeforces.com/contestRegistration/${c.id}`,
          deadline: startDate,
          eventDates: startDate,
          location: 'Online (Global)',
          country: '',
          state: '',
          city: '',
          latitude: null,
          longitude: null,
          mode: 'Online',
          eligibility: 'Open to registered Codeforces participants',
          teamSize: 'Individual',
          prizeDetails: 'Rated Global Leaderboard',
          skills: ['Algorithms', 'Data Structures', 'Competitive Programming'],
          source: 'Codeforces Official',
        };
      });
    };

    const [mlhRes, devfolioRes, devpostRes, cfRes] = await Promise.allSettled([
      fetchMlh(),
      fetchDevfolio(),
      fetchDevpost(),
      fetchCodeforces(),
    ]);

    const sourceBuckets: Array<{ name: string; res: PromiseSettledResult<LiveDiscoveryItem[]> }> = [
      { name: 'MLH Official', res: mlhRes },
      { name: 'Devfolio Official', res: devfolioRes },
      { name: 'Devpost Official', res: devpostRes },
      { name: 'Codeforces Official', res: cfRes },
    ];

    const sources: Array<{ name: string; count: number; status: 'ok' | 'unavailable' }> = [];
    const merged: LiveDiscoveryItem[] = [];
    const seenNormalizedNames = new Map<string, number>();

    for (const bucket of sourceBuckets) {
      if (bucket.res.status === 'fulfilled') {
        sources.push({ name: bucket.name, count: bucket.res.value.length, status: 'ok' });
        for (const item of bucket.res.value) {
          if (!item.name) continue;
          const normKey = item.name.toLowerCase().replace(/[^a-z0-9]+/g, '');
          const existingIdx = seenNormalizedNames.get(normKey);
          if (existingIdx !== undefined) {
            // Merge missing geo/prize data into existing record if newer item has richer location
            const prev = merged[existingIdx];
            if (!prev.city && item.city) prev.city = item.city;
            if (!prev.state && item.state) prev.state = item.state;
            if (!prev.country && item.country) prev.country = item.country;
            if (prev.latitude === null && item.latitude !== null) {
              prev.latitude = item.latitude;
              prev.longitude = item.longitude;
            }
            if (!prev.prizeDetails && item.prizeDetails) prev.prizeDetails = item.prizeDetails;
            continue;
          }
          seenNormalizedNames.set(normKey, merged.length);
          merged.push(item);
        }
      } else {
        sources.push({ name: bucket.name, count: 0, status: 'unavailable' });
      }
    }

    const okSources = sources.filter((s) => s.status === 'ok').length;
    const liveSourceStatus =
      okSources === sources.length ? 'connected' : okSources > 0 ? 'partial' : 'unavailable';

    const verifiedPortals = [
      { name: 'Devpost Hackathons', category: 'Worldwide Hackathons', url: 'https://devpost.com/hackathons', description: 'Global online & in-person hackathons directory across 100+ countries.' },
      { name: 'Major League Hacking (MLH)', category: 'Student Hackathons', url: 'https://mlh.io/seasons', description: 'Official student hackathon league across North America, Europe, and APAC.' },
      { name: 'Devfolio', category: 'Builder Hackathons', url: 'https://devfolio.co/hackathons', description: 'Leading India & global university and developer builder hackathons.' },
      { name: 'Unstop Hackathons', category: 'India & APAC Hackathons', url: 'https://unstop.com/hackathons', description: 'National and corporate innovation challenges, coding contests, and hackathons.' },
      { name: 'Kaggle Competitions', category: 'AI & Data Science', url: 'https://www.kaggle.com/competitions', description: 'Verified machine learning & data science challenges worldwide.' },
      { name: 'Google Summer of Code', category: 'Developer Programs', url: 'https://summerofcode.withgoogle.com/', description: 'Global open-source mentorship program.' },
    ];

    const payload = {
      liveSourceStatus,
      sources,
      liveItems: merged,
      verifiedPortals,
      fetchedAt: new Date().toISOString(),
    };

    if (merged.length > 0) {
      discoveryCache = {
        expiresAt: Date.now() + 10 * 60 * 1000,
        payload,
      };
    }

    res.json(payload);
  });

  app.all('/api/*', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  return app;
}
