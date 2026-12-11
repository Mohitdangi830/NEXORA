import React, { useMemo, useState } from 'react';
import { doc, setDoc, updateDoc, deleteDoc, serverTimestamp } from 'firebase/firestore';
import {
  Plus,
  Calendar as CalIcon,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  UploadCloud,
  ExternalLink,
  Trash2,
  CheckCircle2,
  Circle,
  X,
  UserCheck,
} from 'lucide-react';
import { db, connectGoogleWorkspace, handleFirestoreError, OperationType } from '../lib/firebase';
import { clampStr, logActivity, makeId, sanitizeUrl, toLocalDateIso, triggerWorkspaceAutomations } from '../lib/workspaceService';
import { useNexora } from '../context/NexoraContext';
import { CommentsPanel } from '../components/CommentsPanel';
import type { WorkspaceEvent } from '../types/nexora';

const EVENT_TYPES = [
  'Team Meeting',
  'Hackathon',
  'Workshop',
  'Technical Meetup',
  'College Event',
  'Conference',
  'Webinar',
  'Competition',
  'Submission Deadline',
];

interface GoogleCalListEntry {
  id: string;
  summary: string;
  primary?: boolean;
}

export const EventsCalendar: React.FC = () => {
  const {
    activeWorkspaceId,
    user,
    canEdit,
    canManage,
    events,
    googleAccessToken,
    pushToast,
    requestConfirm,
  } = useNexora();

  const [viewMode, setViewMode] = useState<'month' | 'week' | 'day' | 'agenda' | 'timeline'>('month');
  const [cursorDate, setCursorDate] = useState(() => new Date());
  const [selectedEvent, setSelectedEvent] = useState<WorkspaceEvent | null>(null);
  const [modalOpen, setModalOpen] = useState(false);

  // Create / Edit event form
  const [editing, setEditing] = useState<WorkspaceEvent | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [eventType, setEventType] = useState('Team Meeting');
  const [organizer, setOrganizer] = useState('');
  const [date, setDate] = useState(() => toLocalDateIso());
  const [time, setTime] = useState('10:00');
  const [location, setLocation] = useState('');
  const [meetingUrl, setMeetingUrl] = useState('');
  const [registrationUrl, setRegistrationUrl] = useState('');
  const [lastRegDate, setLastRegDate] = useState('');
  const [notes, setNotes] = useState('');

  // Checklist input in detail drawer
  const [newCheckText, setNewCheckText] = useState('');

  // Google Calendar Sync panel
  const [gcalOpen, setGcalOpen] = useState(false);
  const [gcalList, setGcalList] = useState<GoogleCalListEntry[]>([]);
  const [selectedCalId, setSelectedCalId] = useState('primary');
  const [syncing, setSyncing] = useState(false);
  const [lastSyncLabel, setLastSyncLabel] = useState<string | null>(null);

  const liveSelected = useMemo(
    () => (selectedEvent ? events.find((e) => e.id === selectedEvent.id) ?? null : null),
    [selectedEvent, events]
  );

  const openCreateModal = (presetDate?: string) => {
    setEditing(null);
    setName('');
    setDescription('');
    setEventType('Team Meeting');
    setOrganizer('');
    setDate(presetDate || toLocalDateIso());
    setTime('10:00');
    setLocation('');
    setMeetingUrl('');
    setRegistrationUrl('');
    setLastRegDate('');
    setNotes('');
    setModalOpen(true);
  };

  const openEditModal = (ev: WorkspaceEvent) => {
    setEditing(ev);
    setName(ev.name);
    setDescription(ev.description || '');
    setEventType(ev.eventType);
    setOrganizer(ev.organizer || '');
    setDate(ev.date);
    setTime(ev.time || '');
    setLocation(ev.location || '');
    setMeetingUrl(ev.meetingUrl || '');
    setRegistrationUrl(ev.registrationUrl || '');
    setLastRegDate(ev.lastRegistrationDate || '');
    setNotes(ev.notes || '');
    setModalOpen(true);
  };

  const handleSaveEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspaceId || !user || !canEdit || !name.trim()) return;
    try {
      if (editing) {
        await updateDoc(doc(db, 'workspaces', activeWorkspaceId, 'events', editing.id), {
          name: clampStr(name, 160),
          description: clampStr(description, 2000),
          eventType: clampStr(eventType, 60),
          organizer: clampStr(organizer, 120),
          date: clampStr(date, 40),
          time: clampStr(time, 40),
          location: clampStr(location, 200),
          meetingUrl: sanitizeUrl(meetingUrl),
          registrationUrl: sanitizeUrl(registrationUrl),
          lastRegistrationDate: clampStr(lastRegDate, 40),
          notes: clampStr(notes, 2000),
          updatedAt: serverTimestamp(),
        });
        pushToast('Event updated.', 'success');
      } else {
        const eventId = makeId('evt');
        await setDoc(doc(db, 'workspaces', activeWorkspaceId, 'events', eventId), {
          workspaceId: activeWorkspaceId,
          name: clampStr(name, 160),
          description: clampStr(description, 2000),
          eventType: clampStr(eventType, 60),
          organizer: clampStr(organizer, 120),
          date: clampStr(date, 40),
          time: clampStr(time, 40),
          location: clampStr(location, 200),
          meetingUrl: sanitizeUrl(meetingUrl),
          registrationUrl: sanitizeUrl(registrationUrl),
          lastRegistrationDate: clampStr(lastRegDate, 40),
          attendeeIds: [user.uid],
          checklist: [],
          notes: clampStr(notes, 2000),
          status: 'Scheduled',
          googleEventId: '',
          createdBy: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await logActivity(activeWorkspaceId, user, 'scheduled event', 'event', name.trim());
        await triggerWorkspaceAutomations(activeWorkspaceId, user, 'event_created', {
          title: name.trim(),
          relatedTab: 'calendar',
          dueDate: date,
        });
        pushToast('Event added to calendar.', 'success');
      }
      setModalOpen(false);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `workspaces/${activeWorkspaceId}/events`);
    }
  };

  const handleToggleRsvp = async (ev: WorkspaceEvent) => {
    if (!activeWorkspaceId || !user || !canEdit) return;
    const list = ev.attendeeIds || [];
    const next = list.includes(user.uid) ? list.filter((id) => id !== user.uid) : [...list, user.uid].slice(0, 30);
    try {
      await updateDoc(doc(db, 'workspaces', activeWorkspaceId, 'events', ev.id), {
        attendeeIds: next,
        status: next.includes(user.uid) ? 'Attending' : 'Scheduled',
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `workspaces/${activeWorkspaceId}/events/${ev.id}`);
    }
  };

  const handleAddChecklistItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspaceId || !liveSelected || !newCheckText.trim() || !canEdit) return;
    const next = [...(liveSelected.checklist || []), { id: makeId('chk'), text: newCheckText.trim().slice(0, 140), done: false }].slice(0, 30);
    try {
      await updateDoc(doc(db, 'workspaces', activeWorkspaceId, 'events', liveSelected.id), {
        checklist: next,
        updatedAt: serverTimestamp(),
      });
      setNewCheckText('');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `workspaces/${activeWorkspaceId}/events/${liveSelected.id}`);
    }
  };

  const handleToggleChecklistItem = async (ev: WorkspaceEvent, itemId: string) => {
    if (!activeWorkspaceId || !canEdit) return;
    const next = (ev.checklist || []).map((c) => (c.id === itemId ? { ...c, done: !c.done } : c));
    try {
      await updateDoc(doc(db, 'workspaces', activeWorkspaceId, 'events', ev.id), {
        checklist: next,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `workspaces/${activeWorkspaceId}/events/${ev.id}`);
    }
  };

  // ==================== GOOGLE CALENDAR INTEGRATION ====================
  const openGoogleCalendarSync = async () => {
    setGcalOpen(true);
    let token = googleAccessToken;
    if (!token) {
      try {
        const res = await connectGoogleWorkspace();
        token = res.accessToken;
      } catch (err: any) {
        pushToast(err?.message || 'Google Calendar permission declined.', 'error');
        return;
      }
    }
    setSyncing(true);
    try {
      const resp = await fetch('https://www.googleapis.com/calendar/v3/users/me/calendarList', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!resp.ok) throw new Error('Unable to fetch Google Calendar list.');
      const data = await resp.json();
      setGcalList(data.items || []);
    } catch (err: any) {
      pushToast(err?.message || 'Calendar list failed.', 'error');
    } finally {
      setSyncing(false);
    }
  };

  const handleImportGoogleCalendar = async () => {
    if (!activeWorkspaceId || !user || !canEdit) return;
    setSyncing(true);
    try {
      let token = googleAccessToken;
      if (!token) {
        const res = await connectGoogleWorkspace();
        token = res.accessToken;
      }
      const timeMin = new Date().toISOString();
      const resp = await fetch(
        `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(selectedCalId)}/events?timeMin=${encodeURIComponent(timeMin)}&singleEvents=true&orderBy=startTime&maxResults=20`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (!resp.ok) throw new Error('Failed to load Google Calendar events.');
      const data = await resp.json();
      const existingGoogleIds = new Set(events.map((e) => e.googleEventId).filter(Boolean));
      let imported = 0;

      for (const item of data.items || []) {
        if (!item.id || existingGoogleIds.has(item.id)) continue;
        const startRaw: string = item.start?.dateTime || item.start?.date || '';
        const datePart = startRaw.slice(0, 10);
        const timePart = startRaw.includes('T') ? startRaw.slice(11, 16) : '';
        if (!datePart) continue;

        const evtId = makeId('gcal');
        await setDoc(doc(db, 'workspaces', activeWorkspaceId, 'events', evtId), {
          workspaceId: activeWorkspaceId,
          name: clampStr(item.summary || 'Untitled Calendar Event', 160),
          description: clampStr(item.description || '', 2000),
          eventType: 'Team Meeting',
          organizer: clampStr(item.organizer?.displayName || item.organizer?.email || 'Google Calendar', 120),
          date: datePart,
          time: timePart,
          location: clampStr(item.location || '', 200),
          meetingUrl: sanitizeUrl(item.hangoutLink || item.htmlLink || ''),
          registrationUrl: '',
          lastRegistrationDate: '',
          attendeeIds: [user.uid],
          checklist: [],
          notes: 'Imported from Google Calendar.',
          status: 'Scheduled',
          googleEventId: clampStr(item.id, 200),
          createdBy: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        imported += 1;
      }

      setLastSyncLabel(new Date().toLocaleTimeString());
      pushToast(
        imported > 0
          ? `Imported ${imported} new event(s) from Google Calendar (duplicates skipped).`
          : 'Calendar is already up to date — zero duplicates added.',
        'success'
      );
    } catch (err: any) {
      pushToast(err?.message || 'Google Calendar import failed.', 'error');
    } finally {
      setSyncing(false);
    }
  };

  const handlePushEventToGoogleCalendar = (ev: WorkspaceEvent) => {
    requestConfirm({
      title: ev.googleEventId ? `Update "${ev.name}" on Google Calendar?` : `Create "${ev.name}" in Google Calendar?`,
      description: `This will ${ev.googleEventId ? 'update the synced event' : 'create a new event'} on your primary Google Calendar for ${ev.date}${ev.time ? ` at ${ev.time}` : ''}.`,
      confirmLabel: ev.googleEventId ? 'Update in Google Calendar' : 'Create in Google Calendar',
      onConfirm: async () => {
        if (!activeWorkspaceId) return;
        try {
          let token = googleAccessToken;
          if (!token) {
            const res = await connectGoogleWorkspace();
            token = res.accessToken;
          }
          let startObj: { dateTime?: string; date?: string } = { date: ev.date };
          let endObj: { dateTime?: string; date?: string } = { date: ev.date };
          if (ev.time) {
            const startDate = new Date(`${ev.date}T${ev.time}:00`);
            if (!Number.isNaN(startDate.getTime())) {
              const endDate = new Date(startDate.getTime() + 60 * 60 * 1000);
              startObj = { dateTime: startDate.toISOString() };
              endObj = { dateTime: endDate.toISOString() };
            }
          }

          const url = ev.googleEventId
            ? `https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(ev.googleEventId)}`
            : 'https://www.googleapis.com/calendar/v3/calendars/primary/events';

          const resp = await fetch(url, {
            method: ev.googleEventId ? 'PATCH' : 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              summary: ev.name,
              description: ev.description || '',
              location: ev.location || '',
              start: startObj,
              end: endObj,
            }),
          });
          if (!resp.ok) {
            pushToast('Google Calendar sync failed. Ensure Calendar permission is granted.', 'error');
            return;
          }
          const created = await resp.json();
          if (created.id && !ev.googleEventId) {
            await updateDoc(doc(db, 'workspaces', activeWorkspaceId, 'events', ev.id), {
              googleEventId: clampStr(created.id, 200),
              updatedAt: serverTimestamp(),
            });
          }
          setLastSyncLabel(new Date().toLocaleTimeString());
          pushToast('Synced with Google Calendar.', 'success');
        } catch (err: any) {
          pushToast(err?.message || 'Google Calendar sync failed.', 'error');
        }
      },
    });
  };

  // ==================== CALENDAR GRID CALCULATIONS ====================
  const year = cursorDate.getFullYear();
  const month = cursorDate.getMonth();
  const monthLabel = cursorDate.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });

  const monthCells = useMemo(() => {
    const first = new Date(year, month, 1);
    const startOffset = first.getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const cells: Array<{ dateStr: string | null; dayNum: number | null }> = [];
    for (let i = 0; i < startOffset; i++) cells.push({ dateStr: null, dayNum: null });
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      cells.push({ dateStr: iso, dayNum: d });
    }
    return cells;
  }, [year, month]);

  const weekDays = useMemo(() => {
    const start = new Date(cursorDate);
    start.setDate(start.getDate() - start.getDay());
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      return {
        iso: toLocalDateIso(d),
        label: d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }),
      };
    });
  }, [cursorDate]);

  const activeDayIso = toLocalDateIso(cursorDate);
  const sortedEvents = useMemo(() => [...events].sort((a, b) => a.date.localeCompare(b.date)), [events]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold text-neutral-900 dark:text-white">
            Events &amp; Calendar Center
          </h1>
          <p className="text-sm text-neutral-500 mt-1">
            Team meetings, workshops, hackathons, deadlines, and permission-based Google Calendar sync.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={openGoogleCalendarSync}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md border border-neutral-300 dark:border-[#262C3C] bg-white dark:bg-[#12151C] text-neutral-800 dark:text-neutral-200 hover:border-[var(--accent)] cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#22D3EE] ${syncing ? 'animate-spin' : ''}`} />
            {googleAccessToken ? 'Google Calendar Sync' : 'Connect Google Calendar'}
          </button>
          {canEdit && (
            <button
              type="button"
              onClick={() => openCreateModal()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              New Event
            </button>
          )}
        </div>
      </div>

      {/* View Switcher & Date Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-neutral-200 dark:border-[#222633]">
        <div className="flex items-center gap-1 p-1 rounded-md bg-neutral-200/70 dark:bg-[#12151C] border border-neutral-200 dark:border-[#222633]">
          {(['month', 'week', 'day', 'agenda', 'timeline'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setViewMode(m)}
              className={`px-3 py-1.5 text-xs font-medium rounded capitalize cursor-pointer whitespace-nowrap ${
                viewMode === m
                  ? 'bg-white dark:bg-[#1E2332] text-neutral-900 dark:text-white'
                  : 'text-neutral-500 hover:text-neutral-900 dark:hover:text-white'
              }`}
            >
              {m}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          {lastSyncLabel && (
            <span className="text-[11px] font-mono text-emerald-500">Synced {lastSyncLabel}</span>
          )}
          <button
            type="button"
            onClick={() => {
              if (viewMode === 'month') {
                setCursorDate(new Date(cursorDate.getFullYear(), cursorDate.getMonth() - 1, 1));
                return;
              }
              const next = new Date(cursorDate);
              if (viewMode === 'week') next.setDate(next.getDate() - 7);
              else next.setDate(next.getDate() - 1);
              setCursorDate(next);
            }}
            className="p-1.5 rounded border border-neutral-300 dark:border-[#262C3C] hover:bg-neutral-100 dark:hover:bg-[#1A1F2C] cursor-pointer"
            aria-label="Previous period"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="text-xs font-mono font-medium min-w-[130px] text-center">{monthLabel}</span>
          <button
            type="button"
            onClick={() => {
              if (viewMode === 'month') {
                setCursorDate(new Date(cursorDate.getFullYear(), cursorDate.getMonth() + 1, 1));
                return;
              }
              const next = new Date(cursorDate);
              if (viewMode === 'week') next.setDate(next.getDate() + 7);
              else next.setDate(next.getDate() + 1);
              setCursorDate(next);
            }}
            className="p-1.5 rounded border border-neutral-300 dark:border-[#262C3C] hover:bg-neutral-100 dark:hover:bg-[#1A1F2C] cursor-pointer"
            aria-label="Next period"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setCursorDate(new Date())}
            className="px-2.5 py-1.5 text-xs rounded border border-neutral-300 dark:border-[#262C3C] hover:bg-neutral-100 dark:hover:bg-[#1A1F2C] cursor-pointer"
          >
            Today
          </button>
        </div>
      </div>

      {/* Calendar Views */}
      {viewMode === 'month' && (
        <div className="border border-neutral-200 dark:border-[#222633] rounded-lg overflow-hidden bg-white dark:bg-[#12151C]">
          <div className="grid grid-cols-7 border-b border-neutral-200 dark:border-[#222633] text-[11px] font-mono text-neutral-500">
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
              <div key={d} className="py-2 px-3">{d}</div>
            ))}
          </div>
          <div className="grid grid-cols-7 divide-x divide-y divide-neutral-200 dark:divide-[#1E222E]">
            {monthCells.map((cell, idx) => {
              const dayEvents = cell.dateStr ? events.filter((e) => e.date === cell.dateStr) : [];
              const isToday = cell.dateStr === toLocalDateIso();
              return (
                <div
                  key={idx}
                  className="group min-h-[104px] p-2 flex flex-col justify-between bg-transparent"
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={`font-mono text-xs ${
                        isToday ? 'text-[var(--accent)] font-bold' : 'text-neutral-500'
                      }`}
                    >
                      {cell.dayNum ?? ''}
                    </span>
                    {cell.dateStr && canEdit && (
                      <button
                        type="button"
                        onClick={() => openCreateModal(cell.dateStr!)}
                        className="opacity-60 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 text-neutral-400 hover:text-[var(--accent)] cursor-pointer transition-opacity"
                        title="Add event on this day"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <div className="mt-1 space-y-1">
                    {dayEvents.slice(0, 3).map((ev) => (
                      <button
                        key={ev.id}
                        type="button"
                        onClick={() => setSelectedEvent(ev)}
                        className="w-full text-left px-1.5 py-0.5 text-[11px] rounded bg-[var(--accent-muted)] text-neutral-900 dark:text-neutral-100 truncate hover:bg-[var(--accent)] hover:text-white transition-colors cursor-pointer"
                      >
                        {ev.time ? `${ev.time} ` : ''}{ev.name}
                      </button>
                    ))}
                    {dayEvents.length > 3 && (
                      <div className="text-[10px] font-mono text-neutral-500">+{dayEvents.length - 3} more</div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {viewMode === 'week' && (
        <div className="grid grid-cols-1 sm:grid-cols-7 gap-3">
          {weekDays.map((wd) => {
            const list = events.filter((e) => e.date === wd.iso);
            return (
              <div key={wd.iso} className="p-3 rounded-lg border border-neutral-200 dark:border-[#222633] bg-white dark:bg-[#12151C] min-h-[200px]">
                <div className="text-xs font-mono text-neutral-500 pb-2 border-b border-neutral-100 dark:border-[#1E222E]">
                  {wd.label}
                </div>
                <div className="mt-2 space-y-2">
                  {list.length === 0 ? (
                    <span className="text-[11px] text-neutral-500">Open</span>
                  ) : (
                    list.map((ev) => (
                      <button
                        key={ev.id}
                        type="button"
                        onClick={() => setSelectedEvent(ev)}
                        className="w-full text-left p-2 rounded bg-[var(--accent-muted)] hover:bg-[var(--accent)] hover:text-white transition-colors cursor-pointer"
                      >
                        <div className="text-xs font-medium truncate">{ev.name}</div>
                        <div className="text-[10px] font-mono opacity-75">{ev.time || ev.eventType}</div>
                      </button>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {viewMode === 'day' && (
        <div className="border border-neutral-200 dark:border-[#222633] rounded-lg bg-white dark:bg-[#12151C] p-6">
          <h2 className="font-display text-lg font-semibold text-neutral-900 dark:text-white mb-4">
            Schedule for <span className="font-mono">{activeDayIso}</span>
          </h2>
          {events.filter((e) => e.date === activeDayIso).length === 0 ? (
            <p className="text-sm text-neutral-500">No events scheduled on this day.</p>
          ) : (
            <div className="divide-y divide-neutral-200 dark:divide-[#1E222E]">
              {events
                .filter((e) => e.date === activeDayIso)
                .map((ev) => (
                  <button
                    key={ev.id}
                    type="button"
                    onClick={() => setSelectedEvent(ev)}
                    className="w-full py-3 text-left flex items-center justify-between gap-4 hover:text-[var(--accent)] cursor-pointer"
                  >
                    <div>
                      <div className="font-medium text-sm">{ev.name}</div>
                      <div className="text-xs text-neutral-500">{ev.eventType} · {ev.location || 'Remote'}</div>
                    </div>
                    <span className="font-mono text-xs text-neutral-500">{ev.time || 'All day'}</span>
                  </button>
                ))}
            </div>
          )}
        </div>
      )}

      {(viewMode === 'agenda' || viewMode === 'timeline') && (
        <div className="divide-y divide-neutral-200 dark:divide-[#1E222E] border border-neutral-200 dark:border-[#222633] rounded-lg bg-white dark:bg-[#12151C]">
          {sortedEvents.length === 0 ? (
            <div className="p-12 text-center text-sm text-neutral-500">
              No events scheduled yet. Add an event or sync from Google Calendar.
            </div>
          ) : (
            sortedEvents.map((ev) => (
              <div
                key={ev.id}
                onClick={() => setSelectedEvent(ev)}
                className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-neutral-50 dark:hover:bg-[#171B26] cursor-pointer"
              >
                <div className="flex items-start gap-4 min-w-0">
                  <div className="font-mono text-xs text-[var(--accent)] w-24 shrink-0 pt-0.5">
                    <div>{ev.date}</div>
                    <div className="text-neutral-500">{ev.time || 'All day'}</div>
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-neutral-900 dark:text-white truncate">{ev.name}</div>
                    <div className="text-xs text-neutral-500 mt-0.5">
                      {ev.eventType} {ev.organizer ? `· ${ev.organizer}` : ''} {ev.location ? `· ${ev.location}` : ''}
                      {ev.googleEventId ? ' · Synced with Google Calendar' : ''}
                    </div>
                  </div>
                </div>
                <span className="text-xs font-mono text-neutral-500 shrink-0">{ev.status}</span>
              </div>
            ))
          )}
        </div>
      )}

      {/* Event Detail Drawer */}
      {liveSelected && (
        <div className="fixed inset-0 z-40 flex justify-end bg-black/60" onClick={() => setSelectedEvent(null)}>
          <div
            className="w-full max-w-xl h-full overflow-y-auto bg-white dark:bg-[#0E1117] border-l border-neutral-200 dark:border-[#222633] p-6 space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="text-xs font-mono text-neutral-500">
                  {liveSelected.eventType} · {liveSelected.date} {liveSelected.time ? `at ${liveSelected.time}` : ''}
                </div>
                <h2 className="mt-1 font-display text-2xl font-semibold text-neutral-900 dark:text-white">
                  {liveSelected.name}
                </h2>
              </div>
              <button type="button" onClick={() => setSelectedEvent(null)} className="p-1 text-neutral-400 hover:text-white cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 py-3 border-y border-neutral-200 dark:border-[#222633]">
              {canEdit && (
                <button
                  type="button"
                  onClick={() => handleToggleRsvp(liveSelected)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-[var(--accent)] text-white cursor-pointer"
                >
                  <UserCheck className="w-3.5 h-3.5" />
                  {(liveSelected.attendeeIds || []).includes(user?.uid || '') ? 'Attending (RSVP)' : 'RSVP Attending'}
                </button>
              )}
              <button
                type="button"
                onClick={() => handlePushEventToGoogleCalendar(liveSelected)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-neutral-300 dark:border-[#2B3140] text-neutral-800 dark:text-neutral-200 hover:border-[var(--accent)] cursor-pointer"
              >
                <UploadCloud className="w-3.5 h-3.5 text-[#22D3EE]" />
                {liveSelected.googleEventId ? 'Update in Google Calendar' : 'Sync to Google Calendar'}
              </button>
              {canEdit && (
                <button
                  type="button"
                  onClick={() => openEditModal(liveSelected)}
                  className="px-3 py-1.5 text-xs rounded-md border border-neutral-300 dark:border-[#2B3140] cursor-pointer"
                >
                  Edit
                </button>
              )}
            </div>

            {liveSelected.description && (
              <p className="text-sm text-neutral-700 dark:text-neutral-300 whitespace-pre-wrap">
                {liveSelected.description}
              </p>
            )}

            <dl className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <dt className="text-neutral-500">Location</dt>
                <dd className="mt-0.5 text-neutral-900 dark:text-white">{liveSelected.location || 'Remote / TBD'}</dd>
              </div>
              <div>
                <dt className="text-neutral-500">Organizer</dt>
                <dd className="mt-0.5 text-neutral-900 dark:text-white">{liveSelected.organizer || 'Team'}</dd>
              </div>
              {liveSelected.lastRegistrationDate && (
                <div>
                  <dt className="text-neutral-500">Registration Closes</dt>
                  <dd className="mt-0.5 font-mono text-amber-500">{liveSelected.lastRegistrationDate}</dd>
                </div>
              )}
              <div className="flex items-center gap-3">
                {sanitizeUrl(liveSelected.meetingUrl) && (
                  <a href={sanitizeUrl(liveSelected.meetingUrl)} target="_blank" rel="noopener noreferrer" className="text-[var(--accent)] inline-flex items-center gap-1 hover:underline">
                    Meeting Link <ExternalLink className="w-3 h-3" />
                  </a>
                )}
                {sanitizeUrl(liveSelected.registrationUrl) && (
                  <a href={sanitizeUrl(liveSelected.registrationUrl)} target="_blank" rel="noopener noreferrer" className="text-[#22D3EE] inline-flex items-center gap-1 hover:underline">
                    Register <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
            </dl>

            {/* Preparation Checklist */}
            <div className="pt-4 border-t border-neutral-200 dark:border-[#222633]">
              <h3 className="text-xs font-semibold text-neutral-900 dark:text-white mb-2">
                Preparation Checklist
              </h3>
              <div className="space-y-2 mb-3">
                {(liveSelected.checklist || []).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleToggleChecklistItem(liveSelected, item.id)}
                    className="w-full flex items-center gap-2 text-left text-xs cursor-pointer"
                  >
                    {item.done ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                    ) : (
                      <Circle className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                    )}
                    <span className={item.done ? 'line-through text-neutral-500' : 'text-neutral-800 dark:text-neutral-200'}>
                      {item.text}
                    </span>
                  </button>
                ))}
              </div>
              {canEdit && (
                <form onSubmit={handleAddChecklistItem} className="flex gap-2">
                  <input
                    type="text"
                    value={newCheckText}
                    onChange={(e) => setNewCheckText(e.target.value)}
                    placeholder="Add prep checklist item..."
                    className="flex-1 px-3 py-1.5 text-xs rounded-md bg-neutral-50 dark:bg-[#12151C] border border-neutral-300 dark:border-[#262C3C]"
                  />
                  <button type="submit" className="px-3 py-1.5 text-xs rounded-md bg-[var(--accent)] text-white cursor-pointer">
                    Add
                  </button>
                </form>
              )}
            </div>

            <CommentsPanel targetType="event" targetId={liveSelected.id} targetTitle={liveSelected.name} />

            {(canManage || liveSelected.createdBy === user?.uid) && (
              <div className="pt-4 border-t border-neutral-200 dark:border-[#222633] flex justify-end">
                <button
                  type="button"
                  onClick={() =>
                    requestConfirm({
                      title: `Delete event "${liveSelected.name}"?`,
                      description: 'This removes the event from NEXORA Calendar.',
                      confirmLabel: 'Delete Event',
                      destructive: true,
                      onConfirm: async () => {
                        if (!activeWorkspaceId) return;
                        await deleteDoc(doc(db, 'workspaces', activeWorkspaceId, 'events', liveSelected.id));
                        setSelectedEvent(null);
                        pushToast('Event deleted.', 'info');
                      },
                    })
                  }
                  className="inline-flex items-center gap-1.5 text-xs text-red-500 hover:underline cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Delete Event
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Create / Edit Event Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 overflow-y-auto">
          <div className="w-full max-w-lg rounded-lg border border-neutral-200 dark:border-[#262C3C] bg-white dark:bg-[#12151C] p-6 shadow-2xl my-8">
            <div className="flex items-center justify-between pb-3 border-b border-neutral-200 dark:border-[#222633]">
              <h3 className="font-display text-base font-semibold text-neutral-900 dark:text-white">
                {editing ? 'Edit Event' : 'Schedule Event'}
              </h3>
              <button type="button" onClick={() => setModalOpen(false)} className="p-1 text-neutral-400 hover:text-white cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveEvent} className="mt-4 space-y-3">
              <div>
                <label className="block text-xs text-neutral-500 mb-1">Event Name *</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C]"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-neutral-500 mb-1">Type</label>
                  <select
                    value={eventType}
                    onChange={(e) => setEventType(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C]"
                  >
                    {EVENT_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-neutral-500 mb-1">Organizer</label>
                  <input
                    type="text"
                    value={organizer}
                    onChange={(e) => setOrganizer(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-neutral-500 mb-1">Date *</label>
                  <input
                    type="date"
                    required
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-neutral-500 mb-1">Time</label>
                  <input
                    type="time"
                    value={time}
                    onChange={(e) => setTime(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-neutral-500 mb-1">Location</label>
                  <input
                    type="text"
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    placeholder="Auditorium or Google Meet"
                    className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-neutral-500 mb-1">Last Registration Date</label>
                  <input
                    type="date"
                    value={lastRegDate}
                    onChange={(e) => setLastRegDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-neutral-500 mb-1">Meeting URL</label>
                  <input
                    type="url"
                    value={meetingUrl}
                    onChange={(e) => setMeetingUrl(e.target.value)}
                    placeholder="https://meet.google.com/..."
                    className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-neutral-500 mb-1">Registration URL</label>
                  <input
                    type="url"
                    value={registrationUrl}
                    onChange={(e) => setRegistrationUrl(e.target.value)}
                    placeholder="https://..."
                    className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C]"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs text-neutral-500 mb-1">Description / Agenda</label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 text-xs rounded-md border border-neutral-300 dark:border-[#2B3140] cursor-pointer">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 text-xs font-medium rounded-md bg-[var(--accent)] text-white cursor-pointer">
                  Save Event
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Google Calendar Import Modal */}
      {gcalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4">
          <div className="w-full max-w-md rounded-lg border border-neutral-200 dark:border-[#262C3C] bg-white dark:bg-[#12151C] p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CalIcon className="w-4 h-4 text-[#22D3EE]" />
                <h3 className="font-display text-base font-semibold text-neutral-900 dark:text-white">
                  Google Calendar Sync
                </h3>
              </div>
              <button type="button" onClick={() => setGcalOpen(false)} className="p-1 text-neutral-400 hover:text-white cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-neutral-500 leading-relaxed">
              Select a calendar to import upcoming events into NEXORA. Duplicate events already linked via Google Event ID are automatically skipped.
            </p>
            <div>
              <label className="block text-xs text-neutral-500 mb-1">Select Calendar</label>
              <select
                value={selectedCalId}
                onChange={(e) => setSelectedCalId(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C]"
              >
                <option value="primary">Primary Calendar</option>
                {gcalList.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.summary} {c.primary ? '(Primary)' : ''}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setGcalOpen(false)} className="px-4 py-2 text-xs rounded-md border border-neutral-300 dark:border-[#2B3140] cursor-pointer">
                Close
              </button>
              <button
                type="button"
                disabled={syncing}
                onClick={handleImportGoogleCalendar}
                className="px-4 py-2 text-xs font-medium rounded-md bg-[var(--accent)] text-white cursor-pointer disabled:opacity-60"
              >
                {syncing ? 'Importing...' : 'Import Upcoming Events'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
