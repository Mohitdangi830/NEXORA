import React, { useEffect, useState } from 'react';
import { doc, updateDoc, serverTimestamp } from 'firebase/firestore';
import { updateProfile } from 'firebase/auth';
import {
  User,
  Palette,
  Building2,
  Download,
  ShieldCheck,
  HardDrive,
  Activity,
  Check,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { clampStr, logActivity } from '../lib/workspaceService';
import { useNexora } from '../context/NexoraContext';
import type { AccentColor, DensityMode, ThemeMode } from '../types/nexora';

const ACCENTS: Array<{ id: AccentColor; label: string; swatch: string }> = [
  { id: 'violet', label: 'Electric Violet', swatch: '#7C5CFF' },
  { id: 'cyan', label: 'Signal Cyan', swatch: '#22D3EE' },
  { id: 'lime', label: 'Pulse Lime', swatch: '#A3E635' },
  { id: 'amber', label: 'Solar Amber', swatch: '#FBBF24' },
];

function escapeCsvCell(value: unknown): string {
  let str = value == null ? '' : String(value);
  // Neutralize CSV formula injection characters
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function downloadBlob(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export const WorkspaceSettings: React.FC = () => {
  const {
    user,
    profile,
    activeWorkspaceId,
    workspace,
    currentRole,
    canManage,
    theme,
    accentColor,
    density,
    updatePreferences,
    projects,
    tasks,
    ideas,
    events,
    opportunities,
    reminders,
    files,
    meetingNotes,
    achievements,
    activityLogs,
    members,
    pushToast,
  } = useNexora();

  const [displayName, setDisplayName] = useState(profile?.displayName || user?.displayName || '');
  const [bio, setBio] = useState(profile?.bio || '');
  const [savingProfile, setSavingProfile] = useState(false);

  const [wsName, setWsName] = useState(workspace?.name || '');
  const [wsDesc, setWsDesc] = useState(workspace?.description || '');
  const [wsAccent, setWsAccent] = useState<AccentColor>(workspace?.accentColor || 'violet');
  const [savingWs, setSavingWs] = useState(false);

  useEffect(() => {
    if (profile) {
      setDisplayName(profile.displayName || '');
      setBio(profile.bio || '');
    }
  }, [profile]);

  useEffect(() => {
    if (workspace) {
      setWsName(workspace.name || '');
      setWsDesc(workspace.description || '');
      setWsAccent(workspace.accentColor || 'violet');
    }
  }, [workspace]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !displayName.trim()) return;
    setSavingProfile(true);
    try {
      const cleanName = clampStr(displayName, 120);
      await updateDoc(doc(db, 'users', user.uid), {
        displayName: cleanName,
        bio: clampStr(bio, 500),
        updatedAt: serverTimestamp(),
      });
      if (user.displayName !== cleanName) {
        await updateProfile(user, { displayName: cleanName }).catch(() => {});
      }
      if (activeWorkspaceId) {
        await updateDoc(doc(db, 'workspaces', activeWorkspaceId, 'members', user.uid), {
          displayName: cleanName,
          lastActiveAt: serverTimestamp(),
        }).catch(() => {});
      }
      pushToast('Profile updated.', 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}`);
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSaveWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspaceId || !user || !canManage || !wsName.trim()) return;
    setSavingWs(true);
    try {
      const cleanName = clampStr(wsName, 120);
      await updateDoc(doc(db, 'workspaces', activeWorkspaceId), {
        name: cleanName,
        description: clampStr(wsDesc, 500),
        accentColor: wsAccent,
        updatedAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'users', user.uid, 'memberships', activeWorkspaceId), {
        workspaceName: cleanName,
      }).catch(() => {});
      await logActivity(activeWorkspaceId, user, 'updated workspace settings', 'workspace', cleanName);
      pushToast('Workspace settings saved.', 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `workspaces/${activeWorkspaceId}`);
    } finally {
      setSavingWs(false);
    }
  };

  const handleExportJson = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      workspace: workspace ? { id: workspace.id, name: workspace.name, type: workspace.type, description: workspace.description } : null,
      counts: {
        projects: projects.length,
        tasks: tasks.length,
        ideas: ideas.length,
        events: events.length,
        opportunities: opportunities.length,
        reminders: reminders.length,
        files: files.length,
        meetingNotes: meetingNotes.length,
        achievements: achievements.length,
      },
      projects,
      tasks,
      ideas,
      events,
      opportunities,
      reminders,
      meetingNotes,
      achievements,
    };
    const slug = (workspace?.name || 'nexora').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    downloadBlob(`${slug}-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(payload, null, 2), 'application/json');
    pushToast('Workspace JSON backup downloaded.', 'success');
  };

  const handleExportCsv = (kind: 'projects' | 'tasks' | 'ideas' | 'events' | 'opportunities') => {
    let headers: string[] = [];
    let rows: unknown[][] = [];

    if (kind === 'projects') {
      headers = ['Name', 'Category', 'Status', 'Priority', 'Progress %', 'Owner', 'Target Deadline', 'GitHub URL'];
      rows = projects.map((p) => [p.name, p.category, p.status, p.priority, p.progress, p.ownerName, p.targetDeadline || '', p.githubUrl || '']);
    } else if (kind === 'tasks') {
      headers = ['Title', 'Type', 'Status', 'Priority', 'Assignee', 'Due Date'];
      rows = tasks.map((t) => [t.title, t.taskType, t.status, t.priority, t.assignedToName || '', t.dueDate || '']);
    } else if (kind === 'ideas') {
      headers = ['Title', 'Category', 'Status', 'Priority', 'Votes', 'Author'];
      rows = ideas.map((i) => [i.title, i.category, i.status, i.priority, i.votesCount, i.authorName]);
    } else if (kind === 'events') {
      headers = ['Name', 'Type', 'Date', 'Time', 'Location', 'Status', 'Organizer'];
      rows = events.map((ev) => [ev.name, ev.eventType, ev.date, ev.time || '', ev.location || '', ev.status, ev.organizer || '']);
    } else {
      headers = ['Name', 'Category', 'Organizer', 'Mode', 'Deadline', 'Status', 'Website'];
      rows = opportunities.map((o) => [o.name, o.category, o.organizer || '', o.mode, o.deadline || '', o.status, o.website || '']);
    }

    const csv = [headers, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\n');
    downloadBlob(`nexora-${kind}-${new Date().toISOString().slice(0, 10)}.csv`, csv, 'text/csv;charset=utf-8;');
    pushToast(`Exported ${kind} CSV.`, 'success');
  };

  const totalBytes = files.reduce((acc, f) => acc + (f.size || 0), 0);
  const formatBytes = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  return (
    <div className="space-y-8">
      <div className="border-b border-neutral-200 dark:border-white/10 pb-6">
        <h1 className="font-display text-2xl sm:text-3xl font-semibold text-neutral-900 dark:text-white">
          Settings, Preferences &amp; Data Control
        </h1>
        <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-1">
          Personalize your interface, configure workspace details, review permissions, and export your data.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Appearance & Layout */}
        <section className="p-6 rounded-md border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#10131A] space-y-5">
          <h2 className="font-display text-base font-semibold text-neutral-900 dark:text-white flex items-center gap-2">
            <Palette className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            Interface &amp; Visual System
          </h2>

          <div className="space-y-4">
            <div>
              <div className="text-xs font-medium text-neutral-600 dark:text-neutral-300 mb-2">Color Mode</div>
              <div className="grid grid-cols-2 gap-2">
                {(['dark', 'light'] as ThemeMode[]).map((mode) => (
                  <button
                    key={mode}
                    onClick={() => updatePreferences({ theme: mode })}
                    className={`px-3 py-2 text-xs font-medium rounded-md border capitalize cursor-pointer ${
                      theme === mode
                        ? 'border-[var(--accent)] text-neutral-900 dark:text-white bg-[var(--accent-muted)]'
                        : 'border-neutral-200 dark:border-white/10 text-neutral-500 dark:text-neutral-400'
                    }`}
                  >
                    {mode} Mode
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="text-xs font-medium text-neutral-600 dark:text-neutral-300 mb-2">Accent Color</div>
              <div className="grid grid-cols-2 gap-2">
                {ACCENTS.map((item) => (
                  <button
                    key={item.id}
                    onClick={() => updatePreferences({ accentColor: item.id })}
                    className={`flex items-center justify-between px-3 py-2 text-xs font-medium rounded-md border cursor-pointer ${
                      accentColor === item.id
                        ? 'border-[var(--accent)] text-neutral-900 dark:text-white bg-[var(--accent-muted)]'
                        : 'border-neutral-200 dark:border-white/10 text-neutral-600 dark:text-neutral-300'
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <span className="w-3 h-3 rounded-full" style={{ backgroundColor: item.swatch }} />
                      {item.label}
                    </span>
                    {accentColor === item.id && <Check className="w-3.5 h-3.5" />}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="text-xs font-medium text-neutral-600 dark:text-neutral-300 mb-2">Layout Density</div>
              <div className="grid grid-cols-2 gap-2">
                {(['comfortable', 'compact'] as DensityMode[]).map((d) => (
                  <button
                    key={d}
                    onClick={() => updatePreferences({ density: d })}
                    className={`px-3 py-2 text-xs font-medium rounded-md border capitalize cursor-pointer ${
                      density === d
                        ? 'border-[var(--accent)] text-neutral-900 dark:text-white bg-[var(--accent-muted)]'
                        : 'border-neutral-200 dark:border-white/10 text-neutral-500 dark:text-neutral-400'
                    }`}
                  >
                    {d}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* User Profile */}
        <form
          onSubmit={handleSaveProfile}
          className="p-6 rounded-md border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#10131A] space-y-4"
        >
          <h2 className="font-display text-base font-semibold text-neutral-900 dark:text-white flex items-center gap-2">
            <User className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            Your Profile
          </h2>
          <div>
            <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-300 mb-1">Display Name</label>
            <input
              type="text"
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0B0D11] border border-neutral-200 dark:border-white/10 text-neutral-900 dark:text-white"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-300 mb-1">Account Email</label>
            <input
              type="email"
              disabled
              value={user?.email || ''}
              className="w-full px-3 py-2 text-sm rounded-md bg-neutral-100 dark:bg-white/5 border border-neutral-200 dark:border-white/10 text-neutral-500 cursor-not-allowed"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-300 mb-1">Bio / Builder Focus</label>
            <textarea
              rows={3}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="e.g., Full-stack engineer focusing on AI tooling & hackathons..."
              className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0B0D11] border border-neutral-200 dark:border-white/10 text-neutral-900 dark:text-white"
            />
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={savingProfile}
              className="px-4 py-2 text-sm font-medium rounded-md text-white cursor-pointer disabled:opacity-50"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              {savingProfile ? 'Saving...' : 'Save Profile'}
            </button>
          </div>
        </form>

        {/* Workspace Settings */}
        <form
          onSubmit={handleSaveWorkspace}
          className="p-6 rounded-md border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#10131A] space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-neutral-900 dark:text-white flex items-center gap-2">
              <Building2 className="w-4 h-4" style={{ color: 'var(--accent)' }} />
              Active Workspace
            </h2>
            <span className="text-xs font-mono text-neutral-500 capitalize">
              {workspace?.type || 'personal'} · Your role: {currentRole}
            </span>
          </div>

          <div>
            <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-300 mb-1">Workspace Name</label>
            <input
              type="text"
              required
              disabled={!canManage}
              value={wsName}
              onChange={(e) => setWsName(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0B0D11] border border-neutral-200 dark:border-white/10 text-neutral-900 dark:text-white disabled:opacity-50"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-300 mb-1">Mission / Description</label>
            <textarea
              rows={2}
              disabled={!canManage}
              value={wsDesc}
              onChange={(e) => setWsDesc(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0B0D11] border border-neutral-200 dark:border-white/10 text-neutral-900 dark:text-white disabled:opacity-50"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-300 mb-1.5">
              Workspace Default Accent
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {ACCENTS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  disabled={!canManage}
                  onClick={() => setWsAccent(item.id)}
                  className={`flex items-center gap-2 px-2.5 py-1.5 text-xs rounded-md border cursor-pointer disabled:opacity-50 ${
                    wsAccent === item.id
                      ? 'border-[var(--accent)] text-neutral-900 dark:text-white bg-[var(--accent-muted)]'
                      : 'border-neutral-200 dark:border-white/10 text-neutral-600 dark:text-neutral-300'
                  }`}
                >
                  <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: item.swatch }} />
                  <span className="truncate">{item.label.split(' ')[1] || item.label}</span>
                </button>
              ))}
            </div>
          </div>
          {canManage ? (
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={savingWs}
                className="px-4 py-2 text-sm font-medium rounded-md text-white cursor-pointer disabled:opacity-50"
                style={{ backgroundColor: 'var(--accent)' }}
              >
                {savingWs ? 'Updating...' : 'Update Workspace'}
              </button>
            </div>
          ) : (
            <p className="text-xs text-neutral-500">Only workspace owners and admins can edit workspace settings.</p>
          )}
        </form>

        {/* Storage & Data Export */}
        <section className="p-6 rounded-md border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#10131A] space-y-5">
          <h2 className="font-display text-base font-semibold text-neutral-900 dark:text-white flex items-center gap-2">
            <HardDrive className="w-4 h-4 text-cyan-400" />
            Storage &amp; Data Portability
          </h2>

          <div className="grid grid-cols-3 gap-3 text-xs border-b border-neutral-200 dark:border-white/10 pb-4">
            <div>
              <div className="text-neutral-500">Vault Storage</div>
              <div className="font-mono text-base font-semibold text-neutral-900 dark:text-white mt-0.5 tabular-nums">
                {formatBytes(totalBytes)}
              </div>
              <div className="text-neutral-400">{files.length} files</div>
            </div>
            <div>
              <div className="text-neutral-500">Records</div>
              <div className="font-mono text-base font-semibold text-neutral-900 dark:text-white mt-0.5 tabular-nums">
                {projects.length + tasks.length + ideas.length + events.length + opportunities.length}
              </div>
              <div className="text-neutral-400">tracked items</div>
            </div>
            <div>
              <div className="text-neutral-500">Members</div>
              <div className="font-mono text-base font-semibold text-neutral-900 dark:text-white mt-0.5 tabular-nums">
                {members.length}
              </div>
              <div className="text-neutral-400">authorized</div>
            </div>
          </div>

          <div className="space-y-3">
            <button
              onClick={handleExportJson}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium rounded-md text-white cursor-pointer"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              <Download className="w-4 h-4" />
              Export Complete Workspace Backup (JSON)
            </button>
            <div className="flex flex-wrap gap-2">
              {(['projects', 'tasks', 'ideas', 'events', 'opportunities'] as const).map((k) => (
                <button
                  key={k}
                  onClick={() => handleExportCsv(k)}
                  className="px-3 py-1.5 text-xs font-medium rounded-md border border-neutral-200 dark:border-white/10 text-neutral-700 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-white/5 capitalize cursor-pointer"
                >
                  {k} CSV
                </button>
              ))}
            </div>
          </div>
        </section>
      </div>

      {/* Security & Access Overview */}
      <section className="p-6 rounded-md border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#10131A] space-y-4">
        <h2 className="font-display text-base font-semibold text-neutral-900 dark:text-white flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-lime-400" />
          Role Permissions &amp; Security Architecture
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
          <div className="p-3.5 rounded bg-neutral-50 dark:bg-[#0B0D11] border border-neutral-200 dark:border-white/10">
            <div className="font-semibold text-neutral-900 dark:text-white">Owner</div>
            <p className="text-neutral-500 dark:text-neutral-400 mt-1">
              Full workspace control, member invites, role management, and deletion rights.
            </p>
          </div>
          <div className="p-3.5 rounded bg-neutral-50 dark:bg-[#0B0D11] border border-neutral-200 dark:border-white/10">
            <div className="font-semibold text-neutral-900 dark:text-white">Admin</div>
            <p className="text-neutral-500 dark:text-neutral-400 mt-1">
              Manage workspace settings, invite members, adjust roles, and moderate all resources.
            </p>
          </div>
          <div className="p-3.5 rounded bg-neutral-50 dark:bg-[#0B0D11] border border-neutral-200 dark:border-white/10">
            <div className="font-semibold text-neutral-900 dark:text-white">Editor</div>
            <p className="text-neutral-500 dark:text-neutral-400 mt-1">
              Create and edit projects, files, events, hackathons, ideas, tasks, notes, and rules.
            </p>
          </div>
          <div className="p-3.5 rounded bg-neutral-50 dark:bg-[#0B0D11] border border-neutral-200 dark:border-white/10">
            <div className="font-semibold text-neutral-900 dark:text-white">Viewer</div>
            <p className="text-neutral-500 dark:text-neutral-400 mt-1">
              Read-only access to workspace records, plus idea voting, comments, and personal AI threads.
            </p>
          </div>
        </div>
      </section>

      {/* Audit Activity Log */}
      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <Activity className="w-4 h-4 text-neutral-400" />
          <h2 className="font-display text-sm font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
            Immutable Workspace Activity Log ({activityLogs.length})
          </h2>
        </div>
        <div className="divide-y divide-neutral-200 dark:divide-white/10 border border-neutral-200 dark:border-white/10 rounded-md bg-white dark:bg-[#10131A] max-h-80 overflow-y-auto">
          {activityLogs.length === 0 ? (
            <div className="p-6 text-center text-xs text-neutral-500">No activity recorded yet.</div>
          ) : (
            activityLogs.map((log) => (
              <div key={log.id} className="px-4 py-3 flex items-center justify-between gap-4 text-xs">
                <div className="truncate text-neutral-700 dark:text-neutral-200">
                  <strong className="font-medium text-neutral-900 dark:text-white">{log.actorName}</strong>{' '}
                  {log.action}{' '}
                  <span className="text-neutral-500 dark:text-neutral-400">{log.entityTitle}</span>
                </div>
                <span className="font-mono text-neutral-400 shrink-0 capitalize">{log.entityType}</span>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
};
