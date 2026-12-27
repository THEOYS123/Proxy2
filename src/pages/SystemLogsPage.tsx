import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import { formatTimestampTime } from '../lib/format';
import type { SystemLogEntry } from '../types';

export function SystemLogsPage() {
  const [logs, setLogs] = useState<SystemLogEntry[]>([]);
  const [level, setLevel] = useState('');
  const [category, setCategory] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getLogs({ level: level || undefined, category: category || undefined, limit: 150 });
      setLogs(res.logs);
    } finally {
      setLoading(false);
    }
  }, [level, category]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleClear = async () => {
    await api.clearLogs();
    void load();
  };

  return (
    <div className="space-y-6">
      <section className="flex flex-col gap-4 rounded-lg border border-slate-800/80 bg-[#0D1526] p-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter logs by level"
            value={level}
            onChange={(e) => setLevel(e.target.value)}
            className="rounded-md border border-slate-700 bg-[#080E1A] px-3 py-1.5 text-xs text-slate-200"
          >
            <option value="">All Levels</option>
            <option value="info">Info</option>
            <option value="warn">Warn</option>
            <option value="error">Error</option>
            <option value="security">Security</option>
          </select>
          <select
            aria-label="Filter logs by category"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="rounded-md border border-slate-700 bg-[#080E1A] px-3 py-1.5 text-xs text-slate-200"
          >
            <option value="">All Categories</option>
            <option value="system">System</option>
            <option value="proxy">Proxy</option>
            <option value="adblock">AdBlock</option>
            <option value="auth">Auth</option>
            <option value="dns">DNS</option>
            <option value="performance">Performance</option>
          </select>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#080E1A] px-3 py-1.5 text-xs text-slate-200 hover:border-cyan-500/40"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
          <button
            type="button"
            onClick={handleClear}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#080E1A] px-3 py-1.5 text-xs text-slate-300 hover:border-rose-500/40 hover:text-rose-200"
          >
            <Trash2 className="h-3.5 w-3.5" /> Clear
          </button>
        </div>
      </section>

      <section className="rounded-lg border border-slate-800/80 bg-[#0D1526] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800/70 bg-[#09101D] text-slate-400">
              <tr>
                <th className="px-4 py-3 font-medium">Time</th>
                <th className="px-4 py-3 font-medium">Level</th>
                <th className="px-4 py-3 font-medium">Category</th>
                <th className="px-4 py-3 font-medium">Message (Secrets Redacted)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {logs.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-8 text-center text-slate-500">
                    No matching logs recorded.
                  </td>
                </tr>
              ) : (
                logs.map((entry) => (
                  <tr key={entry.id}>
                    <td className="px-4 py-2.5 font-numeric text-slate-400 whitespace-nowrap">
                      {formatTimestampTime(entry.timestamp)}
                    </td>
                    <td className="px-4 py-2.5 uppercase font-medium whitespace-nowrap">
                      <span
                        className={
                          entry.level === 'error'
                            ? 'text-rose-300'
                            : entry.level === 'warn'
                              ? 'text-amber-300'
                              : entry.level === 'security'
                                ? 'text-cyan-300'
                                : 'text-slate-300'
                        }
                      >
                        {entry.level}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-slate-400 whitespace-nowrap">{entry.category}</td>
                    <td className="px-4 py-2.5 font-numeric text-slate-200">{entry.message}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
