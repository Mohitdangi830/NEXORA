import React, { useMemo, useState, useEffect } from 'react';
import {
  Search,
  FolderKanban,
  FileCode2,
  Calendar,
  Trophy,
  Lightbulb,
  CheckSquare,
  FileText,
  Users,
  Sparkles,
  Plus,
  X,
  ArrowRight,
} from 'lucide-react';
import { useNexora } from '../context/NexoraContext';
import type { NavTab } from '../types/nexora';

interface SearchResultItem {
  id: string;
  label: string;
  meta: string;
  tab: NavTab;
  kind: 'action' | 'project' | 'file' | 'event' | 'opportunity' | 'idea' | 'task' | 'note' | 'member';
  projectId?: string;
  onSelect?: () => void;
}

export const CommandPalette: React.FC = () => {
  const {
    commandPaletteOpen,
    setCommandPaletteOpen,
    setActiveTab,
    setSelectedProjectId,
    setQuickCaptureOpen,
    projects,
    files,
    events,
    opportunities,
    ideas,
    tasks,
    meetingNotes,
    members,
  } = useNexora();

  const [queryText, setQueryText] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);

  useEffect(() => {
    if (commandPaletteOpen) {
      setQueryText('');
      setSelectedIndex(0);
    }
  }, [commandPaletteOpen]);

  const results = useMemo<SearchResultItem[]>(() => {
    const q = queryText.trim().toLowerCase();

    const quickActions: SearchResultItem[] = [
      {
        id: 'act-idea',
        label: 'Quick capture new idea',
        meta: 'Action · Idea Bank',
        tab: 'ideas',
        kind: 'action',
        onSelect: () => setQuickCaptureOpen(true),
      },
      { id: 'act-project', label: 'Go to Project Vault', meta: 'Action · Create or manage projects', tab: 'projects', kind: 'action' },
      { id: 'act-file', label: 'Open Cloud File Vault', meta: 'Action · Upload or browse files', tab: 'files', kind: 'action' },
      { id: 'act-event', label: 'Open Events & Calendar', meta: 'Action · Schedule or sync Google Calendar', tab: 'calendar', kind: 'action' },
      { id: 'act-hack', label: 'Open Hackathon Radar', meta: 'Action · Track or discover competitions', tab: 'opportunities', kind: 'action' },
      { id: 'act-task', label: 'Open Tasks & Reminders', meta: 'Action · Manage tasks and never miss anything', tab: 'tasks', kind: 'action' },
      { id: 'act-ai', label: 'Launch NEXORA AI Intelligence', meta: 'Action · Ask Gemini about workspace data', tab: 'ai', kind: 'action' },
      { id: 'act-meetings', label: 'Open AI Meeting Notes', meta: 'Action · Extract tasks and decisions', tab: 'meetings', kind: 'action' },
    ];

    if (!q) return quickActions;

    const matched: SearchResultItem[] = [];
    quickActions.forEach((a) => {
      if (a.label.toLowerCase().includes(q) || a.meta.toLowerCase().includes(q)) matched.push(a);
    });

    projects.forEach((p) => {
      if (p.name.toLowerCase().includes(q) || (p.description || '').toLowerCase().includes(q) || p.category.toLowerCase().includes(q)) {
        matched.push({
          id: `prj-${p.id}`,
          label: p.name,
          meta: `Project · ${p.status} · ${p.progress}%`,
          tab: 'projects',
          kind: 'project',
          projectId: p.id,
        });
      }
    });

    ideas.forEach((i) => {
      if (i.title.toLowerCase().includes(q) || (i.description || '').toLowerCase().includes(q)) {
        matched.push({ id: `idea-${i.id}`, label: i.title, meta: `Idea · ${i.category} · ${i.status}`, tab: 'ideas', kind: 'idea' });
      }
    });

    tasks.forEach((t) => {
      if (t.title.toLowerCase().includes(q) || (t.description || '').toLowerCase().includes(q)) {
        matched.push({ id: `tsk-${t.id}`, label: t.title, meta: `Task · ${t.status} · ${t.priority}`, tab: 'tasks', kind: 'task' });
      }
    });

    events.forEach((ev) => {
      if (ev.name.toLowerCase().includes(q) || ev.eventType.toLowerCase().includes(q)) {
        matched.push({ id: `ev-${ev.id}`, label: ev.name, meta: `Event · ${ev.date} · ${ev.eventType}`, tab: 'calendar', kind: 'event' });
      }
    });

    opportunities.forEach((op) => {
      if (op.name.toLowerCase().includes(q) || (op.organizer || '').toLowerCase().includes(q)) {
        matched.push({ id: `op-${op.id}`, label: op.name, meta: `Opportunity · ${op.category} · ${op.status}`, tab: 'opportunities', kind: 'opportunity' });
      }
    });

    files.forEach((f) => {
      if (f.name.toLowerCase().includes(q)) {
        matched.push({ id: `file-${f.id}`, label: f.name, meta: `File · ${f.source}`, tab: 'files', kind: 'file' });
      }
    });

    meetingNotes.forEach((n) => {
      if (n.title.toLowerCase().includes(q) || n.rawNotes.toLowerCase().includes(q)) {
        matched.push({ id: `note-${n.id}`, label: n.title, meta: `Meeting Note · ${n.meetingDate}`, tab: 'meetings', kind: 'note' });
      }
    });

    members.forEach((m) => {
      if (m.displayName.toLowerCase().includes(q)) {
        matched.push({ id: `mem-${m.id}`, label: m.displayName, meta: `Member · ${m.role}`, tab: 'team', kind: 'member' });
      }
    });

    return matched.slice(0, 18);
  }, [queryText, projects, files, events, opportunities, ideas, tasks, meetingNotes, members, setQuickCaptureOpen]);

  const executeItem = (item: SearchResultItem) => {
    setCommandPaletteOpen(false);
    if (item.onSelect) {
      item.onSelect();
      return;
    }
    setActiveTab(item.tab);
    if (item.projectId) {
      setSelectedProjectId(item.projectId);
    }
  };

  useEffect(() => {
    if (!commandPaletteOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setCommandPaletteOpen(false);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex((i) => Math.min(results.length - 1, i + 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex((i) => Math.max(0, i - 1));
      } else if (e.key === 'Enter' && results[selectedIndex]) {
        e.preventDefault();
        executeItem(results[selectedIndex]);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [commandPaletteOpen, results, selectedIndex]);

  if (!commandPaletteOpen) return null;

  const iconFor = (kind: SearchResultItem['kind']) => {
    switch (kind) {
      case 'project': return <FolderKanban className="w-4 h-4 text-[var(--accent)]" />;
      case 'file': return <FileCode2 className="w-4 h-4 text-cyan-400" />;
      case 'event': return <Calendar className="w-4 h-4 text-amber-400" />;
      case 'opportunity': return <Trophy className="w-4 h-4 text-lime-400" />;
      case 'idea': return <Lightbulb className="w-4 h-4 text-amber-300" />;
      case 'task': return <CheckSquare className="w-4 h-4 text-emerald-400" />;
      case 'note': return <FileText className="w-4 h-4 text-neutral-400" />;
      case 'member': return <Users className="w-4 h-4 text-indigo-400" />;
      default: return <Plus className="w-4 h-4 text-[var(--accent)]" />;
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] bg-black/65 backdrop-blur-xs p-4"
      onClick={() => setCommandPaletteOpen(false)}
    >
      <div
        className="w-full max-w-xl rounded-lg border border-neutral-200 dark:border-[#262C3C] bg-white dark:bg-[#12151C] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 h-13 border-b border-neutral-200 dark:border-[#222633]">
          <Search className="w-4 h-4 text-neutral-400 shrink-0" />
          <input
            type="text"
            autoFocus
            value={queryText}
            onChange={(e) => {
              setQueryText(e.target.value);
              setSelectedIndex(0);
            }}
            placeholder="Search projects, files, events, hackathons, ideas, tasks, notes, members..."
            className="flex-1 bg-transparent text-sm text-neutral-900 dark:text-white placeholder:text-neutral-500 focus:outline-none"
          />
          <button
            onClick={() => setCommandPaletteOpen(false)}
            className="p-1 text-neutral-400 hover:text-neutral-900 dark:hover:text-white cursor-pointer"
            aria-label="Close command palette"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-96 overflow-y-auto py-2">
          {results.length === 0 ? (
            <div className="px-4 py-8 text-center text-sm text-neutral-500">
              No matching records found for &ldquo;{queryText}&rdquo;.
            </div>
          ) : (
            results.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                onClick={() => executeItem(item)}
                onMouseEnter={() => setSelectedIndex(idx)}
                className={`w-full flex items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors cursor-pointer ${
                  idx === selectedIndex
                    ? 'bg-neutral-100 dark:bg-[#1B202C]'
                    : 'hover:bg-neutral-50 dark:hover:bg-[#171B26]'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  {item.id === 'act-ai' ? <Sparkles className="w-4 h-4 text-[var(--accent)]" /> : iconFor(item.kind)}
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-neutral-900 dark:text-white truncate">{item.label}</div>
                    <div className="text-xs text-neutral-500 truncate">{item.meta}</div>
                  </div>
                </div>
                <ArrowRight className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
              </button>
            ))
          )}
        </div>

        <div className="px-4 py-2 border-t border-neutral-200 dark:border-[#222633] flex items-center justify-between text-[11px] font-mono text-neutral-500">
          <span>↑↓ Navigate · Enter Open · Esc Close</span>
          <span>Ctrl + K</span>
        </div>
      </div>
    </div>
  );
};
