import React, { useEffect, useRef, useState } from 'react';
import {
  LayoutGrid,
  FolderKanban,
  HardDrive,
  Calendar,
  Radar,
  Lightbulb,
  CheckSquare,
  Users,
  FileText,
  Sparkles,
  Workflow,
  BarChart3,
  Plug,
  Settings,
  Search,
  Bell,
  ChevronLeft,
  ChevronRight,
  Plus,
  Check,
  Menu,
  X,
  Sun,
  Moon,
  LogOut,
  ChevronDown,
} from 'lucide-react';
import { doc, updateDoc, serverTimestamp } from 'firebase/firestore';
import { db, logoutUser } from '../lib/firebase';
import { createWorkspace, acceptWorkspaceInvitation, declineWorkspaceInvitation } from '../lib/workspaceService';
import { useNexora } from '../context/NexoraContext';
import { PWAInstallButton, OfflineIndicator } from './PWAControls';
import type { NavTab } from '../types/nexora';

interface NavGroup {
  label: string;
  items: Array<{ id: NavTab; label: string; icon: React.ComponentType<{ className?: string }> }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Headquarters',
    items: [
      { id: 'command', label: 'Command Center', icon: LayoutGrid },
      { id: 'projects', label: 'Project Vault', icon: FolderKanban },
      { id: 'files', label: 'File Vault', icon: HardDrive },
      { id: 'ideas', label: 'Idea Bank', icon: Lightbulb },
      { id: 'tasks', label: 'Tasks & Reminders', icon: CheckSquare },
    ],
  },
  {
    label: 'Schedule & Radar',
    items: [
      { id: 'calendar', label: 'Events & Calendar', icon: Calendar },
      { id: 'opportunities', label: 'Hackathon Radar', icon: Radar },
      { id: 'team', label: 'Team Hub', icon: Users },
      { id: 'meetings', label: 'AI Meeting Notes', icon: FileText },
    ],
  },
  {
    label: 'Intelligence',
    items: [
      { id: 'ai', label: 'NEXORA AI', icon: Sparkles },
      { id: 'automation', label: 'Automations', icon: Workflow },
      { id: 'analytics', label: 'Analytics & Awards', icon: BarChart3 },
      { id: 'integrations', label: 'Integrations', icon: Plug },
      { id: 'settings', label: 'Settings', icon: Settings },
    ],
  },
];

const TAB_TITLES: Record<NavTab, string> = {
  command: 'Command Center',
  projects: 'Project Vault',
  files: 'Cloud File Vault',
  calendar: 'Events & Calendar',
  opportunities: 'Hackathon Radar',
  ideas: 'Idea Bank',
  tasks: 'Tasks & Reminders',
  team: 'Team Collaboration',
  meetings: 'AI Meeting Notes',
  ai: 'NEXORA AI Intelligence',
  automation: 'Automation Center',
  analytics: 'Analytics & Achievements',
  integrations: 'Connected Integrations',
  settings: 'Workspace Settings',
};

export const WorkspaceShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    user,
    workspace,
    memberships,
    pendingInvitations,
    activeWorkspaceId,
    setActiveWorkspaceId,
    currentRole,
    activeTab,
    setActiveTab,
    setSelectedProjectId,
    theme,
    density,
    updatePreferences,
    setQuickCaptureOpen,
    setCommandPaletteOpen,
    notifications,
    toasts,
    pushToast,
  } = useNexora();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [wsMenuOpen, setWsMenuOpen] = useState(false);
  const [newWsModalOpen, setNewWsModalOpen] = useState(false);
  const [newWsName, setNewWsName] = useState('');
  const [newWsDesc, setNewWsDesc] = useState('');
  const [newWsType, setNewWsType] = useState<'team' | 'personal'>('team');
  const [creatingWs, setCreatingWs] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [processingInviteId, setProcessingInviteId] = useState<string | null>(null);
  const wsMenuRef = useRef<HTMLDivElement | null>(null);
  const mobileWsMenuRef = useRef<HTMLDivElement | null>(null);
  const notifMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      const insideDesktopWs = wsMenuRef.current?.contains(target) ?? false;
      const insideMobileWs = mobileWsMenuRef.current?.contains(target) ?? false;
      if (wsMenuOpen && !insideDesktopWs && !insideMobileWs) {
        setWsMenuOpen(false);
      }
      if (notifOpen && notifMenuRef.current && !notifMenuRef.current.contains(target)) {
        setNotifOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setWsMenuOpen(false);
        setNotifOpen(false);
        setMobileNavOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [wsMenuOpen, notifOpen]);

  const unreadCount = notifications.filter((n) => !n.read).length;

  const handleCreateWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !newWsName.trim()) return;
    setCreatingWs(true);
    try {
      const wsId = await createWorkspace(user, {
        name: newWsName,
        description: newWsDesc,
        type: newWsType,
      });
      setActiveWorkspaceId(wsId);
      setNewWsName('');
      setNewWsDesc('');
      setNewWsModalOpen(false);
      setWsMenuOpen(false);
      pushToast(`Workspace "${newWsName.trim()}" created.`, 'success');
    } catch {
      pushToast('Failed to create workspace.', 'error');
    } finally {
      setCreatingWs(false);
    }
  };

  const handleMarkNotifRead = async (notifId: string) => {
    if (!activeWorkspaceId) return;
    try {
      await updateDoc(doc(db, 'workspaces', activeWorkspaceId, 'notifications', notifId), {
        read: true,
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Ignore
    }
  };

  const handleMarkAllRead = async () => {
    if (!activeWorkspaceId) return;
    const unread = notifications.filter((n) => !n.read);
    await Promise.all(
      unread.map((n) =>
        updateDoc(doc(db, 'workspaces', activeWorkspaceId, 'notifications', n.id), {
          read: true,
          updatedAt: serverTimestamp(),
        }).catch(() => {})
      )
    );
  };

  const navigate = (tab: NavTab) => {
    setActiveTab(tab);
    if (tab !== 'projects') setSelectedProjectId(null);
    setMobileNavOpen(false);
  };

  const renderSidebarContent = (isMobile = false) => (
    <div className="flex flex-col h-full">
      {/* Brand & Workspace Switcher */}
      <div className="h-14 px-3.5 border-b border-neutral-200 dark:border-[#1E222E] flex items-center justify-between gap-2 shrink-0">
        <div className="relative flex-1 min-w-0" ref={isMobile ? mobileWsMenuRef : wsMenuRef}>
          <button
            type="button"
            onClick={() => setWsMenuOpen((o) => !o)}
            className="w-full flex items-center gap-2.5 px-2 py-1.5 rounded-md hover:bg-neutral-100 dark:hover:bg-[#171B25] transition-colors cursor-pointer text-left"
          >
            <img src="/icon.svg" alt="NEXORA" className="w-6 h-6 rounded shrink-0" />
            {(!collapsed || isMobile) && (
              <>
                <div className="min-w-0 flex-1">
                  <div className="font-display text-sm font-semibold text-neutral-900 dark:text-white truncate leading-tight">
                    {workspace?.name || 'NEXORA'}
                  </div>
                  <div className="text-[11px] text-neutral-500 capitalize truncate">
                    {workspace?.type || 'personal'} · {currentRole}
                  </div>
                </div>
                <ChevronDown className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
              </>
            )}
          </button>

          {wsMenuOpen && (
            <div className="absolute left-0 top-12 z-40 w-64 rounded-lg border border-neutral-200 dark:border-[#262C3C] bg-white dark:bg-[#12151C] shadow-xl py-1.5">
              <div className="px-3 py-1.5 text-[11px] font-medium text-neutral-500">Switch workspace</div>
              <div className="max-h-52 overflow-y-auto">
                {memberships.map((m) => (
                  <button
                    key={m.workspaceId}
                    type="button"
                    onClick={() => {
                      setActiveWorkspaceId(m.workspaceId);
                      setWsMenuOpen(false);
                    }}
                    className="w-full flex items-center justify-between px-3 py-2 text-left text-sm hover:bg-neutral-100 dark:hover:bg-[#1B202C] cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-neutral-900 dark:text-white truncate">
                        {m.workspaceId === activeWorkspaceId && workspace?.name ? workspace.name : m.workspaceName}
                      </div>
                      <div className="text-[11px] text-neutral-500 capitalize">
                        {m.workspaceType} · {m.workspaceId === activeWorkspaceId ? currentRole : m.role}
                      </div>
                    </div>
                    {m.workspaceId === activeWorkspaceId && (
                      <Check className="w-4 h-4 text-[var(--accent)] shrink-0" />
                    )}
                  </button>
                ))}
              </div>
              <div className="mt-1 pt-1 border-t border-neutral-200 dark:border-[#222633] px-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setWsMenuOpen(false);
                    setNewWsModalOpen(true);
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-2 text-xs font-medium text-[var(--accent)] hover:bg-neutral-100 dark:hover:bg-[#1B202C] rounded cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Create new workspace
                </button>
              </div>
            </div>
          )}
        </div>

        {!isMobile && (
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            className="p-1.5 rounded text-neutral-400 hover:text-neutral-900 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-[#1A1F2B] cursor-pointer shrink-0"
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-label="Toggle sidebar"
          >
            {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>
        )}
        {isMobile && (
          <button
            type="button"
            onClick={() => setMobileNavOpen(false)}
            className="p-1.5 rounded text-neutral-400 hover:text-neutral-900 dark:hover:text-white cursor-pointer"
            aria-label="Close navigation"
          >
            <X className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Navigation Links */}
      <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-5">
        {NAV_GROUPS.map((group) => (
          <div key={group.label}>
            {(!collapsed || isMobile) && (
              <div className="px-2.5 mb-1.5 text-[11px] font-medium text-neutral-500">
                {group.label}
              </div>
            )}
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigate(item.id)}
                    title={collapsed && !isMobile ? item.label : undefined}
                    className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-md text-sm transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-[var(--accent-muted)] text-neutral-950 dark:text-white font-medium'
                        : 'text-neutral-600 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-[#161A23] hover:text-neutral-900 dark:hover:text-neutral-100'
                    }`}
                  >
                    <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[var(--accent)]' : ''}`} />
                    {(!collapsed || isMobile) && <span className="truncate">{item.label}</span>}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Bottom User Strip */}
      <div className="p-3 border-t border-neutral-200 dark:border-[#1E222E] shrink-0">
        <div className={`flex ${collapsed && !isMobile ? 'flex-col items-center gap-2' : 'items-center justify-between gap-2'}`}>
          <button
            type="button"
            onClick={() => navigate('settings')}
            className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer"
            title="Account & Settings"
          >
            {user?.photoURL ? (
              <img
                src={user.photoURL}
                alt={user.displayName || 'User'}
                referrerPolicy="no-referrer"
                className="w-7 h-7 rounded-md object-cover shrink-0"
              />
            ) : (
              <div className="w-7 h-7 rounded-md bg-[var(--accent-muted)] text-[var(--accent)] flex items-center justify-center text-xs font-semibold shrink-0">
                {(user?.displayName || user?.email || 'U').slice(0, 1).toUpperCase()}
              </div>
            )}
            {(!collapsed || isMobile) && (
              <div className="min-w-0">
                <div className="text-xs font-medium text-neutral-900 dark:text-white truncate">
                  {user?.displayName || 'Builder'}
                </div>
                <div className="text-[11px] text-neutral-500 truncate">{user?.email}</div>
              </div>
            )}
          </button>

          <div className={`flex items-center gap-1 shrink-0 ${collapsed && !isMobile ? 'flex-col' : ''}`}>
            <button
              type="button"
              onClick={() => updatePreferences({ theme: theme === 'dark' ? 'light' : 'dark' })}
              className="p-1.5 rounded text-neutral-500 hover:text-neutral-900 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-[#1A1F2B] cursor-pointer"
              title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              aria-label="Toggle theme"
            >
              {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => logoutUser()}
              className="p-1.5 rounded text-neutral-500 hover:text-red-500 hover:bg-neutral-100 dark:hover:bg-[#1A1F2B] cursor-pointer"
              title="Sign out"
              aria-label="Sign out"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F6F7F9] dark:bg-[#0B0D11] text-neutral-900 dark:text-[#F2F4F8]">
      {/* Desktop Sidebar Rail */}
      <aside
        className={`hidden lg:flex flex-col shrink-0 border-r border-neutral-200 dark:border-[#1E222E] bg-white dark:bg-[#0E1117] transition-[width] duration-200 sticky top-0 h-screen ${
          collapsed ? 'w-[68px]' : 'w-[248px]'
        }`}
      >
        {renderSidebarContent(false)}
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-72 max-w-[85vw] bg-white dark:bg-[#0E1117] border-r border-neutral-200 dark:border-[#1E222E] h-full shadow-2xl">
            {renderSidebarContent(true)}
          </div>
          <div className="flex-1 bg-black/55" onClick={() => setMobileNavOpen(false)} />
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Clean Contextual Top Bar */}
        <header className="sticky top-0 z-30 h-14 px-4 sm:px-6 border-b border-neutral-200 dark:border-[#1E222E] bg-[#F6F7F9]/90 dark:bg-[#0B0D11]/90 backdrop-blur-md flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-1.5 rounded-md text-neutral-600 dark:text-neutral-300 hover:bg-neutral-200/70 dark:hover:bg-[#171B25] cursor-pointer"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="hidden sm:inline text-neutral-500 truncate max-w-[140px]">
                {workspace?.name || 'NEXORA'}
              </span>
              <span className="hidden sm:inline text-neutral-400" aria-hidden="true">/</span>
              <h1 className="font-display font-semibold text-neutral-900 dark:text-white truncate">
                {TAB_TITLES[activeTab]}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setCommandPaletteOpen(true)}
              className="hidden sm:inline-flex items-center gap-2.5 px-3 py-1.5 text-xs rounded-md border border-neutral-300 dark:border-[#242938] bg-white dark:bg-[#12151C] text-neutral-500 hover:text-neutral-900 dark:hover:text-white transition-colors cursor-pointer whitespace-nowrap"
            >
              <Search className="w-3.5 h-3.5" />
              <span>Search workspace...</span>
              <kbd className="font-mono text-[10px] text-neutral-400 ml-2">Ctrl K</kbd>
            </button>

            <button
              type="button"
              onClick={() => setCommandPaletteOpen(true)}
              className="sm:hidden p-2 rounded-md text-neutral-500 hover:text-neutral-900 dark:hover:text-white cursor-pointer"
              aria-label="Search workspace"
            >
              <Search className="w-4 h-4" />
            </button>

            <PWAInstallButton compact />

            {/* Notifications Popover */}
            <div className="relative" ref={notifMenuRef}>
              <button
                type="button"
                onClick={() => setNotifOpen((o) => !o)}
                className="relative p-2 rounded-md text-neutral-600 dark:text-neutral-300 hover:bg-neutral-200/70 dark:hover:bg-[#181C26] transition-colors cursor-pointer"
                aria-label="Notifications"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute top-1 right-1 min-w-[15px] h-[15px] px-1 rounded-full bg-[var(--accent)] text-[10px] font-mono text-white flex items-center justify-center">
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 top-11 z-40 w-80 sm:w-96 rounded-lg border border-neutral-200 dark:border-[#262C3C] bg-white dark:bg-[#12151C] shadow-2xl overflow-hidden">
                  <div className="px-4 py-3 border-b border-neutral-200 dark:border-[#222633] flex items-center justify-between">
                    <span className="text-xs font-semibold text-neutral-900 dark:text-white">
                      Notifications ({unreadCount} unread)
                    </span>
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        onClick={handleMarkAllRead}
                        className="text-xs text-[var(--accent)] hover:underline cursor-pointer"
                      >
                        Mark all read
                      </button>
                    )}
                  </div>
                  <div className="max-h-80 overflow-y-auto divide-y divide-neutral-100 dark:divide-[#1D212D]">
                    {notifications.length === 0 ? (
                      <div className="p-6 text-center text-xs text-neutral-500">
                        You&apos;re all caught up. Workspace alerts will appear here.
                      </div>
                    ) : (
                      notifications.map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => {
                            handleMarkNotifRead(n.id);
                            if (n.linkTab) navigate(n.linkTab as NavTab);
                            setNotifOpen(false);
                          }}
                          className={`w-full text-left px-4 py-3 hover:bg-neutral-50 dark:hover:bg-[#171B26] transition-colors cursor-pointer ${
                            !n.read ? 'bg-[var(--accent-muted)]/40' : ''
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-medium text-neutral-900 dark:text-white truncate">
                              {n.title}
                            </span>
                            <span className="text-[10px] font-mono text-neutral-500 shrink-0">{n.category}</span>
                          </div>
                          <p className="mt-1 text-xs text-neutral-600 dark:text-neutral-400 line-clamp-2">
                            {n.message}
                          </p>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setQuickCaptureOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Lightbulb className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Quick Idea</span>
            </button>
          </div>
        </header>

        {/* Pending Workspace Invitations Banner */}
        {pendingInvitations.length > 0 && user && (
          <div className="px-4 sm:px-6 py-2.5 border-b border-neutral-200 dark:border-[#242938] bg-white dark:bg-[#121620]">
            {pendingInvitations.map((inv) => (
              <div key={inv.id} className="flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="text-neutral-700 dark:text-neutral-300">
                  <strong>{inv.invitedByName}</strong> invited you to join{' '}
                  <strong>{inv.workspaceName}</strong> as <span className="capitalize">{inv.role}</span>.
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={processingInviteId === inv.id}
                    onClick={async () => {
                      setProcessingInviteId(inv.id);
                      try {
                        await acceptWorkspaceInvitation(user, inv);
                        setActiveWorkspaceId(inv.workspaceId);
                        pushToast(`Joined ${inv.workspaceName}.`, 'success');
                      } catch {
                        pushToast('Unable to accept invitation. Please retry.', 'error');
                      } finally {
                        setProcessingInviteId(null);
                      }
                    }}
                    className="px-3 py-1 rounded bg-[var(--accent)] text-white font-medium hover:bg-[var(--accent-hover)] cursor-pointer disabled:opacity-60"
                  >
                    {processingInviteId === inv.id ? 'Joining...' : 'Accept Invite'}
                  </button>
                  <button
                    type="button"
                    disabled={processingInviteId === inv.id}
                    onClick={async () => {
                      setProcessingInviteId(inv.id);
                      try {
                        await declineWorkspaceInvitation(inv.id);
                        pushToast('Invitation declined.', 'info');
                      } catch {
                        pushToast('Unable to decline invitation.', 'error');
                      } finally {
                        setProcessingInviteId(null);
                      }
                    }}
                    className="px-3 py-1 rounded border border-neutral-300 dark:border-[#2B3140] text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-[#1B202C] cursor-pointer disabled:opacity-60"
                  >
                    Decline
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Active Module Viewport */}
        <main
          className={`flex-1 w-full max-w-[1440px] mx-auto ${
            density === 'compact' ? 'p-4 sm:p-5' : 'p-5 sm:p-8'
          }`}
        >
          {children}
        </main>
      </div>

      {/* Create Workspace Modal */}
      {newWsModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-xs p-4">
          <div className="w-full max-w-md rounded-lg border border-neutral-200 dark:border-[#262C3C] bg-white dark:bg-[#12151C] p-6 shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-neutral-200 dark:border-[#222633]">
              <h3 className="font-display text-base font-semibold text-neutral-900 dark:text-white">
                Create Workspace
              </h3>
              <button
                type="button"
                onClick={() => setNewWsModalOpen(false)}
                className="p-1 text-neutral-400 hover:text-neutral-900 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateWorkspace} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1">
                  Workspace name
                </label>
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={newWsName}
                  onChange={(e) => setNewWsName(e.target.value)}
                  placeholder="e.g. Launchpad Builders"
                  className="w-full px-3.5 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C] text-neutral-900 dark:text-white focus:outline-none focus:border-[var(--accent)]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1">
                  Description
                </label>
                <textarea
                  rows={2}
                  maxLength={500}
                  value={newWsDesc}
                  onChange={(e) => setNewWsDesc(e.target.value)}
                  placeholder="Shared team headquarters for builds, hackathons, and startup ideas."
                  className="w-full px-3.5 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C] text-neutral-900 dark:text-white focus:outline-none focus:border-[var(--accent)]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1">
                  Type
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {(['team', 'personal'] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setNewWsType(t)}
                      className={`py-2 text-xs font-medium rounded-md border capitalize cursor-pointer ${
                        newWsType === t
                          ? 'border-[var(--accent)] bg-[var(--accent-muted)] text-neutral-900 dark:text-white'
                          : 'border-neutral-300 dark:border-[#262C3C] text-neutral-500'
                      }`}
                    >
                      {t} workspace
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setNewWsModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium rounded-md border border-neutral-300 dark:border-[#2B3140] text-neutral-600 dark:text-neutral-300 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creatingWs || !newWsName.trim()}
                  className="px-4 py-2 text-xs font-medium rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white cursor-pointer disabled:opacity-60"
                >
                  {creatingWs ? 'Creating...' : 'Create'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Toast Stack */}
      <div className="fixed bottom-4 left-4 z-50 space-y-2 pointer-events-none">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto px-4 py-2.5 rounded-md border text-xs font-medium shadow-lg backdrop-blur-md ${
              t.tone === 'error'
                ? 'border-red-500/40 bg-red-950/90 text-red-100'
                : t.tone === 'success'
                ? 'border-emerald-500/40 bg-emerald-950/90 text-emerald-100'
                : 'border-neutral-700 bg-[#151923]/95 text-neutral-100'
            }`}
          >
            {t.text}
          </div>
        ))}
      </div>

      <OfflineIndicator />
    </div>
  );
};
