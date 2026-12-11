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
  MapPin,
  LocateFixed,
  SlidersHorizontal,
  ArrowUpDown,
  Globe,
  Map as MapIcon,
  List,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { clampStr, logActivity, makeId, sanitizeUrl, toLocalDateIso } from '../lib/workspaceService';
import {
  LOCATION_DIRECTORY,
  composeLocationDisplay,
  extractLocationParts,
  findDirectoryMatch,
  formatDistanceKm,
  geocodeLocation,
  haversineDistanceKm,
  normalizeCountryName,
  normalizeStateName,
  resolveCoords,
  reverseGeocodeLabel,
} from '../lib/geo';
import { useNexora } from '../context/NexoraContext';
import { CommentsPanel } from '../components/CommentsPanel';
import { HackathonMap, type HackathonMapPin } from '../components/HackathonMap';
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

const DISTANCE_PRESETS = [
  { label: 'Any distance', value: '' },
  { label: 'Within 25 km', value: '25' },
  { label: 'Within 50 km', value: '50' },
  { label: 'Within 100 km', value: '100' },
  { label: 'Within 250 km', value: '250' },
  { label: 'Within 500 km', value: '500' },
  { label: 'Within 1,000 km', value: '1000' },
  { label: 'Within 2,500 km', value: '2500' },
  { label: 'Custom km...', value: 'custom' },
];

interface DiscoverLiveItem {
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
  country?: string;
  state?: string;
  city?: string;
  latitude?: number | null;
  longitude?: number | null;
  mode: 'Online' | 'Offline' | 'Hybrid';
  eligibility: string;
  teamSize: string;
  prizeDetails?: string;
  skills?: string[];
  source: string;
  region?: string;
}

interface DiscoverResponse {
  liveSourceStatus: string;
  sources?: Array<{ name: string; count: number; status: 'ok' | 'unavailable' }>;
  liveItems: DiscoverLiveItem[];
  verifiedPortals: Array<{ name: string; category: string; url: string; description: string }>;
  fetchedAt: string;
}

interface UserReferenceLocation {
  lat: number;
  lng: number;
  label: string;
  source: 'gps' | 'city';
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

  const [tab, setTab] = useState<'discover' | 'tracked'>('discover');
  const [viewMode, setViewMode] = useState<'list' | 'map'>('list');
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [modeFilter, setModeFilter] = useState('All');
  const [sourceFilter, setSourceFilter] = useState('All');

  // Shared Country / State / City / km Distance filtration (works across Verified Hackathons AND Saved Radar)
  const [countryFilter, setCountryFilter] = useState('All');
  const [stateFilter, setStateFilter] = useState('All');
  const [cityFilter, setCityFilter] = useState('All');
  const [distancePreset, setDistancePreset] = useState('');
  const [customDistanceKm, setCustomDistanceKm] = useState('150');
  const [includeOnlineInDistance, setIncludeOnlineInDistance] = useState(false);
  const [sortByDistance, setSortByDistance] = useState(false);
  const [userLocation, setUserLocation] = useState<UserReferenceLocation | null>(null);
  const [locatingUser, setLocatingUser] = useState(false);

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
  const [country, setCountry] = useState('');
  const [stateName, setStateName] = useState('');
  const [city, setCity] = useState('');
  const [latitudeRaw, setLatitudeRaw] = useState('');
  const [longitudeRaw, setLongitudeRaw] = useState('');
  const [geocodingForm, setGeocodingForm] = useState(false);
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
    setCountry('');
    setStateName('');
    setCity('');
    setLatitudeRaw('');
    setLongitudeRaw('');
    setMode('Online');
    setEligibility('');
    setTeamSize('');
    setPrizeDetails('');
    setSkillsRaw('');
    setPrepNotes('');
    setModalOpen(true);
  };

  const openEditModal = (opp: Opportunity) => {
    const parsedLoc = extractLocationParts(opp);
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
    setCountry(opp.country || parsedLoc.country || '');
    setStateName(opp.state || parsedLoc.state || '');
    setCity(opp.city || parsedLoc.city || '');
    setLatitudeRaw(typeof opp.latitude === 'number' ? String(opp.latitude) : '');
    setLongitudeRaw(typeof opp.longitude === 'number' ? String(opp.longitude) : '');
    setMode(opp.mode);
    setEligibility(opp.eligibility || '');
    setTeamSize(opp.teamSize || '');
    setPrizeDetails(opp.prizeDetails || '');
    setSkillsRaw((opp.skills || []).join(', '));
    setPrepNotes(opp.prepNotes || '');
    setModalOpen(true);
  };

  // Worldwide Verified Discovery Feed
  const [discoverData, setDiscoverData] = useState<DiscoverResponse | null>(null);
  const [discoverLoading, setDiscoverLoading] = useState(false);

  const liveSelected = useMemo(
    () => (selectedOpp ? opportunities.find((o) => o.id === selectedOpp.id) ?? null : null),
    [selectedOpp, opportunities]
  );

  const fetchDiscovery = async (forceRefresh = false) => {
    setDiscoverLoading(true);
    try {
      const url = forceRefresh ? '/api/opportunities/discover?refresh=1' : '/api/opportunities/discover';
      const res = await fetch(url);
      if (res.ok) {
        setDiscoverData(await res.json());
      } else {
        pushToast('Unable to load worldwide hackathons right now.', 'error');
      }
    } catch {
      pushToast('Unable to load worldwide hackathons right now.', 'error');
    } finally {
      setDiscoverLoading(false);
    }
  };

  useEffect(() => {
    fetchDiscovery(false);
  }, []);

  // Build cascading Country -> State -> City dropdown options from live worldwide hackathons + saved opportunities + curated directory
  const locationOptions = useMemo(() => {
    const entries: Array<{ country: string; state: string; city: string }> = LOCATION_DIRECTORY.map((e) => ({
      country: e.country,
      state: e.state,
      city: e.city,
    }));

    for (const item of discoverData?.liveItems || []) {
      const loc = extractLocationParts(item);
      if (loc.country || loc.state || loc.city) entries.push(loc);
    }

    for (const opp of opportunities) {
      const loc = extractLocationParts(opp);
      if (loc.country || loc.state || loc.city) entries.push(loc);
    }

    const countrySet = new Set<string>();
    const stateSet = new Set<string>();
    const citySet = new Set<string>();

    for (const entry of entries) {
      if (entry.country) countrySet.add(entry.country);
      const matchesCountry =
        countryFilter === 'All' || entry.country.toLowerCase() === countryFilter.toLowerCase();
      if (matchesCountry && entry.state) {
        stateSet.add(entry.state);
      }
      const matchesState =
        stateFilter === 'All' || entry.state.toLowerCase() === stateFilter.toLowerCase();
      if (matchesCountry && matchesState && entry.city) {
        citySet.add(entry.city);
      }
    }

    return {
      countries: Array.from(countrySet).sort((a, b) => a.localeCompare(b)),
      states: Array.from(stateSet).sort((a, b) => a.localeCompare(b)),
      cities: Array.from(citySet).sort((a, b) => a.localeCompare(b)),
    };
  }, [discoverData, opportunities, countryFilter, stateFilter]);

  const availableSources = useMemo(() => {
    const set = new Set<string>();
    for (const item of discoverData?.liveItems || []) {
      if (item.source) set.add(item.source);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [discoverData]);

  // Suggestions for the Add / Edit Opportunity modal datalists
  const formLocationSuggestions = useMemo(() => {
    const countries = Array.from(new Set(LOCATION_DIRECTORY.map((e) => e.country))).sort((a, b) =>
      a.localeCompare(b)
    );
    const states = Array.from(
      new Set(
        LOCATION_DIRECTORY.filter(
          (e) => !country.trim() || e.country.toLowerCase() === normalizeCountryName(country).toLowerCase()
        ).map((e) => e.state)
      )
    ).sort((a, b) => a.localeCompare(b));
    const cities = Array.from(
      new Set(
        LOCATION_DIRECTORY.filter((e) => {
          if (country.trim() && e.country.toLowerCase() !== normalizeCountryName(country).toLowerCase()) {
            return false;
          }
          if (stateName.trim() && e.state.toLowerCase() !== stateName.trim().toLowerCase()) {
            return false;
          }
          return true;
        }).map((e) => e.city)
      )
    ).sort((a, b) => a.localeCompare(b));
    return { countries, states, cities };
  }, [country, stateName]);

  const effectiveMaxDistanceKm = useMemo<number | null>(() => {
    if (!distancePreset) return null;
    if (distancePreset === 'custom') {
      const parsed = Number(customDistanceKm);
      return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
    }
    const parsed = Number(distancePreset);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  }, [distancePreset, customDistanceKm]);

  const handleUseCurrentLocation = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      pushToast('Geolocation is unavailable in this browser. Pick a reference city instead.', 'error');
      return;
    }
    setLocatingUser(true);
    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const lat = Number(position.coords.latitude.toFixed(5));
        const lng = Number(position.coords.longitude.toFixed(5));
        const label = await reverseGeocodeLabel(lat, lng);
        setUserLocation({ lat, lng, label, source: 'gps' });
        setSortByDistance(true);
        setLocatingUser(false);
        pushToast(`Current location set to ${label}.`, 'success');
      },
      (err) => {
        setLocatingUser(false);
        const msg =
          err.code === err.PERMISSION_DENIED
            ? 'Location permission was blocked. Choose a reference city from the dropdown instead.'
            : 'Unable to detect GPS right now. Choose a reference city from the dropdown instead.';
        pushToast(msg, 'info');
      },
      { enableHighAccuracy: false, timeout: 9000, maximumAge: 300000 }
    );
  };

  const handleSelectReferenceCity = (cityKey: string) => {
    if (!cityKey) {
      setUserLocation(null);
      setSortByDistance(false);
      return;
    }
    const [cityName, stateLabel, countryLabel] = cityKey.split('|');
    const found = LOCATION_DIRECTORY.find(
      (e) => e.city === cityName && e.state === stateLabel && e.country === countryLabel
    );
    if (found) {
      setUserLocation({
        lat: found.lat,
        lng: found.lng,
        label: `${found.city}, ${found.state}, ${found.country}`,
        source: 'city',
      });
      setSortByDistance(true);
    }
  };

  const handleResetAllFilters = () => {
    setSearchQuery('');
    setCategoryFilter('All');
    setModeFilter('All');
    setSourceFilter('All');
    setCountryFilter('All');
    setStateFilter('All');
    setCityFilter('All');
    setDistancePreset('');
    setIncludeOnlineInDistance(false);
    setSortByDistance(false);
  };

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (searchQuery.trim()) count += 1;
    if (categoryFilter !== 'All') count += 1;
    if (modeFilter !== 'All') count += 1;
    if (tab === 'discover' && sourceFilter !== 'All') count += 1;
    if (countryFilter !== 'All') count += 1;
    if (stateFilter !== 'All') count += 1;
    if (cityFilter !== 'All') count += 1;
    if (effectiveMaxDistanceKm !== null) count += 1;
    return count;
  }, [
    searchQuery,
    categoryFilter,
    modeFilter,
    tab,
    sourceFilter,
    countryFilter,
    stateFilter,
    cityFilter,
    effectiveMaxDistanceKm,
  ]);

  const matchesGeoAndDistance = (
    item: {
      mode: 'Online' | 'Offline' | 'Hybrid';
      location?: string;
      country?: string;
      state?: string;
      city?: string;
      latitude?: number | null;
      longitude?: number | null;
    },
    parsed: { country: string; state: string; city: string },
    distanceKm: number | null
  ): boolean => {
    if (countryFilter !== 'All') {
      const needle = countryFilter.toLowerCase();
      const matchesStructured = parsed.country.toLowerCase() === needle;
      const matchesRaw = (item.location || '').toLowerCase().includes(needle);
      if (!matchesStructured && !matchesRaw) return false;
    }

    if (stateFilter !== 'All') {
      const needle = stateFilter.toLowerCase();
      const matchesStructured = parsed.state.toLowerCase() === needle;
      const matchesRaw = (item.location || '').toLowerCase().includes(needle);
      if (!matchesStructured && !matchesRaw) return false;
    }

    if (cityFilter !== 'All') {
      const needle = cityFilter.toLowerCase();
      const matchesStructured = parsed.city.toLowerCase() === needle;
      const matchesRaw = (item.location || '').toLowerCase().includes(needle);
      if (!matchesStructured && !matchesRaw) return false;
    }

    if (effectiveMaxDistanceKm !== null && userLocation) {
      if (item.mode === 'Online' && distanceKm === null) {
        return includeOnlineInDistance;
      }
      if (distanceKm === null) return false;
      if (distanceKm > effectiveMaxDistanceKm) return false;
    }

    return true;
  };

  // Filtered Verified Worldwide Hackathons
  const enrichedFilteredDiscover = useMemo(() => {
    const rawItems = discoverData?.liveItems || [];
    const items = rawItems
      .map((item) => {
        const parsed = extractLocationParts(item);
        const coords = resolveCoords(item);
        const distanceKm =
          userLocation && coords
            ? haversineDistanceKm(userLocation.lat, userLocation.lng, coords.lat, coords.lng)
            : null;
        return { item, parsed, coords, distanceKm };
      })
      .filter(({ item, parsed, distanceKm }) => {
        if (categoryFilter !== 'All' && item.category !== categoryFilter) return false;
        if (modeFilter !== 'All' && item.mode !== modeFilter) return false;
        if (sourceFilter !== 'All' && item.source !== sourceFilter) return false;

        if (searchQuery.trim()) {
          const hay =
            `${item.name} ${item.organizer || ''} ${item.description || ''} ${item.location || ''} ${parsed.city} ${parsed.state} ${parsed.country} ${item.source} ${(item.skills || []).join(' ')}`.toLowerCase();
          if (!hay.includes(searchQuery.toLowerCase())) return false;
        }

        return matchesGeoAndDistance(item, parsed, distanceKm);
      });

    if (sortByDistance && userLocation) {
      items.sort((a, b) => {
        if (a.distanceKm === null && b.distanceKm === null) return 0;
        if (a.distanceKm === null) return 1;
        if (b.distanceKm === null) return -1;
        return a.distanceKm - b.distanceKm;
      });
    }

    return items;
  }, [
    discoverData,
    categoryFilter,
    modeFilter,
    sourceFilter,
    searchQuery,
    countryFilter,
    stateFilter,
    cityFilter,
    effectiveMaxDistanceKm,
    userLocation,
    includeOnlineInDistance,
    sortByDistance,
  ]);

  // Filtered Saved Radar Opportunities
  const enrichedFilteredTracked = useMemo(() => {
    const items = opportunities
      .map((opp) => {
        const parsed = extractLocationParts(opp);
        const coords = resolveCoords(opp);
        const distanceKm =
          userLocation && coords
            ? haversineDistanceKm(userLocation.lat, userLocation.lng, coords.lat, coords.lng)
            : null;
        return { opp, parsed, coords, distanceKm };
      })
      .filter(({ opp, parsed, distanceKm }) => {
        if (categoryFilter !== 'All' && opp.category !== categoryFilter) return false;
        if (modeFilter !== 'All' && opp.mode !== modeFilter) return false;

        if (searchQuery.trim()) {
          const hay =
            `${opp.name} ${opp.organizer || ''} ${opp.description || ''} ${opp.location || ''} ${parsed.city} ${parsed.state} ${parsed.country} ${(opp.skills || []).join(' ')}`.toLowerCase();
          if (!hay.includes(searchQuery.toLowerCase())) return false;
        }

        return matchesGeoAndDistance(opp, parsed, distanceKm);
      });

    if (sortByDistance && userLocation) {
      items.sort((a, b) => {
        if (a.distanceKm === null && b.distanceKm === null) return 0;
        if (a.distanceKm === null) return 1;
        if (b.distanceKm === null) return -1;
        return a.distanceKm - b.distanceKm;
      });
    }

    return items;
  }, [
    opportunities,
    categoryFilter,
    modeFilter,
    searchQuery,
    countryFilter,
    stateFilter,
    cityFilter,
    effectiveMaxDistanceKm,
    userLocation,
    includeOnlineInDistance,
    sortByDistance,
  ]);

  const liveSelectedDistanceKm = useMemo(() => {
    if (!liveSelected || !userLocation) return null;
    const coords = resolveCoords(liveSelected);
    if (!coords) return null;
    return haversineDistanceKm(userLocation.lat, userLocation.lng, coords.lat, coords.lng);
  }, [liveSelected, userLocation]);

  const isAlreadyTracked = (item: DiscoverLiveItem) => {
    const cleanUrl = sanitizeUrl(item.website).toLowerCase();
    const cleanName = item.name.trim().toLowerCase();
    return opportunities.some(
      (o) =>
        (cleanUrl && (o.website || '').toLowerCase() === cleanUrl) ||
        o.name.trim().toLowerCase() === cleanName
    );
  };

  const handleAutoFillFormCoordinates = async () => {
    setGeocodingForm(true);
    try {
      const resolved = await geocodeLocation({
        city,
        state: stateName,
        country,
        location,
      });
      if (!resolved) {
        pushToast('Could not locate coordinates for that place. Enter City/Country or coordinates manually.', 'info');
        return;
      }
      setLatitudeRaw(String(resolved.lat));
      setLongitudeRaw(String(resolved.lng));
      if (!city.trim() && resolved.city) setCity(resolved.city);
      if (!stateName.trim() && resolved.state) setStateName(resolved.state);
      if (!country.trim() && resolved.country) setCountry(resolved.country);
      pushToast(`Coordinates filled (${resolved.lat.toFixed(3)}, ${resolved.lng.toFixed(3)}).`, 'success');
    } finally {
      setGeocodingForm(false);
    }
  };

  const handleUseCurrentGpsForForm = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      pushToast('Geolocation is unavailable in this browser.', 'error');
      return;
    }
    setGeocodingForm(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(5));
        const lng = Number(pos.coords.longitude.toFixed(5));
        setLatitudeRaw(String(lat));
        setLongitudeRaw(String(lng));
        setGeocodingForm(false);
        pushToast('Filled current GPS coordinates.', 'success');
      },
      () => {
        setGeocodingForm(false);
        pushToast('Could not read GPS location. Check browser permission or auto-fill by city.', 'info');
      },
      { timeout: 8000 }
    );
  };

  const handleSaveManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspaceId || !user || !canEdit || !name.trim()) return;
    try {
      const cleanCountry = clampStr(normalizeCountryName(country), 80);
      const cleanState = clampStr(normalizeStateName(stateName, cleanCountry), 80);
      const cleanCity = clampStr(city, 80);

      let parsedLat: number | null = null;
      let parsedLng: number | null = null;

      if (latitudeRaw.trim() !== '' && longitudeRaw.trim() !== '') {
        const latNum = Number(latitudeRaw);
        const lngNum = Number(longitudeRaw);
        if (
          Number.isFinite(latNum) &&
          Number.isFinite(lngNum) &&
          latNum >= -90 &&
          latNum <= 90 &&
          lngNum >= -180 &&
          lngNum <= 180
        ) {
          parsedLat = Number(latNum.toFixed(5));
          parsedLng = Number(lngNum.toFixed(5));
        } else {
          pushToast('Latitude must be between -90 and 90, and Longitude between -180 and 180.', 'error');
          return;
        }
      } else if (cleanCity || cleanState || cleanCountry || (location.trim() && mode !== 'Online')) {
        const dirMatch = findDirectoryMatch({
          city: cleanCity,
          state: cleanState,
          country: cleanCountry,
          location,
        });
        if (dirMatch) {
          parsedLat = dirMatch.lat;
          parsedLng = dirMatch.lng;
        }
      }

      const composedDisplay =
        location.trim() && !(location.trim().toLowerCase() === 'online' && (cleanCity || cleanState || cleanCountry))
          ? location.trim()
          : composeLocationDisplay(cleanCity, cleanState, cleanCountry, mode === 'Online' ? 'Online' : '');

      const payload = {
        name: clampStr(name, 160),
        category: clampStr(category, 60),
        organizer: clampStr(organizer, 120),
        description: clampStr(description, 2000),
        website: sanitizeUrl(website),
        registrationUrl: sanitizeUrl(registrationUrl),
        deadline: clampStr(deadline, 40),
        eventDates: clampStr(eventDates, 80),
        location: clampStr(composedDisplay, 160),
        country: cleanCountry,
        state: cleanState,
        city: cleanCity,
        latitude: parsedLat,
        longitude: parsedLng,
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

  const handleTrackDiscovered = async (item: DiscoverLiveItem) => {
    if (!activeWorkspaceId || !user || !canEdit) return;
    if (isAlreadyTracked(item)) {
      pushToast(`"${item.name}" is already in your Radar.`, 'info');
      return;
    }
    const oppId = makeId('opp');
    const parsed = extractLocationParts(item);
    const coords = resolveCoords(item);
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
        location: clampStr(
          composeLocationDisplay(parsed.city, parsed.state, parsed.country, item.location),
          160
        ),
        country: clampStr(parsed.country, 80),
        state: clampStr(parsed.state, 80),
        city: clampStr(parsed.city, 80),
        latitude: coords ? coords.lat : null,
        longitude: coords ? coords.lng : null,
        mode: item.mode,
        eligibility: clampStr(item.eligibility, 300),
        teamSize: clampStr(item.teamSize, 60),
        prizeDetails: clampStr(item.prizeDetails || '', 300),
        skills: (item.skills && item.skills.length > 0 ? item.skills : ['Hackathon']).slice(0, 15),
        prepNotes: `Verified source: ${item.source}`,
        status: 'Interested',
        assignedMemberIds: [user.uid],
        createdBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await logActivity(activeWorkspaceId, user, 'tracked hackathon', 'opportunity', item.name);
      pushToast(`Saved "${item.name}" to your Saved Radar.`, 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `workspaces/${activeWorkspaceId}/opportunities/${oppId}`);
    }
  };

  const handleAddToCalendar = async (opp: Opportunity) => {
    if (!activeWorkspaceId || !user || !canEdit) return;
    const evtId = makeId('evt');
    try {
      const displayLoc = composeLocationDisplay(opp.city, opp.state, opp.country, opp.location || opp.mode);
      await setDoc(doc(db, 'workspaces', activeWorkspaceId, 'events', evtId), {
        workspaceId: activeWorkspaceId,
        name: clampStr(`${opp.name} Deadline`, 160),
        description: clampStr(opp.description || '', 2000),
        eventType: opp.category === 'Hackathon' ? 'Hackathon' : 'Competition',
        organizer: clampStr(opp.organizer || '', 120),
        date: clampStr(opp.deadline || toLocalDateIso(), 40),
        time: '23:59',
        location: clampStr(displayLoc, 200),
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

  const totalLiveCount = discoverData?.liveItems.length ?? 0;
  const shownCount = tab === 'discover' ? enrichedFilteredDiscover.length : enrichedFilteredTracked.length;
  const totalCount = tab === 'discover' ? totalLiveCount : opportunities.length;

  const mapPins = useMemo<HackathonMapPin[]>(() => {
    if (tab === 'discover') {
      return enrichedFilteredDiscover
        .filter((e) => e.coords !== null)
        .map(({ item, parsed, coords, distanceKm }) => ({
          id: item.externalId,
          name: item.name,
          organizer: item.organizer,
          category: item.category,
          mode: item.mode,
          locationLabel: composeLocationDisplay(parsed.city, parsed.state, parsed.country, item.location),
          eventDates: item.eventDates,
          deadline: item.deadline,
          website: item.website,
          source: item.source,
          lat: coords!.lat,
          lng: coords!.lng,
          distanceKm,
          tracked: isAlreadyTracked(item),
        }));
    }
    return enrichedFilteredTracked
      .filter((e) => e.coords !== null)
      .map(({ opp, parsed, coords, distanceKm }) => ({
        id: opp.id,
        name: opp.name,
        organizer: opp.organizer,
        category: opp.category,
        mode: opp.mode,
        locationLabel: composeLocationDisplay(parsed.city, parsed.state, parsed.country, opp.location),
        eventDates: opp.eventDates,
        deadline: opp.deadline,
        website: opp.website,
        lat: coords!.lat,
        lng: coords!.lng,
        distanceKm,
        tracked: true,
      }));
  }, [tab, enrichedFilteredDiscover, enrichedFilteredTracked, opportunities]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold text-neutral-900 dark:text-white">
            Hackathon Radar &amp; Worldwide Discovery
          </h1>
          <p className="text-sm text-neutral-500 mt-1">
            Discover verified worldwide hackathons and competitions, filter by country, state, city, or km distance from your location, and track your team&apos;s pipeline.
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

      {/* Mode Switcher & Primary Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-neutral-200 dark:border-[#222633]">
        <div className="flex items-center gap-1 p-1 rounded-md bg-neutral-200/70 dark:bg-[#12151C] border border-neutral-200 dark:border-[#222633]">
          <button
            type="button"
            onClick={() => setTab('discover')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded cursor-pointer whitespace-nowrap ${
              tab === 'discover' ? 'bg-white dark:bg-[#1E2332] text-neutral-900 dark:text-white' : 'text-neutral-500'
            }`}
          >
            <Compass className="w-3.5 h-3.5 text-[#22D3EE]" /> Verified Hackathons ({totalLiveCount})
          </button>
          <button
            type="button"
            onClick={() => setTab('tracked')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded cursor-pointer whitespace-nowrap ${
              tab === 'tracked' ? 'bg-white dark:bg-[#1E2332] text-neutral-900 dark:text-white' : 'text-neutral-500'
            }`}
          >
            <Bookmark className="w-3.5 h-3.5" /> Saved Radar ({opportunities.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={tab === 'discover' ? 'Search worldwide hackathons...' : 'Search saved opportunities...'}
            className="px-3 py-1.5 text-xs rounded-md bg-white dark:bg-[#12151C] border border-neutral-300 dark:border-[#262C3C]"
          />
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            aria-label="Filter by category"
            className="px-2.5 py-1.5 text-xs rounded-md bg-white dark:bg-[#12151C] border border-neutral-300 dark:border-[#262C3C]"
          >
            <option value="All">All categories</option>
            {OPP_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <select
            value={modeFilter}
            onChange={(e) => setModeFilter(e.target.value)}
            aria-label="Filter by mode"
            className="px-2.5 py-1.5 text-xs rounded-md bg-white dark:bg-[#12151C] border border-neutral-300 dark:border-[#262C3C]"
          >
            <option value="All">Online &amp; Offline</option>
            <option value="Offline">Offline (In-Person)</option>
            <option value="Hybrid">Hybrid</option>
            <option value="Online">Online</option>
          </select>
          {tab === 'discover' && availableSources.length > 0 && (
            <select
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value)}
              aria-label="Filter by verified source"
              className="px-2.5 py-1.5 text-xs rounded-md bg-white dark:bg-[#12151C] border border-neutral-300 dark:border-[#262C3C]"
            >
              <option value="All">All verified sources</option>
              {availableSources.map((src) => <option key={src} value={src}>{src}</option>)}
            </select>
          )}
        </div>
      </div>

      {/* Unified Worldwide Location & km Distance Filter Bar (Active for BOTH Verified Hackathons & Saved Radar) */}
      <div className="rounded-lg border border-neutral-200 dark:border-[#222633] bg-white dark:bg-[#12151C] p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-medium text-neutral-700 dark:text-neutral-200">
            <SlidersHorizontal className="w-3.5 h-3.5 text-[var(--accent)]" />
            <span>Worldwide Location &amp; Distance Filter</span>
            <span className="text-neutral-400 dark:text-neutral-500 font-mono tabular-nums">
              · {shownCount} of {totalCount} shown
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs">
            <div className="inline-flex items-center p-0.5 rounded-md bg-neutral-100 dark:bg-[#0E1117] border border-neutral-200 dark:border-[#262C3C]">
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-medium cursor-pointer ${
                  viewMode === 'list'
                    ? 'bg-white dark:bg-[#1E2332] text-neutral-900 dark:text-white'
                    : 'text-neutral-500 hover:text-neutral-900 dark:hover:text-white'
                }`}
              >
                <List className="w-3 h-3" /> List
              </button>
              <button
                type="button"
                onClick={() => setViewMode('map')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-medium cursor-pointer ${
                  viewMode === 'map'
                    ? 'bg-white dark:bg-[#1E2332] text-neutral-900 dark:text-white'
                    : 'text-neutral-500 hover:text-neutral-900 dark:hover:text-white'
                }`}
              >
                <MapIcon className="w-3 h-3 text-[#22D3EE]" /> Map ({mapPins.length})
              </button>
            </div>
            {userLocation && (
              <button
                type="button"
                onClick={() => setSortByDistance((v) => !v)}
                className={`inline-flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                  sortByDistance
                    ? 'text-[#22D3EE] font-medium'
                    : 'text-neutral-500 hover:text-neutral-900 dark:hover:text-white'
                }`}
              >
                <ArrowUpDown className="w-3.5 h-3.5" />
                {sortByDistance ? 'Sorted: Nearest first' : 'Sort by distance'}
              </button>
            )}
            {activeFilterCount > 0 && (
              <button
                type="button"
                onClick={handleResetAllFilters}
                className="text-neutral-500 hover:text-red-500 cursor-pointer whitespace-nowrap"
              >
                Reset filters ({activeFilterCount})
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          {/* Country */}
          <div>
            <label className="block text-[11px] text-neutral-500 mb-1">Country</label>
            <select
              value={countryFilter}
              onChange={(e) => {
                setCountryFilter(e.target.value);
                setStateFilter('All');
                setCityFilter('All');
              }}
              aria-label="Filter by country"
              className="w-full px-2.5 py-1.5 text-xs rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C]"
            >
              <option value="All">All Countries</option>
              {locationOptions.countries.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>

          {/* State */}
          <div>
            <label className="block text-[11px] text-neutral-500 mb-1">State / Region</label>
            <select
              value={stateFilter}
              onChange={(e) => {
                setStateFilter(e.target.value);
                setCityFilter('All');
              }}
              aria-label="Filter by state"
              className="w-full px-2.5 py-1.5 text-xs rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C]"
            >
              <option value="All">All States</option>
              {locationOptions.states.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>

          {/* City */}
          <div>
            <label className="block text-[11px] text-neutral-500 mb-1">City</label>
            <select
              value={cityFilter}
              onChange={(e) => setCityFilter(e.target.value)}
              aria-label="Filter by city"
              className="w-full px-2.5 py-1.5 text-xs rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C]"
            >
              <option value="All">All Cities</option>
              {locationOptions.cities.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>

          {/* Max Distance (km) */}
          <div>
            <label className="block text-[11px] text-neutral-500 mb-1">Distance Radius (km)</label>
            <div className="flex items-center gap-1.5">
              <select
                value={distancePreset}
                onChange={(e) => {
                  const nextVal = e.target.value;
                  setDistancePreset(nextVal);
                  if (nextVal && !userLocation && !locatingUser) {
                    handleUseCurrentLocation();
                  }
                }}
                aria-label="Filter by distance in kilometers"
                className="w-full px-2.5 py-1.5 text-xs rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C]"
              >
                {DISTANCE_PRESETS.map((opt) => (
                  <option key={opt.label} value={opt.value}>{opt.label}</option>
                ))}
              </select>
              {distancePreset === 'custom' && (
                <input
                  type="number"
                  min={1}
                  max={20000}
                  value={customDistanceKm}
                  onChange={(e) => setCustomDistanceKm(e.target.value)}
                  placeholder="km"
                  aria-label="Custom max distance in kilometers"
                  className="w-20 px-2 py-1.5 text-xs font-mono tabular-nums rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C] shrink-0"
                />
              )}
            </div>
          </div>

          {/* Current Location / Reference City */}
          <div>
            <label className="block text-[11px] text-neutral-500 mb-1">From Current Location</label>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleUseCurrentLocation}
                disabled={locatingUser}
                className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-neutral-300 dark:border-[#2B3140] bg-neutral-50 dark:bg-[#0E1117] hover:border-[var(--accent)] text-neutral-900 dark:text-white cursor-pointer whitespace-nowrap shrink-0"
                title="Detect my current GPS location"
              >
                <LocateFixed className={`w-3.5 h-3.5 text-[#22D3EE] ${locatingUser ? 'animate-pulse' : ''}`} />
                {locatingUser ? 'Locating...' : 'My Location'}
              </button>
              <select
                value={
                  userLocation?.source === 'city'
                    ? (() => {
                        const match = LOCATION_DIRECTORY.find(
                          (e) => `${e.city}, ${e.state}, ${e.country}` === userLocation.label
                        );
                        return match ? `${match.city}|${match.state}|${match.country}` : '';
                      })()
                    : ''
                }
                onChange={(e) => handleSelectReferenceCity(e.target.value)}
                aria-label="Or choose a reference city"
                className="min-w-0 flex-1 px-2 py-1.5 text-xs rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C]"
              >
                <option value="">Or pick city...</option>
                {LOCATION_DIRECTORY.map((entry) => (
                  <option
                    key={`${entry.city}-${entry.state}-${entry.country}`}
                    value={`${entry.city}|${entry.state}|${entry.country}`}
                  >
                    {entry.city}, {entry.country}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Active Location Readout + Online Events Toggle */}
        {(userLocation || effectiveMaxDistanceKm !== null) && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-neutral-200/80 dark:border-[#1E222E] text-xs">
            <div className="flex flex-wrap items-center gap-2 text-neutral-600 dark:text-neutral-300">
              {userLocation ? (
                <>
                  <MapPin className="w-3.5 h-3.5 text-[#22D3EE] shrink-0" />
                  <span>
                    Origin: <strong className="font-medium text-neutral-900 dark:text-white">{userLocation.label}</strong>
                  </span>
                  <span className="font-mono tabular-nums text-[11px] text-neutral-500">
                    ({userLocation.lat.toFixed(2)}°, {userLocation.lng.toFixed(2)}°)
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setUserLocation(null);
                      setSortByDistance(false);
                    }}
                    className="text-neutral-400 hover:text-neutral-900 dark:hover:text-white cursor-pointer"
                    title="Clear reference location"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </>
              ) : (
                <span className="text-amber-600 dark:text-amber-400">
                  Click &ldquo;My Location&rdquo; or pick a city to measure and filter within {effectiveMaxDistanceKm} km.
                </span>
              )}
            </div>

            {effectiveMaxDistanceKm !== null && (
              <label className="inline-flex items-center gap-1.5 text-xs text-neutral-600 dark:text-neutral-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={includeOnlineInDistance}
                  onChange={(e) => setIncludeOnlineInDistance(e.target.checked)}
                  className="rounded border-neutral-300 dark:border-[#2B3140] accent-[var(--accent)]"
                />
                Include Online events
              </label>
            )}
          </div>
        )}
      </div>

      {viewMode === 'map' && (
        <HackathonMap
          pins={mapPins}
          userLocation={userLocation}
          canEdit={canEdit}
          actionLabel={(pin) =>
            tab === 'discover' ? (pin.tracked ? 'Tracked' : 'Track in Radar') : 'Open Details'
          }
          onSelectPinAction={(pinId) => {
            if (tab === 'discover') {
              const found = enrichedFilteredDiscover.find((e) => e.item.externalId === pinId);
              if (found) handleTrackDiscovered(found.item);
            } else {
              const found = opportunities.find((o) => o.id === pinId);
              if (found) setSelectedOpp(found);
            }
          }}
        />
      )}

      {tab === 'tracked' ? (
        enrichedFilteredTracked.length === 0 ? (
          <div className="py-16 text-center border border-dashed border-neutral-300 dark:border-[#262C3C] rounded-lg">
            <p className="text-sm font-medium text-neutral-900 dark:text-white">
              {opportunities.length === 0
                ? 'No saved opportunities in your Radar yet.'
                : 'No saved opportunities match your active filters.'}
            </p>
            <p className="mt-1 text-xs text-neutral-500">
              {opportunities.length === 0
                ? 'Track live worldwide hackathons from Verified Hackathons or add one manually.'
                : 'Try broadening your country, state, city, or km distance radius.'}
            </p>
            {activeFilterCount > 0 && (
              <button
                type="button"
                onClick={handleResetAllFilters}
                className="mt-3 px-3 py-1.5 text-xs font-medium rounded-md border border-neutral-300 dark:border-[#2B3140] hover:border-[var(--accent)] text-neutral-900 dark:text-white cursor-pointer"
              >
                Reset Filters
              </button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-neutral-200 dark:divide-[#1E222E] border border-neutral-200 dark:border-[#222633] rounded-lg bg-white dark:bg-[#12151C]">
            {enrichedFilteredTracked.map(({ opp, parsed, distanceKm }) => {
              const displayPlace = composeLocationDisplay(parsed.city, parsed.state, parsed.country, opp.location);
              return (
                <div
                  key={opp.id}
                  className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:bg-neutral-50 dark:hover:bg-[#171B26]"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                      <button
                        type="button"
                        onClick={() => setSelectedOpp(opp)}
                        className="text-left font-display text-base font-semibold text-neutral-900 dark:text-white hover:text-[var(--accent)] cursor-pointer"
                      >
                        {opp.name}
                      </button>
                      {distanceKm !== null && (
                        <span className="inline-flex items-center gap-1 font-mono tabular-nums text-xs text-emerald-600 dark:text-emerald-400">
                          <MapPin className="w-3 h-3" />
                          {formatDistanceKm(distanceKm)} away
                        </span>
                      )}
                    </div>
                    <div className="mt-1 text-xs text-neutral-500">
                      {opp.category} {opp.organizer ? `· ${opp.organizer}` : ''} · {opp.mode}
                      {displayPlace ? ` · ${displayPlace}` : ''}
                      {opp.prizeDetails ? ` · Prize: ${opp.prizeDetails}` : ''}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                    <span className="font-mono tabular-nums text-xs text-[#22D3EE]">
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
              );
            })}
          </div>
        )
      ) : (
        <div className="space-y-8">
          {/* Worldwide Verified Live Feed */}
          <section>
            <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
              <div>
                <h2 className="font-display text-lg font-semibold text-neutral-900 dark:text-white inline-flex items-center gap-2">
                  <Globe className="w-4 h-4 text-[#22D3EE]" />
                  Live Worldwide Verified Hackathons &amp; Competitions
                </h2>
                <p className="text-xs text-neutral-500 mt-0.5">
                  Pulled live from official worldwide platforms (MLH, Devfolio, Devpost, Codeforces) with real locations, dates, and links.
                  {discoverData?.sources && discoverData.sources.length > 0 && (
                    <span className="ml-1.5 font-mono tabular-nums text-neutral-400">
                      [{discoverData.sources.filter((s) => s.status === 'ok').map((s) => `${s.name.replace(' Official', '')}: ${s.count}`).join(' · ')}]
                    </span>
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => fetchDiscovery(true)}
                disabled={discoverLoading}
                className="inline-flex items-center gap-1.5 text-xs text-neutral-500 hover:text-[var(--accent)] cursor-pointer whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${discoverLoading ? 'animate-spin' : ''}`} /> Refresh Live Feed
              </button>
            </div>

            {discoverLoading && !discoverData ? (
              <div className="py-12 text-center border border-neutral-200 dark:border-[#222633] rounded-lg bg-white dark:bg-[#12151C]">
                <p className="text-xs text-neutral-500">Fetching live worldwide hackathons from MLH, Devfolio, Devpost, and Codeforces...</p>
              </div>
            ) : enrichedFilteredDiscover.length === 0 ? (
              <div className="py-12 text-center border border-dashed border-neutral-300 dark:border-[#262C3C] rounded-lg">
                <p className="text-sm font-medium text-neutral-900 dark:text-white">
                  {totalLiveCount === 0
                    ? 'Live worldwide feeds are temporarily unreachable.'
                    : 'No verified worldwide hackathons match your active location or distance filters.'}
                </p>
                <p className="mt-1 text-xs text-neutral-500">
                  {totalLiveCount === 0
                    ? 'Click Refresh Live Feed or explore the official directories below.'
                    : 'Try expanding your km radius, enabling "Include Online events", or switching country/state/city.'}
                </p>
                {activeFilterCount > 0 && (
                  <button
                    type="button"
                    onClick={handleResetAllFilters}
                    className="mt-3 px-3 py-1.5 text-xs font-medium rounded-md border border-neutral-300 dark:border-[#2B3140] hover:border-[var(--accent)] text-neutral-900 dark:text-white cursor-pointer"
                  >
                    Reset Filters
                  </button>
                )}
              </div>
            ) : (
              <div className="divide-y divide-neutral-200 dark:divide-[#1E222E] border border-neutral-200 dark:border-[#222633] rounded-lg bg-white dark:bg-[#12151C]">
                {enrichedFilteredDiscover.map(({ item, parsed, distanceKm }) => {
                  const tracked = isAlreadyTracked(item);
                  const displayPlace =
                    composeLocationDisplay(parsed.city, parsed.state, parsed.country, item.location) || item.mode;
                  const safeLink = sanitizeUrl(item.website);

                  return (
                    <div
                      key={item.externalId}
                      className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-neutral-50 dark:hover:bg-[#171B26]"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                          {safeLink ? (
                            <a
                              href={safeLink}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="font-display text-sm sm:text-base font-semibold text-neutral-900 dark:text-white hover:text-[var(--accent)] inline-flex items-center gap-1.5"
                            >
                              {item.name} <ExternalLink className="w-3.5 h-3.5 shrink-0 text-neutral-400" />
                            </a>
                          ) : (
                            <span className="font-display text-sm sm:text-base font-semibold text-neutral-900 dark:text-white">
                              {item.name}
                            </span>
                          )}
                          {distanceKm !== null && (
                            <span className="inline-flex items-center gap-1 font-mono tabular-nums text-xs text-emerald-600 dark:text-emerald-400">
                              <MapPin className="w-3 h-3" />
                              {formatDistanceKm(distanceKm)} away
                            </span>
                          )}
                        </div>

                        <div className="text-xs text-neutral-500 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="text-neutral-700 dark:text-neutral-300 font-medium">{item.mode}</span>
                          <span>·</span>
                          <span>{displayPlace}</span>
                          {item.eventDates && (
                            <>
                              <span>·</span>
                              <span className="font-mono tabular-nums text-[#22D3EE]">{item.eventDates}</span>
                            </>
                          )}
                          <span>·</span>
                          <span>{item.organizer}</span>
                          <span>·</span>
                          <span className="font-mono text-[11px] text-neutral-400">{item.source}</span>
                        </div>

                        {(item.description || item.prizeDetails) && (
                          <div className="text-xs text-neutral-500 line-clamp-2">
                            {item.prizeDetails ? (
                              <span className="text-amber-600 dark:text-amber-400 font-medium mr-2">
                                Prize: {item.prizeDetails}
                              </span>
                            ) : null}
                            {item.description}
                          </div>
                        )}
                      </div>

                      {canEdit && (
                        <button
                          type="button"
                          disabled={tracked}
                          onClick={() => handleTrackDiscovered(item)}
                          className={`px-3 py-1.5 text-xs font-medium rounded-md border shrink-0 whitespace-nowrap ${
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
              Verified Official Worldwide Event Directories
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {(discoverData?.verifiedPortals || []).map((portal) => (
                <a
                  key={portal.name}
                  href={sanitizeUrl(portal.url) || '#'}
                  target="_blank"
                  rel="noopener noreferrer"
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
              <div><dt className="text-neutral-500">Deadline</dt><dd className="mt-0.5 font-mono tabular-nums">{liveSelected.deadline || '—'}</dd></div>
              <div><dt className="text-neutral-500">Event Dates</dt><dd className="mt-0.5 font-mono tabular-nums">{liveSelected.eventDates || '—'}</dd></div>
              <div>
                <dt className="text-neutral-500">Location</dt>
                <dd className="mt-0.5">
                  {composeLocationDisplay(
                    liveSelected.city,
                    liveSelected.state,
                    liveSelected.country,
                    liveSelected.location || liveSelected.mode
                  ) || '—'}
                </dd>
              </div>
              {liveSelectedDistanceKm !== null && (
                <div>
                  <dt className="text-neutral-500">Distance From You</dt>
                  <dd className="mt-0.5 font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                    {formatDistanceKm(liveSelectedDistanceKm)} away
                  </dd>
                </div>
              )}
              <div><dt className="text-neutral-500">Team Size</dt><dd className="mt-0.5">{liveSelected.teamSize || '—'}</dd></div>
              <div><dt className="text-neutral-500">Eligibility</dt><dd className="mt-0.5">{liveSelected.eligibility || '—'}</dd></div>
              <div><dt className="text-neutral-500">Prizes</dt><dd className="mt-0.5">{liveSelected.prizeDetails || '—'}</dd></div>
            </dl>

            <div className="flex flex-wrap gap-3 text-xs">
              {sanitizeUrl(liveSelected.website) && (
                <a href={sanitizeUrl(liveSelected.website)} target="_blank" rel="noopener noreferrer" className="text-[var(--accent)] inline-flex items-center gap-1 hover:underline">
                  Official Website <ExternalLink className="w-3 h-3" />
                </a>
              )}
              {sanitizeUrl(liveSelected.registrationUrl) && (
                <a href={sanitizeUrl(liveSelected.registrationUrl)} target="_blank" rel="noopener noreferrer" className="text-[#22D3EE] inline-flex items-center gap-1 hover:underline">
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

      {/* Add / Edit Opportunity Modal */}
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
                  <select value={mode} onChange={(e) => setMode(e.target.value as 'Online' | 'Offline' | 'Hybrid')} className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C]">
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
                  <label className="block text-xs text-neutral-500 mb-1">Venue / Location Label</label>
                  <input type="text" value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Online or Campus / Venue" className="w-full px-3 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C]" />
                </div>

                {/* Structured Geographic Location Fields */}
                <div className="sm:col-span-2 pt-2 border-t border-neutral-200 dark:border-[#222633]">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                    <span className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
                      Geographic Location (for Country / State / City &amp; km filtering)
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={geocodingForm}
                        onClick={handleAutoFillFormCoordinates}
                        className="text-[11px] font-medium text-[var(--accent)] hover:underline cursor-pointer"
                      >
                        {geocodingForm ? 'Locating...' : 'Auto-fill Coords'}
                      </button>
                      <span className="text-neutral-400">·</span>
                      <button
                        type="button"
                        disabled={geocodingForm}
                        onClick={handleUseCurrentGpsForForm}
                        className="text-[11px] font-medium text-[#22D3EE] hover:underline cursor-pointer"
                      >
                        Use Current GPS
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div>
                      <label className="block text-[11px] text-neutral-500 mb-1">Country</label>
                      <input
                        type="text"
                        list="nexora-country-list"
                        value={country}
                        onChange={(e) => setCountry(e.target.value)}
                        placeholder="e.g. India"
                        className="w-full px-2.5 py-1.5 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C]"
                      />
                      <datalist id="nexora-country-list">
                        {formLocationSuggestions.countries.map((c) => <option key={c} value={c} />)}
                      </datalist>
                    </div>
                    <div>
                      <label className="block text-[11px] text-neutral-500 mb-1">State / Region</label>
                      <input
                        type="text"
                        list="nexora-state-list"
                        value={stateName}
                        onChange={(e) => setStateName(e.target.value)}
                        placeholder="e.g. Karnataka"
                        className="w-full px-2.5 py-1.5 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C]"
                      />
                      <datalist id="nexora-state-list">
                        {formLocationSuggestions.states.map((s) => <option key={s} value={s} />)}
                      </datalist>
                    </div>
                    <div>
                      <label className="block text-[11px] text-neutral-500 mb-1">City</label>
                      <input
                        type="text"
                        list="nexora-city-list"
                        value={city}
                        onChange={(e) => {
                          const nextCity = e.target.value;
                          setCity(nextCity);
                          const dirMatch = findDirectoryMatch({ city: nextCity, state: stateName, country });
                          if (dirMatch) {
                            if (!stateName.trim()) setStateName(dirMatch.state);
                            if (!country.trim()) setCountry(dirMatch.country);
                            if (!latitudeRaw.trim() && !longitudeRaw.trim()) {
                              setLatitudeRaw(String(dirMatch.lat));
                              setLongitudeRaw(String(dirMatch.lng));
                            }
                          }
                        }}
                        placeholder="e.g. Bengaluru"
                        className="w-full px-2.5 py-1.5 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C]"
                      />
                      <datalist id="nexora-city-list">
                        {formLocationSuggestions.cities.map((c) => <option key={c} value={c} />)}
                      </datalist>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5 mt-2">
                    <div>
                      <label className="block text-[11px] text-neutral-500 mb-1">Latitude (optional)</label>
                      <input
                        type="number"
                        step="any"
                        min={-90}
                        max={90}
                        value={latitudeRaw}
                        onChange={(e) => setLatitudeRaw(e.target.value)}
                        placeholder="e.g. 12.9716"
                        className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-neutral-500 mb-1">Longitude (optional)</label>
                      <input
                        type="number"
                        step="any"
                        min={-180}
                        max={180}
                        value={longitudeRaw}
                        onChange={(e) => setLongitudeRaw(e.target.value)}
                        placeholder="e.g. 77.5946"
                        className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C]"
                      />
                    </div>
                  </div>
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
