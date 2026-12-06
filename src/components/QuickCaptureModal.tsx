import React, { useState } from 'react';
import { doc, setDoc, serverTimestamp } from 'firebase/firestore';
import { Lightbulb, X } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { clampStr, logActivity, makeId } from '../lib/workspaceService';
import { useNexora } from '../context/NexoraContext';
import type { PriorityLevel } from '../types/nexora';

const IDEA_CATEGORIES = [
  'AI',
  'Web',
  'Mobile',
  'Software',
  'Automation',
  'Startup',
  'Research',
  'College Projects',
  'Business',
  'Other',
];

export const QuickCaptureModal: React.FC = () => {
  const { quickCaptureOpen, setQuickCaptureOpen, activeWorkspaceId, user, canEdit, pushToast } = useNexora();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('AI');
  const [priority, setPriority] = useState<PriorityLevel>('Medium');
  const [tagsRaw, setTagsRaw] = useState('');
  const [saving, setSaving] = useState(false);

  if (!quickCaptureOpen) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspaceId || !user || !canEdit || !title.trim()) return;
    setSaving(true);
    const ideaId = makeId('idea');
    const path = `workspaces/${activeWorkspaceId}/ideas/${ideaId}`;
    const tags = tagsRaw
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean)
      .slice(0, 8);

    try {
      await setDoc(doc(db, 'workspaces', activeWorkspaceId, 'ideas', ideaId), {
        workspaceId: activeWorkspaceId,
        title: clampStr(title, 160),
        description: clampStr(description, 3000),
        category,
        tags,
        priority,
        status: 'New',
        authorId: user.uid,
        authorName: clampStr(user.displayName || user.email?.split('@')[0] || 'Member', 120),
        votesCount: 1,
        voterIds: [user.uid],
        implementationPlan: '',
        createdBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await logActivity(activeWorkspaceId, user, 'captured idea', 'idea', title.trim());
      pushToast('Idea saved to Idea Bank.', 'success');
      setTitle('');
      setDescription('');
      setTagsRaw('');
      setQuickCaptureOpen(false);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-xs p-4">
      <div className="w-full max-w-lg rounded-lg border border-neutral-200 dark:border-[#262C3C] bg-white dark:bg-[#12151C] p-6 shadow-2xl">
        <div className="flex items-center justify-between pb-4 border-b border-neutral-200 dark:border-[#222633]">
          <div className="flex items-center gap-2.5">
            <Lightbulb className="w-4 h-4 text-[#A3E635]" />
            <h3 className="font-display text-base font-semibold text-neutral-900 dark:text-white">
              Quick Idea Capture
            </h3>
          </div>
          <button
            onClick={() => setQuickCaptureOpen(false)}
            className="p-1 text-neutral-400 hover:text-neutral-900 dark:hover:text-white cursor-pointer"
            aria-label="Close quick capture"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {!canEdit ? (
          <p className="mt-4 text-sm text-neutral-500">
            Your workspace role is Viewer. Ask an Admin or Owner for Editor access to capture new ideas.
          </p>
        ) : (
          <form onSubmit={handleSave} className="mt-4 space-y-4">
            <div>
              <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1">
                Idea title
              </label>
              <input
                type="text"
                autoFocus
                required
                maxLength={160}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Automated GitHub PR reviewer for hackathon repos"
                className="w-full px-3.5 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C] text-neutral-900 dark:text-white focus:outline-none focus:border-[var(--accent)]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1">
                Core concept &amp; notes
              </label>
              <textarea
                rows={3}
                maxLength={3000}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="What problem does it solve, who is it for, and why now?"
                className="w-full px-3.5 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C] text-neutral-900 dark:text-white focus:outline-none focus:border-[var(--accent)]"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1">
                  Category
                </label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C] text-neutral-900 dark:text-white focus:outline-none focus:border-[var(--accent)]"
                >
                  {IDEA_CATEGORIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1">
                  Priority
                </label>
                <select
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as PriorityLevel)}
                  className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C] text-neutral-900 dark:text-white focus:outline-none focus:border-[var(--accent)]"
                >
                  <option value="Low">Low</option>
                  <option value="Medium">Medium</option>
                  <option value="High">High</option>
                  <option value="Critical">Critical</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1">
                Tags (comma separated)
              </label>
              <input
                type="text"
                value={tagsRaw}
                onChange={(e) => setTagsRaw(e.target.value)}
                placeholder="gemini, react, cli"
                className="w-full px-3.5 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C] text-neutral-900 dark:text-white focus:outline-none focus:border-[var(--accent)]"
              />
            </div>

            <div className="pt-2 flex items-center justify-between">
              <span className="text-xs font-mono text-neutral-500">Shortcut: Alt + I</span>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setQuickCaptureOpen(false)}
                  className="px-4 py-2 text-xs font-medium rounded-md border border-neutral-300 dark:border-[#2B3140] text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-[#1B202C] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving || !title.trim()}
                  className="px-4 py-2 text-xs font-medium rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white transition-colors cursor-pointer disabled:opacity-60"
                >
                  {saving ? 'Saving...' : 'Save Idea'}
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
