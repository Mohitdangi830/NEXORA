import React, { useEffect, useMemo, useRef, useState } from 'react';
import { doc, setDoc, updateDoc, deleteDoc, serverTimestamp } from 'firebase/firestore';
import { put as putClientBlob } from '@vercel/blob/client';
import {
  FolderPlus,
  Upload,
  Folder,
  FileText,
  FileCode2,
  Image as ImageIcon,
  FileArchive,
  Star,
  Download,
  Trash2,
  Eye,
  Link as LinkIcon,
  Cloud,
  ChevronRight,
  Edit2,
  X,
  ExternalLink,
  AlertTriangle,
} from 'lucide-react';
import { db, connectGoogleWorkspace, handleFirestoreError, OperationType } from '../lib/firebase';
import { clampStr, logActivity, makeId, safeFileHref, sanitizeUrl } from '../lib/workspaceService';
import { useNexora } from '../context/NexoraContext';
import type { ProjectFile } from '../types/nexora';

const MAX_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MB limit
const ALLOWED_VAULT_EXTENSIONS = new Set([
  '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.odt', '.ods', '.odp', '.rtf',
  '.txt', '.md', '.csv', '.tsv', '.json', '.yaml', '.yml', '.xml', '.toml', '.ini', '.log',
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.avif', '.bmp', '.ico',
  '.mp4', '.webm', '.mov', '.mp3', '.wav', '.ogg',
  '.zip', '.tar', '.gz', '.tgz', '.7z', '.rar', '.fig', '.sketch', '.psd', '.ai', '.xd',
  '.ts', '.tsx', '.js', '.jsx', '.py', '.go', '.rs', '.java', '.kt', '.swift',
  '.c', '.cpp', '.h', '.hpp', '.cs', '.rb', '.sql', '.css', '.scss', '.less', '.graphql',
]);

function isAllowedVaultFile(filename: string): boolean {
  const dot = filename.lastIndexOf('.');
  if (dot <= 0) return false;
  return ALLOWED_VAULT_EXTENSIONS.has(filename.slice(dot).toLowerCase());
}

interface DriveFileRow {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  webViewLink?: string;
  modifiedTime?: string;
}

export const FileVault: React.FC = () => {
  const {
    activeWorkspaceId,
    user,
    canEdit,
    canManage,
    files,
    folders,
    projects,
    googleAccessToken,
    pushToast,
    requestConfirm,
  } = useNexora();

  const [currentFolderId, setCurrentFolderId] = useState<string>('');
  const [filterScope, setFilterScope] = useState<'all' | 'recent' | 'starred' | 'shared' | 'drive'>('all');
  const [projectFilter, setProjectFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [dragActive, setDragActive] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [uploadingName, setUploadingName] = useState<string | null>(null);

  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [attachLinkOpen, setAttachLinkOpen] = useState(false);
  const [linkName, setLinkName] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const [linkProjectId, setLinkProjectId] = useState('');
  const [previewFile, setPreviewFile] = useState<ProjectFile | null>(null);
  const [previewBlobUrl, setPreviewBlobUrl] = useState<string | null>(null);
  const [previewText, setPreviewText] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [renameTarget, setRenameTarget] = useState<ProjectFile | null>(null);
  const [renameValue, setRenameValue] = useState('');

  // Google Drive Browser modal
  const [driveOpen, setDriveOpen] = useState(false);
  const [driveFiles, setDriveFiles] = useState<DriveFileRow[]>([]);
  const [driveLoading, setDriveLoading] = useState(false);
  const [driveError, setDriveError] = useState<string | null>(null);

  // Cloud Storage bucket readiness notice (shown only when unprovisioned/unavailable)
  const [storageWarning, setStorageWarning] = useState<{ bucket: string; message: string } | null>(null);
  const [directBlobUpload, setDirectBlobUpload] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let active = true;
    if (!user) return;
    const checkCloudStorage = async () => {
      try {
        const idToken = await user.getIdToken();
        const res = await fetch('/api/vault/status', {
          headers: { Authorization: `Bearer ${idToken}` },
        });
        if (!res.ok || !active) return;
        const data = (await res.json()) as {
          ready?: boolean;
          directUpload?: boolean;
          bucket?: string;
          message?: string;
        };
        if (!active) return;
        setDirectBlobUpload(Boolean(data.directUpload));
        if (data.ready === false) {
          setStorageWarning({
            bucket: data.bucket || 'Cloud Storage',
            message: data.message || 'Cloud storage is not configured yet.',
          });
        } else {
          setStorageWarning(null);
        }
      } catch {
        // Non-blocking check
      }
    };
    checkCloudStorage();
    return () => {
      active = false;
    };
  }, [user]);

  const totalBytes = useMemo(
    () => files.filter((f) => f.source === 'firebase').reduce((acc, f) => acc + (f.size || 0), 0),
    [files]
  );

  const breadcrumbs = useMemo(() => {
    const chain: Array<{ id: string; name: string }> = [{ id: '', name: 'Vault Root' }];
    let cur = currentFolderId;
    const guard = new Set<string>();
    while (cur && !guard.has(cur)) {
      guard.add(cur);
      const found = folders.find((f) => f.id === cur);
      if (!found) break;
      chain.splice(1, 0, { id: found.id, name: found.name });
      cur = found.parentId || '';
    }
    return chain;
  }, [currentFolderId, folders]);

  const childFolders = useMemo(
    () => folders.filter((f) => (f.parentId || '') === currentFolderId),
    [folders, currentFolderId]
  );

  const visibleFiles = useMemo(() => {
    return files.filter((f) => {
      if (filterScope === 'all' && !searchQuery.trim() && (f.folderId || '') !== currentFolderId) return false;
      if (filterScope === 'starred' && !f.starred) return false;
      if (filterScope === 'shared' && !f.shared) return false;
      if (filterScope === 'drive' && f.source !== 'google_drive') return false;
      if (projectFilter !== 'all' && f.projectId !== projectFilter) return false;
      if (searchQuery.trim() && !f.name.toLowerCase().includes(searchQuery.toLowerCase())) return false;
      return true;
    });
  }, [files, filterScope, currentFolderId, projectFilter, searchQuery]);

  const handleFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0 || !activeWorkspaceId || !user || !canEdit) return;
    const file = fileList[0];
    if (file.size === 0) {
      pushToast('Cannot upload an empty file.', 'error');
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      pushToast('File exceeds the 25 MB safety limit.', 'error');
      return;
    }
    if (!isAllowedVaultFile(file.name)) {
      pushToast('Unsupported or restricted file type. Upload documents, images, archives, or source files.', 'error');
      return;
    }

    const existingSameName = files.find(
      (f) => f.name === file.name && (f.folderId || '') === currentFolderId
    );
    const nextVersion = existingSameName ? (existingSameName.version || 1) + 1 : 1;
    const fileId = makeId('fil');

    setUploadingName(file.name);
    setUploadProgress(5);

    try {
      const idToken = await user.getIdToken();
      let uploadResult: { storagePath: string; downloadUrl: string; size: number };

      if (directBlobUpload) {
        const tokenRes = await fetch('/api/vault/upload-token', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            workspaceId: activeWorkspaceId,
            fileId,
            fileName: file.name,
            fileSize: file.size,
          }),
        });
        const tokenPayload = (await tokenRes.json().catch(() => ({}))) as {
          clientToken?: string;
          storagePath?: string;
          downloadUrl?: string;
          contentType?: string;
          error?: string;
        };
        if (!tokenRes.ok || !tokenPayload.clientToken || !tokenPayload.storagePath || !tokenPayload.downloadUrl) {
          throw new Error(tokenPayload.error || `Upload authorization failed (${tokenRes.status}).`);
        }

        await putClientBlob(tokenPayload.storagePath, file, {
          access: 'private',
          token: tokenPayload.clientToken,
          contentType: tokenPayload.contentType || 'application/octet-stream',
          multipart: file.size > 4 * 1024 * 1024,
          onUploadProgress: (ev) => {
            if (ev.total > 0) {
              setUploadProgress(Math.max(5, Math.min(95, Math.round((ev.loaded / ev.total) * 100))));
            }
          },
        });

        uploadResult = {
          storagePath: tokenPayload.storagePath,
          downloadUrl: tokenPayload.downloadUrl,
          size: file.size,
        };
      } else {
        uploadResult = await new Promise<{ storagePath: string; downloadUrl: string; size: number }>(
          (resolve, reject) => {
            const xhr = new XMLHttpRequest();
            xhr.open('POST', '/api/vault/upload');
            xhr.setRequestHeader('Authorization', `Bearer ${idToken}`);
            xhr.setRequestHeader('Content-Type', 'application/octet-stream');
            xhr.setRequestHeader('X-Workspace-Id', activeWorkspaceId);
            xhr.setRequestHeader('X-File-Id', fileId);
            xhr.setRequestHeader('X-File-Name', encodeURIComponent(file.name));

            xhr.upload.onprogress = (ev) => {
              if (ev.lengthComputable && ev.total > 0) {
                setUploadProgress(Math.max(5, Math.min(95, Math.round((ev.loaded / ev.total) * 100))));
              }
            };

            xhr.onload = () => {
              try {
                const payload = JSON.parse(xhr.responseText || '{}');
                if (xhr.status >= 200 && xhr.status < 300 && payload.downloadUrl) {
                  resolve(payload);
                } else {
                  reject(new Error(payload.error || `Upload failed (${xhr.status}).`));
                }
              } catch {
                reject(new Error(`Upload failed (${xhr.status}).`));
              }
            };

            xhr.onerror = () => reject(new Error('Network error during file upload.'));
            xhr.send(file);
          }
        );
      }

      setUploadProgress(100);
      await setDoc(doc(db, 'workspaces', activeWorkspaceId, 'projectFiles', fileId), {
        workspaceId: activeWorkspaceId,
        name: clampStr(file.name, 200),
        folderId: currentFolderId,
        projectId: projectFilter !== 'all' ? projectFilter : '',
        mimeType: clampStr(file.type || 'application/octet-stream', 120),
        size: uploadResult.size || file.size,
        storagePath: uploadResult.storagePath,
        downloadUrl: uploadResult.downloadUrl,
        source: 'firebase',
        version: nextVersion,
        starred: false,
        shared: true,
        ownerId: user.uid,
        ownerName: clampStr(user.displayName || user.email?.split('@')[0] || 'Member', 120),
        createdBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await logActivity(activeWorkspaceId, user, `uploaded file (v${nextVersion})`, 'file', file.name);
      pushToast(`Uploaded "${file.name}" (v${nextVersion}).`, 'success');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'File upload failed.';
      console.error('Vault upload error:', err);
      pushToast(message, 'error');
    } finally {
      setUploadProgress(null);
      setUploadingName(null);
    }
  };

  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspaceId || !user || !canEdit || !newFolderName.trim()) return;
    const folderId = makeId('fld');
    try {
      await setDoc(doc(db, 'workspaces', activeWorkspaceId, 'folders', folderId), {
        workspaceId: activeWorkspaceId,
        name: clampStr(newFolderName, 120),
        parentId: currentFolderId,
        projectId: projectFilter !== 'all' ? projectFilter : '',
        createdBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await logActivity(activeWorkspaceId, user, 'created folder', 'folder', newFolderName.trim());
      setNewFolderName('');
      setNewFolderOpen(false);
      pushToast('Folder created.', 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `workspaces/${activeWorkspaceId}/folders/${folderId}`);
    }
  };

  const handleAttachExternalLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspaceId || !user || !canEdit) return;
    const cleanUrl = sanitizeUrl(linkUrl);
    if (!cleanUrl || !linkName.trim()) {
      pushToast('Enter a valid name and https:// URL.', 'error');
      return;
    }
    const fileId = makeId('fil');
    try {
      await setDoc(doc(db, 'workspaces', activeWorkspaceId, 'projectFiles', fileId), {
        workspaceId: activeWorkspaceId,
        name: clampStr(linkName, 200),
        folderId: currentFolderId,
        projectId: linkProjectId,
        mimeType: 'text/uri-list',
        size: 0,
        storagePath: '',
        downloadUrl: cleanUrl,
        source: 'external',
        version: 1,
        starred: false,
        shared: true,
        ownerId: user.uid,
        ownerName: clampStr(user.displayName || user.email?.split('@')[0] || 'Member', 120),
        createdBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await logActivity(activeWorkspaceId, user, 'linked resource', 'file', linkName.trim());
      setLinkName('');
      setLinkUrl('');
      setAttachLinkOpen(false);
      pushToast('External resource linked to Vault.', 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `workspaces/${activeWorkspaceId}/projectFiles/${fileId}`);
    }
  };

  const handleOpenDriveBrowser = async () => {
    setDriveOpen(true);
    setDriveError(null);
    let token = googleAccessToken;
    if (!token) {
      try {
        const res = await connectGoogleWorkspace();
        token = res.accessToken;
      } catch (err: any) {
        setDriveError(err?.message || 'Google Drive permission is required to browse your files.');
        return;
      }
    }
    setDriveLoading(true);
    try {
      const resp = await fetch(
        'https://www.googleapis.com/drive/v3/files?pageSize=25&fields=files(id,name,mimeType,size,webViewLink,modifiedTime)&orderBy=modifiedTime%20desc',
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (!resp.ok) {
        throw new Error('Could not list Google Drive files. Try reconnecting Google Workspace.');
      }
      const data = await resp.json();
      setDriveFiles(data.files || []);
    } catch (err: any) {
      setDriveError(err?.message || 'Failed to browse Google Drive.');
    } finally {
      setDriveLoading(false);
    }
  };

  const handleLinkDriveFile = async (df: DriveFileRow) => {
    if (!activeWorkspaceId || !user || !canEdit) return;
    const fileId = makeId('drv');
    try {
      await setDoc(doc(db, 'workspaces', activeWorkspaceId, 'projectFiles', fileId), {
        workspaceId: activeWorkspaceId,
        name: clampStr(df.name, 200),
        folderId: currentFolderId,
        projectId: projectFilter !== 'all' ? projectFilter : '',
        mimeType: clampStr(df.mimeType || 'application/vnd.google-apps.file', 120),
        size: Math.min(52428800, Math.max(0, Number(df.size || 0))),
        storagePath: '',
        downloadUrl: sanitizeUrl(df.webViewLink || `https://drive.google.com/file/d/${df.id}/view`),
        source: 'google_drive',
        version: 1,
        starred: false,
        shared: true,
        ownerId: user.uid,
        ownerName: clampStr(user.displayName || user.email?.split('@')[0] || 'Member', 120),
        createdBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await logActivity(activeWorkspaceId, user, 'linked Google Drive file', 'file', df.name);
      pushToast(`Linked "${df.name}" from Google Drive (original untouched).`, 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `workspaces/${activeWorkspaceId}/projectFiles/${fileId}`);
    }
  };

  // Load authenticated Blob/text preview for protected NEXORA Vault files
  useEffect(() => {
    let revoked = false;
    let createdUrl: string | null = null;
    setPreviewBlobUrl(null);
    setPreviewText(null);
    setPreviewError(null);

    if (!previewFile || !user) return;
    const href = safeFileHref(previewFile.downloadUrl);
    if (!href || !href.startsWith('/api/vault/files/')) return;

    const loadPreview = async () => {
      setPreviewLoading(true);
      try {
        const idToken = await user.getIdToken();
        const res = await fetch(href, {
          headers: { Authorization: `Bearer ${idToken}` },
        });
        if (!res.ok) {
          throw new Error('Could not load file preview (check workspace membership).');
        }
        const blob = await res.blob();
        if (revoked) return;
        const isText =
          previewFile.mimeType.startsWith('text/') ||
          previewFile.mimeType.includes('json') ||
          /\.(md|txt|json|csv|ts|tsx|js|py|css|html|yml|yaml)$/i.test(previewFile.name);
        if (isText && blob.size <= 250_000) {
          const txt = await blob.text();
          if (!revoked) setPreviewText(txt);
        }
        createdUrl = URL.createObjectURL(blob);
        setPreviewBlobUrl(createdUrl);
      } catch (err) {
        if (!revoked) {
          setPreviewError(err instanceof Error ? err.message : 'Unable to load preview.');
        }
      } finally {
        if (!revoked) setPreviewLoading(false);
      }
    };

    loadPreview();
    return () => {
      revoked = true;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [previewFile, user]);

  const handleDownloadVaultFile = async (f: ProjectFile) => {
    const href = safeFileHref(f.downloadUrl);
    if (!href || !user) return;
    if (!href.startsWith('/api/vault/files/')) {
      const a = document.createElement('a');
      a.href = href;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.click();
      return;
    }

    setDownloadingId(f.id);
    try {
      const idToken = await user.getIdToken();
      const res = await fetch(href, {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      if (!res.ok) {
        pushToast('Download failed. Check workspace access.', 'error');
        return;
      }
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = f.name;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);
    } catch {
      pushToast('Network error downloading file.', 'error');
    } finally {
      setDownloadingId(null);
    }
  };

  const toggleStar = async (f: ProjectFile) => {
    if (!activeWorkspaceId || !canEdit) return;
    try {
      await updateDoc(doc(db, 'workspaces', activeWorkspaceId, 'projectFiles', f.id), {
        starred: !f.starred,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `workspaces/${activeWorkspaceId}/projectFiles/${f.id}`);
    }
  };

  const handleRenameSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspaceId || !canEdit || !renameTarget || !renameValue.trim()) return;
    try {
      await updateDoc(doc(db, 'workspaces', activeWorkspaceId, 'projectFiles', renameTarget.id), {
        name: clampStr(renameValue, 200),
        updatedAt: serverTimestamp(),
      });
      setRenameTarget(null);
      pushToast('File renamed.', 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `workspaces/${activeWorkspaceId}/projectFiles/${renameTarget.id}`);
    }
  };

  const handleDeleteFile = (f: ProjectFile) => {
    requestConfirm({
      title: `Remove "${f.name}"?`,
      description:
        f.source === 'firebase'
          ? 'This deletes the uploaded file from NEXORA Vault storage and removes its entry.'
          : 'This removes the link from NEXORA Vault. Original Google Drive or external files will not be deleted.',
      confirmLabel: 'Remove File',
      destructive: true,
      onConfirm: async () => {
        if (!activeWorkspaceId || !user) return;
        if (f.source === 'firebase' && f.downloadUrl?.startsWith('/api/vault/files/')) {
          const idToken = await user.getIdToken();
          const delRes = await fetch(f.downloadUrl, {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${idToken}` },
          });
          if (!delRes.ok && delRes.status !== 404) {
            const payload = await delRes.json().catch(() => ({}));
            pushToast(payload.error || 'Could not delete file from cloud storage.', 'error');
            return;
          }
        }
        await deleteDoc(doc(db, 'workspaces', activeWorkspaceId, 'projectFiles', f.id));
        await logActivity(activeWorkspaceId, user, 'removed file', 'file', f.name);
        pushToast('File removed from Vault.', 'info');
      },
    });
  };

  const iconForMime = (mime: string) => {
    if (mime.startsWith('image/')) return <ImageIcon className="w-4 h-4 text-[#22D3EE]" />;
    if (mime.includes('zip') || mime.includes('archive')) return <FileArchive className="w-4 h-4 text-amber-400" />;
    if (mime.includes('json') || mime.includes('javascript') || mime.includes('typescript') || mime.includes('text/')) {
      return <FileCode2 className="w-4 h-4 text-[#A3E635]" />;
    }
    return <FileText className="w-4 h-4 text-[var(--accent)]" />;
  };

  const formatBytes = (b: number) => {
    if (!b) return 'Link';
    if (b < 1024) return `${b} B`;
    if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
    return `${(b / (1024 * 1024)).toFixed(2)} MB`;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold text-neutral-900 dark:text-white">
            Cloud File &amp; Resource Vault
          </h1>
          <p className="text-sm text-neutral-500 mt-1">
            Centralized source archives, PDFs, designs, backups, and read-only Google Drive links.
          </p>
        </div>

        {canEdit && (
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              className="hidden"
              onChange={(e) => {
                handleFilesSelected(e.target.files);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white cursor-pointer whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              Upload File
            </button>
            <button
              type="button"
              onClick={handleOpenDriveBrowser}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-neutral-300 dark:border-[#262C3C] bg-white dark:bg-[#12151C] text-neutral-800 dark:text-neutral-200 hover:border-[var(--accent)] cursor-pointer whitespace-nowrap"
            >
              <Cloud className="w-3.5 h-3.5 text-[#22D3EE]" />
              Browse Google Drive
            </button>
            <button
              type="button"
              onClick={() => setAttachLinkOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-neutral-300 dark:border-[#262C3C] bg-white dark:bg-[#12151C] text-neutral-800 dark:text-neutral-200 hover:border-[var(--accent)] cursor-pointer whitespace-nowrap"
            >
              <LinkIcon className="w-3.5 h-3.5" />
              Attach URL
            </button>
            <button
              type="button"
              onClick={() => setNewFolderOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-neutral-300 dark:border-[#262C3C] bg-white dark:bg-[#12151C] text-neutral-800 dark:text-neutral-200 hover:border-[var(--accent)] cursor-pointer whitespace-nowrap"
            >
              <FolderPlus className="w-3.5 h-3.5" />
              New Folder
            </button>
          </div>
        )}
      </div>

      {storageWarning && (
        <div className="p-4 rounded-lg border border-amber-500/40 bg-amber-500/10 flex items-start gap-3 text-xs text-amber-800 dark:text-amber-200">
          <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold">Cloud Storage Setup Required ({storageWarning.bucket})</p>
            <p className="opacity-90">{storageWarning.message}</p>
          </div>
        </div>
      )}

      {/* Drag & Drop Zone + Storage Usage */}
      {canEdit && (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragActive(false);
            handleFilesSelected(e.dataTransfer.files);
          }}
          className={`p-5 rounded-lg border border-dashed transition-colors flex flex-col sm:flex-row items-center justify-between gap-4 ${
            dragActive
              ? 'border-[var(--accent)] bg-[var(--accent-muted)]'
              : 'border-neutral-300 dark:border-[#262C3C] bg-white/60 dark:bg-[#12151C]/60'
          }`}
        >
          <div className="text-xs text-neutral-600 dark:text-neutral-400">
            <span className="font-medium text-neutral-900 dark:text-white">Drag &amp; drop files here</span> to upload to NEXORA Vault (up to 25 MB per file · automatic version increments on duplicate filenames).
          </div>
          <div className="font-mono text-xs text-neutral-500 shrink-0">
            Storage used: {formatBytes(totalBytes)} · {files.length} items
          </div>
        </div>
      )}

      {uploadProgress !== null && (
        <div className="p-3 rounded-md border border-neutral-200 dark:border-[#262C3C] bg-white dark:bg-[#12151C]">
          <div className="flex justify-between text-xs mb-1.5">
            <span className="truncate">Uploading {uploadingName}...</span>
            <span className="font-mono">{uploadProgress}%</span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-neutral-200 dark:bg-[#1E222E] overflow-hidden">
            <div className="h-full bg-[var(--accent)] transition-all" style={{ width: `${uploadProgress}%` }} />
          </div>
        </div>
      )}

      {/* Filters & Breadcrumbs */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-neutral-200 dark:border-[#222633]">
        <div className="flex items-center gap-1 p-1 rounded-md bg-neutral-200/70 dark:bg-[#12151C] border border-neutral-200 dark:border-[#222633]">
          {(
            [
              { id: 'all', label: 'All Files' },
              { id: 'recent', label: 'Recent' },
              { id: 'starred', label: 'Starred' },
              { id: 'shared', label: 'Shared' },
              { id: 'drive', label: 'Google Drive' },
            ] as const
          ).map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setFilterScope(s.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded cursor-pointer whitespace-nowrap ${
                filterScope === s.id
                  ? 'bg-white dark:bg-[#1E2332] text-neutral-900 dark:text-white'
                  : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search files..."
            className="px-3 py-1.5 text-xs rounded-md bg-white dark:bg-[#12151C] border border-neutral-300 dark:border-[#262C3C] text-neutral-900 dark:text-white"
          />
          <select
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            className="px-3 py-1.5 text-xs rounded-md bg-white dark:bg-[#12151C] border border-neutral-300 dark:border-[#262C3C] text-neutral-900 dark:text-white"
          >
            <option value="all">All projects</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
      </div>

      {/* Folder Breadcrumbs */}
      {filterScope === 'all' && (
        <div className="flex items-center gap-1.5 text-xs text-neutral-500 flex-wrap">
          {breadcrumbs.map((b, i) => (
            <React.Fragment key={b.id || 'root'}>
              {i > 0 && <ChevronRight className="w-3.5 h-3.5 text-neutral-400" />}
              <button
                type="button"
                onClick={() => setCurrentFolderId(b.id)}
                className={`hover:text-neutral-900 dark:hover:text-white cursor-pointer ${
                  i === breadcrumbs.length - 1 ? 'font-semibold text-neutral-900 dark:text-white' : ''
                }`}
              >
                {b.name}
              </button>
            </React.Fragment>
          ))}
        </div>
      )}

      {/* Nested Folders Grid */}
      {filterScope === 'all' && !searchQuery.trim() && childFolders.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-3">
          {childFolders.map((folder) => (
            <div
              key={folder.id}
              className="group flex items-center justify-between gap-2 p-3 rounded-md border border-neutral-200 dark:border-[#222633] bg-white dark:bg-[#12151C] hover:border-[var(--accent)] transition-colors"
            >
              <button
                type="button"
                onClick={() => setCurrentFolderId(folder.id)}
                className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
              >
                <Folder className="w-4 h-4 text-[var(--accent)] shrink-0" />
                <span className="text-xs font-medium text-neutral-900 dark:text-white truncate">
                  {folder.name}
                </span>
              </button>
              {(canManage || folder.createdBy === user?.uid) && (
                <button
                  type="button"
                  onClick={() =>
                    requestConfirm({
                      title: `Delete folder "${folder.name}"?`,
                      description: 'The folder record will be removed. Files inside remain accessible under Recent.',
                      confirmLabel: 'Delete Folder',
                      destructive: true,
                      onConfirm: async () => {
                        if (!activeWorkspaceId) return;
                        await deleteDoc(doc(db, 'workspaces', activeWorkspaceId, 'folders', folder.id));
                        pushToast('Folder deleted.', 'info');
                      },
                    })
                  }
                  className="opacity-0 group-hover:opacity-100 p-1 text-neutral-400 hover:text-red-500 cursor-pointer"
                  aria-label="Delete folder"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Files Table */}
      {visibleFiles.length === 0 ? (
        <div className="py-14 text-center border border-dashed border-neutral-300 dark:border-[#262C3C] rounded-lg">
          <p className="text-sm font-medium text-neutral-900 dark:text-white">No files in this view.</p>
          <p className="mt-1 text-xs text-neutral-500">
            Upload a file, link a Google Drive document, or attach a URL resource.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto border border-neutral-200 dark:border-[#222633] rounded-lg bg-white dark:bg-[#12151C]">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-neutral-200 dark:border-[#222633] text-xs text-neutral-500">
                <th className="py-3 px-4 font-medium">Name</th>
                <th className="py-3 px-4 font-medium">Project</th>
                <th className="py-3 px-4 font-medium">Owner</th>
                <th className="py-3 px-4 font-medium">Source · Version</th>
                <th className="py-3 px-4 font-medium text-right">Size</th>
                <th className="py-3 px-4 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-200 dark:divide-[#1D212E] text-xs">
              {visibleFiles.map((f) => {
                const proj = projects.find((p) => p.id === f.projectId);
                const href = safeFileHref(f.downloadUrl);
                return (
                  <tr key={f.id} className="hover:bg-neutral-50 dark:hover:bg-[#171B26]">
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-2.5">
                        {iconForMime(f.mimeType)}
                        <span className="font-medium text-neutral-900 dark:text-white truncate max-w-[260px]">
                          {f.name}
                        </span>
                      </div>
                    </td>
                    <td className="py-3 px-4 text-neutral-500">{proj?.name || '—'}</td>
                    <td className="py-3 px-4 text-neutral-500">{f.ownerName}</td>
                    <td className="py-3 px-4 font-mono text-neutral-500">
                      {f.source === 'google_drive' ? 'Drive' : f.source === 'external' ? 'URL' : 'Vault'} · v{f.version}
                    </td>
                    <td className="py-3 px-4 font-mono text-right text-neutral-500">{formatBytes(f.size)}</td>
                    <td className="py-3 px-4">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          disabled={!canEdit}
                          onClick={() => toggleStar(f)}
                          className={`p-1.5 rounded hover:bg-neutral-200/70 dark:hover:bg-[#222736] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                            f.starred ? 'text-amber-400' : 'text-neutral-400'
                          }`}
                          title={canEdit ? 'Star file' : 'View only'}
                        >
                          <Star className="w-3.5 h-3.5" fill={f.starred ? 'currentColor' : 'none'} />
                        </button>
                        {href && (
                          <button
                            type="button"
                            onClick={() => setPreviewFile(f)}
                            className="p-1.5 rounded text-neutral-400 hover:text-neutral-900 dark:hover:text-white hover:bg-neutral-200/70 dark:hover:bg-[#222736] cursor-pointer"
                            title="Preview"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {href && (
                          href.startsWith('/api/vault/files/') ? (
                            <button
                              type="button"
                              disabled={downloadingId === f.id}
                              onClick={() => handleDownloadVaultFile(f)}
                              className="p-1.5 rounded text-neutral-400 hover:text-neutral-900 dark:hover:text-white hover:bg-neutral-200/70 dark:hover:bg-[#222736] cursor-pointer disabled:opacity-40"
                              title="Download file"
                            >
                              <Download className="w-3.5 h-3.5" />
                            </button>
                          ) : (
                            <a
                              href={href}
                              target="_blank"
                              rel="noreferrer"
                              className="p-1.5 rounded text-neutral-400 hover:text-neutral-900 dark:hover:text-white hover:bg-neutral-200/70 dark:hover:bg-[#222736]"
                              title="Open resource"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                          )
                        )}
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => {
                              setRenameTarget(f);
                              setRenameValue(f.name);
                            }}
                            className="p-1.5 rounded text-neutral-400 hover:text-neutral-900 dark:hover:text-white hover:bg-neutral-200/70 dark:hover:bg-[#222736] cursor-pointer"
                            title="Rename"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {(canManage || f.ownerId === user?.uid) && (
                          <button
                            type="button"
                            onClick={() => handleDeleteFile(f)}
                            className="p-1.5 rounded text-neutral-400 hover:text-red-500 hover:bg-neutral-200/70 dark:hover:bg-[#222736] cursor-pointer"
                            title="Delete"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* New Folder Modal */}
      {newFolderOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4">
          <form
            onSubmit={handleCreateFolder}
            className="w-full max-w-sm rounded-lg border border-neutral-200 dark:border-[#262C3C] bg-white dark:bg-[#12151C] p-5 space-y-4"
          >
            <h3 className="font-display text-base font-semibold text-neutral-900 dark:text-white">New Folder</h3>
            <input
              type="text"
              autoFocus
              required
              maxLength={120}
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              placeholder="e.g. Architecture Specs"
              className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C] text-neutral-900 dark:text-white"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setNewFolderOpen(false)} className="px-3.5 py-1.5 text-xs rounded border border-neutral-300 dark:border-[#2B3140] cursor-pointer">
                Cancel
              </button>
              <button type="submit" className="px-3.5 py-1.5 text-xs font-medium rounded bg-[var(--accent)] text-white cursor-pointer">
                Create Folder
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Attach External URL Modal */}
      {attachLinkOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4">
          <form
            onSubmit={handleAttachExternalLink}
            className="w-full max-w-md rounded-lg border border-neutral-200 dark:border-[#262C3C] bg-white dark:bg-[#12151C] p-6 space-y-4"
          >
            <h3 className="font-display text-base font-semibold text-neutral-900 dark:text-white">
              Attach External Resource
            </h3>
            <div>
              <label className="block text-xs text-neutral-500 mb-1">Resource Name</label>
              <input
                type="text"
                required
                value={linkName}
                onChange={(e) => setLinkName(e.target.value)}
                placeholder="Figma System Spec / Research PDF"
                className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C] text-neutral-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-neutral-500 mb-1">URL (https://)</label>
              <input
                type="url"
                required
                value={linkUrl}
                onChange={(e) => setLinkUrl(e.target.value)}
                placeholder="https://..."
                className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C] text-neutral-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-neutral-500 mb-1">Link to Project (optional)</label>
              <select
                value={linkProjectId}
                onChange={(e) => setLinkProjectId(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C] text-neutral-900 dark:text-white"
              >
                <option value="">None</option>
                {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setAttachLinkOpen(false)} className="px-3.5 py-1.5 text-xs rounded border border-neutral-300 dark:border-[#2B3140] cursor-pointer">
                Cancel
              </button>
              <button type="submit" className="px-3.5 py-1.5 text-xs font-medium rounded bg-[var(--accent)] text-white cursor-pointer">
                Attach Link
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Rename Modal */}
      {renameTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4">
          <form
            onSubmit={handleRenameSubmit}
            className="w-full max-w-sm rounded-lg border border-neutral-200 dark:border-[#262C3C] bg-white dark:bg-[#12151C] p-5 space-y-4"
          >
            <h3 className="font-display text-base font-semibold text-neutral-900 dark:text-white">Rename File</h3>
            <input
              type="text"
              autoFocus
              required
              maxLength={200}
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C] text-neutral-900 dark:text-white"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setRenameTarget(null)} className="px-3.5 py-1.5 text-xs rounded border border-neutral-300 dark:border-[#2B3140] cursor-pointer">
                Cancel
              </button>
              <button type="submit" className="px-3.5 py-1.5 text-xs font-medium rounded bg-[var(--accent)] text-white cursor-pointer">
                Save Name
              </button>
            </div>
          </form>
        </div>
      )}

      {/* File Preview Modal */}
      {previewFile && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4" onClick={() => setPreviewFile(null)}>
          <div
            className="w-full max-w-3xl rounded-lg border border-neutral-200 dark:border-[#262C3C] bg-white dark:bg-[#12151C] p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-base font-semibold text-neutral-900 dark:text-white">{previewFile.name}</h3>
                <p className="text-xs text-neutral-500 font-mono">
                  {previewFile.mimeType} · v{previewFile.version} · {formatBytes(previewFile.size)}
                </p>
              </div>
              <button type="button" onClick={() => setPreviewFile(null)} className="p-1 text-neutral-400 hover:text-white cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            {previewLoading ? (
              <div className="p-10 text-center text-xs text-neutral-500">Loading authenticated preview...</div>
            ) : previewError ? (
              <div className="p-8 text-center text-xs text-red-400">{previewError}</div>
            ) : previewFile.mimeType.startsWith('image/') && (previewBlobUrl || safeFileHref(previewFile.downloadUrl)) ? (
              <img
                src={previewBlobUrl || safeFileHref(previewFile.downloadUrl)}
                alt={previewFile.name}
                referrerPolicy="no-referrer"
                className="max-h-[65vh] mx-auto rounded object-contain"
              />
            ) : (previewFile.mimeType === 'application/pdf' || /\.pdf$/i.test(previewFile.name)) && previewBlobUrl ? (
              <iframe
                src={previewBlobUrl}
                title={previewFile.name}
                className="w-full h-[65vh] rounded border border-neutral-200 dark:border-[#222633] bg-white"
              />
            ) : previewText !== null ? (
              <pre className="max-h-[60vh] overflow-auto p-4 rounded-md bg-neutral-50 dark:bg-[#0B0D11] border border-neutral-200 dark:border-[#222633] text-xs font-mono text-neutral-800 dark:text-neutral-200 whitespace-pre-wrap break-words">
                {previewText}
              </pre>
            ) : (
              <div className="p-8 text-center border border-neutral-200 dark:border-[#222633] rounded-md">
                <p className="text-sm text-neutral-600 dark:text-neutral-300">
                  {previewFile.downloadUrl?.startsWith('/api/vault/files/')
                    ? 'Download this file to inspect it locally.'
                    : 'Open this external resource in a new tab.'}
                </p>
                {safeFileHref(previewFile.downloadUrl) && (
                  previewFile.downloadUrl?.startsWith('/api/vault/files/') ? (
                    <button
                      type="button"
                      onClick={() => handleDownloadVaultFile(previewFile)}
                      className="mt-4 inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-md bg-[var(--accent)] text-white cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" /> Download File
                    </button>
                  ) : (
                    <a
                      href={safeFileHref(previewFile.downloadUrl)}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-4 inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-md bg-[var(--accent)] text-white"
                    >
                      <ExternalLink className="w-3.5 h-3.5" /> Open File
                    </a>
                  )
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Google Drive Read-Only Browser Modal */}
      {driveOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-2xl rounded-lg border border-neutral-200 dark:border-[#262C3C] bg-white dark:bg-[#12151C] p-6 shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-neutral-200 dark:border-[#222633]">
              <div>
                <h3 className="font-display text-base font-semibold text-neutral-900 dark:text-white">
                  Google Drive Browser (Read-Only)
                </h3>
                <p className="text-xs text-neutral-500 mt-0.5">
                  Link authorized Drive documents to your workspace without copying or deleting your files.
                </p>
              </div>
              <button type="button" onClick={() => setDriveOpen(false)} className="p-1 text-neutral-400 hover:text-white cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="mt-4 max-h-96 overflow-y-auto">
              {driveLoading ? (
                <p className="py-10 text-center text-xs text-neutral-500">Loading your Google Drive files...</p>
              ) : driveError ? (
                <p className="py-6 text-xs text-amber-500">{driveError}</p>
              ) : driveFiles.length === 0 ? (
                <p className="py-10 text-center text-xs text-neutral-500">No Drive files returned.</p>
              ) : (
                <div className="divide-y divide-neutral-200 dark:divide-[#1E222E]">
                  {driveFiles.map((df) => (
                    <div key={df.id} className="py-2.5 flex items-center justify-between gap-4">
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-neutral-900 dark:text-white truncate">{df.name}</div>
                        <div className="text-[11px] font-mono text-neutral-500 truncate">{df.mimeType}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleLinkDriveFile(df)}
                        className="px-3 py-1.5 text-xs font-medium rounded-md border border-neutral-300 dark:border-[#2B3140] hover:border-[var(--accent)] text-neutral-900 dark:text-white shrink-0 cursor-pointer"
                      >
                        Link to Vault
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
