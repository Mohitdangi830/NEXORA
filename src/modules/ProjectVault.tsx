import React, { useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  onSnapshot,
  query,
  where,
  limit,
  setDoc,
  updateDoc,
  deleteDoc,
  serverTimestamp,
} from 'firebase/firestore';
import {
  Plus,
  LayoutGrid,
  List,
  GanttChart,
  Award,
  ArrowLeft,
  ExternalLink,
  Github,
  BookOpen,
  Trash2,
  Archive,
  CheckCircle2,
  Circle,
  GitBranch,
  Star,
  RefreshCw,
  Edit3,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  clampStr,
  logActivity,
  makeId,
  sanitizeUrl,
  toLocalDateIso,
  triggerWorkspaceAutomations,
} from '../lib/workspaceService';
import { useNexora } from '../context/NexoraContext';
import { CommentsPanel } from '../components/CommentsPanel';
import { PROJECT_COVERS, resolveProjectCover } from '../lib/assets';
import type { PriorityLevel, Project, ProjectMilestone, ProjectStatus } from '../types/nexora';

const STATUSES: ProjectStatus[] = ['Planning', 'Development', 'Testing', 'Completed', 'On Hold', 'Archived'];
const CATEGORIES = ['Software', 'AI & ML', 'Web App', 'Mobile', 'Hardware / IoT', 'Startup', 'Research', 'Hackathon Build'];
const COVER_PRESETS = [...PROJECT_COVERS];

interface GitHubRepoInspectorData {
  name: string;
  fullName: string;
  description: string;
  language: string;
  defaultBranch: string;
  stars: number;
  openIssues: number;
  htmlUrl: string;
  issuesUrl: string;
  pullsUrl: string;
  updatedAt: string;
  recentCommits: Array<{ sha: string; message: string; author: string; date: string; url: string }>;
}

export const ProjectVault: React.FC = () => {
  const {
    activeWorkspaceId,
    user,
    canEdit,
    canManage,
    projects,
    tasks,
    files,
    members,
    selectedProjectId,
    setSelectedProjectId,
    pushToast,
    requestConfirm,
  } = useNexora();

  const [viewMode, setViewMode] = useState<'gallery' | 'list' | 'timeline' | 'portfolio'>('gallery');
  const [statusFilter, setStatusFilter] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [editingProject, setEditingProject] = useState<Project | null>(null);

  // Form state
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('Software');
  const [techRaw, setTechRaw] = useState('');
  const [status, setStatus] = useState<ProjectStatus>('Planning');
  const [priority, setPriority] = useState<PriorityLevel>('Medium');
  const [startDate, setStartDate] = useState(() => toLocalDateIso());
  const [targetDeadline, setTargetDeadline] = useState('');
  const [githubUrl, setGithubUrl] = useState('');
  const [deploymentUrl, setDeploymentUrl] = useState('');
  const [docsUrl, setDocsUrl] = useState('');
  const [notes, setNotes] = useState('');
  const [progress, setProgress] = useState(15);
  const [version, setVersion] = useState('0.1.0');
  const [coverImage, setCoverImage] = useState<string>(COVER_PRESETS[0]);
  const [memberIds, setMemberIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  // Project Detail state
  const [milestones, setMilestones] = useState<ProjectMilestone[]>([]);
  const [newMilestoneTitle, setNewMilestoneTitle] = useState('');
  const [newMilestoneDue, setNewMilestoneDue] = useState('');
  const [repoInfo, setRepoInfo] = useState<GitHubRepoInspectorData | null>(null);
  const [repoLoading, setRepoLoading] = useState(false);
  const [repoError, setRepoError] = useState<string | null>(null);

  const selectedProject = useMemo(
    () => projects.find((p) => p.id === selectedProjectId) ?? null,
    [projects, selectedProjectId]
  );

  // Load milestones when inside project workspace
  useEffect(() => {
    if (!activeWorkspaceId || !selectedProjectId) {
      setMilestones([]);
      return;
    }
    const q = query(
      collection(db, 'workspaces', activeWorkspaceId, 'projectMilestones'),
      where('workspaceId', '==', activeWorkspaceId),
      where('projectId', '==', selectedProjectId),
      limit(40)
    );
    return onSnapshot(
      q,
      (snap) => {
        setMilestones(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ProjectMilestone, 'id'>) })));
      },
      (err) => {
        console.warn('Milestones listener error:', err.message);
      }
    );
  }, [activeWorkspaceId, selectedProjectId]);

  // Fetch GitHub repo telemetry when project has a githubUrl
  const loadGitHubInfo = async (url: string) => {
    if (!url.trim()) return;
    setRepoLoading(true);
    setRepoError(null);
    try {
      const res = await fetch(`/api/github/repo-info?url=${encodeURIComponent(url.trim())}`, {
        credentials: 'include',
      });
      const data = await res.json();
      if (!res.ok) {
        setRepoError(data.error || 'Could not inspect repository.');
        setRepoInfo(null);
      } else {
        setRepoInfo(data);
      }
    } catch {
      setRepoError('Network error reaching GitHub inspector.');
    } finally {
      setRepoLoading(false);
    }
  };

  useEffect(() => {
    setRepoInfo(null);
    setRepoError(null);
    if (selectedProject?.githubUrl) {
      loadGitHubInfo(selectedProject.githubUrl);
    }
  }, [selectedProject?.id, selectedProject?.githubUrl]);

  const openCreateForm = () => {
    setEditingProject(null);
    setName('');
    setDescription('');
    setCategory('Software');
    setTechRaw('');
    setStatus('Planning');
    setPriority('Medium');
    setStartDate(toLocalDateIso());
    setTargetDeadline('');
    setGithubUrl('');
    setDeploymentUrl('');
    setDocsUrl('');
    setNotes('');
    setProgress(10);
    setVersion('0.1.0');
    setCoverImage(COVER_PRESETS[projects.length % COVER_PRESETS.length]);
    setMemberIds(user ? [user.uid] : []);
    setFormOpen(true);
  };

  const openEditForm = (p: Project) => {
    setEditingProject(p);
    setName(p.name);
    setDescription(p.description || '');
    setCategory(p.category || 'Software');
    setTechRaw((p.technologies || []).join(', '));
    setStatus(p.status);
    setPriority(p.priority);
    setStartDate(p.startDate || '');
    setTargetDeadline(p.targetDeadline || '');
    setGithubUrl(p.githubUrl || '');
    setDeploymentUrl(p.deploymentUrl || '');
    setDocsUrl(p.docsUrl || '');
    setNotes(p.notes || '');
    setProgress(p.progress ?? 0);
    setVersion(p.version || '0.1.0');
    setCoverImage(resolveProjectCover(p.coverImage));
    setMemberIds(p.memberIds && p.memberIds.length > 0 ? p.memberIds : [p.ownerId]);
    setFormOpen(true);
  };

  const handleSaveProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspaceId || !user || !canEdit || !name.trim()) return;
    setSaving(true);
    const technologies = techRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 20);

    try {
      const assignedIds = Array.from(new Set(memberIds.length > 0 ? memberIds : [user.uid])).slice(0, 30);
      if (editingProject) {
        await updateDoc(doc(db, 'workspaces', activeWorkspaceId, 'projects', editingProject.id), {
          name: clampStr(name, 140),
          description: clampStr(description, 2000),
          coverImage: clampStr(coverImage, 1000),
          category: clampStr(category, 60),
          technologies,
          memberIds: assignedIds,
          startDate: clampStr(startDate, 40),
          targetDeadline: clampStr(targetDeadline, 40),
          completionDate: status === 'Completed' ? toLocalDateIso() : editingProject.completionDate || '',
          status,
          priority,
          githubUrl: sanitizeUrl(githubUrl),
          deploymentUrl: sanitizeUrl(deploymentUrl),
          docsUrl: sanitizeUrl(docsUrl),
          notes: clampStr(notes, 5000),
          progress: status === 'Completed' ? 100 : Math.min(100, Math.max(0, Number(progress) || 0)),
          version: clampStr(version, 40),
          updatedAt: serverTimestamp(),
        });
        await logActivity(activeWorkspaceId, user, `updated project (${status})`, 'project', name.trim());
        if (status === 'Completed' && editingProject.status !== 'Completed') {
          await triggerWorkspaceAutomations(activeWorkspaceId, user, 'project_completed', {
            title: name.trim(),
            relatedTab: 'projects',
          });
        }
        pushToast('Project updated.', 'success');
      } else {
        const projectId = makeId('prj');
        await setDoc(doc(db, 'workspaces', activeWorkspaceId, 'projects', projectId), {
          workspaceId: activeWorkspaceId,
          name: clampStr(name, 140),
          description: clampStr(description, 2000),
          coverImage: clampStr(coverImage, 1000),
          category: clampStr(category, 60),
          technologies,
          ownerId: user.uid,
          ownerName: clampStr(user.displayName || user.email?.split('@')[0] || 'Builder', 120),
          memberIds: assignedIds,
          startDate: clampStr(startDate, 40),
          targetDeadline: clampStr(targetDeadline, 40),
          completionDate: status === 'Completed' ? toLocalDateIso() : '',
          status,
          priority,
          githubUrl: sanitizeUrl(githubUrl),
          deploymentUrl: sanitizeUrl(deploymentUrl),
          docsUrl: sanitizeUrl(docsUrl),
          notes: clampStr(notes, 5000),
          progress: status === 'Completed' ? 100 : Math.min(100, Math.max(0, Number(progress) || 0)),
          sourceIdeaId: '',
          version: clampStr(version, 40),
          createdBy: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await logActivity(activeWorkspaceId, user, 'created project', 'project', name.trim());
        pushToast('Project created in Vault.', 'success');
      }
      setFormOpen(false);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `workspaces/${activeWorkspaceId}/projects`);
    } finally {
      setSaving(false);
    }
  };

  const handleAddMilestone = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspaceId || !user || !selectedProject || !newMilestoneTitle.trim()) return;
    const msId = makeId('ms');
    try {
      await setDoc(doc(db, 'workspaces', activeWorkspaceId, 'projectMilestones', msId), {
        workspaceId: activeWorkspaceId,
        projectId: selectedProject.id,
        title: clampStr(newMilestoneTitle, 160),
        dueDate: clampStr(newMilestoneDue, 40),
        status: 'Pending',
        createdBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setNewMilestoneTitle('');
      setNewMilestoneDue('');
      pushToast('Milestone added.', 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `workspaces/${activeWorkspaceId}/projectMilestones/${msId}`);
    }
  };

  const toggleMilestone = async (ms: ProjectMilestone) => {
    if (!activeWorkspaceId || !canEdit) return;
    const nextStatus = ms.status === 'Completed' ? 'Pending' : 'Completed';
    try {
      await updateDoc(doc(db, 'workspaces', activeWorkspaceId, 'projectMilestones', ms.id), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `workspaces/${activeWorkspaceId}/projectMilestones/${ms.id}`);
    }
  };

  const handleDeleteMilestone = (ms: ProjectMilestone) => {
    if (!activeWorkspaceId || !canEdit) return;
    requestConfirm({
      title: `Delete milestone "${ms.title}"?`,
      description: 'This milestone will be permanently removed from the project.',
      confirmLabel: 'Delete',
      destructive: true,
      onConfirm: async () => {
        try {
          await deleteDoc(doc(db, 'workspaces', activeWorkspaceId, 'projectMilestones', ms.id));
          pushToast('Milestone removed.', 'info');
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `workspaces/${activeWorkspaceId}/projectMilestones/${ms.id}`);
        }
      },
    });
  };

  const filteredProjects = useMemo(() => {
    return projects.filter((p) => {
      if (viewMode === 'portfolio' && p.status !== 'Completed') return false;
      if (viewMode !== 'portfolio' && statusFilter !== 'All' && p.status !== statusFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const hay = `${p.name} ${p.description || ''} ${p.category} ${(p.technologies || []).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [projects, viewMode, statusFilter, searchQuery]);

  // ==================== IMMERSIVE PROJECT DETAIL WORKSPACE ====================
  if (selectedProject) {
    const projectTasks = tasks.filter((t) => t.projectId === selectedProject.id);
    const projectFiles = files.filter((f) => f.projectId === selectedProject.id);
    const assignedMembers = members.filter((m) => (selectedProject.memberIds || []).includes(m.uid));

    return (
      <div className="space-y-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => setSelectedProjectId(null)}
            className="inline-flex items-center gap-2 text-xs font-medium text-neutral-500 hover:text-neutral-900 dark:hover:text-white cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Project Vault
          </button>

          {canEdit && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => openEditForm(selectedProject)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-neutral-300 dark:border-[#2B3140] text-neutral-800 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-[#1A1F2C] cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5" />
                Edit Project
              </button>
              {selectedProject.status !== 'Archived' && (
                <button
                  type="button"
                  onClick={() =>
                    requestConfirm({
                      title: `Archive "${selectedProject.name}"?`,
                      description: 'Archived projects become read-only for editors and move out of active tracking.',
                      confirmLabel: 'Archive Project',
                      onConfirm: async () => {
                        if (!activeWorkspaceId || !user) return;
                        await updateDoc(doc(db, 'workspaces', activeWorkspaceId, 'projects', selectedProject.id), {
                          status: 'Archived',
                          updatedAt: serverTimestamp(),
                        });
                        await logActivity(activeWorkspaceId, user, 'archived project', 'project', selectedProject.name);
                        pushToast('Project archived.', 'info');
                      },
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-neutral-300 dark:border-[#2B3140] text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-[#1A1F2C] cursor-pointer"
                >
                  <Archive className="w-3.5 h-3.5" />
                  Archive
                </button>
              )}
              {(canManage || selectedProject.ownerId === user?.uid) && (
                <button
                  type="button"
                  onClick={() =>
                    requestConfirm({
                      title: `Delete "${selectedProject.name}"?`,
                      description: 'This permanently deletes the project record from Firestore. This action cannot be undone.',
                      confirmLabel: 'Delete Permanently',
                      destructive: true,
                      onConfirm: async () => {
                        if (!activeWorkspaceId || !user) return;
                        await deleteDoc(doc(db, 'workspaces', activeWorkspaceId, 'projects', selectedProject.id));
                        await logActivity(activeWorkspaceId, user, 'deleted project', 'project', selectedProject.name);
                        setSelectedProjectId(null);
                        pushToast('Project deleted.', 'info');
                      },
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-red-500/40 text-red-600 dark:text-red-400 hover:bg-red-500/10 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete
                </button>
              )}
            </div>
          )}
        </div>

        {/* Cover Header */}
        <div className="relative h-56 sm:h-64 rounded-lg overflow-hidden border border-neutral-200 dark:border-[#222633] bg-[#12151C]">
          <img
            src={resolveProjectCover(selectedProject.coverImage)}
            alt={selectedProject.name}
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#0B0D11] via-[#0B0D11]/55 to-transparent" />
          <div className="absolute inset-0 p-6 sm:p-8 flex flex-col justify-end">
            <div className="text-xs font-mono text-neutral-300">
              {selectedProject.category} · {selectedProject.status} · Priority {selectedProject.priority}
              {selectedProject.version ? ` · v${selectedProject.version}` : ''}
            </div>
            <h1 className="mt-1.5 font-display text-3xl sm:text-4xl font-semibold text-white">
              {selectedProject.name}
            </h1>
            {selectedProject.description && (
              <p className="mt-2 text-sm text-neutral-300 max-w-3xl line-clamp-2">{selectedProject.description}</p>
            )}
          </div>
        </div>

        {/* Split Detail Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          {/* Left Main Track */}
          <div className="lg:col-span-8 space-y-8">
            {/* Progress & Quick Links */}
            <div className="pb-6 border-b border-neutral-200 dark:border-[#222633]">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <span className="text-xs text-neutral-500">Completion progress</span>
                  <div className="font-mono text-2xl font-semibold text-neutral-900 dark:text-white">
                    {selectedProject.progress}%
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-3 text-xs">
                  {sanitizeUrl(selectedProject.githubUrl) && (
                    <a
                      href={sanitizeUrl(selectedProject.githubUrl)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-neutral-300 dark:border-[#2B3140] text-neutral-800 dark:text-neutral-200 hover:border-[var(--accent)]"
                    >
                      <Github className="w-3.5 h-3.5" /> Repository
                    </a>
                  )}
                  {sanitizeUrl(selectedProject.deploymentUrl) && (
                    <a
                      href={sanitizeUrl(selectedProject.deploymentUrl)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-neutral-300 dark:border-[#2B3140] text-neutral-800 dark:text-neutral-200 hover:border-[var(--accent)]"
                    >
                      <ExternalLink className="w-3.5 h-3.5" /> Live Deployment
                    </a>
                  )}
                  {sanitizeUrl(selectedProject.docsUrl) && (
                    <a
                      href={sanitizeUrl(selectedProject.docsUrl)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-neutral-300 dark:border-[#2B3140] text-neutral-800 dark:text-neutral-200 hover:border-[var(--accent)]"
                    >
                      <BookOpen className="w-3.5 h-3.5" /> Documentation
                    </a>
                  )}
                </div>
              </div>
              <div className="mt-3 h-2 w-full rounded-full bg-neutral-200 dark:bg-[#1B1F2B] overflow-hidden">
                <div
                  className="h-full bg-[var(--accent)] transition-all"
                  style={{ width: `${selectedProject.progress}%` }}
                />
              </div>
            </div>

            {/* Milestones */}
            <section>
              <h2 className="font-display text-lg font-semibold text-neutral-900 dark:text-white mb-3">
                Milestones ({milestones.filter((m) => m.status === 'Completed').length}/{milestones.length})
              </h2>
              <div className="divide-y divide-neutral-200 dark:divide-[#1E222E]">
                {milestones.map((ms) => (
                  <div key={ms.id} className="py-2.5 flex items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => toggleMilestone(ms)}
                      className="flex items-center gap-2.5 text-left cursor-pointer min-w-0"
                    >
                      {ms.status === 'Completed' ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                      ) : (
                        <Circle className="w-4 h-4 text-neutral-400 shrink-0" />
                      )}
                      <span
                        className={`text-sm truncate ${
                          ms.status === 'Completed'
                            ? 'line-through text-neutral-500'
                            : 'text-neutral-900 dark:text-white'
                        }`}
                      >
                        {ms.title}
                      </span>
                    </button>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono text-xs text-neutral-500">{ms.dueDate || 'No date'}</span>
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => handleDeleteMilestone(ms)}
                          className="p-1 text-neutral-400 hover:text-red-500 cursor-pointer"
                          aria-label="Delete milestone"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
              {canEdit && (
                <form onSubmit={handleAddMilestone} className="mt-3 flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={newMilestoneTitle}
                    onChange={(e) => setNewMilestoneTitle(e.target.value)}
                    placeholder="Add milestone deliverable..."
                    className="flex-1 min-w-[200px] px-3 py-1.5 text-xs rounded-md bg-white dark:bg-[#12151C] border border-neutral-300 dark:border-[#262C3C] text-neutral-900 dark:text-white focus:outline-none focus:border-[var(--accent)]"
                  />
                  <input
                    type="date"
                    value={newMilestoneDue}
                    onChange={(e) => setNewMilestoneDue(e.target.value)}
                    className="px-2.5 py-1.5 text-xs rounded-md bg-white dark:bg-[#12151C] border border-neutral-300 dark:border-[#262C3C] text-neutral-900 dark:text-white"
                  />
                  <button
                    type="submit"
                    disabled={!newMilestoneTitle.trim()}
                    className="px-3 py-1.5 text-xs font-medium rounded-md bg-[var(--accent)] text-white cursor-pointer disabled:opacity-50"
                  >
                    Add
                  </button>
                </form>
              )}
            </section>

            {/* Live GitHub Repository Telemetry */}
            {selectedProject.githubUrl && (
              <section className="pt-6 border-t border-neutral-200 dark:border-[#222633]">
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2">
                    <Github className="w-4 h-4 text-neutral-900 dark:text-white" />
                    <h2 className="font-display text-lg font-semibold text-neutral-900 dark:text-white">
                      GitHub Repository
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => loadGitHubInfo(selectedProject.githubUrl!)}
                    disabled={repoLoading}
                    className="inline-flex items-center gap-1.5 text-xs text-neutral-500 hover:text-[var(--accent)] cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${repoLoading ? 'animate-spin' : ''}`} />
                    Sync
                  </button>
                </div>
                {repoError && <p className="text-xs text-amber-500">{repoError}</p>}
                {repoInfo && (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center gap-4 text-xs text-neutral-600 dark:text-neutral-400">
                      <span className="font-mono text-neutral-900 dark:text-white">{repoInfo.fullName}</span>
                      <span>·</span>
                      <span>{repoInfo.language}</span>
                      <span>·</span>
                      <span className="inline-flex items-center gap-1 font-mono">
                        <GitBranch className="w-3 h-3" /> {repoInfo.defaultBranch}
                      </span>
                      <span>·</span>
                      <span className="inline-flex items-center gap-1 font-mono">
                        <Star className="w-3 h-3" /> {repoInfo.stars}
                      </span>
                      <span>·</span>
                      <a href={sanitizeUrl(repoInfo.issuesUrl) || '#'} target="_blank" rel="noopener noreferrer" className="text-[var(--accent)] hover:underline">
                        {repoInfo.openIssues} Issues
                      </a>
                      <span>·</span>
                      <a href={sanitizeUrl(repoInfo.pullsUrl) || '#'} target="_blank" rel="noopener noreferrer" className="text-[var(--accent)] hover:underline">
                        Pull Requests
                      </a>
                    </div>
                    {repoInfo.recentCommits.length > 0 && (
                      <div className="divide-y divide-neutral-200 dark:divide-[#1E222E]">
                        {repoInfo.recentCommits.map((c) => (
                          <div key={c.sha} className="py-2 flex items-center justify-between gap-3 text-xs">
                            <div className="min-w-0">
                              <a
                                href={sanitizeUrl(c.url) || '#'}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="font-medium text-neutral-900 dark:text-white hover:text-[var(--accent)] truncate block"
                              >
                                {c.message}
                              </a>
                              <span className="text-neutral-500">{c.author}</span>
                            </div>
                            <span className="font-mono text-[11px] text-neutral-500 shrink-0">{c.sha}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </section>
            )}

            {/* Project Documentation / Architecture Notes */}
            <section className="pt-6 border-t border-neutral-200 dark:border-[#222633]">
              <h2 className="font-display text-lg font-semibold text-neutral-900 dark:text-white mb-2">
                Architecture &amp; Project Notes
              </h2>
              <p className="text-sm text-neutral-700 dark:text-neutral-300 whitespace-pre-wrap leading-relaxed">
                {selectedProject.notes || 'No architectural notes recorded yet. Click Edit Project to add documentation.'}
              </p>
            </section>

            {/* Comments */}
            <CommentsPanel targetType="project" targetId={selectedProject.id} targetTitle={selectedProject.name} />
          </div>

          {/* Right Metadata Rail */}
          <div className="lg:col-span-4 space-y-6 lg:border-l lg:border-neutral-200 dark:lg:border-[#222633] lg:pl-7">
            <div>
              <h3 className="text-xs font-semibold text-neutral-500 mb-2">Metadata</h3>
              <dl className="space-y-2 text-xs">
                <div className="flex justify-between">
                  <dt className="text-neutral-500">Owner</dt>
                  <dd className="font-medium text-neutral-900 dark:text-white">{selectedProject.ownerName}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-neutral-500">Start Date</dt>
                  <dd className="font-mono text-neutral-900 dark:text-white">{selectedProject.startDate || '—'}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-neutral-500">Target Deadline</dt>
                  <dd className="font-mono text-neutral-900 dark:text-white">{selectedProject.targetDeadline || '—'}</dd>
                </div>
                {selectedProject.sourceIdeaId && (
                  <div className="flex justify-between">
                    <dt className="text-neutral-500">Origin</dt>
                    <dd className="font-mono text-[#A3E635]">Promoted from Idea Bank</dd>
                  </div>
                )}
              </dl>
            </div>

            <div className="pt-4 border-t border-neutral-200 dark:border-[#222633]">
              <h3 className="text-xs font-semibold text-neutral-500 mb-2">Tech Stack</h3>
              <p className="text-xs text-neutral-800 dark:text-neutral-200 leading-relaxed">
                {(selectedProject.technologies || []).length > 0
                  ? selectedProject.technologies!.join(' · ')
                  : 'None listed'}
              </p>
            </div>

            <div className="pt-4 border-t border-neutral-200 dark:border-[#222633]">
              <h3 className="text-xs font-semibold text-neutral-500 mb-2">
                Team ({assignedMembers.length})
              </h3>
              <div className="space-y-1.5 text-xs">
                {assignedMembers.map((m) => (
                  <div key={m.uid} className="flex justify-between">
                    <span className="text-neutral-900 dark:text-white">{m.displayName}</span>
                    <span className="text-neutral-500 capitalize">{m.role}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="pt-4 border-t border-neutral-200 dark:border-[#222633]">
              <h3 className="text-xs font-semibold text-neutral-500 mb-2">
                Linked Tasks ({projectTasks.length})
              </h3>
              {projectTasks.length === 0 ? (
                <p className="text-xs text-neutral-500">No tasks linked to this project.</p>
              ) : (
                <div className="space-y-2 text-xs">
                  {projectTasks.slice(0, 6).map((t) => (
                    <div key={t.id} className="flex items-center justify-between gap-2">
                      <span className="truncate text-neutral-800 dark:text-neutral-200">{t.title}</span>
                      <span className="font-mono text-neutral-500 shrink-0">{t.status}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="pt-4 border-t border-neutral-200 dark:border-[#222633]">
              <h3 className="text-xs font-semibold text-neutral-500 mb-2">
                Linked Files ({projectFiles.length})
              </h3>
              {projectFiles.length === 0 ? (
                <p className="text-xs text-neutral-500">Attach files from Cloud File Vault.</p>
              ) : (
                <div className="space-y-1.5 text-xs">
                  {projectFiles.map((f) => (
                    <div key={f.id} className="truncate text-neutral-800 dark:text-neutral-200">{f.name}</div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Reuse Create/Edit Project Modal */}
        {formOpen && renderProjectModal()}
      </div>
    );
  }

  function renderProjectModal() {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-xs p-4 overflow-y-auto">
        <div className="w-full max-w-2xl rounded-lg border border-neutral-200 dark:border-[#262C3C] bg-white dark:bg-[#12151C] p-6 shadow-2xl my-8">
          <div className="flex items-center justify-between pb-3 border-b border-neutral-200 dark:border-[#222633]">
            <h3 className="font-display text-base font-semibold text-neutral-900 dark:text-white">
              {editingProject ? 'Edit Project' : 'Create Project'}
            </h3>
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="p-1 text-neutral-400 hover:text-neutral-900 dark:hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <form onSubmit={handleSaveProject} className="mt-4 space-y-4 max-h-[75vh] overflow-y-auto pr-1">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs text-neutral-500 mb-1">Project Name *</label>
                <input
                  type="text"
                  required
                  maxLength={140}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Neural Edge Compiler"
                  className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C] text-neutral-900 dark:text-white focus:outline-none focus:border-[var(--accent)]"
                />
              </div>
              <div>
                <label className="block text-xs text-neutral-500 mb-1">Category</label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C] text-neutral-900 dark:text-white"
                >
                  {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs text-neutral-500 mb-1">Status</label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as ProjectStatus)}
                  className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C] text-neutral-900 dark:text-white"
                >
                  {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs text-neutral-500 mb-1">Priority</label>
                <select
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as PriorityLevel)}
                  className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C] text-neutral-900 dark:text-white"
                >
                  {(['Low', 'Medium', 'High', 'Critical'] as const).map((pr) => <option key={pr} value={pr}>{pr}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs text-neutral-500 mb-1">Progress ({progress}%)</label>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={progress}
                  onChange={(e) => setProgress(Number(e.target.value))}
                  className="w-full accent-[var(--accent)] mt-2"
                />
              </div>
              <div>
                <label className="block text-xs text-neutral-500 mb-1">Start Date</label>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C] text-neutral-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-neutral-500 mb-1">Target Deadline</label>
                <input
                  type="date"
                  value={targetDeadline}
                  onChange={(e) => setTargetDeadline(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C] text-neutral-900 dark:text-white"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs text-neutral-500 mb-1">Technologies (comma separated)</label>
                <input
                  type="text"
                  value={techRaw}
                  onChange={(e) => setTechRaw(e.target.value)}
                  placeholder="React, TypeScript, Firebase, Python"
                  className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C] text-neutral-900 dark:text-white"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs text-neutral-500 mb-1">Description</label>
                <textarea
                  rows={2}
                  maxLength={2000}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Mission, architecture overview, and deliverable scope..."
                  className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C] text-neutral-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-neutral-500 mb-1">GitHub Repository URL</label>
                <input
                  type="url"
                  value={githubUrl}
                  onChange={(e) => setGithubUrl(e.target.value)}
                  placeholder="https://github.com/owner/repo"
                  className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C] text-neutral-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-neutral-500 mb-1">Deployment URL</label>
                <input
                  type="url"
                  value={deploymentUrl}
                  onChange={(e) => setDeploymentUrl(e.target.value)}
                  placeholder="https://your-build.app"
                  className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C] text-neutral-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-neutral-500 mb-1">Documentation URL</label>
                <input
                  type="url"
                  value={docsUrl}
                  onChange={(e) => setDocsUrl(e.target.value)}
                  placeholder="https://docs.example.com"
                  className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C] text-neutral-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-neutral-500 mb-1">Version</label>
                <input
                  type="text"
                  maxLength={40}
                  value={version}
                  onChange={(e) => setVersion(e.target.value)}
                  placeholder="0.1.0"
                  className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C] text-neutral-900 dark:text-white"
                />
              </div>
              {members.length > 1 && (
                <div className="sm:col-span-2">
                  <label className="block text-xs text-neutral-500 mb-1.5">Assigned Team Members</label>
                  <div className="flex flex-wrap gap-2">
                    {members.map((m) => {
                      const active = memberIds.includes(m.uid);
                      return (
                        <button
                          key={m.uid}
                          type="button"
                          onClick={() =>
                            setMemberIds((prev) =>
                              prev.includes(m.uid) ? prev.filter((id) => id !== m.uid) : [...prev, m.uid]
                            )
                          }
                          className={`px-2.5 py-1 text-xs rounded-md border transition-colors cursor-pointer ${
                            active
                              ? 'border-[var(--accent)] bg-[var(--accent-muted)] text-neutral-900 dark:text-white font-medium'
                              : 'border-neutral-300 dark:border-[#262C3C] text-neutral-500 hover:text-neutral-900 dark:hover:text-white'
                          }`}
                        >
                          {m.displayName}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
              <div className="sm:col-span-2">
                <label className="block text-xs text-neutral-500 mb-1">Cover Art</label>
                <div className="grid grid-cols-3 gap-2">
                  {COVER_PRESETS.map((src, i) => (
                    <button
                      key={src}
                      type="button"
                      onClick={() => setCoverImage(src)}
                      className={`h-16 rounded overflow-hidden border-2 cursor-pointer ${
                        coverImage === src ? 'border-[var(--accent)]' : 'border-transparent opacity-70 hover:opacity-100'
                      }`}
                    >
                      <img src={src} alt={`Cover ${i + 1}`} className="w-full h-full object-cover" />
                    </button>
                  ))}
                </div>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs text-neutral-500 mb-1">Project Notes &amp; Documentation</label>
                <textarea
                  rows={3}
                  maxLength={5000}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Architecture decisions, setup commands, and changelog..."
                  className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C] text-neutral-900 dark:text-white"
                />
              </div>
            </div>

            <div className="pt-2 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="px-4 py-2 text-xs font-medium rounded-md border border-neutral-300 dark:border-[#2B3140] text-neutral-600 dark:text-neutral-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving || !name.trim()}
                className="px-4 py-2 text-xs font-medium rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white cursor-pointer disabled:opacity-60"
              >
                {saving ? 'Saving...' : editingProject ? 'Save Changes' : 'Create Project'}
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  // ==================== PROJECT VAULT MAIN VIEW ====================
  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold text-neutral-900 dark:text-white">
            Project Vault
          </h1>
          <p className="text-sm text-neutral-500 mt-1">
            Track active builds, repositories, milestones, and completed portfolio launches.
          </p>
        </div>
        {canEdit && (
          <button
            type="button"
            onClick={openCreateForm}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            New Project
          </button>
        )}
      </div>

      {/* Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-neutral-200 dark:border-[#222633]">
        <div className="flex items-center gap-1 p-1 rounded-md bg-neutral-200/70 dark:bg-[#12151C] border border-neutral-200 dark:border-[#222633]">
          {[
            { id: 'gallery', label: 'Gallery', icon: LayoutGrid },
            { id: 'list', label: 'List', icon: List },
            { id: 'timeline', label: 'Timeline', icon: GanttChart },
            { id: 'portfolio', label: 'Portfolio', icon: Award },
          ].map((v) => {
            const Icon = v.icon;
            return (
              <button
                key={v.id}
                type="button"
                onClick={() => setViewMode(v.id as any)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                  viewMode === v.id
                    ? 'bg-white dark:bg-[#1E2332] text-neutral-900 dark:text-white shadow-xs'
                    : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {v.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter projects or tech..."
            className="px-3 py-1.5 text-xs rounded-md bg-white dark:bg-[#12151C] border border-neutral-300 dark:border-[#262C3C] text-neutral-900 dark:text-white focus:outline-none focus:border-[var(--accent)]"
          />
          {viewMode !== 'portfolio' && (
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-1.5 text-xs rounded-md bg-white dark:bg-[#12151C] border border-neutral-300 dark:border-[#262C3C] text-neutral-900 dark:text-white"
            >
              <option value="All">All statuses</option>
              {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          )}
        </div>
      </div>

      {/* Empty State */}
      {filteredProjects.length === 0 ? (
        <div className="py-16 text-center border border-dashed border-neutral-300 dark:border-[#262C3C] rounded-lg">
          <p className="text-sm font-medium text-neutral-900 dark:text-white">
            {viewMode === 'portfolio'
              ? 'No completed projects in the portfolio yet.'
              : 'No projects match your current filter.'}
          </p>
          <p className="mt-1 text-xs text-neutral-500">
            {viewMode === 'portfolio'
              ? 'Mark a project as Completed to showcase it here.'
              : 'Create a project or promote an approved idea from the Idea Bank.'}
          </p>
          {canEdit && viewMode !== 'portfolio' && (
            <button
              type="button"
              onClick={openCreateForm}
              className="mt-4 px-4 py-2 text-xs font-medium rounded-md bg-[var(--accent)] text-white cursor-pointer"
            >
              Create First Project
            </button>
          )}
        </div>
      ) : viewMode === 'list' ? (
        <div className="overflow-x-auto border border-neutral-200 dark:border-[#222633] rounded-lg bg-white dark:bg-[#12151C]">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-neutral-200 dark:border-[#222633] text-xs text-neutral-500">
                <th className="py-3 px-4 font-medium">Project</th>
                <th className="py-3 px-4 font-medium">Status</th>
                <th className="py-3 px-4 font-medium">Priority</th>
                <th className="py-3 px-4 font-medium">Deadline</th>
                <th className="py-3 px-4 font-medium text-right">Progress</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-200 dark:divide-[#1D212E] text-sm">
              {filteredProjects.map((p) => (
                <tr
                  key={p.id}
                  onClick={() => setSelectedProjectId(p.id)}
                  className="hover:bg-neutral-50 dark:hover:bg-[#171B26] cursor-pointer transition-colors"
                >
                  <td className="py-3 px-4">
                    <div className="font-medium text-neutral-900 dark:text-white">{p.name}</div>
                    <div className="text-xs text-neutral-500">
                      {p.category} · {(p.technologies || []).slice(0, 3).join(', ') || p.ownerName}
                    </div>
                  </td>
                  <td className="py-3 px-4 text-xs text-neutral-700 dark:text-neutral-300">{p.status}</td>
                  <td className="py-3 px-4 text-xs text-neutral-700 dark:text-neutral-300">{p.priority}</td>
                  <td className="py-3 px-4 font-mono text-xs text-neutral-500">{p.targetDeadline || '—'}</td>
                  <td className="py-3 px-4 font-mono text-xs text-right text-neutral-900 dark:text-white">{p.progress}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : viewMode === 'timeline' ? (
        <div className="space-y-4">
          {filteredProjects.map((p) => (
            <div
              key={p.id}
              onClick={() => setSelectedProjectId(p.id)}
              className="p-4 border border-neutral-200 dark:border-[#222633] rounded-lg bg-white dark:bg-[#12151C] hover:border-[var(--accent)] transition-colors cursor-pointer"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-medium text-neutral-900 dark:text-white">{p.name}</span>
                  <span className="ml-2 text-xs text-neutral-500">
                    {p.status} · {p.category}
                  </span>
                </div>
                <span className="font-mono text-xs text-neutral-500">
                  {p.startDate || 'TBD'} → {p.targetDeadline || 'Ongoing'}
                </span>
              </div>
              <div className="mt-3 h-2 w-full rounded-full bg-neutral-200 dark:bg-[#1C202D] overflow-hidden">
                <div className="h-full bg-[var(--accent)]" style={{ width: `${p.progress}%` }} />
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
          {filteredProjects.map((p) => (
            <article
              key={p.id}
              onClick={() => setSelectedProjectId(p.id)}
              className="group border border-neutral-200 dark:border-[#222633] rounded-lg overflow-hidden bg-white dark:bg-[#12151C] hover:border-[var(--accent)] transition-colors cursor-pointer flex flex-col"
            >
              <div className="relative h-36 bg-[#151923] overflow-hidden">
                <img
                  src={resolveProjectCover(p.coverImage)}
                  alt={p.name}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#0B0D11]/85 via-transparent to-transparent" />
                <div className="absolute bottom-2.5 left-3.5 right-3.5 flex items-center justify-between text-[11px] font-mono text-neutral-200">
                  <span>{p.status}</span>
                  <span>{p.progress}%</span>
                </div>
              </div>
              <div className="p-4 flex-1 flex flex-col justify-between">
                <div>
                  <h3 className="font-display text-base font-semibold text-neutral-900 dark:text-white group-hover:text-[var(--accent)] transition-colors">
                    {p.name}
                  </h3>
                  <div className="mt-1 text-xs text-neutral-500">
                    {p.category} · {p.priority} {p.targetDeadline ? `· Due ${p.targetDeadline}` : ''}
                  </div>
                  {p.description && (
                    <p className="mt-2.5 text-xs text-neutral-600 dark:text-neutral-400 line-clamp-2 leading-relaxed">
                      {p.description}
                    </p>
                  )}
                </div>
                <div className="mt-4 pt-3 border-t border-neutral-100 dark:border-[#1E222E] flex items-center justify-between text-[11px] text-neutral-500">
                  <span className="truncate">{(p.technologies || []).slice(0, 3).join(' · ') || p.ownerName}</span>
                  {p.githubUrl && <Github className="w-3.5 h-3.5 shrink-0" />}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {formOpen && renderProjectModal()}
    </div>
  );
};
