import React, { useState } from 'react';
import { motion } from 'motion/react';
import { ArrowRight, ShieldCheck, Layers, Sparkles, Calendar, Lock } from 'lucide-react';
import { signInWithGoogle, signInWithEmail, signUpWithEmail } from '../lib/firebase';
import { ONBOARDING_HERO_IMG } from '../lib/assets';
import { PWAInstallButton } from './PWAControls';

export const AuthScreen: React.FC = () => {
  const [authMode, setAuthMode] = useState<'google' | 'email-signin' | 'email-signup'>('google');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [imgFailed, setImgFailed] = useState(false);

  const handleGoogle = async (withWorkspace: boolean) => {
    setLoading(true);
    setError(null);
    try {
      await signInWithGoogle(withWorkspace);
    } catch (err: any) {
      const msg = err?.message || 'Google sign-in was cancelled or blocked.';
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      if (authMode === 'email-signin') {
        await signInWithEmail(email, password);
      } else {
        await signUpWithEmail(email, password, displayName);
      }
    } catch (err: any) {
      const code = err?.code || '';
      if (code === 'auth/operation-not-allowed') {
        setError(
          'Email/Password sign-in is not yet enabled in Firebase Console (Authentication > Sign-in method). Use "Sign in with Google" right away or enable Email/Password in Firebase Console.'
        );
      } else {
        setError(err?.message || 'Email authentication failed.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0B0D11] text-[#F2F4F8] flex flex-col">
      {/* Clean 3-Zone Top Bar */}
      <header className="w-full border-b border-[#1E222E] px-6 lg:px-10 h-16 flex items-center justify-between gap-8">
        <div className="flex items-center gap-3 whitespace-nowrap shrink-0">
          <img src="/icon.svg" alt="NEXORA mark" className="w-7 h-7 rounded-md" />
          <span className="font-display text-lg font-semibold tracking-tight text-white">NEXORA</span>
        </div>
        <nav className="hidden md:flex items-center gap-7 text-sm text-neutral-400">
          <span className="whitespace-nowrap shrink-0">Project Vault</span>
          <span className="whitespace-nowrap shrink-0">Idea to Product</span>
          <span className="whitespace-nowrap shrink-0">Hackathon Radar</span>
          <span className="whitespace-nowrap shrink-0">Gemini Intelligence</span>
        </nav>
        <div className="flex items-center gap-3 shrink-0">
          <PWAInstallButton />
          <button
            onClick={() => handleGoogle(false)}
            disabled={loading}
            className="px-4 py-2 text-xs font-medium rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
          >
            Enter Workspace
          </button>
        </div>
      </header>

      {/* Asymmetric Split Editorial Hero */}
      <main className="flex-1 grid grid-cols-1 lg:grid-cols-12 items-stretch">
        {/* Left Auth & Value Column */}
        <div className="lg:col-span-5 flex flex-col justify-between p-8 sm:p-12 lg:p-14 border-r border-[#1E222E]">
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
          >
            <p className="text-xs font-mono text-[#22D3EE] tracking-normal">
              Team Operating System · Private Headquarters
            </p>
            <h1 className="mt-4 font-display text-4xl sm:text-5xl font-semibold tracking-tight text-white leading-[1.08] max-w-md">
              One Workspace. Infinite Possibilities.
            </h1>
            <p className="mt-5 text-base text-neutral-400 leading-relaxed max-w-md">
              Manage shipped builds, source vaults, hackathons, raw ideas, meetings, calendars, and Gemini AI workflows inside one private headquarters built for builder teams.
            </p>

            {/* Auth Method Switcher */}
            <div className="mt-8 inline-flex p-1 rounded-md bg-[#12151C] border border-[#222633]">
              <button
                type="button"
                onClick={() => { setAuthMode('google'); setError(null); }}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                  authMode === 'google' ? 'bg-[#1D2230] text-white' : 'text-neutral-400 hover:text-neutral-200'
                }`}
              >
                Google Account
              </button>
              <button
                type="button"
                onClick={() => { setAuthMode('email-signin'); setError(null); }}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                  authMode !== 'google' ? 'bg-[#1D2230] text-white' : 'text-neutral-400 hover:text-neutral-200'
                }`}
              >
                Email
              </button>
            </div>

            {error && (
              <div className="mt-4 p-3.5 rounded-md border border-red-500/30 bg-red-950/30 text-xs text-red-200 leading-relaxed">
                {error}
              </div>
            )}

            {authMode === 'google' ? (
              <div className="mt-6 space-y-3 max-w-sm">
                <button
                  type="button"
                  onClick={() => handleGoogle(false)}
                  disabled={loading}
                  className="gsi-material-button w-full"
                >
                  <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
                    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
                  </svg>
                  <span>{loading ? 'Signing in...' : 'Sign in with Google'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleGoogle(true)}
                  disabled={loading}
                  className="w-full flex items-center justify-between px-4 py-2.5 text-xs font-medium rounded-md border border-[#262C3C] text-neutral-300 hover:bg-[#151923] hover:text-white transition-colors cursor-pointer disabled:opacity-60"
                >
                  <span>Sign in &amp; connect Calendar, Drive &amp; Gmail</span>
                  <ArrowRight className="w-3.5 h-3.5 text-[#7C5CFF]" />
                </button>
              </div>
            ) : (
              <form onSubmit={handleEmailSubmit} className="mt-5 space-y-3.5 max-w-sm">
                {authMode === 'email-signup' && (
                  <div>
                    <label className="block text-xs text-neutral-400 mb-1">Full name</label>
                    <input
                      type="text"
                      required
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="Alex Rivera"
                      className="w-full px-3.5 py-2.5 text-sm rounded-md bg-[#12151C] border border-[#262C3C] text-white placeholder:text-neutral-500 focus:outline-none focus:border-[#7C5CFF]"
                    />
                  </div>
                )}
                <div>
                  <label className="block text-xs text-neutral-400 mb-1">Work or student email</label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="builder@team.dev"
                    className="w-full px-3.5 py-2.5 text-sm rounded-md bg-[#12151C] border border-[#262C3C] text-white placeholder:text-neutral-500 focus:outline-none focus:border-[#7C5CFF]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-neutral-400 mb-1">Password</label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimum 6 characters"
                    className="w-full px-3.5 py-2.5 text-sm rounded-md bg-[#12151C] border border-[#262C3C] text-white placeholder:text-neutral-500 focus:outline-none focus:border-[#7C5CFF]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 text-sm font-medium rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white transition-colors cursor-pointer disabled:opacity-60"
                >
                  {loading ? 'Processing...' : authMode === 'email-signin' ? 'Sign in with Email' : 'Create Account'}
                </button>
                <div className="text-xs text-neutral-400">
                  {authMode === 'email-signin' ? (
                    <button type="button" onClick={() => setAuthMode('email-signup')} className="hover:text-white underline cursor-pointer">
                      Need an account? Register with email
                    </button>
                  ) : (
                    <button type="button" onClick={() => setAuthMode('email-signin')} className="hover:text-white underline cursor-pointer">
                      Already have an account? Sign in
                    </button>
                  )}
                </div>
              </form>
            )}
          </motion.div>

          <div className="mt-12 pt-6 border-t border-[#1E222E] flex items-center gap-3 text-xs text-neutral-500">
            <Lock className="w-3.5 h-3.5 text-[#A3E635] shrink-0" />
            <span>Workspace-isolated Firestore rules with role-based access control.</span>
          </div>
        </div>

        {/* Right Editorial Studio Showcase */}
        <div className="lg:col-span-7 relative flex flex-col justify-between bg-[#0F1218] overflow-hidden">
          <div className="relative flex-1 min-h-[320px]">
            {!imgFailed ? (
              <img
                src={ONBOARDING_HERO_IMG}
                alt="NEXORA dark architectural studio workspace"
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="w-full h-full object-cover lg:absolute lg:inset-0"
              />
            ) : (
              <div className="w-full h-full min-h-[320px] bg-gradient-to-br from-[#141824] via-[#0E1118] to-[#1A1530]" />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-[#0B0D11] via-[#0B0D11]/45 to-transparent" />
            <div className="relative z-10 h-full flex flex-col justify-end p-8 sm:p-12">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 border-t border-white/15 pt-6">
                <div>
                  <Layers className="w-4 h-4 text-[#7C5CFF] mb-2" />
                  <h3 className="text-sm font-semibold text-white">Idea to Product</h3>
                  <p className="mt-1 text-xs text-neutral-300 leading-relaxed">
                    Approve raw concepts and spawn full project workspaces, milestones, and tasks automatically.
                  </p>
                </div>
                <div>
                  <Calendar className="w-4 h-4 text-[#22D3EE] mb-2" />
                  <h3 className="text-sm font-semibold text-white">Connected Stack</h3>
                  <p className="mt-1 text-xs text-neutral-300 leading-relaxed">
                    Sync Google Calendar, link Drive resources, scan Gmail deadlines, and inspect GitHub repos.
                  </p>
                </div>
                <div>
                  <Sparkles className="w-4 h-4 text-[#A3E635] mb-2" />
                  <h3 className="text-sm font-semibold text-white">Gemini AI Core</h3>
                  <p className="mt-1 text-xs text-neutral-300 leading-relaxed">
                    Summarize meeting transcripts, expand MVP architectures, and brief your team from live records.
                  </p>
                </div>
              </div>
            </div>
          </div>

          <div className="px-8 sm:px-12 py-4 border-t border-[#1E222E] flex items-center justify-between text-xs text-neutral-500">
            <span className="inline-flex items-center gap-2">
              <ShieldCheck className="w-3.5 h-3.5 text-neutral-400" />
              Zero mock telemetry · All data persists to your workspace
            </span>
            <span className="font-mono">NEXORA OS</span>
          </div>
        </div>
      </main>
    </div>
  );
};
