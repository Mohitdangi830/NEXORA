import React, { useState } from 'react';
import { doc, setDoc, updateDoc, deleteDoc, serverTimestamp } from 'firebase/firestore';
import { Workflow, Plus, Play, Trash2, Power, Sparkles, ArrowRight } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { clampStr, logActivity, makeId, triggerWorkspaceAutomations } from '../lib/workspaceService';
import { useNexora } from '../context/NexoraContext';
import type { AutomationRule } from '../types/nexora';

const TRIGGER_OPTIONS = [
  { value: 'idea_approved', label: 'When an Idea is approved or converted' },
  { value: 'project_completed', label: 'When a Project is marked Completed' },
  { value: 'event_created', label: 'When a new Event is scheduled' },
  { value: 'deadline_approaching', label: 'When a Deadline is approaching' },
  { value: 'task_overdue', label: 'When a Task becomes overdue' },
];

const ACTION_OPTIONS = [
  { value: 'create_reminder', label: 'Create a Smart Reminder' },
  { value: 'add_task', label: 'Generate a follow-up Task' },
  { value: 'notify_member', label: 'Send a Workspace Notification' },
  { value: 'log_activity', label: 'Record a Team Activity Highlight' },
];

const TEMPLATES = [
  {
    name: 'Idea Approved Kickoff',
    trigger: 'idea_approved',
    action: 'add_task',
    description: 'Automatically create a follow-up review task whenever an idea is approved or promoted to a project.',
  },
  {
    name: 'Event Prep Reminder',
    trigger: 'event_created',
    action: 'create_reminder',
    description: 'Schedule a smart reminder whenever a new workshop, meeting, or hackathon event is added.',
  },
  {
    name: 'Launch Milestone Celebration',
    trigger: 'project_completed',
    action: 'notify_member',
    description: 'Notify workspace members when any project reaches Completed status.',
  },
  {
    name: 'Deadline Watchdog',
    trigger: 'deadline_approaching',
    action: 'create_reminder',
    description: 'Generate an active follow-up reminder so upcoming submissions are never missed.',
  },
];

export const AutomationCenter: React.FC = () => {
  const { activeWorkspaceId, user, canEdit, canManage, automationRules, pushToast, requestConfirm } = useNexora();

  const [showBuilder, setShowBuilder] = useState(false);
  const [name, setName] = useState('');
  const [trigger, setTrigger] = useState('idea_approved');
  const [action, setAction] = useState('create_reminder');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);
  const [runningRuleId, setRunningRuleId] = useState<string | null>(null);

  const triggerLabel = (val: string) => TRIGGER_OPTIONS.find((t) => t.value === val)?.label || val;
  const actionLabel = (val: string) => ACTION_OPTIONS.find((a) => a.value === val)?.label || val;

  const createRule = async (payload: { name: string; trigger: string; action: string; description: string }) => {
    if (!activeWorkspaceId || !user || !canEdit) return;
    setSaving(true);
    const ruleId = makeId('aut');
    try {
      await setDoc(doc(db, 'workspaces', activeWorkspaceId, 'automationRules', ruleId), {
        workspaceId: activeWorkspaceId,
        name: clampStr(payload.name, 140),
        trigger: clampStr(payload.trigger, 80),
        action: clampStr(payload.action, 80),
        description: clampStr(payload.description, 400),
        enabled: true,
        runCount: 0,
        createdBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await logActivity(activeWorkspaceId, user, 'created automation rule', 'automation', payload.name);
      pushToast(`Automation "${payload.name}" activated.`, 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `workspaces/${activeWorkspaceId}/automationRules/${ruleId}`);
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    await createRule({ name: name.trim(), trigger, action, description: description.trim() });
    setName('');
    setDescription('');
    setShowBuilder(false);
  };

  const toggleRule = async (rule: AutomationRule) => {
    if (!activeWorkspaceId || !canEdit) return;
    try {
      await updateDoc(doc(db, 'workspaces', activeWorkspaceId, 'automationRules', rule.id), {
        enabled: !rule.enabled,
        updatedAt: serverTimestamp(),
      });
      pushToast(rule.enabled ? `Paused "${rule.name}".` : `Enabled "${rule.name}".`, 'info');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `workspaces/${activeWorkspaceId}/automationRules/${rule.id}`);
    }
  };

  const runRuleNow = async (rule: AutomationRule) => {
    if (!activeWorkspaceId || !user || !canEdit) return;
    if (!rule.enabled) {
      pushToast('Enable this rule before running a test.', 'info');
      return;
    }
    setRunningRuleId(rule.id);
    try {
      await triggerWorkspaceAutomations(activeWorkspaceId, user, rule.trigger, {
        title: `Manual test · ${rule.name}`,
        relatedTab: 'automation',
        onlyRuleId: rule.id,
      });
      pushToast(`Executed "${rule.name}" automation action.`, 'success');
    } catch {
      pushToast('Failed to run automation test.', 'error');
    } finally {
      setRunningRuleId(null);
    }
  };

  const deleteRule = (rule: AutomationRule) => {
    if (!activeWorkspaceId || !canManage) return;
    requestConfirm({
      title: `Delete automation "${rule.name}"?`,
      description: 'This rule will stop running automatically for workspace triggers. Previously created tasks or reminders remain untouched.',
      confirmLabel: 'Delete Rule',
      destructive: true,
      onConfirm: async () => {
        try {
          await deleteDoc(doc(db, 'workspaces', activeWorkspaceId, 'automationRules', rule.id));
          pushToast('Automation rule removed.', 'info');
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `workspaces/${activeWorkspaceId}/automationRules/${rule.id}`);
        }
      },
    });
  };

  const activeCount = automationRules.filter((r) => r.enabled).length;
  const totalRuns = automationRules.reduce((sum, r) => sum + (r.runCount || 0), 0);

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-neutral-200 dark:border-white/10 pb-6">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold text-neutral-900 dark:text-white">
            Workflow Automation Center
          </h1>
          <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-1">
            Automate reminders, follow-up tasks, and workspace alerts when key events occur.
          </p>
        </div>
        <div className="flex items-center gap-6">
          <div className="text-right">
            <div className="font-mono text-xl font-semibold text-neutral-900 dark:text-white tabular-nums">
              {activeCount}/{automationRules.length}
            </div>
            <div className="text-xs text-neutral-500 dark:text-neutral-400">Active Rules</div>
          </div>
          <div className="text-right">
            <div className="font-mono text-xl font-semibold text-neutral-900 dark:text-white tabular-nums">
              {totalRuns}
            </div>
            <div className="text-xs text-neutral-500 dark:text-neutral-400">Total Runs</div>
          </div>
          {canEdit && (
            <button
              onClick={() => setShowBuilder((v) => !v)}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-md text-white transition-colors cursor-pointer"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              <Plus className="w-4 h-4" />
              New Rule
            </button>
          )}
        </div>
      </div>

      {/* Rule Builder */}
      {showBuilder && canEdit && (
        <form
          onSubmit={handleSubmit}
          className="border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#10131A] p-6 rounded-md space-y-5"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-medium text-neutral-900 dark:text-white">
              Create Automation Rule
            </h2>
            <button
              type="button"
              onClick={() => setShowBuilder(false)}
              className="text-xs text-neutral-500 hover:text-neutral-900 dark:hover:text-white cursor-pointer"
            >
              Cancel
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-300 mb-1.5">
                Rule Name
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Auto-remind on new hackathon event"
                className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0B0D11] border border-neutral-200 dark:border-white/10 text-neutral-900 dark:text-white focus:outline-none focus:border-[var(--accent)]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-300 mb-1.5">
                WHEN (Trigger)
              </label>
              <select
                value={trigger}
                onChange={(e) => setTrigger(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0B0D11] border border-neutral-200 dark:border-white/10 text-neutral-900 dark:text-white focus:outline-none focus:border-[var(--accent)]"
              >
                {TRIGGER_OPTIONS.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-300 mb-1.5">
                THEN (Action)
              </label>
              <select
                value={action}
                onChange={(e) => setAction(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0B0D11] border border-neutral-200 dark:border-white/10 text-neutral-900 dark:text-white focus:outline-none focus:border-[var(--accent)]"
              >
                {ACTION_OPTIONS.map((a) => (
                  <option key={a.value} value={a.value}>
                    {a.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-300 mb-1.5">
                Notes (Optional)
              </label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe why this workflow exists for your team..."
                className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0B0D11] border border-neutral-200 dark:border-white/10 text-neutral-900 dark:text-white focus:outline-none focus:border-[var(--accent)]"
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
              {saving ? 'Saving...' : 'Save & Activate Rule'}
            </button>
          </div>
        </form>
      )}

      {/* Active Rules List */}
      <section className="space-y-3">
        <h2 className="font-display text-sm font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
          Workspace Rules
        </h2>

        {automationRules.length === 0 ? (
          <div className="border border-dashed border-neutral-300 dark:border-white/15 rounded-md p-10 text-center">
            <Workflow className="w-8 h-8 mx-auto text-neutral-400 mb-3" />
            <p className="text-sm font-medium text-neutral-800 dark:text-neutral-200">
              No automation rules configured yet
            </p>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
              Create a custom rule above or activate one of the starter templates below.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-neutral-200 dark:divide-white/10 border border-neutral-200 dark:border-white/10 rounded-md bg-white dark:bg-[#10131A]">
            {automationRules.map((rule) => (
              <div
                key={rule.id}
                className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex items-center gap-3 flex-wrap">
                    <span className="font-medium text-neutral-900 dark:text-white">{rule.name}</span>
                    <span className="text-xs font-mono text-neutral-500 dark:text-neutral-400">
                      {rule.enabled ? 'Active' : 'Paused'} · {rule.runCount || 0} runs
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-neutral-600 dark:text-neutral-300">
                    <span className="font-mono text-neutral-500 dark:text-neutral-400">WHEN</span>
                    <span>{triggerLabel(rule.trigger)}</span>
                    <ArrowRight className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                    <span className="font-mono text-neutral-500 dark:text-neutral-400">THEN</span>
                    <span style={{ color: 'var(--accent)' }}>{actionLabel(rule.action)}</span>
                  </div>
                  {rule.description && (
                    <p className="text-xs text-neutral-500 dark:text-neutral-400">{rule.description}</p>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {canEdit && (
                    <>
                      <button
                        onClick={() => runRuleNow(rule)}
                        disabled={runningRuleId === rule.id || !rule.enabled}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-neutral-200 dark:border-white/10 text-neutral-700 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-white/5 disabled:opacity-40 cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5" />
                        {runningRuleId === rule.id ? 'Running...' : 'Test Run'}
                      </button>
                      <button
                        onClick={() => toggleRule(rule)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-neutral-200 dark:border-white/10 text-neutral-700 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-white/5 cursor-pointer"
                      >
                        <Power className="w-3.5 h-3.5" />
                        {rule.enabled ? 'Pause' : 'Enable'}
                      </button>
                    </>
                  )}
                  {canManage && (
                    <button
                      onClick={() => deleteRule(rule)}
                      className="p-1.5 rounded-md text-neutral-400 hover:text-red-500 hover:bg-red-500/10 cursor-pointer"
                      title="Delete automation"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Starter Templates */}
      {canEdit && (
        <section className="space-y-3">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            <h2 className="font-display text-sm font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
              One-Click Starter Automations
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {TEMPLATES.map((tpl) => {
              const exists = automationRules.some(
                (r) => r.trigger === tpl.trigger && r.action === tpl.action
              );
              return (
                <div
                  key={tpl.name}
                  className="p-5 rounded-md border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#10131A] flex flex-col justify-between gap-4"
                >
                  <div>
                    <div className="font-medium text-neutral-900 dark:text-white">{tpl.name}</div>
                    <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1 leading-relaxed">
                      {tpl.description}
                    </p>
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-neutral-100 dark:border-white/5">
                    <span className="text-xs font-mono text-neutral-500 dark:text-neutral-400">
                      {tpl.trigger} → {tpl.action}
                    </span>
                    <button
                      onClick={() => createRule(tpl)}
                      disabled={saving || exists}
                      className="text-xs font-medium px-3 py-1.5 rounded-md border border-neutral-200 dark:border-white/10 text-neutral-800 dark:text-white hover:bg-neutral-100 dark:hover:bg-white/5 disabled:opacity-40 cursor-pointer"
                    >
                      {exists ? 'Installed' : 'Install'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
};
