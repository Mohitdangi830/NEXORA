import React, { useEffect, useRef, useState } from 'react';
import {
  Send,
  Plus,
  MessageSquare,
  Trash2,
  Globe,
  MapPin,
  Sparkles,
  ExternalLink,
  LocateFixed,
  SlidersHorizontal,
} from 'lucide-react';
import { useNexora } from '../../context/NexoraContext';
import { sanitizeUrl } from '../../lib/workspaceService';

interface WebSource {
  title: string;
  uri: string;
}

interface MapsSource {
  title: string;
  uri: string;
  reviewSnippets: Array<{ text: string; uri: string }>;
}

interface ChatbotMessage {
  id?: number;
  role: 'user' | 'assistant';
  content: string;
  model?: string | null;
  sources?: {
    web: WebSource[];
    maps: MapsSource[];
  };
}

interface SqlChatSession {
  id: number;
  title: string;
  model: string;
  systemRole: string;
  systemInstruction: string;
  groundingMode: string;
  updatedAt: string;
}

const CHATBOT_MODELS = [
  { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen (Default · Free Tier)' },
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash Lite (Fast · Free Tier)' },
  { id: 'gemini-4-neon', label: 'Gemini 4 Neon (Paid Key)' },
  { id: 'gemini-4-carbon', label: 'Gemini 4 Carbon (Paid Key)' },
] as const;

const ROLE_PRESETS: Array<{ name: string; instruction: string }> = [
  {
    name: 'General Assistant',
    instruction:
      'You are a sharp, reliable AI assistant inside NEXORA. Provide clear, direct, structured answers.',
  },
  {
    name: 'Engineering Architect',
    instruction:
      'You are a principal software architect. Focus on clean system design, security, edge cases, and practical implementation tradeoffs.',
  },
  {
    name: 'Product & Strategy Lead',
    instruction:
      'You are a startup product strategist. Help define MVPs, user flows, pricing, launch checklists, and competitive positioning concisely.',
  },
  {
    name: 'Hackathon Mentor',
    instruction:
      'You are an experienced hackathon mentor and judge. Prioritize demo impact, rapid scoping, winning architecture, and pitch clarity.',
  },
  {
    name: 'Local & Venue Scout',
    instruction:
      'You are a helpful local venue and event location guide. Give accurate place recommendations with addresses, highlights, and practical logistics.',
  },
];

export const GeminiChatbotPanel: React.FC = () => {
  const { activeWorkspaceId, user, pushToast } = useNexora();

  const [sessions, setSessions] = useState<SqlChatSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<number | null>(null);
  const [messages, setMessages] = useState<ChatbotMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [loadingSessions, setLoadingSessions] = useState(false);

  const [model, setModel] = useState<string>('gemini-4-hydrogen');
  const [systemRole, setSystemRole] = useState<string>(ROLE_PRESETS[0].name);
  const [systemInstruction, setSystemInstruction] = useState<string>(ROLE_PRESETS[0].instruction);
  const [showSystemConfig, setShowSystemConfig] = useState(false);

  const [groundingMode, setGroundingMode] = useState<'none' | 'search' | 'maps'>('none');
  const [userCoords, setUserCoords] = useState<{ latitude: number; longitude: number } | null>(null);
  const [locating, setLocating] = useState(false);

  const bottomRef = useRef<HTMLDivElement | null>(null);

  const loadSessions = async () => {
    if (!activeWorkspaceId || !user) return;
    setLoadingSessions(true);
    try {
      const idToken = await user.getIdToken();
      const res = await fetch(`/api/ai/sql-sessions?workspaceId=${encodeURIComponent(activeWorkspaceId)}`, {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      if (res.ok) {
        const data = await res.json();
        setSessions(Array.isArray(data.sessions) ? data.sessions : []);
      }
    } catch {
      // keep silent if initial fetch fails
    } finally {
      setLoadingSessions(false);
    }
  };

  useEffect(() => {
    loadSessions();
    setActiveSessionId(null);
    setMessages([]);
  }, [activeWorkspaceId, user?.uid]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  const handleOpenSession = async (session: SqlChatSession) => {
    if (!user) return;
    try {
      const idToken = await user.getIdToken();
      const res = await fetch(`/api/ai/sql-sessions/${session.id}`, {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      if (!res.ok) {
        pushToast('Unable to open saved conversation.', 'error');
        return;
      }
      const data = await res.json();
      setActiveSessionId(session.id);
      setModel(session.model || 'gemini-4-hydrogen');
      setSystemRole(session.systemRole || ROLE_PRESETS[0].name);
      setSystemInstruction(session.systemInstruction || ROLE_PRESETS[0].instruction);
      setGroundingMode(
        session.groundingMode === 'search' || session.groundingMode === 'maps'
          ? session.groundingMode
          : 'none'
      );
      setMessages(Array.isArray(data.messages) ? data.messages : []);
    } catch {
      pushToast('Network error loading conversation.', 'error');
    }
  };

  const handleDeleteSession = async (sessionId: number) => {
    if (!user) return;
    try {
      const idToken = await user.getIdToken();
      const res = await fetch(`/api/ai/sql-sessions/${sessionId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${idToken}` },
      });
      if (res.ok) {
        setSessions((prev) => prev.filter((s) => s.id !== sessionId));
        if (activeSessionId === sessionId) {
          setActiveSessionId(null);
          setMessages([]);
        }
        pushToast('Conversation deleted.', 'info');
      }
    } catch {
      pushToast('Unable to delete conversation.', 'error');
    }
  };

  const detectLocationForMaps = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      pushToast('Geolocation is unavailable in this browser.', 'error');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setUserCoords({
          latitude: Number(pos.coords.latitude.toFixed(5)),
          longitude: Number(pos.coords.longitude.toFixed(5)),
        });
        setLocating(false);
        pushToast('Location enabled for Google Maps grounding.', 'success');
      },
      () => {
        setLocating(false);
        pushToast('Location permission unavailable. You can still mention a city in your prompt.', 'info');
      },
      { timeout: 8000 }
    );
  };

  const handleSend = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const clean = input.trim();
    if (!clean || !activeWorkspaceId || !user || sending) return;

    const userMessage: ChatbotMessage = { role: 'user', content: clean };
    const optimistic = [...messages, userMessage];
    setMessages(optimistic);
    setInput('');
    setSending(true);

    try {
      const idToken = await user.getIdToken();
      const res = await fetch('/api/ai/chatbot', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          sessionId: activeSessionId,
          workspaceId: activeWorkspaceId,
          message: clean,
          model,
          systemRole,
          systemInstruction,
          groundingMode,
          userLatLng: groundingMode === 'maps' ? userCoords : undefined,
          history: messages.slice(-14),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setMessages(messages);
        setInput(clean);
        pushToast(data.error || 'Chatbot request failed.', 'error');
        return;
      }

      const aiMessage: ChatbotMessage = {
        role: 'assistant',
        content: data.reply || 'No response generated.',
        model: data.model,
        sources: data.sources,
      };
      setMessages([...optimistic, aiMessage]);

      if (typeof data.sessionId === 'number') {
        setActiveSessionId(data.sessionId);
        loadSessions();
      }
    } catch {
      setMessages(messages);
      setInput(clean);
      pushToast('Network error contacting Gemini Chatbot.', 'error');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Left Rail: Model, Grounding, Role & SQL-Saved Sessions */}
      <aside className="lg:col-span-3 space-y-4">
        <button
          type="button"
          onClick={() => {
            setActiveSessionId(null);
            setMessages([]);
          }}
          className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-neutral-300 dark:border-[#262C3C] bg-white dark:bg-[#12151C] hover:border-[var(--accent)] cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" /> New Chatbot Session
        </button>

        {/* Grounding Mode Selector */}
        <div className="space-y-1.5">
          <div className="text-xs font-semibold text-neutral-500">Live Data Grounding</div>
          <div className="grid grid-cols-1 gap-1.5">
            <button
              type="button"
              onClick={() => setGroundingMode('none')}
              className={`flex items-center gap-2 px-3 py-2 text-xs rounded-md border text-left cursor-pointer transition-colors ${
                groundingMode === 'none'
                  ? 'border-[var(--accent)] bg-[var(--accent-muted)] text-neutral-900 dark:text-white font-medium'
                  : 'border-neutral-200 dark:border-[#222633] text-neutral-500 hover:text-neutral-900 dark:hover:text-white'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span>Standard Gemini Chat</span>
            </button>
            <button
              type="button"
              onClick={() => setGroundingMode('search')}
              className={`flex items-center gap-2 px-3 py-2 text-xs rounded-md border text-left cursor-pointer transition-colors ${
                groundingMode === 'search'
                  ? 'border-[#22D3EE] bg-[#22D3EE]/10 text-neutral-900 dark:text-white font-medium'
                  : 'border-neutral-200 dark:border-[#222633] text-neutral-500 hover:text-neutral-900 dark:hover:text-white'
              }`}
            >
              <Globe className="w-3.5 h-3.5 text-[#22D3EE] shrink-0" />
              <span>Google Search Grounding</span>
            </button>
            <button
              type="button"
              onClick={() => setGroundingMode('maps')}
              className={`flex items-center gap-2 px-3 py-2 text-xs rounded-md border text-left cursor-pointer transition-colors ${
                groundingMode === 'maps'
                  ? 'border-emerald-500 bg-emerald-500/10 text-neutral-900 dark:text-white font-medium'
                  : 'border-neutral-200 dark:border-[#222633] text-neutral-500 hover:text-neutral-900 dark:hover:text-white'
              }`}
            >
              <MapPin className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
              <span>Google Maps Grounding</span>
            </button>
          </div>

          {groundingMode === 'maps' && (
            <button
              type="button"
              onClick={detectLocationForMaps}
              disabled={locating}
              className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium rounded-md border border-neutral-300 dark:border-[#262C3C] bg-neutral-50 dark:bg-[#0E1117] hover:border-emerald-500 cursor-pointer"
            >
              <LocateFixed className={`w-3 h-3 text-emerald-500 ${locating ? 'animate-pulse' : ''}`} />
              {userCoords
                ? `GPS: ${userCoords.latitude.toFixed(2)}, ${userCoords.longitude.toFixed(2)}`
                : locating
                  ? 'Detecting location...'
                  : 'Use My Location for Nearby Places'}
            </button>
          )}
        </div>

        {/* Model Selector */}
        <div className="space-y-1.5">
          <label className="block text-xs font-semibold text-neutral-500">Model</label>
          <select
            value={groundingMode === 'none' ? model : 'gemini-4-hydrogen'}
            disabled={groundingMode !== 'none'}
            onChange={(e) => setModel(e.target.value)}
            className="w-full px-2.5 py-1.5 text-xs rounded-md bg-white dark:bg-[#12151C] border border-neutral-300 dark:border-[#262C3C] disabled:opacity-60"
          >
            {CHATBOT_MODELS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
        </div>

        {/* Role & System Instruction */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label className="text-xs font-semibold text-neutral-500">System Role</label>
            <button
              type="button"
              onClick={() => setShowSystemConfig((v) => !v)}
              className="inline-flex items-center gap-1 text-[11px] text-[var(--accent)] hover:underline cursor-pointer"
            >
              <SlidersHorizontal className="w-3 h-3" /> {showSystemConfig ? 'Hide' : 'Customize'}
            </button>
          </div>
          <select
            value={systemRole}
            onChange={(e) => {
              const selected = ROLE_PRESETS.find((r) => r.name === e.target.value);
              setSystemRole(e.target.value);
              if (selected) setSystemInstruction(selected.instruction);
            }}
            className="w-full px-2.5 py-1.5 text-xs rounded-md bg-white dark:bg-[#12151C] border border-neutral-300 dark:border-[#262C3C]"
          >
            {ROLE_PRESETS.map((r) => (
              <option key={r.name} value={r.name}>
                {r.name}
              </option>
            ))}
          </select>
          {showSystemConfig && (
            <textarea
              rows={3}
              value={systemInstruction}
              onChange={(e) => setSystemInstruction(e.target.value)}
              placeholder="Custom system instruction..."
              className="w-full px-2.5 py-1.5 text-xs rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C]"
            />
          )}
        </div>

        {/* Cloud SQL Saved History */}
        <div className="pt-3 border-t border-neutral-200 dark:border-[#222633]">
          <div className="text-xs font-semibold text-neutral-500 mb-2">
            Saved History ({sessions.length})
          </div>
          <div className="space-y-1 max-h-56 overflow-y-auto">
            {loadingSessions && sessions.length === 0 ? (
              <div className="text-[11px] text-neutral-500">Loading history...</div>
            ) : sessions.length === 0 ? (
              <div className="text-[11px] text-neutral-500">No saved chatbot threads yet.</div>
            ) : (
              sessions.map((s) => (
                <div
                  key={s.id}
                  className={`group flex items-center gap-1 rounded px-2 py-1.5 text-xs ${
                    activeSessionId === s.id
                      ? 'bg-neutral-200/70 dark:bg-[#1C2130] text-neutral-900 dark:text-white'
                      : 'text-neutral-500 hover:text-neutral-900 dark:hover:text-white'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleOpenSession(s)}
                    className="flex-1 min-w-0 text-left flex items-center gap-2 cursor-pointer"
                  >
                    <MessageSquare className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{s.title}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteSession(s.id)}
                    className="p-1 opacity-60 sm:opacity-0 sm:group-hover:opacity-100 text-neutral-400 hover:text-red-500 shrink-0 cursor-pointer"
                    aria-label="Delete chat session"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </aside>

      {/* Main Conversation Stage */}
      <div className="lg:col-span-9 flex flex-col border border-neutral-200 dark:border-[#222633] rounded-lg bg-white dark:bg-[#12151C] min-h-[560px]">
        <div className="px-4 py-2.5 border-b border-neutral-200 dark:border-[#222633] flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-500">
          <span>
            Role: <strong className="text-neutral-900 dark:text-white">{systemRole}</strong>
          </span>
          <span className="font-mono text-[11px]">
            {groundingMode === 'search'
              ? 'Google Search Grounded · gemini-4-hydrogen'
              : groundingMode === 'maps'
                ? 'Google Maps Grounded · gemini-4-hydrogen'
                : model}
          </span>
        </div>

        <div className="flex-1 p-5 overflow-y-auto space-y-5 max-h-[60vh]">
          {messages.length === 0 ? (
            <div className="py-8 space-y-5">
              <div className="text-sm font-medium text-neutral-900 dark:text-white">
                {groundingMode === 'search'
                  ? 'Ask anything requiring live web facts & citations'
                  : groundingMode === 'maps'
                    ? 'Ask about real-world places, venues, coworking spaces, or restaurants'
                    : 'Start a multi-turn conversation with Gemini'}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {[
                  {
                    mode: 'search' as const,
                    label: 'Live Web Search',
                    prompt: 'What are the latest major AI and web development conferences happening this quarter?',
                  },
                  {
                    mode: 'maps' as const,
                    label: 'Google Maps Places',
                    prompt: 'Find top-rated coworking spaces and developer-friendly cafes near Bengaluru or San Francisco.',
                  },
                  {
                    mode: 'none' as const,
                    label: 'Architecture Review',
                    prompt: 'Compare PostgreSQL with Drizzle ORM vs Firestore for a collaborative team SaaS app.',
                  },
                  {
                    mode: 'none' as const,
                    label: 'Hackathon Pitch',
                    prompt: 'Help us structure a crisp 3-minute hackathon demo pitch and judging Q&A.',
                  },
                ].map((example) => (
                  <button
                    key={example.label}
                    type="button"
                    onClick={() => {
                      setGroundingMode(example.mode);
                      setInput(example.prompt);
                    }}
                    className="p-3.5 text-left rounded-md border border-neutral-200 dark:border-[#222633] hover:border-[var(--accent)] transition-colors cursor-pointer"
                  >
                    <div className="text-[11px] font-mono text-[var(--accent)]">{example.label}</div>
                    <div className="mt-1 text-xs text-neutral-700 dark:text-neutral-300 line-clamp-2">
                      {example.prompt}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((m, idx) => (
              <div key={idx} className={m.role === 'user' ? 'flex justify-end' : 'flex justify-start'}>
                <div
                  className={`max-w-[88%] rounded-lg px-4 py-3 text-sm leading-relaxed space-y-3 ${
                    m.role === 'user'
                      ? 'bg-[var(--accent)] text-white whitespace-pre-wrap'
                      : 'bg-neutral-100 dark:bg-[#181C26] text-neutral-900 dark:text-neutral-100 border border-neutral-200 dark:border-[#262C3C]'
                  }`}
                >
                  <div className="whitespace-pre-wrap">{m.content}</div>

                  {/* Clickable Google Search Web Sources */}
                  {m.sources?.web && m.sources.web.length > 0 && (
                    <div className="pt-2.5 border-t border-neutral-200 dark:border-[#262C3C] space-y-1.5">
                      <div className="text-[11px] font-semibold text-neutral-500 flex items-center gap-1.5">
                        <Globe className="w-3 h-3 text-[#22D3EE]" /> Web Sources
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {m.sources.web.map((src, sIdx) => {
                          const safeUri = sanitizeUrl(src.uri);
                          return safeUri ? (
                            <a
                              key={`${safeUri}-${sIdx}`}
                              href={safeUri}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] rounded bg-white dark:bg-[#11141C] border border-neutral-200 dark:border-[#2A3042] text-neutral-700 dark:text-neutral-200 hover:border-[#22D3EE]"
                            >
                              <span className="truncate max-w-[200px]">{src.title}</span>
                              <ExternalLink className="w-3 h-3 shrink-0 text-[#22D3EE]" />
                            </a>
                          ) : (
                            <span
                              key={sIdx}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] rounded bg-white dark:bg-[#11141C] border border-neutral-200 dark:border-[#2A3042] text-neutral-500"
                            >
                              <span className="truncate max-w-[200px]">{src.title}</span>
                            </span>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Clickable Google Maps Place & Review Sources */}
                  {m.sources?.maps && m.sources.maps.length > 0 && (
                    <div className="pt-2.5 border-t border-neutral-200 dark:border-[#262C3C] space-y-2">
                      <div className="text-[11px] font-semibold text-neutral-500 flex items-center gap-1.5">
                        <MapPin className="w-3 h-3 text-emerald-500" /> Google Maps Places &amp; Reviews
                      </div>
                      <div className="space-y-1.5">
                        {m.sources.maps.map((place, pIdx) => {
                          const safePlaceUri = sanitizeUrl(place.uri);
                          return (
                            <div
                              key={`${safePlaceUri || place.title}-${pIdx}`}
                              className="p-2 rounded bg-white dark:bg-[#11141C] border border-neutral-200 dark:border-[#2A3042] text-xs space-y-1"
                            >
                              {safePlaceUri ? (
                                <a
                                  href={safePlaceUri}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1.5 font-medium text-emerald-600 dark:text-emerald-400 hover:underline"
                                >
                                  <span>{place.title}</span>
                                  <ExternalLink className="w-3 h-3" />
                                </a>
                              ) : (
                                <span className="font-medium text-emerald-600 dark:text-emerald-400">
                                  {place.title}
                                </span>
                              )}
                              {place.reviewSnippets.length > 0 && (
                                <div className="space-y-1 pl-2 border-l-2 border-emerald-500/40">
                                  {place.reviewSnippets.map((rev, rIdx) => {
                                    const safeRevUri = sanitizeUrl(rev.uri);
                                    return safeRevUri ? (
                                      <a
                                        key={rIdx}
                                        href={safeRevUri}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="block text-[11px] text-neutral-500 hover:text-neutral-900 dark:hover:text-white"
                                      >
                                        &ldquo;{rev.text}&rdquo;
                                      </a>
                                    ) : (
                                      <span key={rIdx} className="block text-[11px] text-neutral-500">
                                        &ldquo;{rev.text}&rdquo;
                                      </span>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ))
          )}
          {sending && (
            <div className="text-xs font-mono text-neutral-500">
              {groundingMode === 'search'
                ? 'Searching Google and synthesizing cited answer...'
                : groundingMode === 'maps'
                  ? 'Querying Google Maps places and reviews...'
                  : 'Gemini is generating response...'}
            </div>
          )}
          <div ref={bottomRef} />
        </div>

        <form
          onSubmit={handleSend}
          className="p-3.5 border-t border-neutral-200 dark:border-[#222633] flex items-center gap-2.5"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={
              groundingMode === 'search'
                ? 'Ask a real-time web question...'
                : groundingMode === 'maps'
                  ? 'Ask about places, venues, or nearby locations...'
                  : 'Send a message to Gemini...'
            }
            className="flex-1 px-3.5 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C] text-neutral-900 dark:text-white focus:outline-none focus:border-[var(--accent)]"
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white cursor-pointer disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5" /> Send
          </button>
        </form>
      </div>
    </div>
  );
};
