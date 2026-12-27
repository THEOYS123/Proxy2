import { useState, type FormEvent } from 'react';
import { Lock, ShieldAlert } from 'lucide-react';
import { api, setAuthToken } from '../lib/api';

interface AuthGateProps {
  adminSecretMissing: boolean;
  envSecretActive: boolean;
  defaultDurationHours?: number;
  onAuthenticated: () => void;
}

export function AuthGate({
  adminSecretMissing,
  envSecretActive,
  defaultDurationHours = 168,
  onAuthenticated,
}: AuthGateProps) {
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [durationHours, setDurationHours] = useState<number>(defaultDurationHours);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (adminSecretMissing) return;
    setError(null);
    if (!password.trim()) {
      setError('Password is required.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.login(password, rememberMe, durationHours);
      setAuthToken(res.token);
      onAuthenticated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="min-h-screen bg-[#060B14] flex items-center justify-center px-4 py-12">
      <div className="w-full max-w-md rounded-lg border border-slate-800/90 bg-[#0D1526] p-8">
        <div className="flex items-center gap-3 mb-6">
          <div className="flex h-10 w-10 items-center justify-center rounded-md bg-gradient-to-br from-cyan-500 to-blue-600 text-slate-950 font-bold text-base">
            AX
          </div>
          <div>
            <h1 className="text-xl font-semibold text-white">AX Proxy Gateway Ultimate</h1>
            <p className="text-xs text-slate-400">v2.0 Cloud Proxy Control Console</p>
          </div>
        </div>

        {adminSecretMissing ? (
          <div
            role="alert"
            className="rounded-md border border-amber-500/35 bg-amber-500/10 px-4 py-4 text-xs text-amber-100 leading-relaxed space-y-2"
          >
            <div className="flex items-center gap-2 font-semibold text-amber-200">
              <ShieldAlert className="h-4 w-4 shrink-0 text-amber-400" />
              <span>Dashboard Locked — ADMIN_SECRET Required</span>
            </div>
            <p className="text-amber-100/90">
              First-run public admin claiming is disabled. Set a strong{' '}
              <span className="font-numeric text-white">ADMIN_SECRET</span> environment variable in
              Railway Variables (or your local <span className="font-numeric text-white">.env</span>)
              and restart the server to unlock sign-in.
            </p>
          </div>
        ) : (
          <>
            <div className="mb-6 flex items-center gap-2 text-xs text-slate-400">
              <Lock className="h-3.5 w-3.5 text-slate-500" />
              <span>
                {envSecretActive
                  ? 'Protected by server ADMIN_SECRET and rotated HttpOnly sessions.'
                  : 'Enter your administrator password to continue.'}
              </span>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label htmlFor="admin-password" className="block text-xs font-medium text-slate-300 mb-1.5">
                  Admin password
                </label>
                <input
                  id="admin-password"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter ADMIN_SECRET"
                  className="w-full rounded-md border border-slate-700 bg-[#080E1A] px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
                  <input
                    id="remember-me"
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="rounded border-slate-600 bg-[#080E1A] text-cyan-500 focus:ring-cyan-500"
                  />
                  Remember this device
                </label>

                {rememberMe && (
                  <select
                    aria-label="Session duration"
                    value={durationHours}
                    onChange={(e) => setDurationHours(Number(e.target.value))}
                    className="rounded-md border border-slate-700 bg-[#080E1A] px-2.5 py-1 text-xs text-slate-200 focus:border-cyan-500 focus:outline-none"
                  >
                    <option value={24}>24 hours</option>
                    <option value={168}>7 days</option>
                    <option value={336}>14 days</option>
                    <option value={720}>30 days</option>
                  </select>
                )}
              </div>

              {error && (
                <div role="alert" className="rounded-md border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-md bg-cyan-500 px-4 py-2.5 text-sm font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-60 transition-colors"
              >
                {submitting ? 'Signing in...' : 'Sign In'}
              </button>
            </form>
          </>
        )}
      </div>
    </main>
  );
}
