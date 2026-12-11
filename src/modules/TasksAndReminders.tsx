import React, { useMemo, useState } from 'react';
import { doc, setDoc, updateDoc, deleteDoc, serverTimestamp } from 'firebase/firestore';
import {
  Plus,
  CheckCircle2,
  Circle,
  Bell,
  Clock,
  Trash2,
  AlertTriangle,
  AlarmClock,
  Edit3,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { clampStr, logActivity, makeId, createNotification, toLocalDateIso } from '../lib/workspaceService';
import { useNexora } from '../context/NexoraContext';
import { CommentsPanel } from '../components/CommentsPanel';
import type { PriorityLevel, ReminderItem, TaskItem, TaskStatus } from '../types/nexora';

const TASK_TYPES = ['Personal', 'Project', 'Event Preparation', 'Hackathon', 'Assignment', 'Team Meeting', 'Follow-up'];
const TASK_STATUSES: TaskStatus[] = ['Todo', 'In Progress', 'Review', 'Done'];

function toLocalDateTimeInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export const TasksAndReminders: React.FC = () => {
  const {
    activeWorkspaceId,
    user,
    canEdit,
    canManage,
    tasks,
    reminders,
    projects,
    events,
    members,
    pushToast,
    requestConfirm,
  } = useNexora();

  const [statusFilter, setStatusFilter] = useState<string>('All');
  const [typeFilter, setTypeFilter] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTask, setSelectedTask] = useState<TaskItem | null>(null);

  // New / Edit Task form
  const [taskModalOpen, setTaskModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<TaskItem | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [taskType, setTaskType] = useState('Project');
  const [assignedTo, setAssignedTo] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [priority, setPriority] = useState<PriorityLevel>('Medium');
  const [projectId, setProjectId] = useState('');
  const [eventId, setEventId] = useState('');
  const [newCheckItem, setNewCheckItem] = useState('');

  // New Reminder form
  const [remTitle, setRemTitle] = useState('');
  const [remAt, setRemAt] = useState(() => toLocalDateTimeInput(new Date(Date.now() + 3600_000)));
  const [remRecurrence, setRemRecurrence] = useState<ReminderItem['recurrence']>('One-time');
  const [remNotes, setRemNotes] = useState('');

  const [notifPerm, setNotifPerm] = useState<string>(
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'
  );

  const todayIso = toLocalDateIso();

  const liveSelectedTask = useMemo(
    () => (selectedTask ? tasks.find((t) => t.id === selectedTask.id) ?? null : null),
    [selectedTask, tasks]
  );

  const filteredTasks = useMemo(() => {
    return tasks.filter((t) => {
      if (statusFilter !== 'All' && t.status !== statusFilter) return false;
      if (typeFilter !== 'All' && t.taskType !== typeFilter) return false;
      if (searchQuery.trim() && !`${t.title} ${t.description || ''}`.toLowerCase().includes(searchQuery.toLowerCase())) {
        return false;
      }
      return true;
    });
  }, [tasks, statusFilter, typeFilter, searchQuery]);

  const openCreateTask = () => {
    setEditingTask(null);
    setTitle('');
    setDescription('');
    setTaskType('Project');
    setAssignedTo('');
    setDueDate('');
    setPriority('Medium');
    setProjectId('');
    setEventId('');
    setTaskModalOpen(true);
  };

  const openEditTask = (t: TaskItem) => {
    setEditingTask(t);
    setTitle(t.title);
    setDescription(t.description || '');
    setTaskType(t.taskType || 'Project');
    setAssignedTo(t.assignedTo || '');
    setDueDate(t.dueDate || '');
    setPriority(t.priority || 'Medium');
    setProjectId(t.projectId || '');
    setEventId(t.eventId || '');
    setTaskModalOpen(true);
  };

  const handleSaveTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspaceId || !user || !canEdit || !title.trim()) return;
    const assignee = members.find((m) => m.uid === assignedTo);
    const assignedUid = assignee?.uid || user.uid;
    const assignedName = assignee?.displayName || clampStr(user.displayName || user.email?.split('@')[0] || 'Member', 120);

    try {
      if (editingTask) {
        await updateDoc(doc(db, 'workspaces', activeWorkspaceId, 'tasks', editingTask.id), {
          title: clampStr(title, 180),
          description: clampStr(description, 2000),
          taskType,
          assignedTo: assignedUid,
          assignedToName: assignedName,
          dueDate: clampStr(dueDate, 40),
          priority,
          projectId,
          eventId,
          updatedAt: serverTimestamp(),
        });
        await logActivity(activeWorkspaceId, user, 'updated task', 'task', title.trim());
        pushToast('Task updated.', 'success');
      } else {
        const taskId = makeId('tsk');
        await setDoc(doc(db, 'workspaces', activeWorkspaceId, 'tasks', taskId), {
          workspaceId: activeWorkspaceId,
          title: clampStr(title, 180),
          description: clampStr(description, 2000),
          taskType,
          assignedTo: assignedUid,
          assignedToName: assignedName,
          dueDate: clampStr(dueDate, 40),
          priority,
          status: 'Todo',
          projectId,
          eventId,
          checklist: [],
          createdBy: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await logActivity(activeWorkspaceId, user, 'created task', 'task', title.trim());
        if (assignedUid !== user.uid) {
          await createNotification(activeWorkspaceId, user, {
            targetUid: assignedUid,
            category: 'Task Assignment',
            title: 'New task assigned to you',
            message: `${user.displayName || 'A teammate'} assigned "${title.trim()}" to you.`,
            linkTab: 'tasks',
          });
        }
        pushToast('Task added.', 'success');
      }
      setEditingTask(null);
      setTitle('');
      setDescription('');
      setDueDate('');
      setTaskModalOpen(false);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `workspaces/${activeWorkspaceId}/tasks`);
    }
  };

  const handleCycleStatus = async (task: TaskItem, nextStatus: TaskStatus) => {
    if (!activeWorkspaceId || !user) return;
    if (!canEdit && task.assignedTo !== user.uid) return;
    try {
      await updateDoc(doc(db, 'workspaces', activeWorkspaceId, 'tasks', task.id), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
      if (nextStatus === 'Done') {
        await logActivity(activeWorkspaceId, user, 'completed task', 'task', task.title);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `workspaces/${activeWorkspaceId}/tasks/${task.id}`);
    }
  };

  const handleAddChecklistItem = async (e: React.FormEvent, task: TaskItem) => {
    e.preventDefault();
    if (!activeWorkspaceId || !user || !newCheckItem.trim()) return;
    if (!canEdit && task.assignedTo !== user.uid) return;
    const next = [...(task.checklist || []), { text: clampStr(newCheckItem, 160), done: false }].slice(0, 30);
    try {
      await updateDoc(doc(db, 'workspaces', activeWorkspaceId, 'tasks', task.id), {
        checklist: next,
        updatedAt: serverTimestamp(),
      });
      setNewCheckItem('');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `workspaces/${activeWorkspaceId}/tasks/${task.id}`);
    }
  };

  const handleToggleChecklistItem = async (task: TaskItem, idx: number) => {
    if (!activeWorkspaceId || !user) return;
    if (!canEdit && task.assignedTo !== user.uid) return;
    const next = (task.checklist || []).map((item, i) => (i === idx ? { ...item, done: !item.done } : item));
    try {
      await updateDoc(doc(db, 'workspaces', activeWorkspaceId, 'tasks', task.id), {
        checklist: next,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `workspaces/${activeWorkspaceId}/tasks/${task.id}`);
    }
  };

  const handleCreateReminder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspaceId || !user || !canEdit || !remTitle.trim()) return;
    const remId = makeId('rem');
    try {
      await setDoc(doc(db, 'workspaces', activeWorkspaceId, 'reminders', remId), {
        workspaceId: activeWorkspaceId,
        title: clampStr(remTitle, 180),
        notes: clampStr(remNotes, 1000),
        remindAt: clampStr(remAt, 60),
        recurrence: remRecurrence,
        status: 'Active',
        targetUid: user.uid,
        createdBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await logActivity(activeWorkspaceId, user, 'scheduled reminder', 'reminder', remTitle.trim());
      setRemTitle('');
      setRemNotes('');
      pushToast('Reminder scheduled in Never Miss Anything.', 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `workspaces/${activeWorkspaceId}/reminders/${remId}`);
    }
  };

  const handleSnoozeReminder = async (r: ReminderItem, hours: number) => {
    if (!activeWorkspaceId || !canEdit) return;
    const parsedMs = r.remindAt ? new Date(r.remindAt).getTime() : Date.now();
    const baseMs = Number.isNaN(parsedMs) ? Date.now() : Math.max(parsedMs, Date.now());
    const next = toLocalDateTimeInput(new Date(baseMs + hours * 3600_000));
    try {
      await updateDoc(doc(db, 'workspaces', activeWorkspaceId, 'reminders', r.id), {
        remindAt: next,
        status: 'Snoozed',
        updatedAt: serverTimestamp(),
      });
      pushToast(`Snoozed by ${hours}h.`, 'info');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `workspaces/${activeWorkspaceId}/reminders/${r.id}`);
    }
  };

  const handleCompleteReminder = async (r: ReminderItem) => {
    if (!activeWorkspaceId || !canEdit) return;
    try {
      if (r.recurrence === 'Daily' || r.recurrence === 'Weekly') {
        const parsedMs = r.remindAt ? new Date(r.remindAt).getTime() : Date.now();
        const baseMs = Number.isNaN(parsedMs) ? Date.now() : Math.max(parsedMs, Date.now());
        const stepDays = r.recurrence === 'Daily' ? 1 : 7;
        const nextAt = toLocalDateTimeInput(new Date(baseMs + stepDays * 86_400_000));
        await updateDoc(doc(db, 'workspaces', activeWorkspaceId, 'reminders', r.id), {
          remindAt: nextAt,
          status: 'Active',
          updatedAt: serverTimestamp(),
        });
        pushToast(`Completed cycle · next ${r.recurrence.toLowerCase()} reminder set for ${nextAt.replace('T', ' ')}.`, 'success');
      } else {
        await updateDoc(doc(db, 'workspaces', activeWorkspaceId, 'reminders', r.id), {
          status: 'Completed',
          updatedAt: serverTimestamp(),
        });
        pushToast('Reminder marked completed.', 'success');
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `workspaces/${activeWorkspaceId}/reminders/${r.id}`);
    }
  };

  const handleDeleteReminder = (r: ReminderItem) => {
    if (!activeWorkspaceId || !canEdit) return;
    requestConfirm({
      title: `Delete reminder "${r.title}"?`,
      description: 'This reminder will be permanently removed from your workspace.',
      confirmLabel: 'Delete Reminder',
      destructive: true,
      onConfirm: async () => {
        try {
          await deleteDoc(doc(db, 'workspaces', activeWorkspaceId, 'reminders', r.id));
          pushToast('Reminder deleted.', 'info');
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `workspaces/${activeWorkspaceId}/reminders/${r.id}`);
        }
      },
    });
  };

  const requestBrowserNotif = async () => {
    if (typeof Notification === 'undefined') return;
    try {
      const result = await Notification.requestPermission();
      setNotifPerm(result);
      if (result === 'granted') {
        try {
          new Notification('NEXORA Reminders Active', {
            body: 'In-session browser notifications are enabled for your workspace.',
          });
        } catch {
          // Browser notifications may be blocked in sandboxed iframes
        }
      }
    } catch {
      pushToast('Browser notification permission could not be requested.', 'info');
    }
  };

  const countdownLabel = (due?: string) => {
    if (!due) return 'No due date';
    const diffDays = Math.ceil((new Date(due).getTime() - new Date(todayIso).getTime()) / 86400000);
    if (Number.isNaN(diffDays)) return due;
    if (diffDays < 0) return `${Math.abs(diffDays)}d overdue`;
    if (diffDays === 0) return 'Due today';
    if (diffDays === 1) return 'Due tomorrow';
    return `${diffDays}d left`;
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold text-neutral-900 dark:text-white">
            Tasks &amp; Smart Reminder Engine
          </h1>
          <p className="text-sm text-neutral-500 mt-1">
            Track project deliverables, hackathon prep, overdue risks, and recurring reminders.
          </p>
        </div>
        {canEdit && (
          <button
            type="button"
            onClick={openCreateTask}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" /> Create Task
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Left 8 Columns: Task List */}
        <div className="lg:col-span-8 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-neutral-200 dark:border-[#222633]">
            <div className="flex items-center gap-1 p-1 rounded-md bg-neutral-200/70 dark:bg-[#12151C] border border-neutral-200 dark:border-[#222633]">
              {['All', ...TASK_STATUSES].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded cursor-pointer whitespace-nowrap ${
                    statusFilter === st
                      ? 'bg-white dark:bg-[#1E2332] text-neutral-900 dark:text-white'
                      : 'text-neutral-500 hover:text-neutral-900 dark:hover:text-white'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search tasks..."
                className="px-3 py-1.5 text-xs rounded-md bg-white dark:bg-[#12151C] border border-neutral-300 dark:border-[#262C3C] text-neutral-900 dark:text-white"
              />
              <select
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value)}
                className="px-2.5 py-1.5 text-xs rounded-md bg-white dark:bg-[#12151C] border border-neutral-300 dark:border-[#262C3C] text-neutral-900 dark:text-white"
              >
                <option value="All">All types</option>
                {TASK_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </div>
          </div>

          {filteredTasks.length === 0 ? (
            <div className="py-14 text-center border border-dashed border-neutral-300 dark:border-[#262C3C] rounded-lg">
              <p className="text-sm font-medium text-neutral-900 dark:text-white">No tasks match your filter.</p>
              <p className="mt-1 text-xs text-neutral-500">Create a task to track work across projects and events.</p>
            </div>
          ) : (
            <div className="divide-y divide-neutral-200 dark:divide-[#1E222E] border border-neutral-200 dark:border-[#222633] rounded-lg bg-white dark:bg-[#12151C]">
              {filteredTasks.map((task) => {
                const isOverdue = task.status !== 'Done' && Boolean(task.dueDate && task.dueDate < todayIso);
                const linkedProj = projects.find((p) => p.id === task.projectId);
                const canChangeStatus = canEdit || task.assignedTo === user?.uid;
                return (
                  <div
                    key={task.id}
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-neutral-50 dark:hover:bg-[#171B26] transition-colors"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <button
                        type="button"
                        disabled={!canChangeStatus}
                        onClick={() => handleCycleStatus(task, task.status === 'Done' ? 'Todo' : 'Done')}
                        className="mt-0.5 shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                        aria-label="Toggle task complete"
                      >
                        {task.status === 'Done' ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                        ) : (
                          <Circle className="w-4 h-4 text-neutral-400 hover:text-[var(--accent)]" />
                        )}
                      </button>
                      <div className="min-w-0">
                        <button
                          type="button"
                          onClick={() => setSelectedTask(task)}
                          className={`text-left text-sm font-medium cursor-pointer hover:text-[var(--accent)] ${
                            task.status === 'Done'
                              ? 'line-through text-neutral-500'
                              : 'text-neutral-900 dark:text-white'
                          }`}
                        >
                          {task.title}
                        </button>
                        <div className="mt-0.5 text-xs text-neutral-500 flex flex-wrap items-center gap-x-2">
                          <span>{task.taskType}</span>
                          <span>·</span>
                          <span>{task.priority}</span>
                          <span>·</span>
                          <span>{task.assignedToName || 'Unassigned'}</span>
                          {linkedProj && (
                            <>
                              <span>·</span>
                              <span className="text-[var(--accent)]">{linkedProj.name}</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <span
                        className={`font-mono text-xs inline-flex items-center gap-1 ${
                          isOverdue ? 'text-red-500 font-medium' : 'text-neutral-500'
                        }`}
                      >
                        {isOverdue && <AlertTriangle className="w-3.5 h-3.5" />}
                        {countdownLabel(task.dueDate)}
                      </span>
                      <select
                        disabled={!canChangeStatus}
                        value={task.status}
                        onChange={(e) => handleCycleStatus(task, e.target.value as TaskStatus)}
                        className="px-2 py-1 text-xs rounded border border-neutral-300 dark:border-[#2B3140] bg-transparent text-neutral-700 dark:text-neutral-300 disabled:opacity-50"
                      >
                        {TASK_STATUSES.map((s) => <option key={s} value={s} className="dark:bg-[#12151C]">{s}</option>)}
                      </select>
                      {(canManage || task.createdBy === user?.uid) && (
                        <button
                          type="button"
                          onClick={() =>
                            requestConfirm({
                              title: `Delete task "${task.title}"?`,
                              description: 'This task will be permanently removed.',
                              confirmLabel: 'Delete Task',
                              destructive: true,
                              onConfirm: async () => {
                                if (!activeWorkspaceId) return;
                                await deleteDoc(doc(db, 'workspaces', activeWorkspaceId, 'tasks', task.id));
                                pushToast('Task deleted.', 'info');
                              },
                            })
                          }
                          className="p-1 text-neutral-400 hover:text-red-500 cursor-pointer"
                          aria-label="Delete task"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right 4 Columns: "Never Miss Anything" Smart Reminder Engine */}
        <aside className="lg:col-span-4 space-y-5 lg:border-l lg:border-neutral-200 dark:lg:border-[#222633] lg:pl-7">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <AlarmClock className="w-4 h-4 text-[#22D3EE]" />
              <h2 className="font-display text-lg font-semibold text-neutral-900 dark:text-white">
                Never Miss Anything
              </h2>
            </div>
            {notifPerm !== 'granted' && notifPerm !== 'unsupported' && (
              <button
                type="button"
                onClick={requestBrowserNotif}
                className="text-xs text-[var(--accent)] hover:underline cursor-pointer"
              >
                Enable Alerts
              </button>
            )}
          </div>

          <p className="text-xs text-neutral-500 leading-relaxed">
            In-app and browser alerts run while NEXORA is open. For guaranteed delivery while the browser is completely closed, pair with a background Cloud Functions WebPush / FCM scheduler.
          </p>

          {canEdit && (
            <form onSubmit={handleCreateReminder} className="space-y-3 p-4 rounded-lg border border-neutral-200 dark:border-[#222633] bg-white dark:bg-[#12151C]">
              <input
                type="text"
                required
                maxLength={180}
                value={remTitle}
                onChange={(e) => setRemTitle(e.target.value)}
                placeholder="Remind me to..."
                className="w-full px-3 py-2 text-xs rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C] text-neutral-900 dark:text-white"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="datetime-local"
                  required
                  value={remAt}
                  onChange={(e) => setRemAt(e.target.value)}
                  className="px-2 py-1.5 text-xs rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C] text-neutral-900 dark:text-white"
                />
                <select
                  value={remRecurrence}
                  onChange={(e) => setRemRecurrence(e.target.value as ReminderItem['recurrence'])}
                  className="px-2 py-1.5 text-xs rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C] text-neutral-900 dark:text-white"
                >
                  <option value="One-time">One-time</option>
                  <option value="Daily">Daily</option>
                  <option value="Weekly">Weekly</option>
                  <option value="Custom">Custom</option>
                </select>
              </div>
              <button
                type="submit"
                disabled={!remTitle.trim()}
                className="w-full py-2 text-xs font-medium rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white cursor-pointer disabled:opacity-50"
              >
                Schedule Reminder
              </button>
            </form>
          )}

          <div className="divide-y divide-neutral-200 dark:divide-[#1E222E]">
            {reminders.length === 0 ? (
              <p className="text-xs text-neutral-500 py-4">No reminders scheduled yet.</p>
            ) : (
              reminders.map((r) => (
                <div key={r.id} className="py-3 space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div
                        className={`text-sm font-medium ${
                          r.status === 'Completed' ? 'line-through text-neutral-500' : 'text-neutral-900 dark:text-white'
                        }`}
                      >
                        {r.title}
                      </div>
                      <div className="text-[11px] font-mono text-neutral-500 flex items-center gap-1.5 mt-0.5">
                        <Clock className="w-3 h-3" />
                        <span>{r.remindAt.replace('T', ' ')}</span>
                        <span>·</span>
                        <span>{r.recurrence}</span>
                        <span>·</span>
                        <span>{r.status}</span>
                      </div>
                    </div>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => handleDeleteReminder(r)}
                        className="p-1 text-neutral-400 hover:text-red-500 cursor-pointer"
                        aria-label="Delete reminder"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  {r.status !== 'Completed' && canEdit && (
                    <div className="flex items-center gap-3 text-[11px]">
                      <button
                        type="button"
                        onClick={() => handleSnoozeReminder(r, 1)}
                        className="text-neutral-500 hover:text-[var(--accent)] cursor-pointer"
                      >
                        Snooze 1h
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSnoozeReminder(r, 24)}
                        className="text-neutral-500 hover:text-[var(--accent)] cursor-pointer"
                      >
                        Snooze 1d
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCompleteReminder(r)}
                        className="text-emerald-500 hover:underline cursor-pointer"
                      >
                        Mark Done
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </aside>
      </div>

      {/* Create / Edit Task Modal */}
      {taskModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4">
          <div className="w-full max-w-lg rounded-lg border border-neutral-200 dark:border-[#262C3C] bg-white dark:bg-[#12151C] p-6 shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-neutral-200 dark:border-[#222633]">
              <h3 className="font-display text-base font-semibold text-neutral-900 dark:text-white">
                {editingTask ? 'Edit Task' : 'Create Task'}
              </h3>
              <button type="button" onClick={() => setTaskModalOpen(false)} className="p-1 text-neutral-400 hover:text-white cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveTask} className="mt-4 space-y-3.5">
              <div>
                <label className="block text-xs text-neutral-500 mb-1">Task Title *</label>
                <input
                  type="text"
                  required
                  maxLength={180}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Implement OAuth token refresh or prepare pitch deck"
                  className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C] text-neutral-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-neutral-500 mb-1">Description</label>
                <textarea
                  rows={2}
                  maxLength={2000}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C] text-neutral-900 dark:text-white"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-neutral-500 mb-1">Task Type</label>
                  <select
                    value={taskType}
                    onChange={(e) => setTaskType(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C] text-neutral-900 dark:text-white"
                  >
                    {TASK_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-neutral-500 mb-1">Priority</label>
                  <select
                    value={priority}
                    onChange={(e) => setPriority(e.target.value as PriorityLevel)}
                    className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C] text-neutral-900 dark:text-white"
                  >
                    {(['Low', 'Medium', 'High', 'Critical'] as const).map((p) => <option key={p} value={p}>{p}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-neutral-500 mb-1">Assign Member</label>
                  <select
                    value={assignedTo}
                    onChange={(e) => setAssignedTo(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C] text-neutral-900 dark:text-white"
                  >
                    <option value="">Myself</option>
                    {members.map((m) => <option key={m.uid} value={m.uid}>{m.displayName}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-neutral-500 mb-1">Due Date</label>
                  <input
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C] text-neutral-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-neutral-500 mb-1">Related Project</label>
                  <select
                    value={projectId}
                    onChange={(e) => setProjectId(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C] text-neutral-900 dark:text-white"
                  >
                    <option value="">None</option>
                    {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-neutral-500 mb-1">Related Event</label>
                  <select
                    value={eventId}
                    onChange={(e) => setEventId(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C] text-neutral-900 dark:text-white"
                  >
                    <option value="">None</option>
                    {events.map((ev) => <option key={ev.id} value={ev.id}>{ev.name}</option>)}
                  </select>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setTaskModalOpen(false)} className="px-4 py-2 text-xs rounded-md border border-neutral-300 dark:border-[#2B3140] cursor-pointer">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 text-xs font-medium rounded-md bg-[var(--accent)] text-white cursor-pointer">
                  Save Task
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Task Detail & Comments Drawer */}
      {liveSelectedTask && (
        <div className="fixed inset-0 z-40 flex justify-end bg-black/60" onClick={() => setSelectedTask(null)}>
          <div
            className="w-full max-w-xl h-full overflow-y-auto bg-white dark:bg-[#0E1117] border-l border-neutral-200 dark:border-[#222633] p-6 space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="text-xs font-mono text-neutral-500">
                  {liveSelectedTask.taskType} · {liveSelectedTask.priority} · {liveSelectedTask.status}
                </div>
                <h2 className="mt-1 font-display text-xl font-semibold text-neutral-900 dark:text-white">
                  {liveSelectedTask.title}
                </h2>
              </div>
              <div className="flex items-center gap-1.5">
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => openEditTask(liveSelectedTask)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded border border-neutral-300 dark:border-[#2B3140] text-neutral-700 dark:text-neutral-200 hover:border-[var(--accent)] cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" /> Edit
                  </button>
                )}
                <button type="button" onClick={() => setSelectedTask(null)} className="p-1 text-neutral-400 hover:text-white cursor-pointer">
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>
            <p className="text-sm text-neutral-600 dark:text-neutral-300 whitespace-pre-wrap">
              {liveSelectedTask.description || 'No additional task description.'}
            </p>
            <div className="text-xs text-neutral-500 flex items-center gap-3">
              <Bell className="w-3.5 h-3.5" />
              <span>Assigned to {liveSelectedTask.assignedToName || 'Unassigned'}</span>
              <span>·</span>
              <span className="font-mono">{countdownLabel(liveSelectedTask.dueDate)}</span>
            </div>

            {/* Subtask Checklist */}
            <div className="pt-4 border-t border-neutral-200 dark:border-[#222633] space-y-2.5">
              <div className="text-xs font-semibold text-neutral-500">
                Checklist ({(liveSelectedTask.checklist || []).filter((c) => c.done).length}/{(liveSelectedTask.checklist || []).length})
              </div>
              {(liveSelectedTask.checklist || []).map((item, idx) => (
                <button
                  key={idx}
                  type="button"
                  disabled={!canEdit && liveSelectedTask.assignedTo !== user?.uid}
                  onClick={() => handleToggleChecklistItem(liveSelectedTask, idx)}
                  className="w-full flex items-center gap-2 text-left text-xs py-1 cursor-pointer disabled:cursor-not-allowed"
                >
                  {item.done ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                  ) : (
                    <Circle className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                  )}
                  <span className={item.done ? 'line-through text-neutral-500' : 'text-neutral-800 dark:text-neutral-200'}>
                    {item.text}
                  </span>
                </button>
              ))}
              {(canEdit || liveSelectedTask.assignedTo === user?.uid) && (
                <form onSubmit={(e) => handleAddChecklistItem(e, liveSelectedTask)} className="flex items-center gap-2 pt-1">
                  <input
                    type="text"
                    value={newCheckItem}
                    onChange={(e) => setNewCheckItem(e.target.value)}
                    placeholder="Add subtask item..."
                    className="flex-1 px-2.5 py-1.5 text-xs rounded-md bg-neutral-50 dark:bg-[#12151C] border border-neutral-300 dark:border-[#262C3C] text-neutral-900 dark:text-white"
                  />
                  <button
                    type="submit"
                    disabled={!newCheckItem.trim()}
                    className="px-2.5 py-1.5 text-xs font-medium rounded-md bg-[var(--accent)] text-white cursor-pointer disabled:opacity-50"
                  >
                    Add
                  </button>
                </form>
              )}
            </div>

            <CommentsPanel targetType="task" targetId={liveSelectedTask.id} targetTitle={liveSelectedTask.title} />
          </div>
        </div>
      )}
    </div>
  );
};
