import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  ShieldCheck,
  AlertCircle,
  CheckCircle2,
} from 'lucide-react';
import {
  signInWithGoogle,
  signInWithEmail,
  signUpWithEmail,
  resetPasswordWithEmail,
} from '../lib/firebase';
import { ONBOARDING_HERO_IMG } from '../lib/assets';
import { PWAInstallButton } from './PWAControls';
import { AuthBackdropDots } from './AuthBackdropDots';

type AuthView = 'signin' | 'signup' | 'reset';

interface PillarItem {
  id: 'vault' | 'ideas' | 'radar' | 'ai';
  index: string;
  navLabel: string;
  headline: string;
  summary: string;
  workflow: Array<{ step: string; detail: string }>;
  meta: string;
}

const SHOWCASE_PILLARS: PillarItem[] = [
  {
    id: 'vault',
    index: '01',
    navLabel: 'Project Vault',
    headline: 'Every build, repo, and file in one place.',
    summary:
      'Track shipped products, active milestones, private cloud assets, and linked GitHub repositories across personal or team workspaces.',
    workflow: [
      { step: 'Organize', detail: 'Group specs, cloud files, and milestones by project' },
      { step: 'Sync', detail: 'Inspect live commits and link read-only Google Drive docs' },
      { step: 'Control', detail: 'Scope access by Owner, Admin, Editor, or Viewer role' },
    ],
    meta: 'Projects · Private File Vault · GitHub Sync',
  },
  {
    id: 'ideas',
    index: '02',
    navLabel: 'Idea to Product',
    headline: 'Turn raw ideas into structured execution.',
    summary:
      'Capture team concepts, vote on priorities, expand architecture plans with AI, and convert approved ideas into live projects in one action.',
    workflow: [
      { step: 'Capture', detail: 'Log rough concepts with tags, priority, and notes' },
      { step: 'Refine', detail: 'Collaborate in threads and generate an MVP roadmap' },
      { step: 'Launch', detail: 'Spawn a project with starter milestones and tasks' },
    ],
    meta: 'Idea Bank · Team Voting · One-Click Conversion',
  },
  {
    id: 'radar',
    index: '03',
    navLabel: 'Hackathon Radar',
    headline: 'Never miss a deadline or competition.',
    summary:
      'Discover upcoming coding rounds, track registration cutoffs, assign teammates, and synchronize schedules directly with Google Calendar.',
    workflow: [
      { step: 'Discover', detail: 'Pull live upcoming rounds and verified builder portals' },
      { step: 'Prepare', detail: 'Assign team rosters, prep notes, and submission checklists' },
      { step: 'Schedule', detail: 'Sync dates to Calendar and trigger active reminders' },
    ],
    meta: 'Competitions · Calendar Sync · Deadline Reminders',
  },
  {
    id: 'ai',
    index: '04',
    navLabel: 'Gemini AI',
    headline: 'Workspace intelligence grounded in your data.',
    summary:
      'Distill meeting transcripts into reviewable tasks, extract event dates from Gmail threads, and plan sprints using live workspace context.',
    workflow: [
      { step: 'Meeting Notes', detail: 'Extract summaries, decisions, and follow-up actions' },
      { step: 'Email Triage', detail: 'Parse hackathon and event deadlines from Gmail' },
      { step: 'Team Briefs', detail: 'Query real project progress without leaving your HQ' },
    ],
    meta: 'Meeting AI · MVP Architect · Grounded Assistant',
  },
];

function mapFirebaseAuthError(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  switch (code) {
    case 'auth/popup-closed-by-user':
      return 'Sign-in window was closed before completing authentication.';
    case 'auth/popup-blocked':
      return 'Your browser blocked the sign-in popup. Allow popups for this site and try again.';
    case 'auth/cancelled-popup-request':
      return 'Another sign-in window is already open.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Incorrect email or password. Double-check your credentials or reset your password.';
    case 'auth/invalid-email':
      return 'Enter a valid email address.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Switch to Sign in instead.';
    case 'auth/weak-password':
      return 'Choose a stronger password with at least 6 characters.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a minute before trying again.';
    case 'auth/network-request-failed':
      return 'Network error while reaching authentication servers. Check your connection.';
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is not enabled in Firebase Console yet. Use Continue with Google, or enable Email/Password under Authentication > Sign-in method.';
    default:
      return err instanceof Error ? err.message : 'Authentication failed. Please try again.';
  }
}

function getPasswordStrength(pw: string): { score: number; label: string; barClass: string; textClass: string } {
  if (!pw) return { score: 0, label: '', barClass: '', textClass: '' };
  let score = 0;
  if (pw.length >= 6) score += 1;
  if (pw.length >= 10 || (/[A-Z]/.test(pw) && /[0-9]/.test(pw))) score += 1;
  if (pw.length >= 12 && /[^A-Za-z0-9]/.test(pw)) score += 1;

  if (score <= 1) {
    return { score: 1, label: 'Weak', barClass: 'bg-red-500', textClass: 'text-red-400' };
  }
  if (score === 2) {
    return { score: 2, label: 'Good', barClass: 'bg-amber-400', textClass: 'text-amber-300' };
  }
  return { score: 3, label: 'Strong', barClass: 'bg-[#A3E635]', textClass: 'text-[#A3E635]' };
}

export const AuthScreen: React.FC = () => {
  const [view, setView] = useState<AuthView>('signin');
  const [activePillarId, setActivePillarId] = useState<PillarItem['id']>('vault');
  const [connectWorkspaceOnGoogle, setConnectWorkspaceOnGoogle] = useState(false);

  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [loadingMethod, setLoadingMethod] = useState<'google' | 'email' | 'reset' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [imgFailed, setImgFailed] = useState(false);

  const activePillar = useMemo(
    () => SHOWCASE_PILLARS.find((p) => p.id === activePillarId) || SHOWCASE_PILLARS[0],
    [activePillarId]
  );

  const strength = useMemo(() => getPasswordStrength(password), [password]);
  const isBusy = loadingMethod !== null;

  const switchView = (next: AuthView) => {
    setView(next);
    setError(null);
    setNotice(null);
  };

  const handleGoogleSignIn = async () => {
    setLoadingMethod('google');
    setError(null);
    setNotice(null);
    try {
      await signInWithGoogle(connectWorkspaceOnGoogle);
    } catch (err) {
      setError(mapFirebaseAuthError(err));
    } finally {
      setLoadingMethod(null);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (view === 'reset') {
      if (!email.trim()) {
        setError('Enter the email address associated with your account.');
        return;
      }
      setLoadingMethod('reset');
      try {
        await resetPasswordWithEmail(email);
        setNotice(`Password reset link sent to ${email.trim()}. Check your inbox and spam folder.`);
      } catch (err) {
        setError(mapFirebaseAuthError(err));
      } finally {
        setLoadingMethod(null);
      }
      return;
    }

    setLoadingMethod('email');
    try {
      if (view === 'signin') {
        await signInWithEmail(email, password);
      } else {
        if (!displayName.trim()) {
          setError('Please enter your full name.');
          setLoadingMethod(null);
          return;
        }
        await signUpWithEmail(email, password, displayName);
      }
    } catch (err) {
      setError(mapFirebaseAuthError(err));
    } finally {
      setLoadingMethod(null);
    }
  };

  return (
    <div className="min-h-screen bg-[#0B0D11] text-[#F2F4F8] flex flex-col relative overflow-x-hidden">
      <AuthBackdropDots />

      {/* 3-Zone Top Bar Contract */}
      <header className="relative z-10 w-full border-b border-[#1E222E] bg-[#0B0D11]/75 backdrop-blur-sm px-6 lg:px-10 h-16 flex items-center justify-between gap-8">
        <a
          href="#auth-panel"
          className="flex items-center gap-2.5 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] rounded"
        >
          <img src="/icon.svg" alt="NEXORA" className="w-7 h-7 rounded-md" />
          <span className="font-display text-lg font-semibold tracking-tight text-white">NEXORA</span>
        </a>

        <nav className="hidden md:flex items-center gap-7 text-sm" aria-label="Platform capabilities">
          {SHOWCASE_PILLARS.map((pillar) => {
            const active = pillar.id === activePillarId;
            return (
              <button
                key={pillar.id}
                type="button"
                onClick={() => setActivePillarId(pillar.id)}
                className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                  active
                    ? 'text-white border-[var(--accent)] font-medium'
                    : 'text-neutral-400 border-transparent hover:text-neutral-200'
                }`}
              >
                {pillar.navLabel}
              </button>
            );
          })}
        </nav>

        <div className="shrink-0">
          <button
            type="button"
            onClick={() => switchView(view === 'signup' ? 'signin' : 'signup')}
            className="px-4 py-2 text-xs font-medium rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
          >
            {view === 'signup' ? 'Sign In' : 'Create Account'}
          </button>
        </div>
      </header>

      {/* Full-Viewport Asymmetric Split */}
      <main className="relative z-10 flex-1 grid grid-cols-1 lg:grid-cols-12 items-stretch">
        {/* Left Column: Focused Access Surface */}
        <section
          id="auth-panel"
          className="lg:col-span-5 flex flex-col justify-between px-6 py-10 sm:px-12 lg:px-14 border-b lg:border-b-0 lg:border-r border-[#1E222E] bg-[#0B0D11]/60 backdrop-blur-[2px]"
        >
          <div className="w-full max-w-[400px] mx-auto my-auto">
            {/* Heading & Mode Switcher */}
            <div>
              {view === 'reset' ? (
                <button
                  type="button"
                  onClick={() => switchView('signin')}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-400 hover:text-white transition-colors mb-5 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Back to sign in
                </button>
              ) : (
                <div
                  role="tablist"
                  aria-label="Authentication mode"
                  className="grid grid-cols-2 p-1 rounded-lg bg-[#12151E] border border-[#222736] mb-7"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={view === 'signin'}
                    onClick={() => switchView('signin')}
                    className={`py-2 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      view === 'signin'
                        ? 'bg-[#1D2232] text-white'
                        : 'text-neutral-400 hover:text-neutral-200'
                    }`}
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={view === 'signup'}
                    onClick={() => switchView('signup')}
                    className={`py-2 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      view === 'signup'
                        ? 'bg-[#1D2232] text-white'
                        : 'text-neutral-400 hover:text-neutral-200'
                    }`}
                  >
                    Create Account
                  </button>
                </div>
              )}

              <h1 className="font-display text-3xl font-semibold tracking-tight text-white leading-tight">
                {view === 'signin'
                  ? 'Welcome back'
                  : view === 'signup'
                  ? 'Create your account'
                  : 'Reset your password'}
              </h1>
              <p className="mt-2 text-sm text-neutral-400 leading-relaxed">
                {view === 'signin'
                  ? 'Sign in to access your projects, tasks, vaults, and team workspaces.'
                  : view === 'signup'
                  ? 'Set up your personal headquarters and invite collaborators anytime.'
                  : 'Enter your email address and we will send a secure reset link.'}
              </p>
            </div>

            {/* Alerts */}
            <AnimatePresence mode="wait">
              {error && (
                <motion.div
                  key="auth-error"
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.16 }}
                  role="alert"
                  className="mt-5 p-3.5 rounded-lg border border-red-500/35 bg-red-950/35 flex items-start gap-2.5 text-xs text-red-200 leading-relaxed"
                >
                  <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </motion.div>
              )}

              {notice && (
                <motion.div
                  key="auth-notice"
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.16 }}
                  role="status"
                  className="mt-5 p-3.5 rounded-lg border border-emerald-500/35 bg-emerald-950/30 flex items-start gap-2.5 text-xs text-emerald-200 leading-relaxed"
                >
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  <span>{notice}</span>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Primary Fast Path: Google Sign-In */}
            {view !== 'reset' && (
              <div className="mt-6 space-y-3">
                <button
                  type="button"
                  onClick={handleGoogleSignIn}
                  disabled={isBusy}
                  className="w-full h-11 px-4 rounded-lg bg-white hover:bg-neutral-100 text-[#11141C] font-medium text-sm flex items-center justify-center gap-3 transition-colors cursor-pointer disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                >
                  {loadingMethod === 'google' ? (
                    <Loader2 className="w-4 h-4 animate-spin text-neutral-700" />
                  ) : (
                    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
                      <path
                        fill="#EA4335"
                        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                      />
                      <path
                        fill="#4285F4"
                        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                      />
                      <path
                        fill="#34A853"
                        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                      />
                    </svg>
                  )}
                  <span>
                    {loadingMethod === 'google'
                      ? 'Connecting to Google...'
                      : view === 'signin'
                      ? 'Continue with Google'
                      : 'Sign up with Google'}
                  </span>
                </button>

                <button
                  type="button"
                  role="checkbox"
                  aria-checked={connectWorkspaceOnGoogle}
                  onClick={() => setConnectWorkspaceOnGoogle((prev) => !prev)}
                  className="w-full flex items-center gap-2.5 px-1 py-1 text-xs text-neutral-400 hover:text-neutral-200 cursor-pointer select-none text-left rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                >
                  <span
                    aria-hidden="true"
                    className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors ${
                      connectWorkspaceOnGoogle
                        ? 'bg-[var(--accent)] border-[var(--accent)] text-white'
                        : 'bg-[#12151E] border-[#2C3346] text-transparent'
                    }`}
                  >
                    <Check className="w-3 h-3" strokeWidth={2.75} />
                  </span>
                  <span>Also connect Google Calendar, Drive, and Gmail</span>
                </button>

                {/* Divider */}
                <div className="relative py-2 flex items-center">
                  <div className="flex-1 border-t border-[#1E222E]" />
                  <span className="px-3 text-xs text-neutral-500">or with email</span>
                  <div className="flex-1 border-t border-[#1E222E]" />
                </div>
              </div>
            )}

            {/* Email / Password / Reset Form */}
            <form onSubmit={handleEmailSubmit} className={view === 'reset' ? 'mt-6 space-y-4' : 'space-y-4'}>
              {view === 'signup' && (
                <div>
                  <label htmlFor="auth-name" className="block text-xs font-medium text-neutral-300 mb-1.5">
                    Full name
                  </label>
                  <input
                    id="auth-name"
                    type="text"
                    required
                    autoComplete="name"
                    maxLength={120}
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Alex Rivera"
                    className="w-full h-11 px-3.5 text-sm rounded-lg bg-[#12151E] border border-[#252B3B] text-white placeholder:text-neutral-500 transition-colors focus:outline-none focus:border-[var(--accent)] focus:ring-1 focus:ring-[var(--accent)]"
                  />
                </div>
              )}

              <div>
                <label htmlFor="auth-email" className="block text-xs font-medium text-neutral-300 mb-1.5">
                  Email address
                </label>
                <input
                  id="auth-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@team.dev"
                  className="w-full h-11 px-3.5 text-sm rounded-lg bg-[#12151E] border border-[#252B3B] text-white placeholder:text-neutral-500 transition-colors focus:outline-none focus:border-[var(--accent)] focus:ring-1 focus:ring-[var(--accent)]"
                />
              </div>

              {view !== 'reset' && (
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label htmlFor="auth-password" className="block text-xs font-medium text-neutral-300">
                      Password
                    </label>
                    {view === 'signin' && (
                      <button
                        type="button"
                        onClick={() => switchView('reset')}
                        className="text-xs text-neutral-400 hover:text-white transition-colors cursor-pointer"
                      >
                        Forgot password?
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <input
                      id="auth-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      autoComplete={view === 'signin' ? 'current-password' : 'new-password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={view === 'signin' ? 'Enter your password' : 'At least 6 characters'}
                      className="w-full h-11 pl-3.5 pr-11 text-sm rounded-lg bg-[#12151E] border border-[#252B3B] text-white placeholder:text-neutral-500 transition-colors focus:outline-none focus:border-[var(--accent)] focus:ring-1 focus:ring-[var(--accent)]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-1 top-1/2 -translate-y-1/2 w-9 h-9 flex items-center justify-center rounded-md text-neutral-400 hover:text-white transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>

                  {view === 'signup' && password.length > 0 && (
                    <div className="mt-2 flex items-center gap-2.5">
                      <div className="flex-1 grid grid-cols-3 gap-1.5">
                        {[1, 2, 3].map((level) => (
                          <div
                            key={level}
                            className={`h-1 rounded-full transition-colors ${
                              strength.score >= level ? strength.barClass : 'bg-[#222736]'
                            }`}
                          />
                        ))}
                      </div>
                      <span className={`text-[11px] font-medium ${strength.textClass}`}>
                        {strength.label}
                      </span>
                    </div>
                  )}
                </div>
              )}

              <button
                type="submit"
                disabled={isBusy}
                className="w-full h-11 px-4 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
              >
                {loadingMethod === 'email' || loadingMethod === 'reset' ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>
                      {view === 'reset'
                        ? 'Sending link...'
                        : view === 'signin'
                        ? 'Signing in...'
                        : 'Creating account...'}
                    </span>
                  </>
                ) : (
                  <>
                    <span>
                      {view === 'reset'
                        ? 'Send Reset Link'
                        : view === 'signin'
                        ? 'Sign In with Email'
                        : 'Create Workspace Account'}
                    </span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>
          </div>

          <div className="mt-10 pt-5 border-t border-[#1E222E] flex items-center justify-between gap-4 text-xs text-neutral-500 max-w-[400px] mx-auto w-full">
            <span className="inline-flex items-center gap-2">
              <Lock className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
              <span>Private workspaces with role-based access</span>
            </span>
          </div>
        </section>

        {/* Right Column: Interactive Editorial Showcase */}
        <section className="lg:col-span-7 relative flex flex-col justify-between bg-[#0E1117]/75 overflow-hidden">
          <div className="relative flex-1 min-h-[420px] flex flex-col justify-between">
            {!imgFailed ? (
              <img
                src={ONBOARDING_HERO_IMG}
                alt="NEXORA dark architectural studio workspace"
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="w-full h-full object-cover absolute inset-0 opacity-65"
              />
            ) : (
              <div className="w-full h-full absolute inset-0 bg-gradient-to-br from-[#141824]/80 via-[#0E1118]/80 to-[#1A1530]/80" />
            )}

            {/* Measured editorial scrim for WCAG AA contrast */}
            <div className="absolute inset-0 bg-gradient-to-b from-[#0B0D11]/65 via-[#0B0D11]/45 to-[#0B0D11]/90" />

            {/* Top Brand Thesis */}
            <div className="relative z-10 p-8 sm:p-12 lg:p-14">
              <p className="text-xs font-mono text-[#22D3EE]">
                Team Operating System · Private Headquarters
              </p>
              <h2 className="mt-3 font-display text-3xl sm:text-4xl xl:text-[2.75rem] font-semibold tracking-tight text-white leading-[1.08] max-w-xl">
                One Workspace. Infinite Possibilities.
              </h2>
              <p className="mt-3.5 text-sm sm:text-base text-neutral-300 leading-relaxed max-w-lg">
                Ship projects, organize files, track hackathons, and run AI-assisted team reviews from one focused studio built for builders.
              </p>
            </div>

            {/* Bottom Interactive Pillar Showcase */}
            <div className="relative z-10 px-8 pb-8 sm:px-12 sm:pb-12 lg:px-14 lg:pb-12 space-y-6">
              {/* Interactive Numbered Pillar Selector */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 border-b border-white/15 pb-4">
                {SHOWCASE_PILLARS.map((pillar) => {
                  const active = pillar.id === activePillarId;
                  return (
                    <button
                      key={pillar.id}
                      type="button"
                      onClick={() => setActivePillarId(pillar.id)}
                      className={`text-left py-2 transition-colors cursor-pointer group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] rounded ${
                        active ? 'text-white' : 'text-neutral-400 hover:text-neutral-200'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <span
                          className={`font-mono text-xs tabular-nums ${
                            active ? 'text-[var(--accent)]' : 'text-neutral-500 group-hover:text-neutral-400'
                          }`}
                        >
                          {pillar.index}.
                        </span>
                        <span className="text-xs font-medium truncate">{pillar.navLabel}</span>
                      </div>
                      <div
                        className={`mt-2 h-0.5 w-full transition-colors ${
                          active ? 'bg-[var(--accent)]' : 'bg-white/10 group-hover:bg-white/25'
                        }`}
                      />
                    </button>
                  );
                })}
              </div>

              {/* Active Pillar Mechanism-to-Outcome Detail */}
              <AnimatePresence mode="wait">
                <motion.div
                  key={activePillar.id}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                  className="space-y-5"
                >
                  <div className="max-w-xl">
                    <p className="text-xs text-neutral-400">{activePillar.meta}</p>
                    <h3 className="mt-1.5 font-display text-xl sm:text-2xl font-semibold text-white">
                      {activePillar.headline}
                    </h3>
                    <p className="mt-2 text-sm text-neutral-300 leading-relaxed">
                      {activePillar.summary}
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-5 pt-2">
                    {activePillar.workflow.map((w, idx) => (
                      <div key={w.step} className="space-y-1">
                        <div className="flex items-center gap-2 text-xs font-medium text-white">
                          <span className="font-mono text-neutral-500 tabular-nums">0{idx + 1}</span>
                          <span>{w.step}</span>
                        </div>
                        <p className="text-xs text-neutral-300 leading-relaxed">{w.detail}</p>
                      </div>
                    ))}
                  </div>
                </motion.div>
              </AnimatePresence>
            </div>
          </div>

          {/* Quiet Footer Bar */}
          <div className="px-8 sm:px-12 lg:px-14 py-4 border-t border-[#1E222E] bg-[#0B0D11]/75 backdrop-blur-sm flex flex-wrap items-center justify-between gap-4 text-xs text-neutral-500">
            <span className="inline-flex items-center gap-2">
              <ShieldCheck className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
              <span>Protected by Firebase Authentication</span>
            </span>
            <div className="flex items-center gap-4">
              <PWAInstallButton />
              <span className="font-mono text-neutral-500">NEXORA</span>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
};
