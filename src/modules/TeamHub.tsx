import React, { useEffect, useState } from 'react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  setDoc,
  updateDoc,
  deleteDoc,
  where,
  serverTimestamp,
} from 'firebase/firestore';
import { Megaphone, Pin, UserPlus, Trash2, Shield, Activity, Mail } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  clampStr,
  inviteMemberToWorkspace,
  logActivity,
  makeId,
  removeWorkspaceMember,
  updateMemberRole,
} from '../lib/workspaceService';
import { useNexora } from '../context/NexoraContext';
import type { Invitation, WorkspaceRole } from '../types/nexora';

export const TeamHub: React.FC = () => {
  const {
    activeWorkspaceId,
    workspace,
    user,
    canEdit,
    canManage,
    members,
    announcements,
    activityLogs,
    pushToast,
    requestConfirm,
  } = useNexora();

  const [annTitle, setAnnTitle] = useState('');
  const [annContent, setAnnContent] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'admin' | 'editor' | 'viewer'>('editor');
  const [inviting, setInviting] = useState(false);
  const [sentInvites, setSentInvites] = useState<Invitation[]>([]);

  useEffect(() => {
    if (!activeWorkspaceId || !user || !canManage) {
      setSentInvites([]);
      return;
    }
    const q = query(
      collection(db, 'invitations'),
      where('invitedBy', '==', user.uid),
      limit(30)
    );
    return onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<Invitation, 'id'>) }))
          .filter((inv) => inv.workspaceId === activeWorkspaceId)
          .sort((a, b) => (b.createdAt?.seconds ?? 0) - (a.createdAt?.seconds ?? 0));
        setSentInvites(list);
      },
      () => {}
    );
  }, [activeWorkspaceId, user, canManage]);

  const handlePostAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspaceId || !user || !canEdit || !annTitle.trim() || !annContent.trim()) return;
    const annId = makeId('ann');
    try {
      await setDoc(doc(db, 'workspaces', activeWorkspaceId, 'announcements', annId), {
        workspaceId: activeWorkspaceId,
        title: clampStr(annTitle, 160),
        content: clampStr(annContent, 3000),
        pinned: false,
        authorId: user.uid,
        authorName: clampStr(user.displayName || user.email?.split('@')[0] || 'Member', 120),
        createdBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await logActivity(activeWorkspaceId, user, 'posted announcement', 'announcement', annTitle.trim());
      setAnnTitle('');
      setAnnContent('');
      pushToast('Announcement published.', 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `workspaces/${activeWorkspaceId}/announcements/${annId}`);
    }
  };

  const handleSendInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    const email = inviteEmail.trim();
    if (!activeWorkspaceId || !workspace || !user || !canManage || !email) return;
    setInviting(true);
    try {
      await inviteMemberToWorkspace(activeWorkspaceId, workspace.name, user, email, inviteRole);
      setInviteEmail('');
      pushToast(`Invitation created for ${email}. They will see an Accept banner upon signing in.`, 'success');
    } catch (err) {
      console.error('Invite error:', err);
      pushToast('Failed to send invitation. Check the email and retry.', 'error');
    } finally {
      setInviting(false);
    }
  };

  const sortedAnnouncements = [...announcements].sort((a, b) => Number(b.pinned) - Number(a.pinned));

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-semibold text-neutral-900 dark:text-white">
          Team Collaboration &amp; Members
        </h1>
        <p className="text-sm text-neutral-500 mt-1">
          Shared team announcements, workspace role permissions, invitations, and live audit trail.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Left 7 Cols: Announcements & Shared Updates */}
        <div className="lg:col-span-7 space-y-6">
          <div className="flex items-center gap-2">
            <Megaphone className="w-4 h-4 text-[var(--accent)]" />
            <h2 className="font-display text-lg font-semibold text-neutral-900 dark:text-white">
              Team Announcements
            </h2>
          </div>

          {canEdit && (
            <form
              onSubmit={handlePostAnnouncement}
              className="p-5 rounded-lg border border-neutral-200 dark:border-[#222633] bg-white dark:bg-[#12151C] space-y-3"
            >
              <input
                type="text"
                required
                maxLength={160}
                value={annTitle}
                onChange={(e) => setAnnTitle(e.target.value)}
                placeholder="Announcement headline..."
                className="w-full px-3.5 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C]"
              />
              <textarea
                rows={3}
                required
                maxLength={3000}
                value={annContent}
                onChange={(e) => setAnnContent(e.target.value)}
                placeholder="Share sprint updates, hackathon team rosters, or shared notes..."
                className="w-full px-3.5 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C]"
              />
              <div className="flex justify-end">
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-medium rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white cursor-pointer"
                >
                  Publish Update
                </button>
              </div>
            </form>
          )}

          {sortedAnnouncements.length === 0 ? (
            <p className="text-sm text-neutral-500 py-6">No team announcements posted yet.</p>
          ) : (
            <div className="space-y-4">
              {sortedAnnouncements.map((ann) => (
                <article
                  key={ann.id}
                  className="p-5 rounded-lg border border-neutral-200 dark:border-[#222633] bg-white dark:bg-[#12151C]"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-xs text-neutral-500">
                        {ann.pinned ? 'Pinned · ' : ''}
                        {ann.authorName} ·{' '}
                        <span className="font-mono">
                          {ann.createdAt ? new Date(ann.createdAt.seconds * 1000).toLocaleDateString() : 'Just now'}
                        </span>
                      </div>
                      <h3 className="mt-1 font-display text-base font-semibold text-neutral-900 dark:text-white">
                        {ann.title}
                      </h3>
                    </div>
                    <div className="flex items-center gap-1">
                      {canEdit && (
                        <button
                          type="button"
                          onClick={async () => {
                            if (!activeWorkspaceId) return;
                            try {
                              await updateDoc(doc(db, 'workspaces', activeWorkspaceId, 'announcements', ann.id), {
                                pinned: !ann.pinned,
                                updatedAt: serverTimestamp(),
                              });
                            } catch (err) {
                              handleFirestoreError(err, OperationType.UPDATE, `workspaces/${activeWorkspaceId}/announcements/${ann.id}`);
                            }
                          }}
                          className={`p-1.5 rounded cursor-pointer ${ann.pinned ? 'text-[var(--accent)]' : 'text-neutral-400 hover:text-white'}`}
                          title="Pin announcement"
                        >
                          <Pin className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {(canManage || ann.authorId === user?.uid) && (
                        <button
                          type="button"
                          onClick={() =>
                            requestConfirm({
                              title: `Delete announcement "${ann.title}"?`,
                              description: 'This removes the announcement for all workspace members.',
                              confirmLabel: 'Delete',
                              destructive: true,
                              onConfirm: async () => {
                                if (!activeWorkspaceId) return;
                                try {
                                  await deleteDoc(doc(db, 'workspaces', activeWorkspaceId, 'announcements', ann.id));
                                  pushToast('Announcement deleted.', 'info');
                                } catch (err) {
                                  handleFirestoreError(err, OperationType.DELETE, `workspaces/${activeWorkspaceId}/announcements/${ann.id}`);
                                }
                              },
                            })
                          }
                          className="p-1.5 text-neutral-400 hover:text-red-500 cursor-pointer"
                          title="Delete"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  <p className="mt-2.5 text-sm text-neutral-700 dark:text-neutral-300 whitespace-pre-wrap leading-relaxed">
                    {ann.content}
                  </p>
                </article>
              ))}
            </div>
          )}
        </div>

        {/* Right 5 Cols: Member Roster, Invites & Activity */}
        <div className="lg:col-span-5 space-y-8 lg:border-l lg:border-neutral-200 dark:lg:border-[#222633] lg:pl-7">
          <section className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Shield className="w-4 h-4 text-[#22D3EE]" />
                <h2 className="font-display text-lg font-semibold text-neutral-900 dark:text-white">
                  Workspace Members ({members.length})
                </h2>
              </div>
            </div>

            {canManage && (
              <form onSubmit={handleSendInvite} className="space-y-2.5 p-4 rounded-lg border border-neutral-200 dark:border-[#222633] bg-white dark:bg-[#12151C]">
                <div className="text-xs font-medium text-neutral-700 dark:text-neutral-300 flex items-center gap-1.5">
                  <UserPlus className="w-3.5 h-3.5 text-[var(--accent)]" /> Invite teammate by email
                </div>
                <div className="flex gap-2">
                  <input
                    type="email"
                    required
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    placeholder="teammate@gmail.com"
                    className="flex-1 px-3 py-1.5 text-xs rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C]"
                  />
                  <select
                    value={inviteRole}
                    onChange={(e) => setInviteRole(e.target.value as any)}
                    className="px-2 py-1.5 text-xs rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C]"
                  >
                    <option value="editor">Editor</option>
                    <option value="admin">Admin</option>
                    <option value="viewer">Viewer</option>
                  </select>
                </div>
                <button
                  type="submit"
                  disabled={inviting || !inviteEmail.trim()}
                  className="w-full py-1.5 text-xs font-medium rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white cursor-pointer disabled:opacity-60"
                >
                  {inviting ? 'Sending Invite...' : 'Send Workspace Invitation'}
                </button>
              </form>
            )}

            {canManage && sentInvites.length > 0 && (
              <div className="p-3.5 rounded-lg border border-neutral-200 dark:border-[#222633] bg-white dark:bg-[#12151C] space-y-2">
                <div className="text-[11px] font-mono uppercase tracking-wider text-neutral-500 flex items-center gap-1.5">
                  <Mail className="w-3 h-3 text-[#22D3EE]" /> Sent Invitations ({sentInvites.length})
                </div>
                <div className="divide-y divide-neutral-200/70 dark:divide-[#1E222E] max-h-40 overflow-y-auto">
                  {sentInvites.map((inv) => (
                    <div key={inv.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <div className="text-neutral-900 dark:text-white truncate">{inv.inviteeEmail}</div>
                        <div className="text-[10px] font-mono text-neutral-500 capitalize">
                          {inv.role} · {inv.status}
                        </div>
                      </div>
                      {inv.status === 'pending' && (
                        <button
                          type="button"
                          onClick={() =>
                            requestConfirm({
                              title: `Revoke invite for ${inv.inviteeEmail}?`,
                              description: 'They will no longer be able to accept this invitation.',
                              confirmLabel: 'Revoke Invite',
                              destructive: true,
                              onConfirm: async () => {
                                try {
                                  await deleteDoc(doc(db, 'invitations', inv.id));
                                  pushToast('Invitation revoked.', 'info');
                                } catch (err) {
                                  handleFirestoreError(err, OperationType.DELETE, `invitations/${inv.id}`);
                                }
                              },
                            })
                          }
                          className="px-2 py-1 text-[11px] rounded border border-red-500/30 text-red-500 hover:bg-red-500/10 shrink-0 cursor-pointer"
                        >
                          Revoke
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="divide-y divide-neutral-200 dark:divide-[#1E222E]">
              {members.map((m) => (
                <div key={m.uid} className="py-3 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {m.photoURL ? (
                      <img src={m.photoURL} alt={m.displayName} referrerPolicy="no-referrer" className="w-7 h-7 rounded-md object-cover shrink-0" />
                    ) : (
                      <div className="w-7 h-7 rounded-md bg-[var(--accent-muted)] text-[var(--accent)] flex items-center justify-center text-xs font-semibold shrink-0">
                        {m.displayName.slice(0, 1).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-neutral-900 dark:text-white truncate">
                        {m.displayName} {m.uid === user?.uid ? '(You)' : ''}
                      </div>
                      <div className="text-[11px] font-mono text-neutral-500 capitalize">{m.role}</div>
                    </div>
                  </div>

                  {canManage && m.role !== 'owner' && m.uid !== user?.uid && (
                    <div className="flex items-center gap-1.5">
                      <select
                        value={m.role}
                        onChange={async (e) => {
                          if (!activeWorkspaceId) return;
                          const nextRole = e.target.value as Exclude<WorkspaceRole, 'owner'>;
                          try {
                            await updateMemberRole(activeWorkspaceId, m.uid, nextRole);
                            pushToast(`Updated ${m.displayName} to ${nextRole}.`, 'success');
                          } catch {
                            pushToast('Failed to update member role.', 'error');
                          }
                        }}
                        className="px-2 py-1 text-xs rounded border border-neutral-300 dark:border-[#2B3140] bg-transparent"
                      >
                        <option value="admin" className="dark:bg-[#12151C]">Admin</option>
                        <option value="editor" className="dark:bg-[#12151C]">Editor</option>
                        <option value="viewer" className="dark:bg-[#12151C]">Viewer</option>
                      </select>
                      <button
                        type="button"
                        onClick={() =>
                          requestConfirm({
                            title: `Remove ${m.displayName}?`,
                            description: 'Revoking membership immediately blocks their access to all workspace collections.',
                            confirmLabel: 'Remove Member',
                            destructive: true,
                            onConfirm: async () => {
                              if (!activeWorkspaceId) return;
                              await removeWorkspaceMember(activeWorkspaceId, m.uid);
                              pushToast(`${m.displayName} removed from workspace.`, 'info');
                            },
                          })
                        }
                        className="p-1 text-neutral-400 hover:text-red-500 cursor-pointer"
                        aria-label="Remove member"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>

          <section className="pt-5 border-t border-neutral-200 dark:border-[#222633]">
            <div className="flex items-center gap-2 mb-3">
              <Activity className="w-4 h-4 text-[#A3E635]" />
              <h2 className="font-display text-lg font-semibold text-neutral-900 dark:text-white">
                Activity History
              </h2>
            </div>
            <div className="divide-y divide-neutral-200/70 dark:divide-[#1E222E] max-h-80 overflow-y-auto">
              {activityLogs.length === 0 ? (
                <p className="text-xs text-neutral-500">No recorded workspace activity yet.</p>
              ) : (
                activityLogs.slice(0, 20).map((log) => (
                  <div key={log.id} className="py-2 text-xs flex justify-between gap-3">
                    <span className="truncate text-neutral-700 dark:text-neutral-300">
                      <strong className="text-neutral-900 dark:text-white">{log.actorName}</strong> {log.action}{' '}
                      <strong>{log.entityTitle}</strong>
                    </span>
                    <span className="font-mono text-[11px] text-neutral-500 shrink-0">
                      {log.createdAt ? new Date(log.createdAt.seconds * 1000).toLocaleDateString() : 'Now'}
                    </span>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
