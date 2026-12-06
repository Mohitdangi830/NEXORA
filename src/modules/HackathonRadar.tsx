import React, { useEffect, useMemo, useState } from 'react';
import { doc, setDoc, updateDoc, deleteDoc, serverTimestamp } from 'firebase/firestore';
import {
  Plus,
  ExternalLink,
  CalendarPlus,
  Compass,
  Bookmark,
  Trash2,
  RefreshCw,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { clampStr, logActivity, makeId, sanitizeUrl } from '../lib/workspaceService';
import { useNexora } from '../context/NexoraContext';
import { CommentsPanel } from '../components/CommentsPanel';
import type { Opportunity, OpportunityStatus } from '../types/nexora';

const OPP_CATEGORIES = [
  'Hackathon',
  'Coding Competition',
  'Innovation Challenge',
  'Startup Program',
  'Internship',
  'Scholarship',
  'Developer Program',
  'Student Community',
  'Technical Meetup',
  'Funding Opportunity',
];

const OPP_STATUSES: OpportunityStatus[] = [
  'Interested',
  'Planning',
  'Registration Pending',
  'Registered',
  'Preparing',
  'Submitted',
  'Shortlisted',
  'Completed',
];

interface DiscoverResponse {
  liveSourceStatus: string;
  liveItems: Array<{
    externalId: string;
    name: string;
    category: string;
    organizer: string;
    description: string;
    website: string;
    registrationUrl: string;
    deadline: string;
    eventDates: string;
    location: string;
    mode: 'Online' | 'Offline' | 'Hybrid';
    eligibility: string;
    teamSize: string;
    source: string;
  }>;
  verifiedPortals: Array<{ name: string; category: string; url: string; description: string }>;
  fetchedAt: string;
}

export const HackathonRadar: React.FC = () => {
  const {
    activeWorkspaceId,
    user,
    canEdit,
    canManage,
    opportunities,
    pushToast,
    requestConfirm,
  } = useNexora();

  const [tab, setTab] = useState<'tracked' | 'discover'>('tracked');
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [modeFilter, setModeFilter] = useState('All');
  const [selectedOpp, setSelectedOpp] = useState<Opportunity | null>(null);
  const [modalOpen, setModalOpen] = useState(false);

  // Add / Edit Opportunity Form
  const [editingOpp, setEditingOpp] = useState<Opportunity | null>(null);
  const [name, setName] = useState('');
  const [category, setCategory] = useState('Hackathon');
  const [organizer, setOrganizer] = useState('');
  const [description, setDescription] = useState('');
  const [website, setWebsite] = useState('');
  const [registrationUrl, setRegistrationUrl] = useState('');
  const [deadline, setDeadline] = useState('');
  const [eventDates, setEventDates] = useState('');
  const [location, setLocation] = useState('Online');
  const [mode, setMode] = useState<'Online' | 'Offline' | 'Hybrid'>('Online');
  const [eligibility, setEligibility] = useState('');
  const [teamSize, setTeamSize] = useState('');
  const [prizeDetails, setPrizeDetails] = useState('');
  const [skillsRaw, setSkillsRaw] = useState('');
  const [prepNotes, setPrepNotes] = useState('');

  const openCreateModal = () => {
    setEditingOpp(null);
    setName('');
    setCategory('Hackathon');
    setOrganizer('');
    setDescription('');
    setWebsite('');
    setRegistrationUrl('');
    setDeadline('');
    setEventDates('');
    setLocation('Online');
    setMode('Online');
    setEligibility('');
    setTeamSize('');
    setPrizeDetails('');
    setSkillsRaw('');
    setPrepNotes('');
    setModalOpen(true);
  };

  const openEditModal = (opp: Opportunity) => {
    setEditingOpp(opp);
    setName(opp.name);
    setCategory(opp.category);
    setOrganizer(opp.organizer || '');
    setDescription(opp.description || '');
    setWebsite(opp.website || '');
    setRegistrationUrl(opp.registrationUrl || '');
    setDeadline(opp.deadline || '');
    setEventDates(opp.eventDates || '');
    setLocation(opp.location || '');
    setMode(opp.mode);
    setEligibility(opp.eligibility || '');
    setTeamSize(opp.teamSize || '');
    setPrizeDetails(opp.prizeDetails || '');
    setSkillsRaw((opp.skills || []).join(', '));
    setPrepNotes(opp.prepNotes || '');
    setModalOpen(true);
  };

  // Verified Discovery Feed
  const [discoverData, setDiscoverData] = useState<DiscoverResponse | null>(null);
  const [discoverLoading, setDiscoverLoading] = useState(false);

  const liveSelected = useMemo(
    () => (selectedOpp ? opportunities.find((o) => o.id === selectedOpp.id) ?? null : null),
    [selectedOpp, opportunities]
  );

  const fetchDiscovery = async () => {
    setDiscoverLoading(true);
    try {
      const res = await fetch('/api/opportunities/discover');
      if (res.ok) {
        setDiscoverData(await res.json());
      }
    } finally {
      setDiscoverLoading(false);
    }
  };

  useEffect(() => {
    if (tab === 'discover' && !discoverData) {
      fetchDiscovery();
    }
  }, [tab, discoverData]);

  const filteredTracked = useMemo(() => {
    return opportunities.filter((o) => {
      if (categoryFilter !== 'All' && o.category !== categoryFilter) return false;
      if (modeFilter !== 'All' && o.mode !== modeFilter) return false;
      if (searchQuery.trim()) {
        const hay = `${o.name} ${o.organizer || ''} ${o.description || ''} ${(o.skills || []).join(' ')}`.toLowerCase();
        if (!hay.includes(searchQuery.toLowerCase())) return false;
      }
      return true;
    });
  }, [opportunities, categoryFilter, modeFilter, searchQuery]);

  const isAlreadyTracked = (item: DiscoverResponse['liveItems'][number]) => {
    const cleanUrl = sanitizeUrl(item.website).toLowerCase();
    const cleanName = item.name.trim().toLowerCase();
    return opportunities.some(
      (o) =>
        (cleanUrl && (o.website || '').toLowerCase() === cleanUrl) ||
        o.name.trim().toLowerCase() === cleanName
    );
  };

  const handleSaveManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspaceId || !user || !canEdit || !name.trim()) return;
    try {
      const payload = {
        name: clampStr(name, 160),
        category: clampStr(category, 60),
        organizer: clampStr(organizer, 120),
        description: clampStr(description, 2000),
        website: sanitizeUrl(website),
        registrationUrl: sanitizeUrl(registrationUrl),
        deadline: clampStr(deadline, 40),
        eventDates: clampStr(eventDates, 80),
        location: clampStr(location, 160),
        mode,
        eligibility: clampStr(eligibility, 300),
        teamSize: clampStr(teamSize, 60),
        prizeDetails: clampStr(prizeDetails, 300),
        skills: skillsRaw.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 15),
        prepNotes: clampStr(prepNotes, 3000),
        updatedAt: serverTimestamp(),
      };

      if (editingOpp) {
        await updateDoc(doc(db, 'workspaces', activeWorkspaceId, 'opportunities', editingOpp.id), payload);
        pushToast('Opportunity updated.', 'success');
      } else {
        const oppId = makeId('opp');
        await setDoc(doc(db, 'workspaces', activeWorkspaceId, 'opportunities', oppId), {
          workspaceId: activeWorkspaceId,
          ...payload,
          status: 'Interested',
          assignedMemberIds: [user.uid],
          createdBy: user.uid,
          createdAt: serverTimestamp(),
        });
        await logActivity(activeWorkspaceId, user, 'added opportunity', 'opportunity', name.trim());
        pushToast('Opportunity saved to Radar.', 'success');
      }
      setEditingOpp(null);
      setName('');
      setDescription('');
      setModalOpen(false);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `workspaces/${activeWorkspaceId}/opportunities`);
    }
  };

  const handleTrackDiscovered = async (item: DiscoverResponse['liveItems'][number]) => {
    if (!activeWorkspaceId || !user || !canEdit) return;
    if (isAlreadyTracked(item)) {
      pushToast(`"${item.name}" is already in your Radar.`, 'info');
      return;
    }
    const oppId = makeId('opp');
    try {
      await setDoc(doc(db, 'workspaces', activeWorkspaceId, 'opportunities', oppId), {
        workspaceId: activeWorkspaceId,
        name: clampStr(item.name, 160),
        category: clampStr(item.category, 60),
        organizer: clampStr(item.organizer, 120),
        description: clampStr(item.description, 2000),
        website: sanitizeUrl(item.website),
        registrationUrl: sanitizeUrl(item.registrationUrl),
        deadline: clampStr(item.deadline, 40),
        eventDates: clampStr(item.eventDates, 80),
        location: clampStr(item.location, 160),
        mode: item.mode,
        eligibility: clampStr(item.eligibility, 300),
        teamSize: clampStr(item.teamSize, 60),
        prizeDetails: '',
        skills: ['Algorithms', 'Problem Solving'],
        prepNotes: `Verified source: ${item.source}`,
        status: 'Interested',
        assignedMemberIds: [user.uid],
        createdBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await logActivity(activeWorkspaceId, user, 'tracked competition', 'opportunity', item.name);
      pushToast(`Saved "${item.name}" to your Radar.`, 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `workspaces/${activeWorkspaceId}/opportunities/${oppId}`);
    }
  };

  const handleAddToCalendar = async (opp: Opportunity) => {
    if (!activeWorkspaceId || !user || !canEdit) return;
    const evtId = makeId('evt');
    try {
      await setDoc(doc(db, 'workspaces', activeWorkspaceId, 'events', evtId), {
        workspaceId: activeWorkspaceId,
        name: clampStr(`${opp.name} Deadline`, 160),
        description: clampStr(opp.description || '', 2000),
        eventType: opp.category === 'Hackathon' ? 'Hackathon' : 'Competition',
        organizer: clampStr(opp.organizer || '', 120),
        date: clampStr(opp.deadline || new Date().toISOString().slice(0, 10), 40),
        time: '23:59',
        location: clampStr(opp.location || opp.mode, 200),
        meetingUrl: '',
        registrationUrl: sanitizeUrl(opp.registrationUrl || opp.website),
        lastRegistrationDate: clampStr(opp.deadline || '', 40),
        attendeeIds: [user.uid],
        checklist: [],
        notes: clampStr(opp.prepNotes || '', 2000),
        status: 'Scheduled',
        googleEventId: '',
        createdBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      pushToast('Added opportunity deadline to Events & Calendar.', 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `workspaces/${activeWorkspaceId}/events/${evtId}`);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold text-neutral-900 dark:text-white">
            Hackathon Radar &amp; Opportunity Tracker
          </h1>
          <p className="text-sm text-neutral-500 mt-1">
            Track hackathons, startup programs, internships, scholarships, and verified external competitions.
          </p>
        </div>

        {canEdit && (
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            Add Opportunity
          </button>
        )}
      </div>

      {/* Mode Switcher & Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-neutral-200 dark:border-[#222633]">
        <div className="flex items-center gap-1 p-1 rounded-md bg-neutral-200/70 dark:bg-[#12151C] border border-neutral-200 dark:border-[#222633]">
          <button
            type="button"
            onClick={() => setTab('tracked')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded cursor-pointer ${
              tab === 'tracked' ? 'bg-white dark:bg-[#1E2332] text-neutral-900 dark:text-white' : 'text-neutral-500'
            }`}
          >
            <Bookmark className="w-3.5 h-3.5" /> Saved Radar ({opportunities.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('discover')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded cursor-pointer ${
              tab === 'discover' ? 'bg-white dark:bg-[#1E2332] text-neutral-900 dark:text-white' : 'text-neutral-500'
            }`}
          >
            <Compass className="w-3.5 h-3.5 text-[#22D3EE]" /> Verified Discovery
          </button>
        </div>

        {tab === 'tracked' && (
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search opportunities..."
              className="px-3 py-1.5 text-xs rounded-md bg-white dark:bg-[#12151C] border border-neutral-300 dark:border-[#262C3C]"
            />
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs rounded-md bg-white dark:bg-[#12151C] border border-neutral-300 dark:border-[#262C3C]"
            >
              <option value="All">All categories</option>
              {OPP_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <select
              value={modeFilter}
              onChange={(e) => setModeFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs rounded-md bg-white dark:bg-[#12151C] border border-neutral-300 dark:border-[#262C3C]"
            >
              <option value="All">Online &amp; Offline</option>
              <option value="Online">Online</option>
              <option value="Offline">Offline</option>
              <option value="Hybrid">Hybrid</option>
            </select>
          </div>
        )}
      </div>

      {tab === 'tracked' ? (
        filteredTracked.length === 0 ? (
          <div className="py-16 text-center border border-dashed border-neutral-300 dark:border-[#262C3C] rounded-lg">
            <p className="text-sm font-medium text-neutral-900 dark:text-white">No tracked opportunities yet.</p>
            <p className="mt-1 text-xs text-neutral-500">
              Add a hackathon manually or save verified live competitions from the Verified Discovery tab.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-neutral-200 dark:divide-[#1E222E] border border-neutral-200 dark:border-[#222633] rounded-lg bg-white dark:bg-[#12151C]">
            {filteredTracked.map((opp) => (
              <div
                key={opp.id}
                className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:bg-neutral-50 dark:hover:bg-[#171B26]"
              >
                <div className="min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => setSelectedOpp(opp)}
                    className="text-left font-display text-base font-semibold text-neutral-900 dark:text-white hover:text-[var(--accent)] cursor-pointer"
                  >
                    {opp.name}
                  </button>
                  <div className="mt-1 text-xs text-neutral-500">
                    {opp.category} {opp.organizer ? `· ${opp.organizer}` : ''} · {opp.mode}
                    {opp.location ? ` · ${opp.location}` : ''}
                    {opp.prizeDetails ? ` · Prize: ${opp.prizeDetails}` : ''}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                  <span className="font-mono text-xs text-[#22D3EE]">
                    {opp.deadline ? `Deadline ${opp.deadline}` : 'Open'}
                  </span>
                  <select
                    disabled={!canEdit}
                    value={opp.status}
                    onChange={async (e) => {
                      if (!activeWorkspaceId) return;
                      try {
                        await updateDoc(doc(db, 'workspaces', activeWorkspaceId, 'opportunities', opp.id), {
                          status: e.target.value,
                          updatedAt: serverTimestamp(),
                        });
                      } catch (err) {
                        handleFirestoreError(err, OperationType.UPDATE, `workspaces/${activeWorkspaceId}/opportunities/${opp.id}`);
                      }
                    }}
                    className="px-2.5 py-1 text-xs rounded border border-neutral-300 dark:border-[#2B3140] bg-transparent"
                  >
                    {OPP_STATUSES.map((st) => <option key={st} value={st} className="dark:bg-[#12151C]">{st}</option>)}
                  </select>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => handleAddToCalendar(opp)}
                      className="p-1.5 rounded text-neutral-400 hover:text-[var(--accent)] cursor-pointer"
                      title="Add deadline to Calendar"
                    >
                      <CalendarPlus className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )
      ) : (
        <div className="space-y-8">
          {/* Verified Live Feed */}
          <section>
            <div className="flex items-center justify-between mb-3">
              <div>
                <h2 className="font-display text-lg font-semibold text-neutral-900 dark:text-white">
                  Live Verified Contests (Codeforces Official API)
                </h2>
                <p className="text-xs text-neutral-500">
                  Zero fabricated events — pulled directly from official public competition endpoints.
                </p>
              </div>
              <button
                type="button"
                onClick={fetchDiscovery}
                disabled={discoverLoading}
                className="inline-flex items-center gap-1.5 text-xs text-neutral-500 hover:text-[var(--accent)] cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${discoverLoading ? 'animate-spin' : ''}`} /> Refresh
              </button>
            </div>

            {discoverLoading ? (
              <p className="text-xs text-neutral-500 py-6">Querying verified public competition APIs...</p>
            ) : !discoverData || discoverData.liveItems.length === 0 ? (
              <p className="text-xs text-neutral-500 py-4">
                Live feed temporarily unreachable or no upcoming rounds returned. Browse the official directories below.
              </p>
            ) : (
              <div className="divide-y divide-neutral-200 dark:divide-[#1E222E] border border-neutral-200 dark:border-[#222633] rounded-lg bg-white dark:bg-[#12151C]">
                {discoverData.liveItems.map((item) => {
                  const tracked = isAlreadyTracked(item);
                  return (
                  <div key={item.externalId} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="min-w-0">
                      <a
                        href={item.website}
                        target="_blank"
                        rel="noreferrer"
                        className="font-medium text-sm text-neutral-900 dark:text-white hover:text-[var(--accent)] inline-flex items-center gap-1.5"
                      >
                        {item.name} <ExternalLink className="w-3 h-3 shrink-0" />
                      </a>
                      <div className="text-xs text-neutral-500 mt-0.5">
                        {item.organizer} · {item.category} · Starts <span className="font-mono">{item.eventDates}</span> · {item.source}
                      </div>
                    </div>
                    {canEdit && (
                      <button
                        type="button"
                        disabled={tracked}
                        onClick={() => handleTrackDiscovered(item)}
                        className={`px-3 py-1.5 text-xs font-medium rounded-md border shrink-0 ${
                          tracked
                            ? 'border-emerald-500/40 text-emerald-500 cursor-default'
                            : 'border-neutral-300 dark:border-[#2B3140] hover:border-[var(--accent)] text-neutral-900 dark:text-white cursor-pointer'
                        }`}
                      >
                        {tracked ? 'Tracked' : 'Track in Radar'}
                      </button>
                    )}
                  </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Verified Official Hackathon & Startup Portals */}
          <section>
            <h2 className="font-display text-lg font-semibold text-neutral-900 dark:text-white mb-3">
              Verified Official Event Directories
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {(discoverData?.verifiedPortals || []).map((portal) => (
                <a
                  key={portal.name}
                  href={portal.url}
                  target="_blank"
                  rel="noreferrer"
                  className="p-4 rounded-lg border border-neutral-200 dark:border-[#222633] bg-white dark:bg-[#12151C] hover:border-[var(--accent)] transition-colors block"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-sm text-neutral-900 dark:text-white">{portal.name}</span>
                    <ExternalLink className="w-3.5 h-3.5 text-neutral-400" />
                  </div>
                  <div className="text-[11px] font-mono text-[var(--accent)] mt-1">{portal.category}</div>
                  <p className="text-xs text-neutral-500 mt-2">{portal.description}</p>
                </a>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* Opportunity Detail Drawer */}
      {liveSelected && (
        <div className="fixed inset-0 z-40 flex justify-end bg-black/60" onClick={() => setSelectedOpp(null)}>
          <div
            className="w-full max-w-xl h-full overflow-y-auto bg-white dark:bg-[#0E1117] border-l border-neutral-200 dark:border-[#222633] p-6 space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="text-xs font-mono text-neutral-500">
                  {liveSelected.category} · {liveSelected.mode} · {liveSelected.status}
                </div>
                <h2 className="mt-1 font-display text-2xl font-semibold text-neutral-900 dark:text-white">
                  {liveSelected.name}
                </h2>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => openEditModal(liveSelected)}
                    className="px-3 py-1 text-xs rounded-md border border-neutral-300 dark:border-[#2B3140] hover:border-[var(--accent)] cursor-pointer"
                  >
                    Edit
                  </button>
                )}
                <button type="button" onClick={() => setSelectedOpp(null)} className="p-1 text-neutral-400 hover:text-white cursor-pointer">
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {liveSelected.description && (
              <p className="text-sm text-neutral-700 dark:text-neutral-300 whitespace-pre-wrap">{liveSelected.description}</p>
            )}

            <dl className="grid grid-cols-2 gap-3 text-xs py-3 border-y border-neutral-200 dark:border-[#222633]">
              <div><dt className="text-neutral-500">Organizer</dt><dd className="mt-0.5">{liveSelected.organizer || '—'}</dd></div>
              <div><dt className="text-neutral-500">Deadline</dt><dd className="mt-0.5 font-mono">{liveSelected.deadline || '—'}</dd></div>
              <div><dt className="text-neutral-500">Event Dates</dt><dd className="mt-0.5 font-mono">{liveSelected.eventDates || '—'}</dd></div>
              <div><dt className="text-neutral-500">Team Size</dt><dd className="mt-0.5">{liveSelected.teamSize || '—'}</dd></div>
              <div><dt className="text-neutral-500">Eligibility</dt><dd className="mt-0.5">{liveSelected.eligibility || '—'}</dd></div>
              <div><dt className="text-neutral-500">Prizes</dt><dd className="mt-0.5">{liveSelected.prizeDetails || '—'}</dd></div>
            </dl>

            <div className="flex flex-wrap gap-3 text-xs">
              {liveSelected.website && (
                <a href={liveSelected.website} target="_blank" rel="noreferrer" className="text-[var(--accent)] inline-flex items-center gap-1 hover:underline">
                  Official Website <ExternalLink className="w-3 h-3" />
                </a>
              )}
              {liveSelected.registrationUrl && (
                <a href={liveSelected.registrationUrl} target="_blank" rel="noreferrer" className="text-[#22D3EE] inline-flex items-center gap-1 hover:underline">
                  Registration Link <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>

            {liveSelected.prepNotes && (
              <div>
                <h3 className="text-xs font-semibold text-neutral-500 mb-1">Preparation Notes</h3>
                <p className="text-xs text-neutral-700 dark:text-neutral-300 whitespace-pre-wrap">{liveSelected.prepNotes}</p>
              </div>
            )}

            <CommentsPanel targetType="opportunity" targetId={liveSelected.id} targetTitle={liveSelected.name} />

            {(canManage || liveSelected.createdBy === user?.uid) && (
              <div className="pt-3 border-t border-neutral-200 dark:border-[#222633] flex justify-end">
                <button
                  type="button"
                  onClick={() =>
                    requestConfirm({
                      title: `Delete "${liveSelected.name}"?`,
                      description: 'This removes the opportunity from Hackathon Radar.',
                      confirmLabel: 'Delete',
                      destructive: true,
                      onConfirm: async () => {
                        if (!activeWorkspaceId) return;
                        await deleteDoc(doc(db, 'workspaces', activeWorkspaceId, 'opportunities', liveSelected.id));
                        setSelectedOpp(null);
                        pushToast('Opportunity removed.', 'info');
                      },
                    })
                  }
                  className="inline-flex items-center gap-1.5 text-xs text-red-500 hover:underline cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Remove Opportunity
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Add Opportunity Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 overflow-y-auto">
          <div className="w-full max-w-xl rounded-lg border border-neutral-200 dark:border-[#262C3C] bg-white dark:bg-[#12151C] p-6 shadow-2xl my-8">
            <div className="flex items-center justify-between pb-3 border-b border-neutral-200 dark:border-[#222633]">
              <h3 className="font-display text-base font-semibold text-neutral-900 dark:text-white">
                {editingOpp ? 'Edit Opportunity' : 'Add Opportunity'}
              </h3>
              <button type="button" onClick={() => setModalOpen(false)} className="p-1 text-neutral-400 hover:text-white cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveManual} className="mt-4 space-y-3 max-h-[75vh] overflow-y-auto pr-1">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs text-neutral-500 mb-1">Opportunity Name *</label>
                  <input type="text" required value={name} onChange={(e) => setName(e.target.value)} className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C]" />
                </div>
                <div>
                  <label className="block text-xs text-neutral-500 mb-1">Category</label>
                  <select value={category} onChange={(e) => setCategory(e.target.value)} className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C]">
                    {OPP_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-neutral-500 mb-1">Mode</label>
                  <select value={mode} onChange={(e) => setMode(e.target.value as any)} className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C]">
                    <option value="Online">Online</option>
                    <option value="Offline">Offline</option>
                    <option value="Hybrid">Hybrid</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-neutral-500 mb-1">Organizer</label>
                  <input type="text" value={organizer} onChange={(e) => setOrganizer(e.target.value)} className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C]" />
                </div>
                <div>
                  <label className="block text-xs text-neutral-500 mb-1">Registration Deadline</label>
                  <input type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C]" />
                </div>
                <div>
                  <label className="block text-xs text-neutral-500 mb-1">Event Dates</label>
                  <input type="text" value={eventDates} onChange={(e) => setEventDates(e.target.value)} placeholder="Jan 18 - Jan 20" className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C]" />
                </div>
                <div>
                  <label className="block text-xs text-neutral-500 mb-1">Location</label>
                  <input type="text" value={location} onChange={(e) => setLocation(e.target.value)} className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C]" />
                </div>
                <div>
                  <label className="block text-xs text-neutral-500 mb-1">Official Website</label>
                  <input type="url" value={website} onChange={(e) => setWebsite(e.target.value)} placeholder="https://..." className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C]" />
                </div>
                <div>
                  <label className="block text-xs text-neutral-500 mb-1">Registration URL</label>
                  <input type="url" value={registrationUrl} onChange={(e) => setRegistrationUrl(e.target.value)} placeholder="https://..." className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C]" />
                </div>
                <div>
                  <label className="block text-xs text-neutral-500 mb-1">Team Size</label>
                  <input type="text" value={teamSize} onChange={(e) => setTeamSize(e.target.value)} placeholder="2-4 builders" className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C]" />
                </div>
                <div>
                  <label className="block text-xs text-neutral-500 mb-1">Prize Pool / Grant</label>
                  <input type="text" value={prizeDetails} onChange={(e) => setPrizeDetails(e.target.value)} placeholder="$10,000 + credits" className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C]" />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs text-neutral-500 mb-1">Eligibility &amp; Required Skills</label>
                  <input type="text" value={eligibility} onChange={(e) => setEligibility(e.target.value)} placeholder="Open to university students & independent teams" className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C]" />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs text-neutral-500 mb-1">Skills (comma separated)</label>
                  <input type="text" value={skillsRaw} onChange={(e) => setSkillsRaw(e.target.value)} placeholder="AI, Full-stack, Pitching" className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C]" />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs text-neutral-500 mb-1">Overview / Description</label>
                  <textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Tracks, themes, judging criteria, or goals..." className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C]" />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs text-neutral-500 mb-1">Preparation Notes</label>
                  <textarea rows={3} value={prepNotes} onChange={(e) => setPrepNotes(e.target.value)} placeholder="Team checklist, submission links, pitch notes..." className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C]" />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 text-xs rounded-md border border-neutral-300 dark:border-[#2B3140] cursor-pointer">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 text-xs font-medium rounded-md bg-[var(--accent)] text-white cursor-pointer">
                  {editingOpp ? 'Save Changes' : 'Save Opportunity'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
