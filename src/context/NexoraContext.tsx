import React, { createContext, useContext, useEffect, useRef, useState, useCallback, useMemo } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  collection,
  doc,
  onSnapshot,
  query,
  where,
  limit,
  updateDoc,
  serverTimestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  auth,
  db,
  getGoogleAccessToken,
  subscribeGoogleAccessToken,
  testFirestoreConnection,
} from '../lib/firebase';
import { ensureUserProfileAndPersonalWorkspace } from '../lib/workspaceService';
import type {
  AccentColor,
  AchievementItem,
  ActivityLogItem,
  AnnouncementItem,
  AutomationRule,
  DensityMode,
  FolderItem,
  Idea,
  Invitation,
  MeetingNoteItem,
  NavTab,
  NotificationItem,
  Opportunity,
  Project,
  ProjectFile,
  ReminderItem,
  TaskItem,
  ThemeMode,
  UserMembership,
  UserProfile,
  Workspace,
  WorkspaceEvent,
  WorkspaceMember,
  WorkspaceRole,
} from '../types/nexora';

export interface ToastMessage {
  id: string;
  text: string;
  tone?: 'info' | 'success' | 'error';
}

export interface ConfirmRequest {
  title: string;
  description: string;
  confirmLabel?: string;
  destructive?: boolean;
  onConfirm: () => Promise<void> | void;
}

interface NexoraContextValue {
  user: User | null;
  isEmailVerified: boolean;
  authReady: boolean;
  refreshAuthUser: () => Promise<boolean>;
  profile: UserProfile | null;
  memberships: UserMembership[];
  pendingInvitations: Invitation[];
  activeWorkspaceId: string | null;
  setActiveWorkspaceId: (id: string) => void;
  workspace: Workspace | null;
  members: WorkspaceMember[];
  currentRole: WorkspaceRole;
  canEdit: boolean;
  canManage: boolean;

  // Workspace Data
  projects: Project[];
  tasks: TaskItem[];
  ideas: Idea[];
  events: WorkspaceEvent[];
  opportunities: Opportunity[];
  reminders: ReminderItem[];
  files: ProjectFile[];
  folders: FolderItem[];
  announcements: AnnouncementItem[];
  meetingNotes: MeetingNoteItem[];
  notifications: NotificationItem[];
  activityLogs: ActivityLogItem[];
  automationRules: AutomationRule[];
  achievements: AchievementItem[];
  dataLoading: boolean;

  // UI & Navigation
  activeTab: NavTab;
  setActiveTab: (tab: NavTab) => void;
  selectedProjectId: string | null;
  setSelectedProjectId: (id: string | null) => void;
  theme: ThemeMode;
  accentColor: AccentColor;
  density: DensityMode;
  updatePreferences: (prefs: Partial<{ theme: ThemeMode; accentColor: AccentColor; density: DensityMode }>) => Promise<void>;

  // Modals & Alerts
  quickCaptureOpen: boolean;
  setQuickCaptureOpen: (open: boolean) => void;
  commandPaletteOpen: boolean;
  setCommandPaletteOpen: (open: boolean) => void;
  toasts: ToastMessage[];
  pushToast: (text: string, tone?: 'info' | 'success' | 'error') => void;
  confirmRequest: ConfirmRequest | null;
  requestConfirm: (req: ConfirmRequest) => void;
  closeConfirm: () => void;

  // Google Workspace Token
  googleAccessToken: string | null;
}

const NexoraContext = createContext<NexoraContextValue | null>(null);

export const NexoraProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [isEmailVerified, setIsEmailVerified] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [memberships, setMemberships] = useState<UserMembership[]>([]);
  const [pendingInvitations, setPendingInvitations] = useState<Invitation[]>([]);
  const [activeWorkspaceId, setActiveWorkspaceIdState] = useState<string | null>(null);
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [dataLoading, setDataLoading] = useState(false);

  const [projects, setProjects] = useState<Project[]>([]);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [ideas, setIdeas] = useState<Idea[]>([]);
  const [events, setEvents] = useState<WorkspaceEvent[]>([]);
  const [opportunities, setOpportunities] = useState<Opportunity[]>([]);
  const [reminders, setReminders] = useState<ReminderItem[]>([]);
  const [files, setFiles] = useState<ProjectFile[]>([]);
  const [folders, setFolders] = useState<FolderItem[]>([]);
  const [announcements, setAnnouncements] = useState<AnnouncementItem[]>([]);
  const [meetingNotes, setMeetingNotes] = useState<MeetingNoteItem[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [activityLogs, setActivityLogs] = useState<ActivityLogItem[]>([]);
  const [automationRules, setAutomationRules] = useState<AutomationRule[]>([]);
  const [achievements, setAchievements] = useState<AchievementItem[]>([]);

  const [activeTab, setActiveTab] = useState<NavTab>('command');
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [theme, setTheme] = useState<ThemeMode>('dark');
  const [accentColor, setAccentColor] = useState<AccentColor>('violet');
  const [density, setDensity] = useState<DensityMode>('comfortable');

  const [quickCaptureOpen, setQuickCaptureOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [confirmRequest, setConfirmRequest] = useState<ConfirmRequest | null>(null);
  const [googleAccessToken, setGoogleAccessTokenState] = useState<string | null>(getGoogleAccessToken());
  const firedRemindersRef = useRef<Set<string>>(new Set());

  const pushToast = useCallback((text: string, tone: 'info' | 'success' | 'error' = 'info') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, text, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

  const requestConfirm = useCallback((req: ConfirmRequest) => {
    setConfirmRequest(req);
  }, []);

  const closeConfirm = useCallback(() => {
    setConfirmRequest(null);
  }, []);

  const resetWorkspaceData = useCallback(() => {
    setWorkspace(null);
    setMembers([]);
    setProjects([]);
    setTasks([]);
    setIdeas([]);
    setEvents([]);
    setOpportunities([]);
    setReminders([]);
    setFiles([]);
    setFolders([]);
    setAnnouncements([]);
    setMeetingNotes([]);
    setNotifications([]);
    setActivityLogs([]);
    setAutomationRules([]);
    setAchievements([]);
    firedRemindersRef.current.clear();
  }, []);

  // Sync theme & accent attributes to <html>
  useEffect(() => {
    const html = document.documentElement;
    if (theme === 'dark') {
      html.classList.add('dark');
    } else {
      html.classList.remove('dark');
    }
    html.setAttribute('data-accent', accentColor);
  }, [theme, accentColor]);

  // Global keyboard shortcuts (Ctrl+K / Cmd+K for Command Palette, Alt+I for Quick Capture)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen((prev) => !prev);
      }
      if (e.altKey && e.key.toLowerCase() === 'i') {
        e.preventDefault();
        setQuickCaptureOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Subscribe to Google Workspace access token in memory
  useEffect(() => {
    return subscribeGoogleAccessToken(setGoogleAccessTokenState);
  }, []);

  // Startup connection test & Auth listener
  useEffect(() => {
    testFirestoreConnection();
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      setUser(fbUser);
      setIsEmailVerified(Boolean(fbUser?.emailVerified));
      if (!fbUser) {
        setProfile(null);
        setMemberships([]);
        setPendingInvitations([]);
        setActiveWorkspaceIdState(null);
        setSelectedProjectId(null);
        resetWorkspaceData();
        setAuthReady(true);
        return;
      }

      if (!fbUser.emailVerified) {
        resetWorkspaceData();
        setAuthReady(true);
        return;
      }

      try {
        const { defaultWorkspaceId } = await ensureUserProfileAndPersonalWorkspace(fbUser);
        setActiveWorkspaceIdState((prev) => prev || defaultWorkspaceId);
      } catch (err) {
        console.error('Failed to bootstrap user profile/workspace:', err);
        pushToast('Unable to initialize workspace profile. Check permissions.', 'error');
      } finally {
        setAuthReady(true);
      }
    });
    return unsub;
  }, [pushToast, resetWorkspaceData]);

  const refreshAuthUser = useCallback(async (): Promise<boolean> => {
    const current = auth.currentUser;
    if (!current) return false;
    await current.reload();
    await current.getIdToken(true);
    const refreshed = auth.currentUser;
    setUser(refreshed);
    const verified = Boolean(refreshed?.emailVerified);
    setIsEmailVerified(verified);
    if (refreshed && verified) {
      try {
        const { defaultWorkspaceId } = await ensureUserProfileAndPersonalWorkspace(refreshed);
        setActiveWorkspaceIdState((prev) => prev || defaultWorkspaceId);
      } catch (err) {
        console.error('Failed to bootstrap verified user:', err);
      }
      return true;
    }
    return false;
  }, []);

  // Subscribe to User Profile, Memberships, and Pending Invitations
  const uid = user?.uid ?? null;
  const userEmail = user?.email?.toLowerCase() ?? null;

  useEffect(() => {
    if (!authReady || !uid || !isEmailVerified) return;
    const unsubs: Unsubscribe[] = [];

    unsubs.push(
      onSnapshot(
        doc(db, 'users', uid),
        (snap) => {
          if (snap.exists()) {
            const data = snap.data() as UserProfile;
            setProfile(data);
            if (data.theme) setTheme(data.theme);
            if (data.accentColor) setAccentColor(data.accentColor);
            if (data.density) setDensity(data.density);
          }
        },
        (err) => {
          console.error(`Firestore listener error on users/${uid}:`, err);
          pushToast('Could not sync user profile.', 'error');
        }
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'users', uid, 'memberships'), limit(30)),
        (snap) => {
          const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<UserMembership, 'id'>) }));
          setMemberships(list);
          if (list.length > 0) {
            setActiveWorkspaceIdState((prev) => (prev && list.some((m) => m.workspaceId === prev) ? prev : list[0].workspaceId));
          }
        },
        (err) => {
          console.error(`Firestore listener error on users/${uid}/memberships:`, err);
          pushToast('Could not load workspace memberships.', 'error');
        }
      )
    );

    if (userEmail) {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'invitations'), where('inviteeEmail', '==', userEmail), limit(20)),
          (snap) => {
            const invs = snap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<Invitation, 'id'>) }))
              .filter((i) => i.status === 'pending');
            setPendingInvitations(invs);
          },
          () => {
            // Silently ignore if email unverified
          }
        )
      );
    }

    return () => unsubs.forEach((u) => u());
  }, [authReady, uid, isEmailVerified, userEmail, pushToast]);

  // Subscribe to Active Workspace & Subcollections
  useEffect(() => {
    resetWorkspaceData();
    if (!authReady || !uid || !isEmailVerified || !activeWorkspaceId) return;
    setDataLoading(true);
    const wsId = activeWorkspaceId;
    const unsubs: Unsubscribe[] = [];

    const sortByUpdatedDesc = <T extends { updatedAt?: { seconds: number }; createdAt?: { seconds: number } }>(items: T[]) =>
      [...items].sort((a, b) => {
        const tA = a.updatedAt?.seconds ?? a.createdAt?.seconds ?? 0;
        const tB = b.updatedAt?.seconds ?? b.createdAt?.seconds ?? 0;
        return tB - tA;
      });

    unsubs.push(
      onSnapshot(
        doc(db, 'workspaces', wsId),
        (snap) => {
          setWorkspace(snap.exists() ? { id: snap.id, ...(snap.data() as Omit<Workspace, 'id'>) } : null);
          setDataLoading(false);
        },
        (err) => {
          setDataLoading(false);
          console.error(`Firestore listener error on workspaces/${wsId}:`, err);
          pushToast('Could not load workspace data. Check access permissions.', 'error');
        }
      )
    );

    const bindSub = <T,>(
      subName: string,
      setter: React.Dispatch<React.SetStateAction<T[]>>,
      maxRows = 60,
      extraWhere?: ReturnType<typeof where>
    ) => {
      const path = `workspaces/${wsId}/${subName}`;
      const constraints = [where('workspaceId', '==', wsId), ...(extraWhere ? [extraWhere] : []), limit(maxRows)];
      const q = query(collection(db, 'workspaces', wsId, subName), ...constraints);
      unsubs.push(
        onSnapshot(
          q,
          (snap) => {
            const list = snap.docs.map((d) => ({ id: d.id, ...d.data() })) as T[];
            setter(sortByUpdatedDesc(list as any) as T[]);
          },
          (err) => {
            console.warn(`Listener error on ${path}:`, err.message);
          }
        )
      );
    };

    bindSub<WorkspaceMember>('members', setMembers, 50);
    bindSub<Project>('projects', setProjects, 60);
    bindSub<TaskItem>('tasks', setTasks, 80);
    bindSub<Idea>('ideas', setIdeas, 60);
    bindSub<WorkspaceEvent>('events', setEvents, 60);
    bindSub<Opportunity>('opportunities', setOpportunities, 60);
    bindSub<ReminderItem>('reminders', setReminders, 50);
    bindSub<ProjectFile>('projectFiles', setFiles, 80);
    bindSub<FolderItem>('folders', setFolders, 40);
    bindSub<AnnouncementItem>('announcements', setAnnouncements, 30);
    bindSub<MeetingNoteItem>('meetingNotes', setMeetingNotes, 40);
    bindSub<NotificationItem>('notifications', setNotifications, 40, where('targetUid', '==', uid));
    bindSub<ActivityLogItem>('activityLogs', setActivityLogs, 40);
    bindSub<AutomationRule>('automationRules', setAutomationRules, 30);
    bindSub<AchievementItem>('achievements', setAchievements, 40);

    return () => unsubs.forEach((u) => u());
  }, [authReady, uid, isEmailVerified, activeWorkspaceId, resetWorkspaceData, pushToast]);

  // Live Reminder Engine: polls active/snoozed reminders every 30s and fires in-app + browser alerts
  useEffect(() => {
    if (!authReady || !uid || !isEmailVerified) return;

    const checkDueReminders = () => {
      const now = Date.now();
      reminders.forEach((r) => {
        if (r.status === 'Completed' || !r.remindAt) return;
        const dueMs = new Date(r.remindAt).getTime();
        if (Number.isNaN(dueMs)) return;
        const alertKey = `${r.id}:${r.remindAt}`;
        if (dueMs <= now && !firedRemindersRef.current.has(alertKey)) {
          firedRemindersRef.current.add(alertKey);
          pushToast(`Reminder due: ${r.title}`, 'info');
          if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
            try {
              new Notification(`NEXORA Reminder: ${r.title}`, {
                body: r.notes || `Scheduled for ${new Date(dueMs).toLocaleString()}`,
                icon: '/icon.svg',
                tag: alertKey,
              });
            } catch {
              // Browser notification blocked in sandboxed iframe
            }
          }
        }
      });
    };

    checkDueReminders();
    const timer = window.setInterval(checkDueReminders, 30_000);
    return () => window.clearInterval(timer);
  }, [authReady, uid, isEmailVerified, reminders, pushToast]);

  const setActiveWorkspaceId = useCallback((id: string) => {
    setActiveWorkspaceIdState(id);
    setSelectedProjectId(null);
  }, []);

  const currentRole: WorkspaceRole = useMemo(() => {
    if (!uid) return 'viewer';
    const me = members.find((m) => m.uid === uid);
    if (me) return me.role;
    const mem = memberships.find((m) => m.workspaceId === activeWorkspaceId);
    return mem?.role ?? 'viewer';
  }, [uid, members, memberships, activeWorkspaceId]);

  const canEdit = currentRole === 'owner' || currentRole === 'admin' || currentRole === 'editor';
  const canManage = currentRole === 'owner' || currentRole === 'admin';

  const updatePreferences = useCallback(
    async (prefs: Partial<{ theme: ThemeMode; accentColor: AccentColor; density: DensityMode }>) => {
      if (prefs.theme) setTheme(prefs.theme);
      if (prefs.accentColor) setAccentColor(prefs.accentColor);
      if (prefs.density) setDensity(prefs.density);
      if (!uid) return;
      try {
        await updateDoc(doc(db, 'users', uid), {
          ...prefs,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        console.error('Preference save error:', err);
      }
    },
    [uid]
  );

  const value: NexoraContextValue = {
    user,
    isEmailVerified,
    authReady,
    refreshAuthUser,
    profile,
    memberships,
    pendingInvitations,
    activeWorkspaceId,
    setActiveWorkspaceId,
    workspace,
    members,
    currentRole,
    canEdit,
    canManage,
    projects,
    tasks,
    ideas,
    events,
    opportunities,
    reminders,
    files,
    folders,
    announcements,
    meetingNotes,
    notifications,
    activityLogs,
    automationRules,
    achievements,
    dataLoading,
    activeTab,
    setActiveTab,
    selectedProjectId,
    setSelectedProjectId,
    theme,
    accentColor,
    density,
    updatePreferences,
    quickCaptureOpen,
    setQuickCaptureOpen,
    commandPaletteOpen,
    setCommandPaletteOpen,
    toasts,
    pushToast,
    confirmRequest,
    requestConfirm,
    closeConfirm,
    googleAccessToken,
  };

  return <NexoraContext.Provider value={value}>{children}</NexoraContext.Provider>;
};

export function useNexora(): NexoraContextValue {
  const ctx = useContext(NexoraContext);
  if (!ctx) throw new Error('useNexora must be used inside NexoraProvider');
  return ctx;
}
