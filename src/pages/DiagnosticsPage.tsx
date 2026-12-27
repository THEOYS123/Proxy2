import { useEffect, useState } from 'react';
import { Play } from 'lucide-react';
import { MetricCard } from '../components/MetricCard';
import { api } from '../lib/api';
import { formatMs, formatTimestampTime } from '../lib/format';
import type { DiagnosticCheckResult } from '../types';

export function DiagnosticsPage() {
  const [results, setResults] = useState<DiagnosticCheckResult[]>([]);
  const [ranAt, setRanAt] = useState<number | null>(null);
  const [running, setRunning] = useState(false);

  const runAll = async () => {
    setRunning(true);
    try {
      const res = await api.runDiagnostics();
      setResults(res.results);
      setRanAt(res.ranAt);
    } finally {
      setRunning(false);
    }
  };

  useEffect(() => {
    api
      .getDiagnostics(false)
      .then((res) => {
        setResults(res.results);
        setRanAt(res.ranAt);
      })
      .catch(() => {
        // ignore
      });
  }, []);

  const passed = results.filter((r) => r.status === 'PASS').length;
  const failed = results.filter((r) => r.status === 'FAILED').length;
  const errored = results.filter((r) => r.status === 'ERROR').length;

  const groups: Array<{ id: DiagnosticCheckResult['group']; label: string }> = [
    { id: 'proxy', label: 'Proxy Protocol Checks' },
    { id: 'network', label: 'Network & Connectivity' },
    { id: 'security', label: 'Security & SSRF Policy' },
    { id: 'adblock', label: 'AX AdBlock Engine' },
  ];

  return (
    <div className="space-y-6">
      <section className="flex flex-col gap-4 rounded-lg border border-slate-800/80 bg-[#0D1526] p-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold text-white">Automated Diagnostics</h2>
          <p className="mt-1 text-xs text-slate-400">
            Executes live protocol handshakes against local HTTP, SOCKS4, SOCKS4a, and SOCKS5 ports, verifies auth rejection, SSRF blocks, API access protection, and AdBlock behavior.
            {ranAt && <span className="ml-2 text-slate-500">Last run: {formatTimestampTime(ranAt)}</span>}
          </p>
        </div>
        <button
          type="button"
          disabled={running}
          onClick={runAll}
          className="inline-flex items-center gap-2 rounded-md bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
        >
          <Play className="h-3.5 w-3.5" />
          {running ? 'Running suite...' : 'Run Diagnostics'}
        </button>
      </section>

      <section className="grid grid-cols-3 gap-4">
        <MetricCard label="PASS" value={String(passed)} tone="cyan" />
        <MetricCard label="FAILED" value={String(failed)} tone={failed > 0 ? 'amber' : 'default'} />
        <MetricCard label="ERROR" value={String(errored)} tone={errored > 0 ? 'rose' : 'default'} />
      </section>

      <div className="space-y-5">
        {groups.map((grp) => {
          const items = results.filter((r) => r.group === grp.id);
          if (items.length === 0) return null;
          return (
            <section key={grp.id} className="rounded-lg border border-slate-800/80 bg-[#0D1526] overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-800/70">
                <h3 className="text-sm font-semibold text-white">{grp.label}</h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800/70 bg-[#09101D] text-slate-400">
                    <tr>
                      <th className="px-5 py-2.5 font-medium">Check</th>
                      <th className="px-5 py-2.5 font-medium">Result</th>
                      <th className="px-5 py-2.5 font-medium text-right">Response Time</th>
                      <th className="px-5 py-2.5 font-medium">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {items.map((item) => (
                      <tr key={item.id} className="hover:bg-[#111C30]/50">
                        <td className="px-5 py-3 font-medium text-white whitespace-nowrap">{item.name}</td>
                        <td className="px-5 py-3 font-numeric font-semibold whitespace-nowrap">
                          <span
                            className={
                              item.status === 'PASS'
                                ? 'text-cyan-300'
                                : item.status === 'FAILED'
                                  ? 'text-amber-300'
                                  : 'text-rose-300'
                            }
                          >
                            {item.status}
                          </span>
                        </td>
                        <td className="px-5 py-3 font-numeric text-right text-slate-300 whitespace-nowrap">
                          {formatMs(item.responseTimeMs)}
                        </td>
                        <td className="px-5 py-3 text-slate-400">{item.detail}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
