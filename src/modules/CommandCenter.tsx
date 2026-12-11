import React, { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  FolderPlus,
  Lightbulb,
  CalendarPlus,
  Upload,
  CheckSquare,
  AlertCircle,
  SlidersHorizontal,
  ArrowUp,
  ArrowDown,
  Eye,
  EyeOff,
  Sparkles,
} from 'lucide-react';
import { useNexora } from '../context/NexoraContext';
import { toLocalDateIso } from '../lib/workspaceService';

type WidgetKey =
  | 'today'
  | 'whats_next'
  | 'project_pulse'
  | 'idea_stream'
  | 'team_activity'
  | 'priority_alerts';

const DEFAULT_WIDGETS: Array<{ key: WidgetKey; label: string; visible: boolean }> = [
  { key: 'today', label: 'Today at NEXORA', visible: true },
  { key: 'whats_next', label: "What's Next", visible: true },
  { key: 'project_pulse', label: 'Project Pulse', visible: true },
  { key: 'idea_stream', label: 'Idea Stream', visible: true },
  { key: 'priority_alerts', label: 'Priority Alerts', visible: true },
  { key: 'team_activity', label: 'Team Activity', visible: true },
];

export const CommandCenter: React.FC = () => {
  const {
    user,
    workspace,
    projects,
    tasks,
    ideas,
    events,
    opportunities,
    reminders,
    files,
    activityLogs,
    setActiveTab,
    setSelectedProjectId,
    setQuickCaptureOpen,
    dataLoading,
  } = useNexora();

  const [widgets, setWidgets] = useState(() => {
    try {
      const saved = localStorage.getItem('nexora_dashboard_widgets');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length === DEFAULT_WIDGETS.length) return parsed;
      }
    } catch {
      // Ignore storage errors
    }
    return DEFAULT_WIDGETS;
  });
  const [customizing, setCustomizing] = useState(false);

  const persistWidgets = (next: typeof DEFAULT_WIDGETS) => {
    setWidgets(next);
    try {
      localStorage.setItem('nexora_dashboard_widgets', JSON.stringify(next));
    } catch {
      // Ignore
    }
  };

  const moveWidget = (index: number, dir: -1 | 1) => {
    const target = index + dir;
    if (target < 0 || target >= widgets.length) return;
    const copy = [...widgets];
    const [item] = copy.splice(index, 1);
    copy.splice(target, 0, item);
    persistWidgets(copy);
  };

  const toggleWidget = (key: WidgetKey) => {
    persistWidgets(widgets.map((w) => (w.key === key ? { ...w, visible: !w.visible } : w)));
  };

  const todayIso = toLocalDateIso();

  const metrics = useMemo(() => {
    const activeProjects = projects.filter((p) => ['Planning', 'Development', 'Testing'].includes(p.status));
    const completedProjects = projects.filter((p) => p.status === 'Completed');
    const pendingTasks = tasks.filter((t) => t.status !== 'Done');
    const overdueTasks = pendingTasks.filter((t) => t.dueDate && t.dueDate < todayIso);
    const upcomingEvents = events
      .filter((e) => e.date >= todayIso && e.status !== 'Cancelled')
      .sort((a, b) => a.date.localeCompare(b.date));
    const upcomingOpportunities = opportunities
      .filter((o) => (!o.deadline || o.deadline >= todayIso) && o.status !== 'Completed')
      .sort((a, b) => (a.deadline || '9999').localeCompare(b.deadline || '9999'));
    const todayTasks = pendingTasks.filter((t) => t.dueDate === todayIso);
    const todayEvents = upcomingEvents.filter((e) => e.date === todayIso);
    const activeReminders = reminders.filter((r) => r.status === 'Active');

    return {
      totalProjects: projects.length,
      activeProjects,
      completedProjects,
      pendingTasks,
      overdueTasks,
      upcomingEvents,
      upcomingOpportunities,
      todayTasks,
      todayEvents,
      activeReminders,
    };
  }, [projects, tasks, events, opportunities, reminders, todayIso]);

  const firstName = (user?.displayName || 'Builder').split(' ')[0];

  const renderWidget = (key: WidgetKey) => {
    switch (key) {
      case 'today':
        return (
          <section key={key} className="border-t border-neutral-200 dark:border-[#222633] pt-5">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="font-display text-lg font-semibold text-neutral-900 dark:text-white">
                  Today at NEXORA
                </h2>
                <p className="text-xs text-neutral-500 mt-0.5 font-mono">{todayIso}</p>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('tasks')}
                className="text-xs text-[var(--accent)] hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                Open Tasks <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>
            {metrics.todayEvents.length === 0 && metrics.todayTasks.length === 0 && metrics.activeReminders.length === 0 ? (
              <p className="text-sm text-neutral-500 py-4">
                Clear schedule today. Add a task due today, schedule an event, or set a reminder to focus your session.
              </p>
            ) : (
              <div className="divide-y divide-neutral-200/70 dark:divide-[#1E222E]">
                {metrics.todayEvents.map((ev) => (
                  <div key={ev.id} className="py-2.5 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-neutral-900 dark:text-white truncate">{ev.name}</div>
                      <div className="text-xs text-neutral-500">
                        Event · {ev.eventType} {ev.time ? `· ${ev.time}` : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveTab('calendar')}
                      className="text-xs text-neutral-500 hover:text-[var(--accent)] cursor-pointer shrink-0"
                    >
                      View
                    </button>
                  </div>
                ))}
                {metrics.todayTasks.map((t) => (
                  <div key={t.id} className="py-2.5 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-neutral-900 dark:text-white truncate">{t.title}</div>
                      <div className="text-xs text-neutral-500">
                        Task · {t.priority} · {t.status}
                      </div>
                    </div>
                    <span className="font-mono text-xs text-amber-500 shrink-0">Due today</span>
                  </div>
                ))}
                {metrics.activeReminders.slice(0, 3).map((r) => (
                  <div key={r.id} className="py-2.5 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-neutral-900 dark:text-white truncate">{r.title}</div>
                      <div className="text-xs text-neutral-500">Reminder · {r.recurrence}</div>
                    </div>
                    <span className="font-mono text-xs text-neutral-500 shrink-0">{r.remindAt.replace('T', ' ')}</span>
                  </div>
                ))}
              </div>
            )}
          </section>
        );

      case 'whats_next':
        return (
          <section key={key} className="border-t border-neutral-200 dark:border-[#222633] pt-5">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-display text-lg font-semibold text-neutral-900 dark:text-white">
                What&apos;s Next
              </h2>
              <button
                type="button"
                onClick={() => setActiveTab('opportunities')}
                className="text-xs text-[var(--accent)] hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                Radar &amp; Calendar <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>
            {metrics.upcomingEvents.length === 0 && metrics.upcomingOpportunities.length === 0 ? (
              <p className="text-sm text-neutral-500 py-4">
                No upcoming events or hackathon deadlines recorded yet.
              </p>
            ) : (
              <div className="divide-y divide-neutral-200/70 dark:divide-[#1E222E]">
                {metrics.upcomingOpportunities.slice(0, 3).map((op) => (
                  <div key={op.id} className="py-2.5 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-neutral-900 dark:text-white truncate">{op.name}</div>
                      <div className="text-xs text-neutral-500">
                        {op.category} · {op.mode} · {op.status}
                      </div>
                    </div>
                    <span className="font-mono text-xs text-[#22D3EE] shrink-0">
                      {op.deadline || 'Open'}
                    </span>
                  </div>
                ))}
                {metrics.upcomingEvents.slice(0, 3).map((ev) => (
                  <div key={ev.id} className="py-2.5 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-neutral-900 dark:text-white truncate">{ev.name}</div>
                      <div className="text-xs text-neutral-500">
                        {ev.eventType} {ev.location ? `· ${ev.location}` : ''}
                      </div>
                    </div>
                    <span className="font-mono text-xs text-neutral-500 shrink-0">{ev.date}</span>
                  </div>
                ))}
              </div>
            )}
          </section>
        );

      case 'project_pulse':
        return (
          <section key={key} className="border-t border-neutral-200 dark:border-[#222633] pt-5">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-display text-lg font-semibold text-neutral-900 dark:text-white">
                Project Pulse
              </h2>
              <button
                type="button"
                onClick={() => setActiveTab('projects')}
                className="text-xs text-[var(--accent)] hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                All Projects <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>
            {projects.length === 0 ? (
              <div className="py-5">
                <p className="text-sm text-neutral-500">No projects in this workspace yet.</p>
                <button
                  type="button"
                  onClick={() => setActiveTab('projects')}
                  className="mt-3 px-3.5 py-1.5 text-xs font-medium rounded-md bg-[var(--accent)] text-white cursor-pointer"
                >
                  Create First Project
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                {projects.slice(0, 5).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setSelectedProjectId(p.id);
                      setActiveTab('projects');
                    }}
                    className="w-full text-left group cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-sm font-medium text-neutral-900 dark:text-white group-hover:text-[var(--accent)] transition-colors truncate">
                        {p.name}
                      </span>
                      <span className="font-mono text-xs text-neutral-500 shrink-0">{p.progress}%</span>
                    </div>
                    <div className="mt-1 flex items-center gap-2 text-xs text-neutral-500">
                      <span>{p.status}</span>
                      <span>·</span>
                      <span>{p.priority}</span>
                      {p.targetDeadline && (
                        <>
                          <span>·</span>
                          <span className="font-mono">Target {p.targetDeadline}</span>
                        </>
                      )}
                    </div>
                    <div className="mt-2 h-1.5 w-full rounded-full bg-neutral-200 dark:bg-[#1C202C] overflow-hidden">
                      <div
                        className="h-full bg-[var(--accent)] transition-all duration-300"
                        style={{ width: `${Math.min(100, Math.max(0, p.progress))}%` }}
                      />
                    </div>
                  </button>
                ))}
              </div>
            )}
          </section>
        );

      case 'idea_stream':
        return (
          <section key={key} className="border-t border-neutral-200 dark:border-[#222633] pt-5">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-display text-lg font-semibold text-neutral-900 dark:text-white">
                Idea Stream
              </h2>
              <button
                type="button"
                onClick={() => setActiveTab('ideas')}
                className="text-xs text-[var(--accent)] hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                Idea Bank <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>
            {ideas.length === 0 ? (
              <div className="py-4">
                <p className="text-sm text-neutral-500">Capture rough startup, AI, or hackathon concepts in seconds.</p>
                <button
                  type="button"
                  onClick={() => setQuickCaptureOpen(true)}
                  className="mt-3 px-3.5 py-1.5 text-xs font-medium rounded-md border border-neutral-300 dark:border-[#2B3140] text-neutral-800 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-[#1B202C] cursor-pointer"
                >
                  Capture First Idea
                </button>
              </div>
            ) : (
              <div className="divide-y divide-neutral-200/70 dark:divide-[#1E222E]">
                {ideas.slice(0, 4).map((idea) => (
                  <div key={idea.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-neutral-900 dark:text-white truncate">{idea.title}</div>
                      <div className="text-xs text-neutral-500">
                        {idea.category} · {idea.status} · by {idea.authorName}
                      </div>
                    </div>
                    <span className="font-mono text-xs text-[#A3E635] shrink-0">
                      {idea.votesCount} {idea.votesCount === 1 ? 'vote' : 'votes'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        );

      case 'priority_alerts':
        return (
          <section key={key} className="border-t border-neutral-200 dark:border-[#222633] pt-5">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-amber-500" />
                <h2 className="font-display text-lg font-semibold text-neutral-900 dark:text-white">
                  Priority Alerts
                </h2>
              </div>
              <span className="font-mono text-xs text-neutral-500">
                {metrics.overdueTasks.length} overdue
              </span>
            </div>
            {metrics.overdueTasks.length === 0 && metrics.activeReminders.length === 0 ? (
              <p className="text-sm text-neutral-500 py-4">
                Zero overdue work. Everything is on track.
              </p>
            ) : (
              <div className="divide-y divide-neutral-200/70 dark:divide-[#1E222E]">
                {metrics.overdueTasks.slice(0, 4).map((t) => (
                  <div key={t.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-red-600 dark:text-red-400 truncate">{t.title}</div>
                      <div className="text-xs text-neutral-500">
                        Overdue task · {t.priority} · Assigned to {t.assignedToName || 'Unassigned'}
                      </div>
                    </div>
                    <span className="font-mono text-xs text-red-500 shrink-0">{t.dueDate}</span>
                  </div>
                ))}
                {metrics.activeReminders.slice(0, 3).map((r) => (
                  <div key={r.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-neutral-900 dark:text-white truncate">{r.title}</div>
                      <div className="text-xs text-neutral-500">Reminder · {r.recurrence}</div>
                    </div>
                    <span className="font-mono text-xs text-amber-500 shrink-0">{r.remindAt.slice(0, 10)}</span>
                  </div>
                ))}
              </div>
            )}
          </section>
        );

      case 'team_activity':
        return (
          <section key={key} className="border-t border-neutral-200 dark:border-[#222633] pt-5">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-display text-lg font-semibold text-neutral-900 dark:text-white">
                Team Activity
              </h2>
              <button
                type="button"
                onClick={() => setActiveTab('team')}
                className="text-xs text-[var(--accent)] hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                Team Hub <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>
            {activityLogs.length === 0 ? (
              <p className="text-sm text-neutral-500 py-4">
                Live activity will appear here as teammates create projects, complete tasks, and share ideas.
              </p>
            ) : (
              <div className="divide-y divide-neutral-200/70 dark:divide-[#1E222E]">
                {activityLogs.slice(0, 6).map((log) => (
                  <div key={log.id} className="py-2.5 flex items-center justify-between gap-4 text-xs">
                    <div className="min-w-0 text-neutral-700 dark:text-neutral-300 truncate">
                      <span className="font-medium text-neutral-900 dark:text-white">{log.actorName}</span>{' '}
                      <span className="text-neutral-500">{log.action}</span>{' '}
                      <span className="font-medium">{log.entityTitle}</span>
                    </div>
                    <span className="font-mono text-[11px] text-neutral-500 shrink-0">
                      {log.createdAt ? new Date(log.createdAt.seconds * 1000).toLocaleDateString() : 'Now'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        );
    }
  };

  return (
    <div className="space-y-8">
      {/* Editorial Greeting & Quick Actions Strip */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
        <div>
          <p className="text-xs font-mono text-neutral-500">
            {workspace?.name || 'NEXORA Workspace'} · Command Center
          </p>
          <h1 className="mt-2 font-display text-3xl sm:text-4xl font-semibold tracking-tight text-neutral-900 dark:text-white">
            Welcome back, {firstName}.
          </h1>
          <p className="mt-2 text-sm text-neutral-600 dark:text-neutral-400 max-w-2xl">
            {workspace?.description || 'One Workspace. Infinite Possibilities.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('projects')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white transition-colors cursor-pointer whitespace-nowrap"
          >
            <FolderPlus className="w-3.5 h-3.5" />
            New Project
          </button>
          <button
            type="button"
            onClick={() => setQuickCaptureOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md border border-neutral-300 dark:border-[#262C3C] bg-white dark:bg-[#12151C] text-neutral-800 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-[#1A1F2C] cursor-pointer whitespace-nowrap"
          >
            <Lightbulb className="w-3.5 h-3.5 text-[#A3E635]" />
            Save Idea
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('calendar')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md border border-neutral-300 dark:border-[#262C3C] bg-white dark:bg-[#12151C] text-neutral-800 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-[#1A1F2C] cursor-pointer whitespace-nowrap"
          >
            <CalendarPlus className="w-3.5 h-3.5 text-[#22D3EE]" />
            Add Event
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('files')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md border border-neutral-300 dark:border-[#262C3C] bg-white dark:bg-[#12151C] text-neutral-800 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-[#1A1F2C] cursor-pointer whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" />
            Upload File
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('tasks')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md border border-neutral-300 dark:border-[#262C3C] bg-white dark:bg-[#12151C] text-neutral-800 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-[#1A1F2C] cursor-pointer whitespace-nowrap"
          >
            <CheckSquare className="w-3.5 h-3.5" />
            Create Task
          </button>
          <button
            type="button"
            onClick={() => setCustomizing((c) => !c)}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border cursor-pointer whitespace-nowrap ${
              customizing
                ? 'border-[var(--accent)] text-[var(--accent)] bg-[var(--accent-muted)]'
                : 'border-neutral-300 dark:border-[#262C3C] text-neutral-500 hover:text-neutral-900 dark:hover:text-white'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            Customize
          </button>
        </div>
      </div>

      {/* Widget Rearrange / Visibility Controls */}
      {customizing && (
        <div className="p-4 rounded-lg border border-neutral-200 dark:border-[#262C3C] bg-white dark:bg-[#12151C]">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-semibold text-neutral-900 dark:text-white">
              Rearrange &amp; toggle Command Center sections
            </span>
            <button
              type="button"
              onClick={() => persistWidgets(DEFAULT_WIDGETS)}
              className="text-xs text-neutral-500 hover:text-[var(--accent)] cursor-pointer"
            >
              Reset layout
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {widgets.map((w, idx) => (
              <div
                key={w.key}
                className="flex items-center justify-between px-3 py-2 rounded border border-neutral-200 dark:border-[#222633] text-xs"
              >
                <span className={w.visible ? 'text-neutral-900 dark:text-white font-medium' : 'text-neutral-400 line-through'}>
                  {w.label}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => moveWidget(idx, -1)}
                    disabled={idx === 0}
                    className="p-1 text-neutral-400 hover:text-neutral-900 dark:hover:text-white disabled:opacity-30 cursor-pointer"
                    aria-label="Move up"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => moveWidget(idx, 1)}
                    disabled={idx === widgets.length - 1}
                    className="p-1 text-neutral-400 hover:text-neutral-900 dark:hover:text-white disabled:opacity-30 cursor-pointer"
                    aria-label="Move down"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleWidget(w.key)}
                    className="p-1 text-neutral-400 hover:text-[var(--accent)] cursor-pointer"
                    aria-label="Toggle visibility"
                  >
                    {w.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Live Architectural KPI Strip (strictly real Firestore counts) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 border-y border-neutral-200 dark:border-[#222633] divide-y sm:divide-y-0 sm:divide-x divide-neutral-200 dark:divide-[#222633]">
        {[
          { label: 'Total Projects', value: metrics.totalProjects, sub: `${metrics.activeProjects.length} active`, tab: 'projects' as const },
          { label: 'Completed', value: metrics.completedProjects.length, sub: 'In portfolio', tab: 'projects' as const },
          { label: 'Pending Tasks', value: metrics.pendingTasks.length, sub: `${metrics.overdueTasks.length} overdue`, tab: 'tasks' as const },
          { label: 'Upcoming Events', value: metrics.upcomingEvents.length, sub: 'Scheduled', tab: 'calendar' as const },
          { label: 'Hackathons', value: metrics.upcomingOpportunities.length, sub: 'Tracked', tab: 'opportunities' as const },
          { label: 'Saved Ideas', value: ideas.length, sub: 'Idea Bank', tab: 'ideas' as const },
          { label: 'Vault Files', value: files.length, sub: 'Stored & linked', tab: 'files' as const },
        ].map((stat) => (
          <button
            key={stat.label}
            type="button"
            onClick={() => setActiveTab(stat.tab)}
            className="py-4 px-4 text-left hover:bg-white/60 dark:hover:bg-[#12151C] transition-colors cursor-pointer"
          >
            <div className="text-xs text-neutral-500">{stat.label}</div>
            <div className="mt-1 font-mono text-2xl font-semibold text-neutral-900 dark:text-white tabular-nums">
              {dataLoading ? '—' : stat.value}
            </div>
            <div className="mt-0.5 text-[11px] text-neutral-500">{stat.sub}</div>
          </button>
        ))}
      </div>

      {/* Customizable Command Grid (respects exact user-defined widget order) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-x-10 gap-y-8">
        {widgets
          .filter((w) => w.visible)
          .map((w, idx) => (
            <div key={w.key} className={idx % 2 === 0 ? 'lg:col-span-7' : 'lg:col-span-5'}>
              {renderWidget(w.key)}
            </div>
          ))}

        {/* Recent Vault Files & AI Shortcut */}
        <div className="lg:col-span-12">
          <section className="border-t border-neutral-200 dark:border-[#222633] pt-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-display text-lg font-semibold text-neutral-900 dark:text-white">
                Recent Files
              </h2>
              <button
                type="button"
                onClick={() => setActiveTab('files')}
                className="text-xs text-[var(--accent)] hover:underline cursor-pointer"
              >
                Open Vault
              </button>
            </div>
            {files.length === 0 ? (
              <p className="text-sm text-neutral-500">No files uploaded or linked yet.</p>
            ) : (
              <div className="divide-y divide-neutral-200/70 dark:divide-[#1E222E]">
                {files.slice(0, 4).map((f) => (
                  <div key={f.id} className="py-2 flex items-center justify-between gap-3 text-xs">
                    <span className="font-medium text-neutral-900 dark:text-white truncate">{f.name}</span>
                    <span className="font-mono text-neutral-500 shrink-0">
                      {f.size > 0 ? `${(f.size / 1024).toFixed(1)} KB` : f.source}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <button
              type="button"
              onClick={() => setActiveTab('ai')}
              className="mt-6 w-full flex items-center justify-between px-4 py-3 rounded-lg border border-neutral-200 dark:border-[#262C3C] bg-white dark:bg-[#12151C] hover:border-[var(--accent)] transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-3 text-left">
                <Sparkles className="w-4 h-4 text-[var(--accent)] shrink-0" />
                <div>
                  <div className="text-xs font-semibold text-neutral-900 dark:text-white">
                    Ask NEXORA AI Intelligence
                  </div>
                  <div className="text-[11px] text-neutral-500">
                    Brief team progress, spot overdue work, or plan your next build
                  </div>
                </div>
              </div>
              <ArrowUpRight className="w-4 h-4 text-neutral-400 shrink-0" />
            </button>
          </section>
        </div>
      </div>
    </div>
  );
};
