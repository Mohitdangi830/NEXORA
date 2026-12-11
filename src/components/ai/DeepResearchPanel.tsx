import React, { useEffect, useRef, useState } from 'react';
import {
  Search,
  ExternalLink,
  Loader2,
  BookOpen,
  Brain,
  Link2,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import { useNexora } from '../../context/NexoraContext';
import { sanitizeUrl } from '../../lib/workspaceService';

interface ResearchStep {
  type: string;
  text?: string;
  queries?: string[];
  urls?: string[];
}

interface ResearchJob {
  id?: number | null;
  interactionId: string;
  prompt: string;
  status: string;
  steps: ResearchStep[];
  reportMarkdown: string;
  citations: string[];
  errorMessage: string | null;
  updatedAt?: string;
}

export const DeepResearchPanel: React.FC = () => {
  const { activeWorkspaceId, user, pushToast } = useNexora();

  const [prompt, setPrompt] = useState('');
  const [starting, setStarting] = useState(false);
  const [jobs, setJobs] = useState<ResearchJob[]>([]);
  const [activeJob, setActiveJob] = useState<ResearchJob | null>(null);
  const [startError, setStartError] = useState<string | null>(null);

  const pollTimerRef = useRef<number | null>(null);

  const stopPolling = () => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  };

  const loadJobs = async () => {
    if (!activeWorkspaceId || !user) return;
    try {
      const idToken = await user.getIdToken();
      const res = await fetch(`/api/ai/deep-research?workspaceId=${encodeURIComponent(activeWorkspaceId)}`, {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      if (res.ok) {
        const data = await res.json();
        setJobs(Array.isArray(data.jobs) ? data.jobs : []);
      }
    } catch {
      // ignore initial error
    }
  };

  useEffect(() => {
    stopPolling();
    setActiveJob(null);
    setJobs([]);
    setStartError(null);
    loadJobs();
    return () => stopPolling();
  }, [activeWorkspaceId, user?.uid]);

  const pollInteraction = async (interactionId: string) => {
    if (!user) return;
    try {
      const idToken = await user.getIdToken();
      const res = await fetch(`/api/ai/deep-research/${encodeURIComponent(interactionId)}`, {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      const data = await res.json();
      if (!res.ok) {
        stopPolling();
        setActiveJob((prev) =>
          prev && prev.interactionId === interactionId
            ? { ...prev, status: 'failed', errorMessage: data.error || 'Research polling failed.' }
            : prev
        );
        return;
      }

      setActiveJob((prev) => {
        if (!prev || prev.interactionId !== interactionId) return prev;
        return {
          ...prev,
          status: data.status,
          steps: Array.isArray(data.steps) ? data.steps : prev.steps,
          reportMarkdown: data.reportMarkdown || prev.reportMarkdown,
          citations: Array.isArray(data.citations) ? data.citations : prev.citations,
          errorMessage: data.errorMessage || null,
        };
      });

      if (data.status === 'completed' || data.status === 'failed' || data.status === 'cancelled') {
        stopPolling();
        loadJobs();
      }
    } catch {
      // keep polling on transient network blip
    }
  };

  const startPolling = (interactionId: string) => {
    stopPolling();
    pollInteraction(interactionId);
    pollTimerRef.current = window.setInterval(() => {
      pollInteraction(interactionId);
    }, 5000);
  };

  const handleStartResearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = prompt.trim();
    if (!clean || !activeWorkspaceId || !user || starting) return;

    setStarting(true);
    setStartError(null);
    stopPolling();

    try {
      const idToken = await user.getIdToken();
      const res = await fetch('/api/ai/deep-research', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          workspaceId: activeWorkspaceId,
          prompt: clean,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setStartError(data.error || 'Could not start Deep Research.');
        pushToast(data.error || 'Could not start Deep Research.', 'error');
        return;
      }

      const nextJob: ResearchJob = {
        id: data.jobId,
        interactionId: data.interactionId,
        prompt: clean,
        status: data.status || 'in_progress',
        steps: [],
        reportMarkdown: '',
        citations: [],
        errorMessage: null,
      };
      setActiveJob(nextJob);
      setPrompt('');
      loadJobs();
      startPolling(data.interactionId);
    } catch {
      setStartError('Network error starting Deep Research.');
      pushToast('Network error starting Deep Research.', 'error');
    } finally {
      setStarting(false);
    }
  };

  const isRunning = activeJob && (activeJob.status === 'in_progress' || activeJob.status === 'queued');

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Left Rail: Saved Research Reports */}
      <aside className="lg:col-span-3 space-y-3">
        <div className="text-xs font-semibold text-neutral-500">
          Saved Research Runs ({jobs.length})
        </div>
        <div className="space-y-1.5 max-h-[520px] overflow-y-auto">
          {jobs.length === 0 ? (
            <div className="text-xs text-neutral-500">
              Launch an autonomous Deep Research task to generate comprehensive cited reports.
            </div>
          ) : (
            jobs.map((job) => (
              <button
                key={job.interactionId}
                type="button"
                onClick={() => {
                  setActiveJob(job);
                  if (job.status === 'in_progress' || job.status === 'queued') {
                    startPolling(job.interactionId);
                  } else {
                    stopPolling();
                  }
                }}
                className={`w-full p-2.5 rounded-md border text-left cursor-pointer transition-colors ${
                  activeJob?.interactionId === job.interactionId
                    ? 'border-[var(--accent)] bg-[var(--accent-muted)]'
                    : 'border-neutral-200 dark:border-[#222633] bg-white dark:bg-[#12151C] hover:border-neutral-400'
                }`}
              >
                <div className="text-xs font-medium text-neutral-900 dark:text-white line-clamp-2">
                  {job.prompt}
                </div>
                <div className="text-[11px] font-mono text-neutral-500 mt-1">{job.status}</div>
              </button>
            ))
          )}
        </div>
      </aside>

      {/* Main Deep Research Stage */}
      <div className="lg:col-span-9 space-y-5">
        <form
          onSubmit={handleStartResearch}
          className="rounded-lg border border-neutral-200 dark:border-[#222633] bg-white dark:bg-[#12151C] p-5 space-y-3.5"
        >
          <div>
            <h2 className="text-sm font-semibold text-neutral-900 dark:text-white flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-[var(--accent)]" />
              Autonomous Deep Research Agent
            </h2>
            <p className="text-xs text-neutral-500 mt-0.5">
              Powered by <code className="font-mono">deep-research-preview-04-2026</code>. Plans multi-step web searches, reads sources, and synthesizes a detailed cited report (requires a billing-enabled Gemini API key in Settings &gt; Secrets).
            </p>
          </div>

          <textarea
            rows={3}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Example: Research the competitive landscape, pricing models, and technical architectures of collaborative developer workspace tools in 2026..."
            className="w-full px-3.5 py-2.5 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C] text-neutral-900 dark:text-white focus:outline-none focus:border-[var(--accent)]"
          />

          {startError && (
            <div className="p-3 rounded-md bg-amber-500/10 border border-amber-500/30 text-xs text-amber-700 dark:text-amber-300 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{startError}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-[11px] text-neutral-500">
              Runs autonomously in the background and streams live reasoning &amp; search steps.
            </div>
            <button
              type="submit"
              disabled={starting || !prompt.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white cursor-pointer disabled:opacity-50"
            >
              {starting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
              {starting ? 'Starting Agent...' : 'Run Deep Research'}
            </button>
          </div>
        </form>

        {activeJob && (
          <div className="rounded-lg border border-neutral-200 dark:border-[#222633] bg-white dark:bg-[#12151C] p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-neutral-200 dark:border-[#222633]">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-neutral-900 dark:text-white">
                  {activeJob.prompt}
                </div>
                <div className="text-[11px] font-mono text-neutral-500 mt-0.5">
                  Interaction: {activeJob.interactionId}
                </div>
              </div>
              <div className="inline-flex items-center gap-1.5 text-xs font-medium">
                {isRunning ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#22D3EE]" />
                    <span className="text-[#22D3EE]">Researching...</span>
                  </>
                ) : activeJob.status === 'completed' ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                    <span className="text-emerald-500">Completed</span>
                  </>
                ) : (
                  <>
                    <AlertCircle className="w-3.5 h-3.5 text-red-500" />
                    <span className="text-red-500">{activeJob.status}</span>
                  </>
                )}
              </div>
            </div>

            {activeJob.errorMessage && (
              <div className="p-3 rounded-md bg-red-500/10 border border-red-500/30 text-xs text-red-600 dark:text-red-300">
                {activeJob.errorMessage}
              </div>
            )}

            {/* Live Proof-of-Work Progress Steps */}
            {activeJob.steps.length > 0 && (
              <div className="space-y-2">
                <div className="text-xs font-semibold text-neutral-500">
                  Research Activity ({activeJob.steps.length} steps)
                </div>
                <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                  {activeJob.steps.map((step, idx) => (
                    <div
                      key={idx}
                      className="p-2.5 rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-200 dark:border-[#222633] text-xs space-y-1"
                    >
                      {step.type === 'thought' && (
                        <div className="flex items-start gap-2 text-neutral-700 dark:text-neutral-300">
                          <Brain className="w-3.5 h-3.5 text-[var(--accent)] shrink-0 mt-0.5" />
                          <span>{step.text}</span>
                        </div>
                      )}
                      {step.type === 'google_search_call' && (
                        <div className="flex items-start gap-2 text-neutral-700 dark:text-neutral-300">
                          <Search className="w-3.5 h-3.5 text-[#22D3EE] shrink-0 mt-0.5" />
                          <span>Searched: {(step.queries || []).join(' · ')}</span>
                        </div>
                      )}
                      {step.type === 'url_context_call' && (
                        <div className="flex items-start gap-2 text-neutral-700 dark:text-neutral-300">
                          <Link2 className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
                          <span className="truncate">Reading: {(step.urls || []).join(', ')}</span>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Final Research Report */}
            {activeJob.reportMarkdown && (
              <div className="space-y-2">
                <div className="text-xs font-semibold text-neutral-500">Research Report</div>
                <div className="p-4 rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-200 dark:border-[#222633] text-sm text-neutral-800 dark:text-neutral-100 whitespace-pre-wrap leading-relaxed max-h-[55vh] overflow-y-auto">
                  {activeJob.reportMarkdown}
                </div>
              </div>
            )}

            {/* Citations */}
            {activeJob.citations.length > 0 && (
              <div className="space-y-2 pt-2 border-t border-neutral-200 dark:border-[#222633]">
                <div className="text-xs font-semibold text-neutral-500">
                  Sources &amp; Citations ({activeJob.citations.length})
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {activeJob.citations.map((uri, idx) => {
                    const safeUri = sanitizeUrl(uri);
                    return safeUri ? (
                      <a
                        key={`${safeUri}-${idx}`}
                        href={safeUri}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] rounded bg-neutral-50 dark:bg-[#0E1117] border border-neutral-200 dark:border-[#262C3C] text-neutral-700 dark:text-neutral-200 hover:border-[var(--accent)]"
                      >
                        <span className="truncate max-w-[220px]">{safeUri.replace(/^https?:\/\//, '')}</span>
                        <ExternalLink className="w-3 h-3 shrink-0" />
                      </a>
                    ) : null;
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
