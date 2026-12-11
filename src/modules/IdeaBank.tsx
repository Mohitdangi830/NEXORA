import React, { useMemo, useState } from 'react';
import { doc, updateDoc, deleteDoc, serverTimestamp } from 'firebase/firestore';
import {
  Plus,
  ThumbsUp,
  Rocket,
  Sparkles,
  Trash2,
  ArrowRight,
  LayoutGrid,
  List,
  X,
  ExternalLink,
  Edit3,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { clampStr, convertIdeaToProject, logActivity, toLocalDateIso, triggerWorkspaceAutomations } from '../lib/workspaceService';
import { useNexora } from '../context/NexoraContext';
import { CommentsPanel } from '../components/CommentsPanel';
import type { Idea, IdeaStatus, PriorityLevel } from '../types/nexora';

const STATUSES: IdeaStatus[] = [
  'New',
  'Under Discussion',
  'Approved',
  'In Development',
  'Completed',
  'Rejected',
  'Archived',
];

interface ExpandedIdeaPlan {
  productConcept?: string;
  mvpPlan?: string;
  complexity?: string;
  suggestedTechnologies?: string[];
  milestones?: Array<{ title: string; targetOffsetDays?: number }>;
  starterTasks?: Array<{ title: string; priority?: string }>;
}

export const IdeaBank: React.FC = () => {
  const {
    activeWorkspaceId,
    user,
    canEdit,
    canManage,
    ideas,
    opportunities,
    setQuickCaptureOpen,
    setActiveTab,
    setSelectedProjectId,
    pushToast,
    requestConfirm,
  } = useNexora();

  const [viewMode, setViewMode] = useState<'board' | 'list'>('board');
  const [statusFilter, setStatusFilter] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedIdea, setSelectedIdea] = useState<Idea | null>(null);

  // Gemini AI expansion state
  const [expandingId, setExpandingId] = useState<string | null>(null);
  const [aiPlan, setAiPlan] = useState<ExpandedIdeaPlan | null>(null);

  // Convert to Project modal state
  const [convertTarget, setConvertTarget] = useState<Idea | null>(null);
  const [convertDeadline, setConvertDeadline] = useState(() => {
    const d = new Date(Date.now() + 30 * 86400000);
    return toLocalDateIso(d);
  });
  const [converting, setConverting] = useState(false);

  // Edit Idea modal state
  const [editTarget, setEditTarget] = useState<Idea | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editCategory, setEditCategory] = useState('AI');
  const [editPriority, setEditPriority] = useState<PriorityLevel>('Medium');
  const [editTagsRaw, setEditTagsRaw] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const liveSelected = useMemo(
    () => (selectedIdea ? ideas.find((i) => i.id === selectedIdea.id) ?? null : null),
    [selectedIdea, ideas]
  );

  const filtered = useMemo(() => {
    return ideas.filter((idea) => {
      if (statusFilter !== 'All' && idea.status !== statusFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const hay = `${idea.title} ${idea.description || ''} ${idea.category} ${(idea.tags || []).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [ideas, statusFilter, searchQuery]);

  const handleToggleVote = async (idea: Idea) => {
    if (!activeWorkspaceId || !user) return;
    const voters = idea.voterIds || [];
    const hasVoted = voters.includes(user.uid);
    const nextVoters = hasVoted ? voters.filter((v) => v !== user.uid) : [...voters, user.uid].slice(0, 50);
    const nextCount = Math.max(0, nextVoters.length);
    try {
      await updateDoc(doc(db, 'workspaces', activeWorkspaceId, 'ideas', idea.id), {
        voterIds: nextVoters,
        votesCount: nextCount,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `workspaces/${activeWorkspaceId}/ideas/${idea.id}`);
    }
  };

  const openEditIdea = (idea: Idea) => {
    setEditTarget(idea);
    setEditTitle(idea.title);
    setEditDescription(idea.description || '');
    setEditCategory(idea.category || 'AI');
    setEditPriority(idea.priority || 'Medium');
    setEditTagsRaw((idea.tags || []).join(', '));
  };

  const handleSaveEditIdea = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspaceId || !user || !canEdit || !editTarget || !editTitle.trim()) return;
    setSavingEdit(true);
    try {
      const tags = editTagsRaw.split(',').map((t) => t.trim()).filter(Boolean).slice(0, 8);
      await updateDoc(doc(db, 'workspaces', activeWorkspaceId, 'ideas', editTarget.id), {
        title: clampStr(editTitle, 160),
        description: clampStr(editDescription, 3000),
        category: clampStr(editCategory, 60),
        priority: editPriority,
        tags,
        updatedAt: serverTimestamp(),
      });
      await logActivity(activeWorkspaceId, user, 'edited idea', 'idea', editTitle.trim());
      setEditTarget(null);
      pushToast('Idea updated.', 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `workspaces/${activeWorkspaceId}/ideas/${editTarget.id}`);
    } finally {
      setSavingEdit(false);
    }
  };

  const handleStatusChange = async (idea: Idea, nextStatus: IdeaStatus) => {
    if (!activeWorkspaceId || !user || !canEdit) return;
    try {
      await updateDoc(doc(db, 'workspaces', activeWorkspaceId, 'ideas', idea.id), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
      await logActivity(activeWorkspaceId, user, `moved idea to ${nextStatus}`, 'idea', idea.title);
      if (nextStatus === 'Approved' && idea.status !== 'Approved') {
        await triggerWorkspaceAutomations(activeWorkspaceId, user, 'idea_approved', {
          title: idea.title,
          relatedTab: 'ideas',
        });
      }
      pushToast(`Status updated to ${nextStatus}.`, 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `workspaces/${activeWorkspaceId}/ideas/${idea.id}`);
    }
  };

  const handleLinkOpportunity = async (idea: Idea, oppId: string) => {
    if (!activeWorkspaceId || !canEdit) return;
    try {
      await updateDoc(doc(db, 'workspaces', activeWorkspaceId, 'ideas', idea.id), {
        relatedOpportunityId: oppId,
        updatedAt: serverTimestamp(),
      });
      pushToast('Linked idea to hackathon/opportunity.', 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `workspaces/${activeWorkspaceId}/ideas/${idea.id}`);
    }
  };

  const handleExpandWithAI = async (idea: Idea) => {
    if (!user) return;
    setExpandingId(idea.id);
    setAiPlan(null);
    try {
      const idToken = await user.getIdToken();
      const res = await fetch('/api/ai/idea-expand', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          title: idea.title,
          description: idea.description || '',
          category: idea.category,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        pushToast(data.error || 'Gemini AI expansion failed.', 'error');
      } else {
        setAiPlan(data);
        pushToast('Gemini drafted an MVP plan — review before saving.', 'success');
      }
    } catch {
      pushToast('Network error calling NEXORA AI.', 'error');
    } finally {
      setExpandingId(null);
    }
  };

  const handleSaveAiPlanToIdea = async (idea: Idea) => {
    if (!activeWorkspaceId || !aiPlan || !canEdit) return;
    const formatted = [
      `AI Suggestion — Complexity: ${aiPlan.complexity || 'Medium'}`,
      `\nProduct Concept:\n${aiPlan.productConcept || ''}`,
      `\nMVP Plan:\n${aiPlan.mvpPlan || ''}`,
      aiPlan.suggestedTechnologies?.length ? `\nSuggested Stack: ${aiPlan.suggestedTechnologies.join(', ')}` : '',
    ].join('\n');

    try {
      await updateDoc(doc(db, 'workspaces', activeWorkspaceId, 'ideas', idea.id), {
        implementationPlan: clampStr(formatted, 4000),
        updatedAt: serverTimestamp(),
      });
      pushToast('Implementation plan saved to idea.', 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `workspaces/${activeWorkspaceId}/ideas/${idea.id}`);
    }
  };

  const handleConfirmConversion = async () => {
    if (!activeWorkspaceId || !user || !convertTarget) return;
    setConverting(true);
    try {
      const projectId = await convertIdeaToProject(activeWorkspaceId, user, convertTarget, {
        targetDeadline: convertDeadline,
        technologies: aiPlan?.suggestedTechnologies || convertTarget.tags || [],
        milestones: aiPlan?.milestones?.map((m) => ({
          title: m.title,
          dueDate: convertDeadline,
        })),
        starterTasks: aiPlan?.starterTasks?.map((t) => ({
          title: t.title,
          priority: (['Low', 'Medium', 'High', 'Critical'].includes(t.priority || '')
            ? t.priority
            : 'Medium') as PriorityLevel,
        })),
      });
      setConvertTarget(null);
      setSelectedIdea(null);
      setAiPlan(null);
      pushToast('Idea converted into a full Project Workspace with milestones and tasks!', 'success');
      setSelectedProjectId(projectId);
      setActiveTab('projects');
    } catch (err) {
      console.error('Idea conversion failed:', err);
      pushToast('Failed to convert idea to project. Please retry.', 'error');
    } finally {
      setConverting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold text-neutral-900 dark:text-white">
            Idea Bank &amp; Idea-to-Product Lifecycle
          </h1>
          <p className="text-sm text-neutral-500 mt-1">
            Idea → Discussion → Approval → Project → Tasks → Completion → Portfolio.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setQuickCaptureOpen(true)}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Quick Capture Idea
        </button>
      </div>

      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-neutral-200 dark:border-[#222633]">
        <div className="flex items-center gap-1 p-1 rounded-md bg-neutral-200/70 dark:bg-[#12151C] border border-neutral-200 dark:border-[#222633]">
          <button
            type="button"
            onClick={() => setViewMode('board')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded cursor-pointer ${
              viewMode === 'board' ? 'bg-white dark:bg-[#1E2332] text-neutral-900 dark:text-white' : 'text-neutral-500'
            }`}
          >
            <LayoutGrid className="w-3.5 h-3.5" /> Board
          </button>
          <button
            type="button"
            onClick={() => setViewMode('list')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded cursor-pointer ${
              viewMode === 'list' ? 'bg-white dark:bg-[#1E2332] text-neutral-900 dark:text-white' : 'text-neutral-500'
            }`}
          >
            <List className="w-3.5 h-3.5" /> List
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search ideas, tags..."
            className="px-3 py-1.5 text-xs rounded-md bg-white dark:bg-[#12151C] border border-neutral-300 dark:border-[#262C3C] text-neutral-900 dark:text-white"
          />
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-1.5 text-xs rounded-md bg-white dark:bg-[#12151C] border border-neutral-300 dark:border-[#262C3C] text-neutral-900 dark:text-white"
          >
            <option value="All">All stages</option>
            {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
      </div>

      {/* Main Content */}
      {filtered.length === 0 ? (
        <div className="py-16 text-center border border-dashed border-neutral-300 dark:border-[#262C3C] rounded-lg">
          <p className="text-sm font-medium text-neutral-900 dark:text-white">No ideas saved yet.</p>
          <p className="mt-1 text-xs text-neutral-500">
            Press Alt + I or click Quick Capture to log a concept in seconds.
          </p>
        </div>
      ) : (
        <div className={viewMode === 'board' ? 'grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5' : 'divide-y divide-neutral-200 dark:divide-[#222633] border border-neutral-200 dark:border-[#222633] rounded-lg bg-white dark:bg-[#12151C]'}>
          {filtered.map((idea) => {
            const voted = (idea.voterIds || []).includes(user?.uid || '');
            return (
              <div
                key={idea.id}
                className={
                  viewMode === 'board'
                    ? 'p-5 rounded-lg border border-neutral-200 dark:border-[#222633] bg-white dark:bg-[#12151C] hover:border-[var(--accent)] transition-colors flex flex-col justify-between gap-4'
                    : 'p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-neutral-50 dark:hover:bg-[#171B26]'
                }
              >
                <div className="min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedIdea(idea);
                      setAiPlan(null);
                    }}
                    className="text-left group cursor-pointer"
                  >
                    <h3 className="font-display text-base font-semibold text-neutral-900 dark:text-white group-hover:text-[var(--accent)] transition-colors">
                      {idea.title}
                    </h3>
                  </button>
                  <div className="mt-1 text-xs text-neutral-500">
                    {idea.category} · {idea.status} · Priority {idea.priority} · by {idea.authorName}
                  </div>
                  {idea.description && (
                    <p className="mt-2 text-xs text-neutral-600 dark:text-neutral-400 line-clamp-2 leading-relaxed">
                      {idea.description}
                    </p>
                  )}
                  {(idea.tags || []).length > 0 && (
                    <div className="mt-2 font-mono text-[11px] text-neutral-500">
                      {idea.tags!.join(' · ')}
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-2 pt-2 sm:pt-0 border-t sm:border-0 border-neutral-100 dark:border-[#1E222E]">
                  <button
                    type="button"
                    onClick={() => handleToggleVote(idea)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-mono rounded-md border transition-colors cursor-pointer ${
                      voted
                        ? 'border-[var(--accent)] bg-[var(--accent-muted)] text-neutral-900 dark:text-white'
                        : 'border-neutral-300 dark:border-[#262C3C] text-neutral-500 hover:text-neutral-900 dark:hover:text-white'
                    }`}
                  >
                    <ThumbsUp className="w-3.5 h-3.5" />
                    {idea.votesCount}
                  </button>

                  {idea.relatedProjectId ? (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedProjectId(idea.relatedProjectId!);
                        setActiveTab('projects');
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#A3E635] hover:underline cursor-pointer"
                    >
                      Open Project <ExternalLink className="w-3 h-3" />
                    </button>
                  ) : (
                    canEdit && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedIdea(idea);
                          setConvertTarget(idea);
                        }}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-neutral-300 dark:border-[#2B3140] text-neutral-800 dark:text-neutral-200 hover:border-[var(--accent)] cursor-pointer whitespace-nowrap"
                      >
                        <Rocket className="w-3.5 h-3.5 text-[var(--accent)]" />
                        Convert
                      </button>
                    )
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Idea Detail Drawer / Modal */}
      {liveSelected && (
        <div className="fixed inset-0 z-40 flex justify-end bg-black/60 backdrop-blur-xs" onClick={() => setSelectedIdea(null)}>
          <div
            className="w-full max-w-2xl h-full overflow-y-auto bg-white dark:bg-[#0E1117] border-l border-neutral-200 dark:border-[#222633] p-6 sm:p-8 space-y-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="text-xs font-mono text-neutral-500">
                  {liveSelected.category} · Priority {liveSelected.priority} · by {liveSelected.authorName}
                </div>
                <h2 className="mt-1 font-display text-2xl font-semibold text-neutral-900 dark:text-white">
                  {liveSelected.title}
                </h2>
              </div>
              <div className="flex items-center gap-1.5">
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => openEditIdea(liveSelected)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded border border-neutral-300 dark:border-[#2B3140] text-neutral-700 dark:text-neutral-200 hover:border-[var(--accent)] cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" /> Edit
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedIdea(null)}
                  className="p-1.5 text-neutral-400 hover:text-neutral-900 dark:hover:text-white cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Lifecycle Stage Selector */}
            <div className="flex flex-wrap items-center justify-between gap-3 py-3 border-y border-neutral-200 dark:border-[#222633]">
              <div className="flex items-center gap-2">
                <label className="text-xs text-neutral-500">Lifecycle Stage:</label>
                <select
                  disabled={!canEdit}
                  value={liveSelected.status}
                  onChange={(e) => handleStatusChange(liveSelected, e.target.value as IdeaStatus)}
                  className="px-2.5 py-1.5 text-xs rounded-md bg-neutral-50 dark:bg-[#12151C] border border-neutral-300 dark:border-[#262C3C] text-neutral-900 dark:text-white"
                >
                  {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleExpandWithAI(liveSelected)}
                  disabled={expandingId === liveSelected.id}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-neutral-300 dark:border-[#2B3140] text-neutral-800 dark:text-neutral-200 hover:border-[var(--accent)] cursor-pointer disabled:opacity-60"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[var(--accent)]" />
                  {expandingId === liveSelected.id ? 'Analyzing...' : 'Expand with Gemini'}
                </button>
                {canEdit && !liveSelected.relatedProjectId && (
                  <button
                    type="button"
                    onClick={() => setConvertTarget(liveSelected)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white cursor-pointer"
                  >
                    <Rocket className="w-3.5 h-3.5" />
                    Convert to Project
                  </button>
                )}
              </div>
            </div>

            <div>
              <h3 className="text-xs font-semibold text-neutral-500 mb-1.5">Concept</h3>
              <p className="text-sm text-neutral-700 dark:text-neutral-300 whitespace-pre-wrap leading-relaxed">
                {liveSelected.description || 'No description provided.'}
              </p>
            </div>

            {/* Connect to Hackathon */}
            {opportunities.length > 0 && canEdit && (
              <div className="flex items-center gap-3 text-xs">
                <span className="text-neutral-500 shrink-0">Connect to Hackathon / Opportunity:</span>
                <select
                  value={liveSelected.relatedOpportunityId || ''}
                  onChange={(e) => handleLinkOpportunity(liveSelected, e.target.value)}
                  className="flex-1 px-2.5 py-1.5 rounded-md bg-neutral-50 dark:bg-[#12151C] border border-neutral-300 dark:border-[#262C3C] text-neutral-900 dark:text-white"
                >
                  <option value="">None</option>
                  {opportunities.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                </select>
              </div>
            )}

            {/* Gemini AI Drafted Expansion (Review Before Saving) */}
            {aiPlan && (
              <div className="p-4 rounded-lg border border-[var(--accent)]/40 bg-[var(--accent-muted)]/40 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-neutral-900 dark:text-white">
                    AI Suggestion · MVP Blueprint (Review Before Saving)
                  </span>
                  <span className="font-mono text-xs text-neutral-500">Complexity: {aiPlan.complexity || 'Medium'}</span>
                </div>
                {aiPlan.productConcept && (
                  <p className="text-xs text-neutral-700 dark:text-neutral-200 leading-relaxed">{aiPlan.productConcept}</p>
                )}
                {aiPlan.mvpPlan && (
                  <p className="text-xs text-neutral-600 dark:text-neutral-300 leading-relaxed">{aiPlan.mvpPlan}</p>
                )}
                {aiPlan.suggestedTechnologies && aiPlan.suggestedTechnologies.length > 0 && (
                  <div className="text-xs font-mono text-neutral-500">
                    Stack: {aiPlan.suggestedTechnologies.join(' · ')}
                  </div>
                )}
                {canEdit && (
                  <div className="flex flex-wrap gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => handleSaveAiPlanToIdea(liveSelected)}
                      className="px-3 py-1.5 text-xs font-medium rounded-md border border-neutral-300 dark:border-[#2B3140] bg-white dark:bg-[#12151C] text-neutral-900 dark:text-white cursor-pointer"
                    >
                      Save Plan to Idea
                    </button>
                    {!liveSelected.relatedProjectId && (
                      <button
                        type="button"
                        onClick={() => setConvertTarget(liveSelected)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-[var(--accent)] text-white cursor-pointer"
                      >
                        Convert with AI Milestones &amp; Tasks <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            {liveSelected.implementationPlan && (
              <div>
                <h3 className="text-xs font-semibold text-neutral-500 mb-1.5">Saved Implementation Plan</h3>
                <p className="text-xs text-neutral-700 dark:text-neutral-300 whitespace-pre-wrap leading-relaxed p-3.5 rounded-md bg-neutral-50 dark:bg-[#12151C] border border-neutral-200 dark:border-[#222633]">
                  {liveSelected.implementationPlan}
                </p>
              </div>
            )}

            <CommentsPanel targetType="idea" targetId={liveSelected.id} targetTitle={liveSelected.title} />

            {(canManage || liveSelected.authorId === user?.uid) && (
              <div className="pt-4 border-t border-neutral-200 dark:border-[#222633] flex justify-end">
                <button
                  type="button"
                  onClick={() =>
                    requestConfirm({
                      title: `Delete idea "${liveSelected.title}"?`,
                      description: 'This permanently deletes the idea from Idea Bank.',
                      confirmLabel: 'Delete Idea',
                      destructive: true,
                      onConfirm: async () => {
                        if (!activeWorkspaceId) return;
                        await deleteDoc(doc(db, 'workspaces', activeWorkspaceId, 'ideas', liveSelected.id));
                        setSelectedIdea(null);
                        pushToast('Idea deleted.', 'info');
                      },
                    })
                  }
                  className="inline-flex items-center gap-1.5 text-xs text-red-500 hover:underline cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Delete Idea
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Convert Idea -> Project Confirmation Modal */}
      {convertTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-md rounded-lg border border-neutral-200 dark:border-[#262C3C] bg-white dark:bg-[#12151C] p-6 space-y-4 shadow-2xl">
            <div className="flex items-center gap-2.5">
              <Rocket className="w-5 h-5 text-[var(--accent)]" />
              <h3 className="font-display text-base font-semibold text-neutral-900 dark:text-white">
                Launch Idea into Project Workspace
              </h3>
            </div>
            <p className="text-xs text-neutral-600 dark:text-neutral-400 leading-relaxed">
              Converting <strong>{convertTarget.title}</strong> will automatically:
              create a linked Project in Project Vault, transfer the concept and implementation plan, generate starter milestones and engineering tasks, and mark this idea as In Development.
            </p>
            <div>
              <label className="block text-xs text-neutral-500 mb-1">Target Project Deadline</label>
              <input
                type="date"
                value={convertDeadline}
                onChange={(e) => setConvertDeadline(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C] text-neutral-900 dark:text-white"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConvertTarget(null)}
                className="px-4 py-2 text-xs rounded-md border border-neutral-300 dark:border-[#2B3140] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={converting}
                onClick={handleConfirmConversion}
                className="px-4 py-2 text-xs font-medium rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white cursor-pointer disabled:opacity-60"
              >
                {converting ? 'Launching...' : 'Approve & Create Project'}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Edit Idea Modal */}
      {editTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <form
            onSubmit={handleSaveEditIdea}
            className="w-full max-w-lg rounded-lg border border-neutral-200 dark:border-[#262C3C] bg-white dark:bg-[#12151C] p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between pb-3 border-b border-neutral-200 dark:border-[#222633]">
              <h3 className="font-display text-base font-semibold text-neutral-900 dark:text-white">Edit Idea</h3>
              <button type="button" onClick={() => setEditTarget(null)} className="p-1 text-neutral-400 hover:text-white cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="block text-xs text-neutral-500 mb-1">Idea Title *</label>
              <input
                type="text"
                required
                maxLength={160}
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C] text-neutral-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-neutral-500 mb-1">Core Concept</label>
              <textarea
                rows={3}
                maxLength={3000}
                value={editDescription}
                onChange={(e) => setEditDescription(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C] text-neutral-900 dark:text-white"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-neutral-500 mb-1">Category</label>
                <input
                  type="text"
                  maxLength={60}
                  value={editCategory}
                  onChange={(e) => setEditCategory(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C] text-neutral-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-neutral-500 mb-1">Priority</label>
                <select
                  value={editPriority}
                  onChange={(e) => setEditPriority(e.target.value as PriorityLevel)}
                  className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C] text-neutral-900 dark:text-white"
                >
                  {(['Low', 'Medium', 'High', 'Critical'] as const).map((p) => (
                    <option key={p} value={p}>{p}</option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs text-neutral-500 mb-1">Tags (comma separated)</label>
              <input
                type="text"
                value={editTagsRaw}
                onChange={(e) => setEditTagsRaw(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C] text-neutral-900 dark:text-white"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                className="px-4 py-2 text-xs rounded-md border border-neutral-300 dark:border-[#2B3140] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingEdit || !editTitle.trim()}
                className="px-4 py-2 text-xs font-medium rounded-md bg-[var(--accent)] text-white cursor-pointer disabled:opacity-60"
              >
                {savingEdit ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
