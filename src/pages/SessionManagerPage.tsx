import { useCallback, useEffect, useState } from 'react';
import { LogOut, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import { formatTimestampTime } from '../lib/format';
import type { PublicSessionInfo } from '../types';

export function SessionManagerPage({ onLoggedOut }: { onLoggedOut: () => void }) {
  const [sessions, setSessions] = useState<PublicSessionInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await api.getSessions();
      setSessions(res.sessions);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleRevoke = async (id: string) => {
    setNotice(null);
    const res = await api.revokeSession(id);
    if (res.revokedCurrent) {
      onLoggedOut();
      return;
    }
    setNotice('Session revoked.');
    void load();
  };

  const handleLogoutAll = async () => {
    await api.logoutAll();
    onLoggedOut();
  };

  return (
    <div className="space-y-6">
      <section className="flex flex-col gap-4 rounded-lg border border-slate-800/80 bg-[#0D1526] p-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold text-white">Persistent Login & Session Manager</h2>
          <p className="mt-1 text-xs text-slate-400 max-w-2xl">
            Sessions are stored on the server using SHA-256 token hashes and delivered via HttpOnly rotated cookies, so refreshes and server restarts keep valid devices signed in safely without localStorage tokens.
          </p>
        </div>
        <button
          type="button"
          onClick={handleLogoutAll}
          className="inline-flex items-center gap-1.5 rounded-md border border-rose-500/40 bg-rose-500/10 px-4 py-2 text-xs font-semibold text-rose-200 hover:bg-rose-500/20 shrink-0"
        >
          <LogOut className="h-3.5 w-3.5" /> Logout All Devices
        </button>
      </section>

      {notice && (
        <div className="rounded-md border border-cyan-500/25 bg-cyan-500/5 px-4 py-2.5 text-xs text-cyan-200">
          {notice}
        </div>
      )}

      <section className="rounded-lg border border-slate-800/80 bg-[#0D1526] overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800/70">
          <h3 className="text-sm font-semibold text-white">Active Admin Sessions ({sessions.length})</h3>
        </div>
        {loading ? (
          <div className="py-10 text-center text-xs text-slate-500">Loading active sessions...</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800/70 bg-[#09101D] text-slate-400">
                <tr>
                  <th className="px-5 py-3 font-medium">Device</th>
                  <th className="px-5 py-3 font-medium">IP Address</th>
                  <th className="px-5 py-3 font-medium">Mode</th>
                  <th className="px-5 py-3 font-medium">Last Seen</th>
                  <th className="px-5 py-3 font-medium">Expires</th>
                  <th className="px-5 py-3 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {sessions.map((s) => (
                  <tr key={s.id} className="hover:bg-[#111C30]/50">
                    <td className="px-5 py-3 font-medium text-white">
                      {s.label} {s.current && <span className="ml-1.5 text-[11px] text-cyan-300">(This device)</span>}
                    </td>
                    <td className="px-5 py-3 font-numeric text-slate-300">{s.ip}</td>
                    <td className="px-5 py-3 text-slate-300">{s.rememberMe ? 'Remember Me' : 'Standard'}</td>
                    <td className="px-5 py-3 font-numeric text-slate-400">{formatTimestampTime(s.lastSeenAt)}</td>
                    <td className="px-5 py-3 font-numeric text-slate-400">
                      {new Date(s.refreshExpiresAt).toLocaleDateString()}
                    </td>
                    <td className="px-5 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => handleRevoke(s.id)}
                        className="inline-flex items-center gap-1 rounded border border-slate-700 bg-[#080E1A] px-2.5 py-1 text-[11px] text-slate-200 hover:border-rose-500/40 hover:text-rose-200"
                      >
                        <Trash2 className="h-3 w-3" /> {s.current ? 'Logout' : 'Revoke'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
