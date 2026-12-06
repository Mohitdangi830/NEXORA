import React, { useState } from 'react';
import { sendEmailVerification } from 'firebase/auth';
import { Mail, RefreshCw, LogOut } from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { NexoraProvider, useNexora } from './context/NexoraContext';
import { auth, logoutUser } from './lib/firebase';
import { AuthScreen } from './components/AuthScreen';
import { WorkspaceShell } from './components/WorkspaceShell';
import { ConfirmDialog } from './components/ConfirmDialog';
import { QuickCaptureModal } from './components/QuickCaptureModal';
import { CommandPalette } from './components/CommandPalette';

import { CommandCenter } from './modules/CommandCenter';
import { ProjectVault } from './modules/ProjectVault';
import { FileVault } from './modules/FileVault';
import { EventsCalendar } from './modules/EventsCalendar';
import { HackathonRadar } from './modules/HackathonRadar';
import { IdeaBank } from './modules/IdeaBank';
import { TasksAndReminders } from './modules/TasksAndReminders';
import { TeamHub } from './modules/TeamHub';
import { MeetingNotesAI } from './modules/MeetingNotesAI';
import { NexoraAI } from './modules/NexoraAI';
import { AutomationCenter } from './modules/AutomationCenter';
import { AnalyticsAchievements } from './modules/AnalyticsAchievements';
import { IntegrationsHub } from './modules/IntegrationsHub';
import { WorkspaceSettings } from './modules/WorkspaceSettings';

const AppContent: React.FC = () => {
  const { user, authReady, activeTab, refreshAuthUser } = useNexora();
  const [verifying, setVerifying] = useState(false);
  const [resending, setResending] = useState(false);
  const [verifyMsg, setVerifyMsg] = useState<string | null>(null);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#0B0D11] text-white flex flex-col items-center justify-center gap-4 px-6">
        <div
          className="w-10 h-10 rounded-md flex items-center justify-center font-display font-bold text-lg text-white"
          style={{ backgroundColor: 'var(--accent)' }}
        >
          N
        </div>
        <div className="text-center space-y-1">
          <div className="font-display text-lg font-semibold tracking-tight">NEXORA</div>
          <div className="text-xs font-mono text-neutral-400">Initializing workspace headquarters...</div>
        </div>
      </div>
    );
  }

  if (!user) {
    return <AuthScreen />;
  }

  if (!user.emailVerified) {
    return (
      <div className="min-h-screen bg-[#0B0D11] text-[#F2F4F8] flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-lg border border-[#222633] bg-[#12151C] p-7 space-y-5">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-md bg-[var(--accent-muted)] text-[var(--accent)] flex items-center justify-center">
              <Mail className="w-4 h-4" />
            </div>
            <div>
              <h1 className="font-display text-lg font-semibold text-white">Verify Your Email</h1>
              <p className="text-xs text-neutral-400">Required for workspace security</p>
            </div>
          </div>

          <p className="text-sm text-neutral-300 leading-relaxed">
            NEXORA requires a verified email address before creating or joining shared workspaces. Check your inbox at{' '}
            <strong className="text-white">{user.email}</strong> and click the verification link.
          </p>

          {verifyMsg && (
            <div className="p-3 rounded-md bg-[#181C26] border border-[#2A3042] text-xs text-neutral-200">
              {verifyMsg}
            </div>
          )}

          <div className="flex flex-col gap-2.5">
            <button
              type="button"
              disabled={verifying}
              onClick={async () => {
                setVerifying(true);
                setVerifyMsg(null);
                try {
                  const ok = await refreshAuthUser();
                  if (!ok) {
                    setVerifyMsg('Email is still not verified yet. Open the link from your inbox and try again.');
                  }
                } catch {
                  setVerifyMsg('Could not refresh account status. Please retry.');
                } finally {
                  setVerifying(false);
                }
              }}
              className="w-full inline-flex items-center justify-center gap-2 py-2.5 text-sm font-medium rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-4 h-4 ${verifying ? 'animate-spin' : ''}`} />
              {verifying ? 'Checking...' : "I've Verified My Email"}
            </button>

            <button
              type="button"
              disabled={resending}
              onClick={async () => {
                if (!auth.currentUser) return;
                setResending(true);
                try {
                  await sendEmailVerification(auth.currentUser);
                  setVerifyMsg('Verification email resent. Check your inbox and spam folder.');
                } catch (err: any) {
                  setVerifyMsg(err?.message || 'Unable to resend verification email right now.');
                } finally {
                  setResending(false);
                }
              }}
              className="w-full py-2 text-xs font-medium rounded-md border border-[#2B3140] text-neutral-300 hover:bg-[#1A1F2B] cursor-pointer disabled:opacity-60"
            >
              {resending ? 'Sending...' : 'Resend Verification Email'}
            </button>

            <button
              type="button"
              onClick={() => logoutUser()}
              className="w-full inline-flex items-center justify-center gap-1.5 py-2 text-xs text-neutral-400 hover:text-white cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" /> Sign Out &amp; Use Another Account
            </button>
          </div>
        </div>
      </div>
    );
  }

  const renderModule = () => {
    switch (activeTab) {
      case 'command':
        return <CommandCenter />;
      case 'projects':
        return <ProjectVault />;
      case 'files':
        return <FileVault />;
      case 'calendar':
        return <EventsCalendar />;
      case 'opportunities':
        return <HackathonRadar />;
      case 'ideas':
        return <IdeaBank />;
      case 'tasks':
        return <TasksAndReminders />;
      case 'team':
        return <TeamHub />;
      case 'meetings':
        return <MeetingNotesAI />;
      case 'ai':
        return <NexoraAI />;
      case 'automation':
        return <AutomationCenter />;
      case 'analytics':
        return <AnalyticsAchievements />;
      case 'integrations':
        return <IntegrationsHub />;
      case 'settings':
        return <WorkspaceSettings />;
      default:
        return <CommandCenter />;
    }
  };

  return (
    <>
      <WorkspaceShell>{renderModule()}</WorkspaceShell>
      <ConfirmDialog />
      <QuickCaptureModal />
      <CommandPalette />
    </>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <NexoraProvider>
        <AppContent />
      </NexoraProvider>
    </ErrorBoundary>
  );
}
