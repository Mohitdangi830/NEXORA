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
import { Sparkles, Send, Plus, MessageSquare, Trash2, Bot, FileSearch, BookOpen } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { clampStr, makeId, toLocalDateIso } from '../lib/workspaceService';
import { useNexora } from '../context/NexoraContext';
import { GeminiChatbotPanel } from '../components/ai/GeminiChatbotPanel';
import { DocumentAnalyzerPanel } from '../components/ai/DocumentAnalyzerPanel';
import { DeepResearchPanel } from '../components/ai/DeepResearchPanel';
import type { AiChatMessage, AiConversation } from '../types/nexora';

const CONTEXT_MODES = ['Workspace General', 'Projects', 'Ideas & MVP', 'Hackathons', 'Productivity', 'Team'] as const;

const PROMPT_PRESETS: Array<{ mode: (typeof CONTEXT_MODES)[number]; label: string; prompt: string }> = [
  {
    mode: 'Productivity',
    label: 'Find overdue tasks & priorities',
    prompt: 'Review my workspace tasks, reminders, and upcoming events. Highlight overdue tasks and list my top 5 priorities for this week.',
  },
  {
    mode: 'Projects',
    label: 'Summarize active projects & milestones',
    prompt: 'Summarize our active projects, identify any projects nearing deadlines with low progress, and suggest next milestones.',
  },
  {
    mode: 'Ideas & MVP',
    label: 'Rank saved ideas by MVP readiness',
    prompt: 'Review the ideas in our Idea Bank and suggest which idea is strongest to promote into a Project first, with a lean MVP plan.',
  },
  {
    mode: 'Hackathons',
    label: 'Build a hackathon prep checklist',
    prompt: 'Based on our tracked opportunities in Hackathon Radar, draft a 7-day team preparation schedule and submission checklist.',
  },
  {
    mode: 'Team',
    label: 'Draft weekly team update & meeting agenda',
    prompt: 'Summarize recent team activity logs and draft a crisp 15-minute team standup agenda.',
  },
];

export const NexoraAI: React.FC = () => {
  const {
    activeWorkspaceId,
    workspace,
    user,
    projects,
    tasks,
    ideas,
    events,
    opportunities,
    reminders,
    activityLogs,
    pushToast,
    requestConfirm,
  } = useNexora();

  const [aiTab, setAiTab] = useState<'workspace' | 'chatbot' | 'docs' | 'research'>('workspace');
  const [contextMode, setContextMode] = useState<(typeof CONTEXT_MODES)[number]>('Workspace General');
  const [conversations, setConversations] = useState<AiConversation[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<AiChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [thinking, setThinking] = useState(false);

  useEffect(() => {
    setConversations([]);
    setActiveConvId(null);
    setMessages([]);
    if (!activeWorkspaceId || !user) return;
    const q = query(
      collection(db, 'workspaces', activeWorkspaceId, 'aiConversations'),
      where('workspaceId', '==', activeWorkspaceId),
      where('ownerId', '==', user.uid),
      limit(20)
    );
    return onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<AiConversation, 'id'>) }))
          .sort((a, b) => (b.updatedAt?.seconds ?? 0) - (a.updatedAt?.seconds ?? 0));
        setConversations(list);
      },
      (err) => {
        console.warn('AI conversations listener error:', err.message);
      }
    );
  }, [activeWorkspaceId, user]);

  // Grounded workspace snapshot strictly from authorized client records
  const workspaceSnapshotText = useMemo(() => {
    const today = toLocalDateIso();
    const lines: string[] = [
      `Workspace: ${workspace?.name || 'NEXORA'} | Today: ${today}`,
      `Projects (${projects.length}): ${projects.slice(0, 12).map((p) => `${p.name} [${p.status}, ${p.progress}%, due ${p.targetDeadline || 'none'}]`).join('; ') || 'None'}`,
      `Tasks (${tasks.length}): ${tasks.slice(0, 20).map((t) => `${t.title} [${t.status}, ${t.priority}, due ${t.dueDate || 'none'}, owner ${t.assignedToName || 'unassigned'}]`).join('; ') || 'None'}`,
      `Ideas (${ideas.length}): ${ideas.slice(0, 12).map((i) => `${i.title} [${i.category}, ${i.status}, ${i.votesCount} votes]`).join('; ') || 'None'}`,
      `Upcoming Events (${events.length}): ${events.slice(0, 10).map((e) => `${e.name} [${e.date} ${e.time || ''}, ${e.eventType}]`).join('; ') || 'None'}`,
      `Hackathons/Opportunities (${opportunities.length}): ${opportunities.slice(0, 10).map((o) => `${o.name} [${o.category}, ${o.status}, deadline ${o.deadline || 'open'}]`).join('; ') || 'None'}`,
      `Active Reminders (${reminders.filter((r) => r.status !== 'Completed').length}): ${reminders.filter((r) => r.status !== 'Completed').slice(0, 8).map((r) => `${r.title} [${r.remindAt}]`).join('; ') || 'None'}`,
      `Recent Activity: ${activityLogs.slice(0, 8).map((a) => `${a.actorName} ${a.action} ${a.entityTitle}`).join('; ') || 'None'}`,
    ];
    return lines.join('\n');
  }, [workspace, projects, tasks, ideas, events, opportunities, reminders, activityLogs]);

  const sendPrompt = async (textToSend: string, overrideMode?: (typeof CONTEXT_MODES)[number]) => {
    const clean = textToSend.trim();
    if (!clean || !activeWorkspaceId || !user || thinking) return;

    const modeUsed = overrideMode || contextMode;
    if (overrideMode) setContextMode(overrideMode);

    const userMsg: AiChatMessage = { role: 'user', content: clean, timestamp: new Date().toISOString() };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput('');
    setThinking(true);

    try {
      const idToken = await user.getIdToken();
      const res = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          prompt: clean,
          contextType: modeUsed,
          workspaceContext: workspaceSnapshotText,
          history: messages.slice(-8),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setMessages(messages);
        setInput(clean);
        pushToast(data.error || 'NEXORA AI request failed.', 'error');
        return;
      }

      const aiMsg: AiChatMessage = {
        role: 'assistant',
        content: data.reply || 'No response returned.',
        timestamp: new Date().toISOString(),
      };
      const updated = [...nextHistory, aiMsg].slice(-50);
      setMessages(updated);

      if (activeConvId) {
        await updateDoc(doc(db, 'workspaces', activeWorkspaceId, 'aiConversations', activeConvId), {
          messages: updated,
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      } else {
        const newId = makeId('aic');
        setActiveConvId(newId);
        await setDoc(doc(db, 'workspaces', activeWorkspaceId, 'aiConversations', newId), {
          workspaceId: activeWorkspaceId,
          title: clampStr(clean, 100),
          contextType: modeUsed,
          messages: updated,
          ownerId: user.uid,
          createdBy: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }
    } catch {
      setMessages(messages);
      setInput(clean);
      pushToast('Network error connecting to NEXORA AI.', 'error');
    } finally {
      setThinking(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold text-neutral-900 dark:text-white">
            NEXORA AI Intelligence
          </h1>
          <p className="text-sm text-neutral-500 mt-1">
            Grounded strictly in your authorized workspace records. Suggestions are clearly separated from verified facts.
          </p>
        </div>

        {aiTab === 'workspace' && (
          <button
            type="button"
            onClick={() => {
              setActiveConvId(null);
              setMessages([]);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md border border-neutral-300 dark:border-[#262C3C] bg-white dark:bg-[#12151C] hover:border-[var(--accent)] cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" /> New Thread
          </button>
        )}
      </div>

      {/* AI Capability Switcher */}
      <div className="flex flex-wrap items-center gap-1.5 pb-4 border-b border-neutral-200 dark:border-[#222633]">
        {(
          [
            { id: 'workspace', label: 'Workspace Assistant', icon: Sparkles },
            { id: 'chatbot', label: 'Gemini Chatbot · Search & Maps', icon: Bot },
            { id: 'docs', label: 'Analyze Docs & Files', icon: FileSearch },
            { id: 'research', label: 'Deep Research', icon: BookOpen },
          ] as const
        ).map((tabItem) => {
          const Icon = tabItem.icon;
          const active = aiTab === tabItem.id;
          return (
            <button
              key={tabItem.id}
              type="button"
              onClick={() => setAiTab(tabItem.id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md border cursor-pointer transition-colors whitespace-nowrap ${
                active
                  ? 'border-[var(--accent)] bg-[var(--accent-muted)] text-neutral-900 dark:text-white'
                  : 'border-neutral-200 dark:border-[#222633] bg-white dark:bg-[#12151C] text-neutral-500 hover:text-neutral-900 dark:hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {tabItem.label}
            </button>
          );
        })}
      </div>

      {aiTab === 'chatbot' ? (
        <GeminiChatbotPanel />
      ) : aiTab === 'docs' ? (
        <DocumentAnalyzerPanel />
      ) : aiTab === 'research' ? (
        <DeepResearchPanel />
      ) : (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Saved Threads Rail */}
        <aside className="lg:col-span-3 space-y-4">
          <div className="text-xs font-semibold text-neutral-500">Focus Mode</div>
          <div className="space-y-1">
            {CONTEXT_MODES.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setContextMode(m)}
                className={`w-full text-left px-3 py-1.5 text-xs rounded-md transition-colors cursor-pointer ${
                  contextMode === m
                    ? 'bg-[var(--accent-muted)] text-neutral-900 dark:text-white font-medium'
                    : 'text-neutral-500 hover:bg-neutral-100 dark:hover:bg-[#171B26]'
                }`}
              >
                {m}
              </button>
            ))}
          </div>

          <div className="pt-4 border-t border-neutral-200 dark:border-[#222633]">
            <div className="text-xs font-semibold text-neutral-500 mb-2">Saved Threads ({conversations.length})</div>
            <div className="space-y-1 max-h-64 overflow-y-auto">
              {conversations.map((c) => (
                <div
                  key={c.id}
                  className={`group flex items-center gap-1 rounded px-2 py-1.5 text-xs ${
                    activeConvId === c.id
                      ? 'bg-neutral-200/70 dark:bg-[#1C2130] text-neutral-900 dark:text-white'
                      : 'text-neutral-500 hover:text-neutral-900 dark:hover:text-white'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setActiveConvId(c.id);
                      setMessages(c.messages || []);
                    }}
                    className="flex-1 min-w-0 text-left flex items-center gap-2 cursor-pointer"
                  >
                    <MessageSquare className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{c.title}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      requestConfirm({
                        title: `Delete thread "${c.title}"?`,
                        description: 'This permanently deletes this saved NEXORA AI conversation.',
                        confirmLabel: 'Delete Thread',
                        destructive: true,
                        onConfirm: async () => {
                          if (!activeWorkspaceId) return;
                          try {
                            await deleteDoc(doc(db, 'workspaces', activeWorkspaceId, 'aiConversations', c.id));
                            if (activeConvId === c.id) {
                              setActiveConvId(null);
                              setMessages([]);
                            }
                            pushToast('Conversation deleted.', 'info');
                          } catch (err) {
                            handleFirestoreError(err, OperationType.DELETE, `workspaces/${activeWorkspaceId}/aiConversations/${c.id}`);
                          }
                        },
                      })
                    }
                    className="p-1 opacity-60 sm:opacity-0 sm:group-hover:opacity-100 text-neutral-400 hover:text-red-500 shrink-0 cursor-pointer transition-opacity"
                    aria-label="Delete thread"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </aside>

        {/* Chat Stage */}
        <div className="lg:col-span-9 flex flex-col border border-neutral-200 dark:border-[#222633] rounded-lg bg-white dark:bg-[#12151C] min-h-[540px]">
          <div className="flex-1 p-5 overflow-y-auto space-y-5 max-h-[60vh]">
            {messages.length === 0 ? (
              <div className="py-6 space-y-6">
                <div className="flex items-center gap-2.5 text-sm font-medium text-neutral-900 dark:text-white">
                  <Sparkles className="w-4 h-4 text-[var(--accent)]" />
                  <span>Ask Gemini across your live workspace</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {PROMPT_PRESETS.map((p) => (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() => sendPrompt(p.prompt, p.mode)}
                      className="p-3.5 text-left rounded-md border border-neutral-200 dark:border-[#222633] hover:border-[var(--accent)] transition-colors cursor-pointer"
                    >
                      <div className="text-[11px] font-mono text-[var(--accent)]">{p.mode}</div>
                      <div className="mt-1 text-xs font-medium text-neutral-900 dark:text-white">{p.label}</div>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((m, idx) => (
                <div key={idx} className={m.role === 'user' ? 'flex justify-end' : 'flex justify-start'}>
                  <div
                    className={`max-w-[85%] rounded-lg px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                      m.role === 'user'
                        ? 'bg-[var(--accent)] text-white'
                        : 'bg-neutral-100 dark:bg-[#181C26] text-neutral-900 dark:text-neutral-100 border border-neutral-200 dark:border-[#262C3C]'
                    }`}
                  >
                    {m.content}
                  </div>
                </div>
              ))
            )}
            {thinking && (
              <div className="text-xs font-mono text-neutral-500">NEXORA AI is analyzing workspace records...</div>
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendPrompt(input);
            }}
            className="p-3.5 border-t border-neutral-200 dark:border-[#222633] flex items-center gap-2.5"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={`Ask about ${contextMode.toLowerCase()}...`}
              className="flex-1 px-3.5 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C] text-neutral-900 dark:text-white focus:outline-none focus:border-[var(--accent)]"
            />
            <button
              type="submit"
              disabled={thinking || !input.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white cursor-pointer disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" /> Send
            </button>
          </form>
        </div>
      </div>
      )}
    </div>
  );
};
