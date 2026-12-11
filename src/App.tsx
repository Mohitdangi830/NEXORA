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
  const { user, isEmailVerified, authReady, activeTab, refreshAuthUser } = useNexora();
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

  if (!isEmailVerified) {
    return (
      <div className="min-h-screen bg-[#0B0D11] text-[#F2F4F8] flex flex-col">
        <header className="w-full border-b border-[#1E222E] px-6 lg:px-10 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
            <img src="/icon.svg" alt="NEXORA" className="w-7 h-7 rounded-md" />
            <span className="font-display text-lg font-semibold tracking-tight text-white">NEXORA</span>
          </div>
          <button
            type="button"
            onClick={() => logoutUser()}
            className="inline-flex items-center gap-1.5 text-xs text-neutral-400 hover:text-white transition-colors cursor-pointer whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </header>

        <main className="flex-1 flex items-center justify-center p-6">
          <div className="w-full max-w-md rounded-xl border border-[#222736] bg-[#11141C] p-8 space-y-6">
            <div className="flex items-center gap-3.5">
              <div className="w-10 h-10 rounded-lg bg-[var(--accent-muted)] text-[var(--accent)] flex items-center justify-center shrink-0">
                <Mail className="w-5 h-5" />
              </div>
              <div>
                <h1 className="font-display text-xl font-semibold text-white">Verify your email</h1>
                <p className="text-xs text-neutral-400 mt-0.5">One quick step before entering your workspace</p>
              </div>
            </div>

            <p className="text-sm text-neutral-300 leading-relaxed">
              We sent a verification link to <strong className="text-white">{user.email}</strong>. Open that link to confirm your account, then continue below.
            </p>

            {verifyMsg && (
              <div className="p-3.5 rounded-lg bg-[#171B26] border border-[#2A3042] text-xs text-neutral-200 leading-relaxed">
                {verifyMsg}
              </div>
            )}

            <div className="flex flex-col gap-3">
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
                className="w-full h-11 inline-flex items-center justify-center gap-2 text-sm font-medium rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white transition-colors cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className={`w-4 h-4 ${verifying ? 'animate-spin' : ''}`} />
                {verifying ? 'Checking status...' : "I've Verified My Email"}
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
                className="w-full h-10 text-xs font-medium rounded-lg border border-[#2A3042] text-neutral-300 hover:bg-[#191E2A] hover:text-white transition-colors cursor-pointer disabled:opacity-60"
              >
                {resending ? 'Sending...' : 'Resend Verification Email'}
              </button>
            </div>
          </div>
        </main>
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
  const [gmpQuotaExceeded, setGmpQuotaExceeded] = useState(false);

  React.useEffect(() => {
    const handleQuotaExceeded = () => setGmpQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handleQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', handleQuotaExceeded);
  }, []);

  return (
    <ErrorBoundary>
      {gmpQuotaExceeded && (
        <div
          role="alert"
          className="sticky top-0 z-50 w-full bg-amber-500 text-neutral-950 px-4 py-2 text-xs font-medium flex flex-wrap items-center justify-between gap-2 shadow-md"
        >
          <span>
            Google Maps demo key quota or authorization limit reached. Connect your own Google Cloud Maps API key to continue uninterrupted map rendering.{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold hover:text-neutral-800"
            >
              Learn how to fix quota errors
            </a>
          </span>
          <button
            type="button"
            onClick={() => setGmpQuotaExceeded(false)}
            className="px-2 py-0.5 rounded bg-neutral-950/15 hover:bg-neutral-950/25 text-neutral-950 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}
      <NexoraProvider>
        <AppContent />
      </NexoraProvider>
    </ErrorBoundary>
  );
}
