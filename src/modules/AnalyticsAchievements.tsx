import React, { useEffect, useMemo, useState } from 'react';
import { doc, setDoc, deleteDoc, serverTimestamp } from 'firebase/firestore';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Cell,
} from 'recharts';
import { Award, Plus, ExternalLink, Trash2, BarChart3, CheckCircle2 } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { clampStr, logActivity, makeId, sanitizeUrl, toLocalDateIso } from '../lib/workspaceService';
import { useNexora } from '../context/NexoraContext';
import type { AchievementItem } from '../types/nexora';

const CHART_COLORS = ['#7C5CFF', '#22D3EE', '#A3E635', '#FBBF24', '#F472B6', '#94A3B8'];
const ACHIEVEMENT_CATEGORIES = ['Hackathon Award', 'Certificate', 'Competition', 'Launch Milestone', 'Grant / Fellowship', 'Publication'];

export const AnalyticsAchievements: React.FC = () => {
  const {
    activeWorkspaceId,
    user,
    canEdit,
    canManage,
    projects,
    tasks,
    ideas,
    events,
    opportunities,
    members,
    achievements,
    pushToast,
    requestConfirm,
  } = useNexora();

  const [showForm, setShowForm] = useState(false);
  const [title, setTitle] = useState('');
  const [issuer, setIssuer] = useState('');
  const [dateEarned, setDateEarned] = useState(() => toLocalDateIso());
  const [category, setCategory] = useState(ACHIEVEMENT_CATEGORIES[0]);
  const [recipientName, setRecipientName] = useState(user?.displayName || '');
  const [credentialUrl, setCredentialUrl] = useState('');
  const [projectId, setProjectId] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!recipientName && user?.displayName) {
      setRecipientName(user.displayName);
    }
  }, [user?.displayName]);

  // Real metrics derived strictly from Firestore workspace collections
  const metrics = useMemo(() => {
    const completedProjects = projects.filter((p) => p.status === 'Completed').length;
    const completedTasks = tasks.filter((t) => t.status === 'Done').length;
    const taskRate = tasks.length > 0 ? Math.round((completedTasks / tasks.length) * 100) : 0;
    const ideasShipped = ideas.filter((i) => i.status === 'In Development' || i.status === 'Completed').length;
    const hackathonsActive = opportunities.filter((o) =>
      ['Registered', 'Preparing', 'Submitted', 'Shortlisted'].includes(o.status)
    ).length;

    return {
      completedProjects,
      completedTasks,
      taskRate,
      ideasShipped,
      hackathonsActive,
    };
  }, [projects, tasks, ideas, opportunities]);

  const projectStatusData = useMemo(() => {
    const statuses = ['Planning', 'Development', 'Testing', 'Completed', 'On Hold'];
    return statuses.map((status) => ({
      name: status,
      count: projects.filter((p) => p.status === status).length,
    }));
  }, [projects]);

  const taskPriorityData = useMemo(() => {
    const priorities = ['Critical', 'High', 'Medium', 'Low'];
    return priorities.map((priority) => ({
      name: priority,
      open: tasks.filter((t) => t.priority === priority && t.status !== 'Done').length,
      done: tasks.filter((t) => t.priority === priority && t.status === 'Done').length,
    }));
  }, [tasks]);

  const teamBreakdown = useMemo(() => {
    return members.map((m) => ({
      uid: m.uid,
      name: m.displayName,
      role: m.role,
      projectsOwned: projects.filter((p) => p.ownerId === m.uid).length,
      tasksDone: tasks.filter((t) => t.assignedTo === m.uid && t.status === 'Done').length,
      ideasPosted: ideas.filter((i) => i.authorId === m.uid).length,
    }));
  }, [members, projects, tasks, ideas]);

  const handleAddAchievement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspaceId || !user || !canEdit || !title.trim() || !issuer.trim()) return;
    setSaving(true);
    const achId = makeId('ach');
    try {
      const safeUrl = sanitizeUrl(credentialUrl);
      await setDoc(doc(db, 'workspaces', activeWorkspaceId, 'achievements', achId), {
        workspaceId: activeWorkspaceId,
        title: clampStr(title, 160),
        issuer: clampStr(issuer, 140),
        dateEarned: clampStr(dateEarned, 40),
        category: clampStr(category, 60),
        description: clampStr(description, 1000),
        credentialUrl: safeUrl,
        recipientName: clampStr(recipientName || user.displayName || 'Team', 120),
        projectId: clampStr(projectId, 128),
        createdBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await logActivity(activeWorkspaceId, user, 'logged achievement', 'achievement', title.trim());
      setTitle('');
      setIssuer('');
      setCredentialUrl('');
      setDescription('');
      setProjectId('');
      setShowForm(false);
      pushToast('Achievement added to workspace trophy vault.', 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `workspaces/${activeWorkspaceId}/achievements/${achId}`);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteAchievement = (item: AchievementItem) => {
    if (!activeWorkspaceId) return;
    requestConfirm({
      title: `Remove "${item.title}"?`,
      description: 'This achievement record will be permanently deleted from this workspace.',
      confirmLabel: 'Remove',
      destructive: true,
      onConfirm: async () => {
        try {
          await deleteDoc(doc(db, 'workspaces', activeWorkspaceId, 'achievements', item.id));
          pushToast('Achievement removed.', 'info');
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `workspaces/${activeWorkspaceId}/achievements/${item.id}`);
        }
      },
    });
  };

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-neutral-200 dark:border-white/10 pb-6">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold text-neutral-900 dark:text-white">
            Analytics &amp; Achievements
          </h1>
          <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-1">
            Live workspace throughput computed from your projects, tasks, ideas, and milestones.
          </p>
        </div>
        {canEdit && (
          <button
            onClick={() => setShowForm((v) => !v)}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-md text-white cursor-pointer self-start sm:self-auto"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            <Plus className="w-4 h-4" />
            Log Achievement
          </button>
        )}
      </div>

      {/* Live Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 border border-neutral-200 dark:border-white/10 divide-y lg:divide-y-0 lg:divide-x divide-neutral-200 dark:divide-white/10 bg-white dark:bg-[#10131A] rounded-md">
        <div className="p-4 sm:p-5">
          <div className="text-xs text-neutral-500 dark:text-neutral-400">Projects Shipped</div>
          <div className="font-mono text-2xl font-semibold text-neutral-900 dark:text-white mt-1 tabular-nums">
            {metrics.completedProjects} <span className="text-sm text-neutral-400">/ {projects.length}</span>
          </div>
        </div>
        <div className="p-4 sm:p-5">
          <div className="text-xs text-neutral-500 dark:text-neutral-400">Task Completion</div>
          <div className="font-mono text-2xl font-semibold text-neutral-900 dark:text-white mt-1 tabular-nums">
            {metrics.taskRate}%
          </div>
          <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5 tabular-nums">
            {metrics.completedTasks} of {tasks.length} done
          </div>
        </div>
        <div className="p-4 sm:p-5">
          <div className="text-xs text-neutral-500 dark:text-neutral-400">Ideas Promoted</div>
          <div className="font-mono text-2xl font-semibold text-neutral-900 dark:text-white mt-1 tabular-nums">
            {metrics.ideasShipped}
          </div>
          <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5 tabular-nums">
            from {ideas.length} captured
          </div>
        </div>
        <div className="p-4 sm:p-5">
          <div className="text-xs text-neutral-500 dark:text-neutral-400">Active Hackathons</div>
          <div className="font-mono text-2xl font-semibold text-neutral-900 dark:text-white mt-1 tabular-nums">
            {metrics.hackathonsActive}
          </div>
          <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5 tabular-nums">
            {events.length} events tracked
          </div>
        </div>
        <div className="p-4 sm:p-5 col-span-2 lg:col-span-1">
          <div className="text-xs text-neutral-500 dark:text-neutral-400">Awards &amp; Certs</div>
          <div className="font-mono text-2xl font-semibold text-neutral-900 dark:text-white mt-1 tabular-nums">
            {achievements.length}
          </div>
        </div>
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="p-5 rounded-md border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#10131A]">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display text-base font-semibold text-neutral-900 dark:text-white flex items-center gap-2">
              <BarChart3 className="w-4 h-4" style={{ color: 'var(--accent)' }} />
              Project Pipeline Distribution
            </h2>
            <span className="text-xs font-mono text-neutral-500 dark:text-neutral-400">
              {projects.length} total
            </span>
          </div>
          {projects.length === 0 ? (
            <div className="h-56 flex items-center justify-center text-xs text-neutral-500">
              Add projects to see pipeline distribution.
            </div>
          ) : (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={projectStatusData} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.14)" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#94A3B8' }} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#94A3B8' }} axisLine={false} tickLine={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#10131A',
                      borderColor: 'rgba(255,255,255,0.12)',
                      borderRadius: '6px',
                      fontSize: '12px',
                      color: '#F4F5F8',
                    }}
                  />
                  <Bar dataKey="count" radius={[4, 4, 0, 0]}>
                    {projectStatusData.map((entry, idx) => (
                      <Cell key={entry.name} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="p-5 rounded-md border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#10131A]">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display text-base font-semibold text-neutral-900 dark:text-white flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-cyan-400" />
              Tasks by Priority (Open vs Done)
            </h2>
            <span className="text-xs font-mono text-neutral-500 dark:text-neutral-400">
              {tasks.length} total
            </span>
          </div>
          {tasks.length === 0 ? (
            <div className="h-56 flex items-center justify-center text-xs text-neutral-500">
              Create tasks to visualize execution throughput.
            </div>
          ) : (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={taskPriorityData} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.14)" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#94A3B8' }} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#94A3B8' }} axisLine={false} tickLine={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#10131A',
                      borderColor: 'rgba(255,255,255,0.12)',
                      borderRadius: '6px',
                      fontSize: '12px',
                      color: '#F4F5F8',
                    }}
                  />
                  <Bar dataKey="open" name="Open" fill="#7C5CFF" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="done" name="Completed" fill="#A3E635" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Team Contribution Table */}
      <section className="space-y-3">
        <h2 className="font-display text-sm font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
          Member Activity Snapshot
        </h2>
        <div className="overflow-x-auto border border-neutral-200 dark:border-white/10 rounded-md bg-white dark:bg-[#10131A]">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-neutral-200 dark:border-white/10 text-xs text-neutral-500 dark:text-neutral-400">
              <tr>
                <th className="py-3 px-4 font-medium">Member</th>
                <th className="py-3 px-4 font-medium">Role</th>
                <th className="py-3 px-4 font-medium text-right">Projects Led</th>
                <th className="py-3 px-4 font-medium text-right">Tasks Done</th>
                <th className="py-3 px-4 font-medium text-right">Ideas Shared</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-200 dark:divide-white/10">
              {teamBreakdown.map((row) => (
                <tr key={row.uid}>
                  <td className="py-3 px-4 font-medium text-neutral-900 dark:text-white">{row.name}</td>
                  <td className="py-3 px-4 text-xs capitalize text-neutral-500 dark:text-neutral-400">{row.role}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-neutral-700 dark:text-neutral-200">
                    {row.projectsOwned}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-neutral-700 dark:text-neutral-200">
                    {row.tasksDone}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-neutral-700 dark:text-neutral-200">
                    {row.ideasPosted}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Achievement Form */}
      {showForm && canEdit && (
        <form
          onSubmit={handleAddAchievement}
          className="p-6 rounded-md border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#10131A] space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-medium text-neutral-900 dark:text-white">
              Add Achievement or Certificate
            </h2>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="text-xs text-neutral-500 hover:text-neutral-900 dark:hover:text-white cursor-pointer"
            >
              Cancel
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-300 mb-1">Title</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., 1st Place — AI Track"
                className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0B0D11] border border-neutral-200 dark:border-white/10 text-neutral-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-300 mb-1">Issuer / Organizer</label>
              <input
                type="text"
                required
                value={issuer}
                onChange={(e) => setIssuer(e.target.value)}
                placeholder="e.g., MLH / Stanford TreeHacks"
                className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0B0D11] border border-neutral-200 dark:border-white/10 text-neutral-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-300 mb-1">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0B0D11] border border-neutral-200 dark:border-white/10 text-neutral-900 dark:text-white"
              >
                {ACHIEVEMENT_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-300 mb-1">Date Earned</label>
              <input
                type="date"
                required
                value={dateEarned}
                onChange={(e) => setDateEarned(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0B0D11] border border-neutral-200 dark:border-white/10 text-neutral-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-300 mb-1">Recipient / Team</label>
              <input
                type="text"
                required
                value={recipientName}
                onChange={(e) => setRecipientName(e.target.value)}
                placeholder="Recipient name or team"
                className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0B0D11] border border-neutral-200 dark:border-white/10 text-neutral-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-300 mb-1">Related Project (Optional)</label>
              <select
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0B0D11] border border-neutral-200 dark:border-white/10 text-neutral-900 dark:text-white"
              >
                <option value="">None</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-300 mb-1">Credential / Certificate URL (Optional)</label>
              <input
                type="url"
                value={credentialUrl}
                onChange={(e) => setCredentialUrl(e.target.value)}
                placeholder="https://..."
                className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0B0D11] border border-neutral-200 dark:border-white/10 text-neutral-900 dark:text-white"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-300 mb-1">Details</label>
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Context, submission highlights, or verification notes..."
                className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0B0D11] border border-neutral-200 dark:border-white/10 text-neutral-900 dark:text-white"
              />
            </div>
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-sm font-medium rounded-md text-white cursor-pointer disabled:opacity-50"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              {saving ? 'Saving...' : 'Save Achievement'}
            </button>
          </div>
        </form>
      )}

      {/* Achievement & Certificate Library */}
      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <Award className="w-4 h-4 text-amber-400" />
          <h2 className="font-display text-sm font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
            Achievements &amp; Certificates Vault
          </h2>
        </div>

        {achievements.length === 0 ? (
          <div className="border border-dashed border-neutral-300 dark:border-white/15 rounded-md p-10 text-center">
            <Award className="w-8 h-8 mx-auto text-neutral-400 mb-3" />
            <p className="text-sm font-medium text-neutral-800 dark:text-neutral-200">No achievements logged yet</p>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
              Record hackathon wins, course certificates, grants, and major product launches.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {achievements.map((item) => {
              const linkedProject = projects.find((p) => p.id === item.projectId);
              const validHref = sanitizeUrl(item.credentialUrl);
              const canDelete = canManage || item.createdBy === user?.uid;
              return (
                <div
                  key={item.id}
                  className="p-5 rounded-md border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#10131A] flex flex-col justify-between gap-3"
                >
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h3 className="font-medium text-neutral-900 dark:text-white">{item.title}</h3>
                        <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                          {item.issuer} · {item.category} · <span className="font-mono">{item.dateEarned}</span>
                        </p>
                      </div>
                      {canDelete && (
                        <button
                          onClick={() => handleDeleteAchievement(item)}
                          className="p-1.5 text-neutral-400 hover:text-red-500 cursor-pointer"
                          title="Delete achievement"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                    {item.description && (
                      <p className="text-xs text-neutral-600 dark:text-neutral-300 mt-2.5 leading-relaxed">
                        {item.description}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center justify-between pt-3 border-t border-neutral-100 dark:border-white/5 text-xs">
                    <span className="text-neutral-500 dark:text-neutral-400">
                      Awarded to <strong className="text-neutral-800 dark:text-neutral-200 font-medium">{item.recipientName}</strong>
                      {linkedProject ? ` · ${linkedProject.name}` : ''}
                    </span>
                    {validHref && (
                      <a
                        href={validHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-medium hover:underline"
                        style={{ color: 'var(--accent)' }}
                      >
                        Credential <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
