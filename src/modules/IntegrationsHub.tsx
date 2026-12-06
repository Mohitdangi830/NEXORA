import React, { useEffect, useState, useCallback } from 'react';
import { doc, setDoc, updateDoc, serverTimestamp } from 'firebase/firestore';
import {
  Github,
  Calendar,
  HardDrive,
  Mail,
  ExternalLink,
  RefreshCw,
  Sparkles,
  Check,
  Search,
  FolderGit2,
  Link2,
  Unlink,
  Copy,
} from 'lucide-react';
import { db, connectGoogleWorkspace, handleFirestoreError, OperationType } from '../lib/firebase';
import { PROJECT_COVER_BETA } from '../lib/assets';
import { clampStr, logActivity, makeId, sanitizeUrl } from '../lib/workspaceService';
import { useNexora } from '../context/NexoraContext';

interface GitHubStatus {
  configured: boolean;
  connected: boolean;
  callbackUrl: string;
}

interface GitHubRepo {
  id: number;
  full_name: string;
  name: string;
  description: string;
  language: string;
  default_branch: string;
  html_url: string;
  stargazers_count: number;
  open_issues_count: number;
  updated_at: string;
  private: boolean;
}

interface GmailMessageMeta {
  id: string;
  subject: string;
  from: string;
  date: string;
  snippet: string;
}

interface ExtractedEmailData {
  classification?: string;
  title?: string;
  organizer?: string;
  date?: string;
  deadline?: string;
  registrationUrl?: string;
  summary?: string;
  suggestedFollowUp?: string;
}

const DEV_GH_CALLBACK = 'https://ais-dev-mjoj4tbhgubnsir72zvtmt-504306937176.asia-east1.run.app/api/github/callback';
const SHARED_GH_CALLBACK = 'https://ais-pre-mjoj4tbhgubnsir72zvtmt-504306937176.asia-east1.run.app/api/github/callback';

export const IntegrationsHub: React.FC = () => {
  const {
    activeWorkspaceId,
    user,
    canEdit,
    projects,
    googleAccessToken,
    setActiveTab,
    pushToast,
    requestConfirm,
  } = useNexora();

  // GitHub state
  const [ghStatus, setGhStatus] = useState<GitHubStatus | null>(null);
  const [ghRepos, setGhRepos] = useState<GitHubRepo[]>([]);
  const [loadingGh, setLoadingGh] = useState(false);
  const [linkingRepoUrl, setLinkingRepoUrl] = useState<string | null>(null);
  const [selectedProjectByRepo, setSelectedProjectByRepo] = useState<Record<number, string>>({});

  // Public repo quick check
  const [manualRepoUrl, setManualRepoUrl] = useState('');
  const [manualRepoInfo, setManualRepoInfo] = useState<any>(null);
  const [inspectingRepo, setInspectingRepo] = useState(false);

  // Gmail scanner state
  const [gmailQuery, setGmailQuery] = useState('hackathon OR deadline OR competition OR meeting OR invitation');
  const [gmailMessages, setGmailMessages] = useState<GmailMessageMeta[]>([]);
  const [loadingGmail, setLoadingGmail] = useState(false);
  const [analyzingId, setAnalyzingId] = useState<string | null>(null);
  const [reviewData, setReviewData] = useState<{
    messageId: string;
    classification: string;
    title: string;
    organizer: string;
    date: string;
    deadline: string;
    registrationUrl: string;
    summary: string;
  } | null>(null);
  const [savingExtract, setSavingExtract] = useState(false);
  const [connectingGoogle, setConnectingGoogle] = useState(false);

  const fetchGitHubStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/github/status', { credentials: 'include' });
      if (res.ok) {
        const data = (await res.json()) as GitHubStatus;
        setGhStatus(data);
        if (data.connected) {
          setLoadingGh(true);
          const reposRes = await fetch('/api/github/repos', { credentials: 'include' });
          if (reposRes.ok) {
            const rJson = await reposRes.json();
            setGhRepos(rJson.repos || []);
          }
          setLoadingGh(false);
        } else {
          setGhRepos([]);
        }
      }
    } catch {
      // Ignore network error during initial load
    }
  }, []);

  useEffect(() => {
    fetchGitHubStatus();
  }, [fetchGitHubStatus]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const origin = event.origin || '';
      const trusted = origin.endsWith('.run.app') || origin.startsWith('http://localhost');
      if (!trusted) return;
      if (event.data?.type === 'NEXORA_GITHUB_AUTH_SUCCESS') {
        pushToast('GitHub connected successfully.', 'success');
        fetchGitHubStatus();
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [fetchGitHubStatus, pushToast]);

  const handleConnectGitHub = async () => {
    try {
      const res = await fetch('/api/github/auth-url', { credentials: 'include' });
      const data = await res.json();
      if (!res.ok || !data.url) {
        pushToast(data.error || 'GitHub OAuth is not configured yet.', 'error');
        return;
      }
      window.open(data.url, 'nexora_gh_oauth', 'width=600,height=700');
    } catch {
      pushToast('Could not initiate GitHub OAuth flow.', 'error');
    }
  };

  const handleDisconnectGitHub = () => {
    requestConfirm({
      title: 'Disconnect GitHub account?',
      description: 'Your session token will be cleared. Existing repository links on NEXORA projects remain saved.',
      confirmLabel: 'Disconnect',
      destructive: true,
      onConfirm: async () => {
        const res = await fetch('/api/github/disconnect', {
          method: 'POST',
          credentials: 'include',
          headers: { 'X-Requested-With': 'NEXORA' },
        });
        if (res.ok) {
          setGhRepos([]);
          await fetchGitHubStatus();
          pushToast('GitHub disconnected.', 'info');
        }
      },
    });
  };

  const handleImportRepoAsProject = async (repo: GitHubRepo) => {
    if (!activeWorkspaceId || !user || !canEdit) return;
    setLinkingRepoUrl(repo.html_url);
    const projectId = makeId('prj');
    try {
      await setDoc(doc(db, 'workspaces', activeWorkspaceId, 'projects', projectId), {
        workspaceId: activeWorkspaceId,
        name: clampStr(repo.name, 140),
        description: clampStr(repo.description || `Imported from GitHub (${repo.full_name}).`, 2000),
        coverImage: PROJECT_COVER_BETA,
        category: 'Software',
        technologies: repo.language && repo.language !== 'Unknown' ? [repo.language] : [],
        ownerId: user.uid,
        ownerName: clampStr(user.displayName || user.email?.split('@')[0] || 'Builder', 120),
        memberIds: [user.uid],
        startDate: new Date().toISOString().slice(0, 10),
        status: 'Development',
        priority: 'Medium',
        githubUrl: sanitizeUrl(repo.html_url),
        progress: 20,
        version: '0.1.0',
        createdBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await logActivity(activeWorkspaceId, user, 'imported GitHub repo as project', 'project', repo.name);
      pushToast(`Imported "${repo.name}" into Project Vault.`, 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `workspaces/${activeWorkspaceId}/projects/${projectId}`);
    } finally {
      setLinkingRepoUrl(null);
    }
  };

  const handleLinkRepoToProject = async (repo: GitHubRepo) => {
    const projectId = selectedProjectByRepo[repo.id];
    if (!activeWorkspaceId || !canEdit || !projectId) return;
    const project = projects.find((p) => p.id === projectId);
    if (!project) return;
    setLinkingRepoUrl(repo.html_url);
    try {
      await updateDoc(doc(db, 'workspaces', activeWorkspaceId, 'projects', projectId), {
        githubUrl: sanitizeUrl(repo.html_url),
        updatedAt: serverTimestamp(),
      });
      pushToast(`Linked ${repo.full_name} to "${project.name}".`, 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `workspaces/${activeWorkspaceId}/projects/${projectId}`);
    } finally {
      setLinkingRepoUrl(null);
    }
  };

  const handleInspectManualRepo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualRepoUrl.trim()) return;
    setInspectingRepo(true);
    setManualRepoInfo(null);
    try {
      const res = await fetch(`/api/github/repo-info?url=${encodeURIComponent(manualRepoUrl.trim())}`, {
        credentials: 'include',
      });
      const data = await res.json();
      if (!res.ok) {
        pushToast(data.error || 'Repository lookup failed.', 'error');
      } else {
        setManualRepoInfo(data);
      }
    } catch {
      pushToast('Failed to inspect GitHub repository.', 'error');
    } finally {
      setInspectingRepo(false);
    }
  };

  const handleConnectGoogle = async () => {
    setConnectingGoogle(true);
    try {
      await connectGoogleWorkspace();
      pushToast('Google Workspace permissions granted for this session.', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Google connection cancelled.', 'error');
    } finally {
      setConnectingGoogle(false);
    }
  };

  const handleScanGmail = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    let token = googleAccessToken;
    if (!token) {
      try {
        const res = await connectGoogleWorkspace();
        token = res.accessToken;
      } catch (err) {
        pushToast(err instanceof Error ? err.message : 'Gmail authorization cancelled.', 'error');
        return;
      }
    }
    setLoadingGmail(true);
    setReviewData(null);
    try {
      const listRes = await fetch(
        `https://gmail.googleapis.com/gmail/v1/users/me/messages?q=${encodeURIComponent(gmailQuery)}&maxResults=8`,
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      if (!listRes.ok) {
        throw new Error('Gmail API rejected the token. Re-authorize Google Workspace to refresh access.');
      }
      const listJson = await listRes.json();
      const ids: Array<{ id: string }> = listJson.messages || [];

      const details = await Promise.all(
        ids.slice(0, 8).map(async (m) => {
          const msgRes = await fetch(
            `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(m.id)}?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=Date`,
            { headers: { Authorization: `Bearer ${token}` } }
          );
          if (!msgRes.ok) return null;
          const msg = await msgRes.json();
          const headers: Array<{ name: string; value: string }> = msg.payload?.headers || [];
          const getHeader = (n: string) =>
            headers.find((h) => h.name.toLowerCase() === n.toLowerCase())?.value || '';
          return {
            id: m.id,
            subject: getHeader('Subject') || '(No Subject)',
            from: getHeader('From') || 'Unknown sender',
            date: getHeader('Date') || '',
            snippet: msg.snippet || '',
          } as GmailMessageMeta;
        })
      );
      setGmailMessages(details.filter((d): d is GmailMessageMeta => Boolean(d)));
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Unable to scan Gmail.', 'error');
    } finally {
      setLoadingGmail(false);
    }
  };

  const handleAnalyzeEmail = async (msg: GmailMessageMeta) => {
    if (!user) return;
    setAnalyzingId(msg.id);
    try {
      const idToken = await user.getIdToken();
      const res = await fetch('/api/ai/email-extract', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          subject: msg.subject,
          from: msg.from,
          date: msg.date,
          snippet: msg.snippet,
        }),
      });
      const data = (await res.json()) as ExtractedEmailData & { error?: string };
      if (!res.ok) {
        pushToast(data.error || 'AI email analysis failed.', 'error');
        return;
      }
      setReviewData({
        messageId: msg.id,
        classification: data.classification || 'Event',
        title: data.title || msg.subject,
        organizer: data.organizer || msg.from,
        date: data.date || new Date().toISOString().slice(0, 10),
        deadline: data.deadline || '',
        registrationUrl: data.registrationUrl || '',
        summary: data.summary || msg.snippet,
      });
    } catch {
      pushToast('Network error analyzing email.', 'error');
    } finally {
      setAnalyzingId(null);
    }
  };

  const saveReviewedEmailAs = async (target: 'event' | 'opportunity' | 'reminder') => {
    if (!activeWorkspaceId || !user || !canEdit || !reviewData) return;
    setSavingExtract(true);
    try {
      if (target === 'event') {
        const id = makeId('evt');
        await setDoc(doc(db, 'workspaces', activeWorkspaceId, 'events', id), {
          workspaceId: activeWorkspaceId,
          name: clampStr(reviewData.title, 160),
          description: clampStr(reviewData.summary, 2000),
          eventType: reviewData.classification === 'Meeting' ? 'Meeting' : 'Event',
          organizer: clampStr(reviewData.organizer, 120),
          date: clampStr(reviewData.date || new Date().toISOString().slice(0, 10), 40),
          registrationUrl: sanitizeUrl(reviewData.registrationUrl),
          lastRegistrationDate: clampStr(reviewData.deadline, 40),
          status: 'Scheduled',
          createdBy: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await logActivity(activeWorkspaceId, user, 'saved email as event', 'event', reviewData.title);
        pushToast('Saved to Events & Calendar.', 'success');
      } else if (target === 'opportunity') {
        const id = makeId('opp');
        await setDoc(doc(db, 'workspaces', activeWorkspaceId, 'opportunities', id), {
          workspaceId: activeWorkspaceId,
          name: clampStr(reviewData.title, 160),
          category: reviewData.classification === 'Hackathon' ? 'Hackathon' : 'Opportunity',
          organizer: clampStr(reviewData.organizer, 120),
          description: clampStr(reviewData.summary, 2000),
          registrationUrl: sanitizeUrl(reviewData.registrationUrl),
          deadline: clampStr(reviewData.deadline || reviewData.date, 40),
          eventDates: clampStr(reviewData.date, 80),
          mode: 'Online',
          status: 'Interested',
          createdBy: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await logActivity(activeWorkspaceId, user, 'saved email to Hackathon Radar', 'opportunity', reviewData.title);
        pushToast('Saved to Hackathon Radar.', 'success');
      } else {
        const id = makeId('rem');
        const remindDate = `${reviewData.deadline || reviewData.date || new Date().toISOString().slice(0, 10)}T09:00`;
        await setDoc(doc(db, 'workspaces', activeWorkspaceId, 'reminders', id), {
          workspaceId: activeWorkspaceId,
          title: clampStr(reviewData.title, 180),
          notes: clampStr(reviewData.summary, 1000),
          remindAt: remindDate,
          recurrence: 'One-time',
          status: 'Active',
          targetUid: user.uid,
          createdBy: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await logActivity(activeWorkspaceId, user, 'created reminder from email', 'reminder', reviewData.title);
        pushToast('Saved as Smart Reminder.', 'success');
      }
      setReviewData(null);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `workspaces/${activeWorkspaceId}/${target}s`);
    } finally {
      setSavingExtract(false);
    }
  };

  const copyText = (val: string) => {
    navigator.clipboard?.writeText(val);
    pushToast('Copied callback URL to clipboard.', 'info');
  };

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="border-b border-neutral-200 dark:border-white/10 pb-6">
        <h1 className="font-display text-2xl sm:text-3xl font-semibold text-neutral-900 dark:text-white">
          Integrations Hub
        </h1>
        <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-1">
          Connect GitHub repositories and Google Workspace services with explicit permission gates.
        </p>
      </div>

      {/* Google Workspace Overview Strip */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="p-5 rounded-md border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#10131A] flex flex-col justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-medium text-neutral-900 dark:text-white">
                <Calendar className="w-4 h-4 text-cyan-400" />
                Google Calendar
              </div>
              <span className="text-xs font-mono text-neutral-500 dark:text-neutral-400">
                {googleAccessToken ? 'Connected' : 'Not linked'}
              </span>
            </div>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 leading-relaxed">
              Import upcoming meetings and push confirmed NEXORA deadlines directly to your calendar.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {!googleAccessToken ? (
              <button
                onClick={handleConnectGoogle}
                disabled={connectingGoogle}
                className="px-3 py-1.5 text-xs font-medium rounded-md text-white cursor-pointer"
                style={{ backgroundColor: 'var(--accent)' }}
              >
                {connectingGoogle ? 'Connecting...' : 'Authorize Google'}
              </button>
            ) : (
              <button
                onClick={() => setActiveTab('calendar')}
                className="px-3 py-1.5 text-xs font-medium rounded-md border border-neutral-200 dark:border-white/10 text-neutral-800 dark:text-white hover:bg-neutral-100 dark:hover:bg-white/5 cursor-pointer"
              >
                Open Calendar Sync
              </button>
            )}
          </div>
        </div>

        <div className="p-5 rounded-md border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#10131A] flex flex-col justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-medium text-neutral-900 dark:text-white">
                <HardDrive className="w-4 h-4 text-lime-400" />
                Google Drive (Read-Only)
              </div>
              <span className="text-xs font-mono text-neutral-500 dark:text-neutral-400">
                {googleAccessToken ? 'Connected' : 'Not linked'}
              </span>
            </div>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 leading-relaxed">
              Browse authorized Drive docs, decks, and specs and reference them inside your File Vault.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {!googleAccessToken ? (
              <button
                onClick={handleConnectGoogle}
                disabled={connectingGoogle}
                className="px-3 py-1.5 text-xs font-medium rounded-md text-white cursor-pointer"
                style={{ backgroundColor: 'var(--accent)' }}
              >
                {connectingGoogle ? 'Connecting...' : 'Authorize Google'}
              </button>
            ) : (
              <button
                onClick={() => setActiveTab('files')}
                className="px-3 py-1.5 text-xs font-medium rounded-md border border-neutral-200 dark:border-white/10 text-neutral-800 dark:text-white hover:bg-neutral-100 dark:hover:bg-white/5 cursor-pointer"
              >
                Browse Drive Files
              </button>
            )}
          </div>
        </div>

        <div className="p-5 rounded-md border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#10131A] flex flex-col justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-medium text-neutral-900 dark:text-white">
                <Mail className="w-4 h-4 text-violet-400" />
                Gmail Scanner (Read-Only)
              </div>
              <span className="text-xs font-mono text-neutral-500 dark:text-neutral-400">
                {googleAccessToken ? 'Ready' : 'Not linked'}
              </span>
            </div>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 leading-relaxed">
              Scan selected inbox queries for hackathon deadlines or event invites. Never sends emails.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => handleScanGmail()}
              disabled={loadingGmail}
              className="px-3 py-1.5 text-xs font-medium rounded-md text-white cursor-pointer"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              {loadingGmail ? 'Scanning...' : googleAccessToken ? 'Scan Inbox Now' : 'Connect & Scan'}
            </button>
          </div>
        </div>
      </section>

      {/* Gmail AI Scanner Panel */}
      <section className="p-6 rounded-md border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#10131A] space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-semibold text-neutral-900 dark:text-white flex items-center gap-2">
              <Mail className="w-4 h-4" style={{ color: 'var(--accent)' }} />
              Gmail Event &amp; Deadline Extractor
            </h2>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
              Search your authorized Gmail inbox, analyze an email with Gemini, and review before saving.
            </p>
          </div>
        </div>

        <form onSubmit={handleScanGmail} className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={gmailQuery}
              onChange={(e) => setGmailQuery(e.target.value)}
              placeholder="Gmail search query (e.g. hackathon OR deadline OR invite)"
              className="w-full pl-9 pr-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0B0D11] border border-neutral-200 dark:border-white/10 text-neutral-900 dark:text-white"
            />
          </div>
          <button
            type="submit"
            disabled={loadingGmail}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium rounded-md text-white cursor-pointer disabled:opacity-50"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            <RefreshCw className={`w-4 h-4 ${loadingGmail ? 'animate-spin' : ''}`} />
            {loadingGmail ? 'Fetching...' : 'Search Gmail'}
          </button>
        </form>

        {/* Review-before-save Drawer */}
        {reviewData && (
          <div className="p-5 rounded-md border border-violet-500/40 bg-violet-500/5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold text-neutral-900 dark:text-white">
                <Sparkles className="w-4 h-4 text-violet-400" />
                Review Extracted Details Before Saving
              </div>
              <button
                onClick={() => setReviewData(null)}
                className="text-xs text-neutral-500 hover:text-neutral-900 dark:hover:text-white cursor-pointer"
              >
                Dismiss
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block text-neutral-500 mb-1">Title</label>
                <input
                  type="text"
                  value={reviewData.title}
                  onChange={(e) => setReviewData({ ...reviewData, title: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-md bg-white dark:bg-[#0B0D11] border border-neutral-200 dark:border-white/10 text-neutral-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-neutral-500 mb-1">Organizer / Sender</label>
                <input
                  type="text"
                  value={reviewData.organizer}
                  onChange={(e) => setReviewData({ ...reviewData, organizer: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-md bg-white dark:bg-[#0B0D11] border border-neutral-200 dark:border-white/10 text-neutral-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-neutral-500 mb-1">Event Date (YYYY-MM-DD)</label>
                <input
                  type="text"
                  value={reviewData.date}
                  onChange={(e) => setReviewData({ ...reviewData, date: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-md bg-white dark:bg-[#0B0D11] border border-neutral-200 dark:border-white/10 text-neutral-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-neutral-500 mb-1">Deadline (YYYY-MM-DD)</label>
                <input
                  type="text"
                  value={reviewData.deadline}
                  onChange={(e) => setReviewData({ ...reviewData, deadline: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-md bg-white dark:bg-[#0B0D11] border border-neutral-200 dark:border-white/10 text-neutral-900 dark:text-white"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-neutral-500 mb-1">Summary</label>
                <textarea
                  rows={2}
                  value={reviewData.summary}
                  onChange={(e) => setReviewData({ ...reviewData, summary: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-md bg-white dark:bg-[#0B0D11] border border-neutral-200 dark:border-white/10 text-neutral-900 dark:text-white"
                />
              </div>
            </div>
            {canEdit && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  onClick={() => saveReviewedEmailAs('event')}
                  disabled={savingExtract}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md text-white cursor-pointer"
                  style={{ backgroundColor: 'var(--accent)' }}
                >
                  <Check className="w-3.5 h-3.5" /> Save to Calendar
                </button>
                <button
                  onClick={() => saveReviewedEmailAs('opportunity')}
                  disabled={savingExtract}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-neutral-200 dark:border-white/15 text-neutral-800 dark:text-white hover:bg-neutral-100 dark:hover:bg-white/5 cursor-pointer"
                >
                  Save to Hackathon Radar
                </button>
                <button
                  onClick={() => saveReviewedEmailAs('reminder')}
                  disabled={savingExtract}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-neutral-200 dark:border-white/15 text-neutral-800 dark:text-white hover:bg-neutral-100 dark:hover:bg-white/5 cursor-pointer"
                >
                  Save as Smart Reminder
                </button>
              </div>
            )}
          </div>
        )}

        {/* Gmail Results List */}
        {gmailMessages.length > 0 && (
          <div className="divide-y divide-neutral-200 dark:divide-white/10 border border-neutral-200 dark:border-white/10 rounded-md">
            {gmailMessages.map((msg) => (
              <div key={msg.id} className="p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <div className="font-medium text-sm text-neutral-900 dark:text-white truncate">
                    {msg.subject}
                  </div>
                  <div className="text-xs text-neutral-500 dark:text-neutral-400">
                    {msg.from} · {msg.date}
                  </div>
                  <p className="text-xs text-neutral-600 dark:text-neutral-300 line-clamp-2">{msg.snippet}</p>
                </div>
                <button
                  onClick={() => handleAnalyzeEmail(msg)}
                  disabled={analyzingId === msg.id}
                  className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-neutral-200 dark:border-white/10 text-neutral-800 dark:text-white hover:bg-neutral-100 dark:hover:bg-white/5 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
                  {analyzingId === msg.id ? 'Extracting...' : 'Extract with AI'}
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* GitHub Integration Section */}
      <section className="p-6 rounded-md border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#10131A] space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-semibold text-neutral-900 dark:text-white flex items-center gap-2">
              <Github className="w-5 h-5" />
              GitHub OAuth &amp; Repository Sync
            </h2>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
              Connect GitHub to import private or public repositories into Project Vault, or inspect any public repo URL below.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {ghStatus?.connected ? (
              <>
                <button
                  onClick={fetchGitHubStatus}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-neutral-200 dark:border-white/10 text-neutral-700 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-white/5 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingGh ? 'animate-spin' : ''}`} />
                  Refresh Repos
                </button>
                <button
                  onClick={handleDisconnectGitHub}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-red-500/30 text-red-500 hover:bg-red-500/10 cursor-pointer"
                >
                  <Unlink className="w-3.5 h-3.5" />
                  Disconnect
                </button>
              </>
            ) : (
              <button
                onClick={handleConnectGitHub}
                disabled={ghStatus !== null && !ghStatus.configured}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-md text-white cursor-pointer disabled:opacity-40"
                style={{ backgroundColor: 'var(--accent)' }}
              >
                <Github className="w-4 h-4" />
                Connect GitHub
              </button>
            )}
          </div>
        </div>

        {/* Setup guide if GitHub OAuth credentials aren't configured yet */}
        {ghStatus && !ghStatus.configured && (
          <div className="p-4 rounded-md bg-neutral-50 dark:bg-[#0B0D11] border border-neutral-200 dark:border-white/10 space-y-2.5 text-xs">
            <div className="font-medium text-neutral-900 dark:text-white">
              GitHub OAuth App Setup (Optional — Public Repo Inspection Works Immediately)
            </div>
            <p className="text-neutral-500 dark:text-neutral-400">
              To enable private repository browsing and one-click OAuth sync, register a GitHub OAuth App with these callback URLs and add{' '}
              <code className="font-mono text-neutral-800 dark:text-neutral-200">GITHUB_CLIENT_ID</code> and{' '}
              <code className="font-mono text-neutral-800 dark:text-neutral-200">GITHUB_CLIENT_SECRET</code> in Settings &gt; Secrets:
            </p>
            <div className="space-y-1.5 font-mono">
              <div className="flex items-center justify-between gap-2 bg-white dark:bg-[#10131A] px-3 py-1.5 rounded border border-neutral-200 dark:border-white/10">
                <span className="truncate text-neutral-700 dark:text-neutral-300">{DEV_GH_CALLBACK}</span>
                <button
                  type="button"
                  onClick={() => copyText(DEV_GH_CALLBACK)}
                  className="text-neutral-400 hover:text-neutral-900 dark:hover:text-white shrink-0 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="flex items-center justify-between gap-2 bg-white dark:bg-[#10131A] px-3 py-1.5 rounded border border-neutral-200 dark:border-white/10">
                <span className="truncate text-neutral-700 dark:text-neutral-300">{SHARED_GH_CALLBACK}</span>
                <button
                  type="button"
                  onClick={() => copyText(SHARED_GH_CALLBACK)}
                  className="text-neutral-400 hover:text-neutral-900 dark:hover:text-white shrink-0 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Connected GitHub Repos List */}
        {ghStatus?.connected && ghRepos.length > 0 && (
          <div className="space-y-2">
            <div className="text-xs font-mono uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
              Your Recent GitHub Repositories ({ghRepos.length})
            </div>
            <div className="divide-y divide-neutral-200 dark:divide-white/10 border border-neutral-200 dark:border-white/10 rounded-md max-h-96 overflow-y-auto">
              {ghRepos.map((repo) => (
                <div
                  key={repo.id}
                  className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <FolderGit2 className="w-4 h-4 text-neutral-400 shrink-0" />
                      <a
                        href={repo.html_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-medium text-sm text-neutral-900 dark:text-white hover:underline truncate"
                      >
                        {repo.full_name}
                      </a>
                      <span className="text-xs font-mono text-neutral-500">
                        {repo.language} · ★ {repo.stargazers_count} · {repo.private ? 'Private' : 'Public'}
                      </span>
                    </div>
                    {repo.description && (
                      <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1 line-clamp-1">
                        {repo.description}
                      </p>
                    )}
                  </div>

                  {canEdit && (
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {projects.length > 0 && (
                        <div className="flex items-center gap-1.5">
                          <select
                            value={selectedProjectByRepo[repo.id] || ''}
                            onChange={(e) =>
                              setSelectedProjectByRepo((prev) => ({ ...prev, [repo.id]: e.target.value }))
                            }
                            className="px-2 py-1.5 text-xs rounded-md bg-neutral-50 dark:bg-[#0B0D11] border border-neutral-200 dark:border-white/10 text-neutral-800 dark:text-neutral-200"
                          >
                            <option value="">Link to project...</option>
                            {projects.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name}
                              </option>
                            ))}
                          </select>
                          <button
                            onClick={() => handleLinkRepoToProject(repo)}
                            disabled={!selectedProjectByRepo[repo.id] || linkingRepoUrl === repo.html_url}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-neutral-200 dark:border-white/10 text-neutral-800 dark:text-white hover:bg-neutral-100 dark:hover:bg-white/5 disabled:opacity-40 cursor-pointer"
                          >
                            <Link2 className="w-3.5 h-3.5" /> Link
                          </button>
                        </div>
                      )}
                      <button
                        onClick={() => handleImportRepoAsProject(repo)}
                        disabled={linkingRepoUrl === repo.html_url}
                        className="px-3 py-1.5 text-xs font-medium rounded-md text-white cursor-pointer disabled:opacity-40"
                        style={{ backgroundColor: 'var(--accent)' }}
                      >
                        Import Project
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Public Repository Quick Inspector */}
        <div className="pt-4 border-t border-neutral-200 dark:border-white/10 space-y-3">
          <div className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
            Quick Public GitHub Repository Inspector
          </div>
          <form onSubmit={handleInspectManualRepo} className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={manualRepoUrl}
              onChange={(e) => setManualRepoUrl(e.target.value)}
              placeholder="https://github.com/owner/repository or owner/repo"
              className="flex-1 px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0B0D11] border border-neutral-200 dark:border-white/10 text-neutral-900 dark:text-white"
            />
            <button
              type="submit"
              disabled={inspectingRepo}
              className="px-4 py-2 text-sm font-medium rounded-md border border-neutral-200 dark:border-white/10 text-neutral-800 dark:text-white hover:bg-neutral-100 dark:hover:bg-white/5 cursor-pointer"
            >
              {inspectingRepo ? 'Inspecting...' : 'Inspect Repo'}
            </button>
          </form>

          {manualRepoInfo && (
            <div className="p-4 rounded-md bg-neutral-50 dark:bg-[#0B0D11] border border-neutral-200 dark:border-white/10 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-sm text-neutral-900 dark:text-white">
                  {manualRepoInfo.fullName}
                </span>
                <a
                  href={manualRepoInfo.htmlUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 hover:underline"
                  style={{ color: 'var(--accent)' }}
                >
                  Open on GitHub <ExternalLink className="w-3 h-3" />
                </a>
              </div>
              <p className="text-neutral-600 dark:text-neutral-300">{manualRepoInfo.description || 'No description.'}</p>
              <div className="font-mono text-neutral-500">
                {manualRepoInfo.language} · Branch: {manualRepoInfo.defaultBranch} · ★ {manualRepoInfo.stars} · Issues: {manualRepoInfo.openIssues}
              </div>
              {Array.isArray(manualRepoInfo.recentCommits) && manualRepoInfo.recentCommits.length > 0 && (
                <div className="pt-2 space-y-1 border-t border-neutral-200 dark:border-white/10">
                  <div className="text-neutral-500">Latest Commits</div>
                  {manualRepoInfo.recentCommits.map((c: any) => (
                    <div key={c.sha} className="flex items-center justify-between gap-2">
                      <span className="truncate text-neutral-700 dark:text-neutral-300">
                        <span className="font-mono text-neutral-500 mr-2">{c.sha}</span>
                        {c.message}
                      </span>
                      <span className="text-neutral-400 shrink-0">{c.author}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
