import React, { useMemo, useState } from 'react';
import { doc, setDoc, deleteDoc, serverTimestamp } from 'firebase/firestore';
import { Sparkles, Upload, CheckSquare, BellPlus, Trash2, FileText, X, Check } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { clampStr, logActivity, makeId } from '../lib/workspaceService';
import { useNexora } from '../context/NexoraContext';
import type { MeetingActionItem, MeetingNoteItem, PriorityLevel } from '../types/nexora';

interface ExtractedMeetingResult {
  summary?: string;
  decisions?: string[];
  actionItems?: MeetingActionItem[];
  followUpReminders?: Array<{ title: string; suggestedDate?: string }>;
}

function toLocalDateTimeInput(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export const MeetingNotesAI: React.FC = () => {
  const { activeWorkspaceId, user, canEdit, canManage, meetingNotes, projects, members, pushToast, requestConfirm } = useNexora();

  const [title, setTitle] = useState('');
  const [meetingDate, setMeetingDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [projectId, setProjectId] = useState('');
  const [rawNotes, setRawNotes] = useState('');

  const [analyzing, setAnalyzing] = useState(false);
  const [draftExtraction, setDraftExtraction] = useState<ExtractedMeetingResult | null>(null);
  const [saving, setSaving] = useState(false);
  const [createdActionKeys, setCreatedActionKeys] = useState<Record<string, boolean>>({});
  const [createdReminderKeys, setCreatedReminderKeys] = useState<Record<string, boolean>>({});
  const [selectedNote, setSelectedNote] = useState<MeetingNoteItem | null>(null);

  const liveSelectedNote = useMemo(
    () => (selectedNote ? meetingNotes.find((n) => n.id === selectedNote.id) ?? null : null),
    [selectedNote, meetingNotes]
  );

  const handleTranscriptUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 500_000) {
      pushToast('Transcript file must be under 500 KB (.txt or .md).', 'error');
      return;
    }
    const text = await file.text();
    setRawNotes(text.slice(0, 15000));
    if (!title) setTitle(file.name.replace(/\.[^.]+$/, ''));
    pushToast(`Loaded transcript from ${file.name}.`, 'info');
  };

  const handleAnalyzeWithGemini = async () => {
    if (!rawNotes.trim() || !user) {
      pushToast('Paste meeting notes or upload a text transcript first.', 'error');
      return;
    }
    setAnalyzing(true);
    try {
      const idToken = await user.getIdToken();
      const res = await fetch('/api/ai/meeting-notes', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          title: title || 'Team Sync',
          rawNotes,
          teamMembers: members.map((m) => m.displayName),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        pushToast(data.error || 'Gemini analysis failed.', 'error');
      } else {
        setDraftExtraction(data);
        setCreatedActionKeys({});
        setCreatedReminderKeys({});
        pushToast('Gemini extracted summary, decisions & tasks — review before saving.', 'success');
      }
    } catch {
      pushToast('Unable to reach AI meeting extraction endpoint.', 'error');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleSaveMeetingNote = async () => {
    if (!activeWorkspaceId || !user || !canEdit || !title.trim() || !rawNotes.trim()) {
      pushToast('Provide a meeting title and notes before saving.', 'error');
      return;
    }
    setSaving(true);
    const noteId = makeId('mtg');
    try {
      await setDoc(doc(db, 'workspaces', activeWorkspaceId, 'meetingNotes', noteId), {
        workspaceId: activeWorkspaceId,
        title: clampStr(title, 160),
        meetingDate: clampStr(meetingDate, 40),
        rawNotes: clampStr(rawNotes, 15000),
        summary: clampStr(draftExtraction?.summary || '', 4000),
        decisions: (draftExtraction?.decisions || []).slice(0, 25),
        actionItems: (draftExtraction?.actionItems || []).slice(0, 30),
        projectId,
        authorId: user.uid,
        authorName: clampStr(user.displayName || user.email?.split('@')[0] || 'Member', 120),
        createdBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await logActivity(activeWorkspaceId, user, 'saved meeting notes', 'meeting', title.trim());
      pushToast('Meeting note saved to workspace.', 'success');
      setTitle('');
      setRawNotes('');
      setDraftExtraction(null);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `workspaces/${activeWorkspaceId}/meetingNotes/${noteId}`);
    } finally {
      setSaving(false);
    }
  };

  const handleCreateTaskFromAction = async (item: MeetingActionItem, key: string, sourceTitle?: string, sourceProjectId?: string) => {
    if (!activeWorkspaceId || !user || !canEdit || createdActionKeys[key]) return;
    const taskId = makeId('tsk');
    const matchedMember = members.find((m) =>
      item.assignee && m.displayName.toLowerCase().includes(item.assignee.toLowerCase())
    );
    const validPriority: PriorityLevel = ['Low', 'Medium', 'High', 'Critical'].includes(item.priority || '')
      ? (item.priority as PriorityLevel)
      : 'Medium';

    try {
      await setDoc(doc(db, 'workspaces', activeWorkspaceId, 'tasks', taskId), {
        workspaceId: activeWorkspaceId,
        title: clampStr(item.title, 180),
        description: `Extracted from meeting "${sourceTitle || title || 'Meeting Notes'}".`,
        taskType: 'Team Meeting',
        assignedTo: matchedMember?.uid || user.uid,
        assignedToName: matchedMember?.displayName || item.assignee || user.displayName || 'Unassigned',
        dueDate: clampStr(item.suggestedDeadline || '', 40),
        priority: validPriority,
        status: 'Todo',
        projectId: sourceProjectId ?? projectId,
        eventId: '',
        checklist: [],
        createdBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setCreatedActionKeys((prev) => ({ ...prev, [key]: true }));
      pushToast(`Created task: "${item.title}"`, 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `workspaces/${activeWorkspaceId}/tasks/${taskId}`);
    }
  };

  const handleCreateReminderFromFollowUp = async (rem: { title: string; suggestedDate?: string }, key: string) => {
    if (!activeWorkspaceId || !user || !canEdit || createdReminderKeys[key]) return;
    const remId = makeId('rem');
    try {
      const defaultTomorrow = toLocalDateTimeInput(new Date(Date.now() + 86400000));
      await setDoc(doc(db, 'workspaces', activeWorkspaceId, 'reminders', remId), {
        workspaceId: activeWorkspaceId,
        title: clampStr(rem.title, 180),
        notes: `Follow-up from meeting "${title || 'Meeting Notes'}".`,
        remindAt: clampStr(rem.suggestedDate ? `${rem.suggestedDate}T09:00` : defaultTomorrow, 60),
        recurrence: 'One-time',
        status: 'Active',
        targetUid: user.uid,
        createdBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setCreatedReminderKeys((prev) => ({ ...prev, [key]: true }));
      pushToast(`Scheduled reminder: "${rem.title}"`, 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `workspaces/${activeWorkspaceId}/reminders/${remId}`);
    }
  };

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-semibold text-neutral-900 dark:text-white">
          AI Meeting Notes
        </h1>
        <p className="text-sm text-neutral-500 mt-1">
          Write notes or upload text transcripts (.txt / .md), let Gemini extract decisions and action items, and review before saving.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Left Composer & Review */}
        <div className="lg:col-span-7 space-y-5">
          <div className="p-5 rounded-lg border border-neutral-200 dark:border-[#222633] bg-white dark:bg-[#12151C] space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs text-neutral-500 mb-1">Meeting Title *</label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Weekly Architecture & Hackathon Sync"
                  className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C]"
                />
              </div>
              <div>
                <label className="block text-xs text-neutral-500 mb-1">Date</label>
                <input
                  type="date"
                  value={meetingDate}
                  onChange={(e) => setMeetingDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C]"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <select
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                className="px-3 py-1.5 text-xs rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C]"
              >
                <option value="">Link to project (optional)</option>
                {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>

              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-md border border-neutral-300 dark:border-[#2B3140] cursor-pointer hover:border-[var(--accent)]">
                <Upload className="w-3.5 h-3.5" />
                <span>Upload Transcript (.txt / .md)</span>
                <input type="file" accept=".txt,.md,.vtt,.srt" onChange={handleTranscriptUpload} className="hidden" />
              </label>
            </div>

            <textarea
              rows={8}
              maxLength={15000}
              value={rawNotes}
              onChange={(e) => setRawNotes(e.target.value)}
              placeholder="Paste discussion notes or meeting transcript here..."
              className="w-full px-3.5 py-2.5 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C] leading-relaxed"
            />

            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={handleAnalyzeWithGemini}
                disabled={analyzing || !rawNotes.trim()}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-md border border-[var(--accent)] text-[var(--accent)] hover:bg-[var(--accent-muted)] cursor-pointer disabled:opacity-50"
              >
                <Sparkles className="w-3.5 h-3.5" />
                {analyzing ? 'Extracting with Gemini...' : 'Extract Summary & Tasks'}
              </button>

              {canEdit && (
                <button
                  type="button"
                  onClick={handleSaveMeetingNote}
                  disabled={saving || !title.trim() || !rawNotes.trim()}
                  className="px-4 py-2 text-xs font-medium rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white cursor-pointer disabled:opacity-50"
                >
                  {saving ? 'Saving...' : 'Approve & Save Notes'}
                </button>
              )}
            </div>
          </div>

          {/* Review AI Extractions Before Saving */}
          {draftExtraction && (
            <div className="p-5 rounded-lg border border-[var(--accent)]/40 bg-[var(--accent-muted)]/30 space-y-4">
              <div className="text-xs font-semibold text-neutral-900 dark:text-white">
                AI Suggestion — Review Extracted Summary, Decisions &amp; Action Items
              </div>

              {draftExtraction.summary && (
                <div>
                  <h4 className="text-xs font-medium text-neutral-500 mb-1">Summary</h4>
                  <p className="text-sm text-neutral-800 dark:text-neutral-200 leading-relaxed">{draftExtraction.summary}</p>
                </div>
              )}

              {draftExtraction.decisions && draftExtraction.decisions.length > 0 && (
                <div>
                  <h4 className="text-xs font-medium text-neutral-500 mb-1">Key Decisions</h4>
                  <ul className="list-disc list-inside text-xs text-neutral-700 dark:text-neutral-300 space-y-1">
                    {draftExtraction.decisions.map((d, i) => <li key={i}>{d}</li>)}
                  </ul>
                </div>
              )}

              {draftExtraction.actionItems && draftExtraction.actionItems.length > 0 && (
                <div>
                  <h4 className="text-xs font-medium text-neutral-500 mb-2">Suggested Action Items</h4>
                  <div className="space-y-2">
                    {draftExtraction.actionItems.map((item, i) => (
                      <div key={i} className="flex items-center justify-between gap-3 py-2 border-b border-neutral-200/60 dark:border-[#222633] text-xs">
                        <div className="min-w-0">
                          <div className="font-medium text-neutral-900 dark:text-white">{item.title}</div>
                          <div className="text-neutral-500">
                            Assignee: {item.assignee || 'Unassigned'} · Due: {item.suggestedDeadline || 'TBD'} · {item.priority || 'Medium'}
                          </div>
                        </div>
                        {canEdit && (
                          <button
                            type="button"
                            disabled={Boolean(createdActionKeys[`draft:${i}`])}
                            onClick={() => handleCreateTaskFromAction(item, `draft:${i}`)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded shrink-0 ${
                              createdActionKeys[`draft:${i}`]
                                ? 'bg-emerald-500/15 text-emerald-500 cursor-default'
                                : 'bg-[var(--accent)] text-white cursor-pointer'
                            }`}
                          >
                            {createdActionKeys[`draft:${i}`] ? <Check className="w-3 h-3" /> : <CheckSquare className="w-3 h-3" />}
                            {createdActionKeys[`draft:${i}`] ? 'Added' : 'Add Task'}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {draftExtraction.followUpReminders && draftExtraction.followUpReminders.length > 0 && (
                <div>
                  <h4 className="text-xs font-medium text-neutral-500 mb-2">Suggested Follow-Up Reminders</h4>
                  <div className="space-y-2">
                    {draftExtraction.followUpReminders.map((rem, i) => (
                      <div key={i} className="flex items-center justify-between gap-3 text-xs">
                        <span>{rem.title} ({rem.suggestedDate || 'Tomorrow'})</span>
                        {canEdit && (
                          <button
                            type="button"
                            disabled={Boolean(createdReminderKeys[`draft:${i}`])}
                            onClick={() => handleCreateReminderFromFollowUp(rem, `draft:${i}`)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded border shrink-0 ${
                              createdReminderKeys[`draft:${i}`]
                                ? 'border-emerald-500/40 text-emerald-500 cursor-default'
                                : 'border-neutral-300 dark:border-[#2B3140] cursor-pointer'
                            }`}
                          >
                            {createdReminderKeys[`draft:${i}`] ? <Check className="w-3 h-3" /> : <BellPlus className="w-3 h-3" />}
                            {createdReminderKeys[`draft:${i}`] ? 'Scheduled' : 'Add Reminder'}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right Archive of Saved Meeting Notes */}
        <div className="lg:col-span-5 space-y-4 lg:border-l lg:border-neutral-200 dark:lg:border-[#222633] lg:pl-7">
          <div className="flex items-center gap-2">
            <FileText className="w-4 h-4 text-[#22D3EE]" />
            <h2 className="font-display text-lg font-semibold text-neutral-900 dark:text-white">
              Saved Meeting Notes ({meetingNotes.length})
            </h2>
          </div>

          {meetingNotes.length === 0 ? (
            <p className="text-xs text-neutral-500">No meeting notes saved yet.</p>
          ) : (
            <div className="space-y-4">
              {meetingNotes.map((n) => (
                <article
                  key={n.id}
                  onClick={() => setSelectedNote(n)}
                  className="p-4 rounded-lg border border-neutral-200 dark:border-[#222633] bg-white dark:bg-[#12151C] hover:border-[var(--accent)] transition-colors space-y-2 cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="font-medium text-sm text-neutral-900 dark:text-white">{n.title}</h3>
                      <div className="text-[11px] font-mono text-neutral-500">
                        {n.meetingDate} · by {n.authorName}
                      </div>
                    </div>
                    {(canManage || n.authorId === user?.uid) && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          requestConfirm({
                            title: `Delete meeting note "${n.title}"?`,
                            description: 'This permanently deletes the saved meeting summary and transcript.',
                            confirmLabel: 'Delete Note',
                            destructive: true,
                            onConfirm: async () => {
                              if (!activeWorkspaceId) return;
                              try {
                                await deleteDoc(doc(db, 'workspaces', activeWorkspaceId, 'meetingNotes', n.id));
                                if (selectedNote?.id === n.id) setSelectedNote(null);
                                pushToast('Meeting note deleted.', 'info');
                              } catch (err) {
                                handleFirestoreError(err, OperationType.DELETE, `workspaces/${activeWorkspaceId}/meetingNotes/${n.id}`);
                              }
                            },
                          });
                        }}
                        className="p-1 text-neutral-400 hover:text-red-500 cursor-pointer"
                        aria-label="Delete note"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  {n.summary && (
                    <p className="text-xs text-neutral-600 dark:text-neutral-300 leading-relaxed line-clamp-3">{n.summary}</p>
                  )}
                  <div className="text-[11px] text-neutral-500">
                    Decisions: {(n.decisions || []).length} · Action items: {(n.actionItems || []).length} · Click to inspect
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Saved Meeting Note Detail Drawer */}
      {liveSelectedNote && (
        <div className="fixed inset-0 z-40 flex justify-end bg-black/60" onClick={() => setSelectedNote(null)}>
          <div
            className="w-full max-w-xl h-full overflow-y-auto bg-white dark:bg-[#0E1117] border-l border-neutral-200 dark:border-[#222633] p-6 space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="text-xs font-mono text-neutral-500">
                  {liveSelectedNote.meetingDate} · by {liveSelectedNote.authorName}
                </div>
                <h2 className="mt-1 font-display text-2xl font-semibold text-neutral-900 dark:text-white">
                  {liveSelectedNote.title}
                </h2>
              </div>
              <button type="button" onClick={() => setSelectedNote(null)} className="p-1 text-neutral-400 hover:text-white cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            {liveSelectedNote.summary && (
              <div className="space-y-1">
                <h3 className="text-xs font-semibold text-neutral-500 uppercase tracking-wider">Summary</h3>
                <p className="text-sm text-neutral-800 dark:text-neutral-200 leading-relaxed whitespace-pre-wrap">
                  {liveSelectedNote.summary}
                </p>
              </div>
            )}

            {(liveSelectedNote.decisions || []).length > 0 && (
              <div className="space-y-1.5 pt-3 border-t border-neutral-200 dark:border-[#222633]">
                <h3 className="text-xs font-semibold text-neutral-500 uppercase tracking-wider">Key Decisions</h3>
                <ul className="list-disc list-inside text-xs text-neutral-700 dark:text-neutral-300 space-y-1">
                  {liveSelectedNote.decisions!.map((d, idx) => <li key={idx}>{d}</li>)}
                </ul>
              </div>
            )}

            {(liveSelectedNote.actionItems || []).length > 0 && (
              <div className="space-y-2 pt-3 border-t border-neutral-200 dark:border-[#222633]">
                <h3 className="text-xs font-semibold text-neutral-500 uppercase tracking-wider">Action Items</h3>
                <div className="space-y-2">
                  {liveSelectedNote.actionItems!.map((item, idx) => {
                    const key = `${liveSelectedNote.id}:${idx}`;
                    const added = Boolean(createdActionKeys[key]);
                    return (
                      <div key={idx} className="flex items-center justify-between gap-3 py-2 border-b border-neutral-200/60 dark:border-[#1E222E] text-xs">
                        <div className="min-w-0">
                          <div className="font-medium text-neutral-900 dark:text-white">{item.title}</div>
                          <div className="text-neutral-500">
                            {item.assignee || 'Unassigned'} · Due: {item.suggestedDeadline || 'TBD'} · {item.priority || 'Medium'}
                          </div>
                        </div>
                        {canEdit && (
                          <button
                            type="button"
                            disabled={added}
                            onClick={() => handleCreateTaskFromAction(item, key, liveSelectedNote.title, liveSelectedNote.projectId || '')}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded shrink-0 ${
                              added ? 'bg-emerald-500/15 text-emerald-500 cursor-default' : 'bg-[var(--accent)] text-white cursor-pointer'
                            }`}
                          >
                            {added ? <Check className="w-3 h-3" /> : <CheckSquare className="w-3 h-3" />}
                            {added ? 'Added' : 'Add Task'}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="space-y-1.5 pt-3 border-t border-neutral-200 dark:border-[#222633]">
              <h3 className="text-xs font-semibold text-neutral-500 uppercase tracking-wider">Raw Notes / Transcript</h3>
              <pre className="p-3.5 rounded-md bg-neutral-50 dark:bg-[#12151C] border border-neutral-200 dark:border-[#222633] text-xs text-neutral-700 dark:text-neutral-300 whitespace-pre-wrap font-sans leading-relaxed">
                {liveSelectedNote.rawNotes}
              </pre>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
