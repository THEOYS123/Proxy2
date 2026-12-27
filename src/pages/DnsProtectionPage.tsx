import { useState, type FormEvent } from 'react';
import { Trash2 } from 'lucide-react';
import { MetricCard } from '../components/MetricCard';
import { api } from '../lib/api';
import { formatMs } from '../lib/format';
import type { DnsLookupToolResult, GatewayStatusPayload } from '../types';

export function DnsProtectionPage({
  status,
  onReload,
}: {
  status: GatewayStatusPayload;
  onReload: () => void;
}) {
  const dns = status.security.dnsCache;
  const [domain, setDomain] = useState('example.com');
  const [results, setResults] = useState<DnsLookupToolResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const handleClearCache = async () => {
    await api.clearDnsCache();
    setNotice('DNS cache cleared. Subsequent lookups will resolve fresh records.');
    onReload();
  };

  const handleCompare = async (e: FormEvent) => {
    e.preventDefault();
    if (!domain.trim()) return;
    setLoading(true);
    setNotice(null);
    try {
      const res = await api.dnsCompare(domain.trim());
      setResults(res.results);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Comparison failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <section className="flex flex-col gap-4 rounded-lg border border-slate-800/80 bg-[#0D1526] p-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold text-white">DNS Protection & Bounded LRU Cache</h2>
          <p className="mt-1 text-xs text-slate-400 max-w-2xl">
            Every proxy hostname lookup passes SSRF and DNS rebinding checks before connecting. Raw IP literals (e.g. direct IP SOCKS4/SOCKS5 requests) are tracked separately and never falsely counted as DNS-filtered.
          </p>
        </div>
        <button
          type="button"
          onClick={handleClearCache}
          className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#080E1A] px-3.5 py-2 text-xs font-medium text-slate-200 hover:border-cyan-500/40 shrink-0"
        >
          <Trash2 className="h-3.5 w-3.5" /> Clear DNS Cache
        </button>
      </section>

      {notice && (
        <div className="rounded-md border border-cyan-500/25 bg-cyan-500/5 px-4 py-2.5 text-xs text-cyan-200">
          {notice}
        </div>
      )}

      <section className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <MetricCard
          label="Cached Entries"
          value={`${dns.entries} / ${dns.maxEntries}`}
          detail={`TTL ${Math.round((dns.ttlMs ?? 60000) / 1000)}s`}
          tone="cyan"
        />
        <MetricCard label="Cache Hit Rate" value={`${dns.hitRate ?? 0}%`} detail={`${dns.hits ?? 0} hits · ${dns.misses ?? 0} misses`} />
        <MetricCard label="Avg DNS Time" value={formatMs(dns.avgDnsTimeMs ?? status.telemetry.dnsAvgMs)} tone="blue" />
        <MetricCard label="Evictions" value={String(dns.evictions ?? 0)} detail="Bounded LRU policy" />
        <MetricCard label="DNS Errors" value={String(dns.errors ?? 0)} detail={`Fallback uses: ${dns.fallbackUses ?? 0}`} />
      </section>

      <section className="rounded-lg border border-slate-800/80 bg-[#0D1526] p-5 space-y-4">
        <div>
          <h3 className="text-sm font-semibold text-white">Resolver Comparison & Leak Check</h3>
          <p className="text-xs text-slate-400">
            Compares system DNS against configured fallback servers ({(dns.fallbackServers ?? ['1.1.1.1', '8.8.8.8']).join(', ')}).
          </p>
        </div>
        <form onSubmit={handleCompare} className="flex flex-wrap gap-2">
          <input
            type="text"
            value={domain}
            onChange={(e) => setDomain(e.target.value)}
            placeholder="example.com"
            aria-label="Domain for DNS resolver comparison"
            className="flex-1 min-w-[200px] rounded-md border border-slate-700 bg-[#080E1A] px-3 py-2 text-xs font-numeric text-white"
          />
          <button
            type="submit"
            disabled={loading}
            className="rounded-md bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-60"
          >
            {loading ? 'Querying...' : 'Compare Resolvers'}
          </button>
        </form>

        {results.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800/70 bg-[#09101D] text-slate-400">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Resolver</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                  <th className="px-4 py-2.5 font-medium">IPv4 / IPv6</th>
                  <th className="px-4 py-2.5 font-medium text-right">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {results.map((r, i) => (
                  <tr key={`${r.resolver}-${i}`}>
                    <td className="px-4 py-2.5 font-numeric text-white">{r.resolver}</td>
                    <td className="px-4 py-2.5">{r.ok ? <span className="text-cyan-300">OK</span> : <span className="text-rose-300">{r.error || 'ERR'}</span>}</td>
                    <td className="px-4 py-2.5 font-numeric text-slate-300">
                      {[...r.ipv4, ...r.ipv6].slice(0, 4).join(', ') || '—'}
                    </td>
                    <td className="px-4 py-2.5 font-numeric text-right text-slate-300">{r.durationMs} ms</td>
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
