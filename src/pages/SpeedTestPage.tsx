import { useEffect, useState } from 'react';
import { Gauge, Globe } from 'lucide-react';
import { MetricCard } from '../components/MetricCard';
import { api } from '../lib/api';
import { formatBytes, formatMs, formatTimestampTime } from '../lib/format';
import type { SpeedTestResult } from '../types';

export function SpeedTestPage() {
  const [results, setResults] = useState<SpeedTestResult[]>([]);
  const [running, setRunning] = useState<'client' | 'server' | null>(null);
  const [stage, setStage] = useState<string>('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .getSpeedTests()
      .then((res) => setResults(res.historyResults))
      .catch(() => {
        // ignore initial fetch error
      });
  }, []);

  const latest = results[0] ?? null;

  const handleClientSpeedTest = async () => {
    setError(null);
    setRunning('client');
    try {
      const result = await api.runClientToServerSpeedTest((msg) => setStage(msg));
      setResults((prev) => [result, ...prev.slice(0, 49)]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Speed test failed.');
    } finally {
      setRunning(null);
      setStage('');
    }
  };

  const handleServerProbe = async () => {
    setError(null);
    setRunning('server');
    setStage('Probing outbound DNS and HTTPS latency from server...');
    try {
      const res = await api.runServerSpeedProbe();
      setResults(res.history);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Server probe failed.');
    } finally {
      setRunning(null);
      setStage('');
    }
  };

  return (
    <div className="space-y-6">
      <section className="rounded-lg border border-slate-800/80 bg-[#0D1526] p-6">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div>
            <h2 className="text-lg font-semibold text-white">Real Speed Test</h2>
            <p className="mt-1 text-xs text-slate-400 max-w-2xl leading-relaxed">
              Runs a bounded, rate-limited transfer test (1 MB download, 512 KB upload, 5 latency pings) between your browser and the gateway server. Use the outbound probe separately to inspect server-side DNS and TCP reachability.
            </p>
          </div>
          <div className="flex flex-wrap gap-2.5 shrink-0">
            <button
              type="button"
              disabled={running !== null}
              onClick={handleClientSpeedTest}
              className="inline-flex items-center gap-2 rounded-md bg-cyan-500 px-5 py-2.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              <Gauge className="h-4 w-4" />
              {running === 'client' ? 'Testing...' : 'Start Speed Test'}
            </button>
            <button
              type="button"
              disabled={running !== null}
              onClick={handleServerProbe}
              className="inline-flex items-center gap-2 rounded-md border border-slate-700 bg-[#080E1A] px-4 py-2.5 text-xs font-medium text-slate-200 hover:border-blue-500/40 disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              <Globe className="h-4 w-4" />
              {running === 'server' ? 'Probing...' : 'Server Outbound Probe'}
            </button>
          </div>
        </div>
        {stage && <p className="mt-4 text-xs text-cyan-300">{stage}</p>}
        {error && (
          <div role="alert" className="mt-4 rounded-md border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
            {error}
          </div>
        )}
      </section>

      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard
          label="Download"
          value={latest ? `${latest.downloadMbps.toFixed(2)} Mbps` : '—'}
          detail={latest ? formatBytes(latest.bytesDownloaded) : 'Not tested yet'}
          tone="cyan"
        />
        <MetricCard
          label="Upload"
          value={latest ? `${latest.uploadMbps.toFixed(2)} Mbps` : '—'}
          detail={latest ? formatBytes(latest.bytesUploaded) : 'Not tested yet'}
          tone="blue"
        />
        <MetricCard
          label="Ping"
          value={latest ? formatMs(latest.pingMs) : '—'}
          detail={latest ? `Scope: ${latest.scope === 'client_to_server' ? 'Client ↔ Server' : 'Server Outbound'}` : 'Not tested yet'}
        />
        <MetricCard
          label="Jitter"
          value={latest ? formatMs(latest.jitterMs) : '—'}
          detail={latest ? `Duration ${latest.durationMs} ms` : 'Not tested yet'}
        />
      </section>

      {latest?.note && (
        <p className="text-xs text-slate-400">
          Latest test ({latest.testServer}): {latest.note}
        </p>
      )}

      <section className="rounded-lg border border-slate-800/80 bg-[#0D1526] overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800/70">
          <h3 className="text-sm font-semibold text-white">Test History</h3>
          <p className="text-xs text-slate-400">Stored bounded history of the last 50 actual runs</p>
        </div>
        <div className="overflow-x-auto">
          {results.length === 0 ? (
            <div className="px-5 py-12 text-center text-xs text-slate-500">
              No speed tests recorded yet. Click Start Speed Test to run a real measurement.
            </div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800/70 bg-[#09101D] text-slate-400">
                <tr>
                  <th className="px-5 py-3 font-medium">Time</th>
                  <th className="px-5 py-3 font-medium">Scope</th>
                  <th className="px-5 py-3 font-medium">Test Server</th>
                  <th className="px-5 py-3 font-medium text-right">Download</th>
                  <th className="px-5 py-3 font-medium text-right">Upload</th>
                  <th className="px-5 py-3 font-medium text-right">Ping</th>
                  <th className="px-5 py-3 font-medium text-right">Jitter</th>
                  <th className="px-5 py-3 font-medium text-right">Duration</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {results.map((r) => (
                  <tr key={r.id} className="hover:bg-[#111C30]/60">
                    <td className="px-5 py-3 font-numeric text-slate-300 whitespace-nowrap">
                      {formatTimestampTime(r.timestamp)}
                    </td>
                    <td className="px-5 py-3 text-slate-300 whitespace-nowrap">
                      {r.scope === 'client_to_server' ? 'Client ↔ Server' : 'Server Outbound'}
                    </td>
                    <td className="px-5 py-3 text-slate-400 font-numeric whitespace-nowrap">{r.testServer}</td>
                    <td className="px-5 py-3 font-numeric text-right text-cyan-300">{r.downloadMbps.toFixed(2)} Mbps</td>
                    <td className="px-5 py-3 font-numeric text-right text-blue-300">{r.uploadMbps.toFixed(2)} Mbps</td>
                    <td className="px-5 py-3 font-numeric text-right text-slate-200">{r.pingMs.toFixed(1)} ms</td>
                    <td className="px-5 py-3 font-numeric text-right text-slate-400">{r.jitterMs.toFixed(1)} ms</td>
                    <td className="px-5 py-3 font-numeric text-right text-slate-400">{r.durationMs} ms</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </div>
  );
}
