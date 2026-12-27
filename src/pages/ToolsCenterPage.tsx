import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../lib/api';
import { formatTimestampTime } from '../lib/format';
import type {
  ConnectionHistoryEntry,
  DnsLookupToolResult,
  GatewayStatusPayload,
  LocalProxyProbeResult,
  PublicIpResult,
} from '../types';

export function ToolsCenterPage({ status }: { status: GatewayStatusPayload }) {
  const [dnsDomain, setDnsDomain] = useState('example.com');
  const [dnsResult, setDnsResult] = useState<DnsLookupToolResult | null>(null);
  const [dnsLoading, setDnsLoading] = useState(false);

  const [ipResult, setIpResult] = useState<PublicIpResult | null>(null);
  const [ipLoading, setIpLoading] = useState(false);

  const [probes, setProbes] = useState<LocalProxyProbeResult[]>([]);
  const [probeLoading, setProbeLoading] = useState(false);

  const [adDomain, setAdDomain] = useState('ads.doubleclick.net');
  const [adDecision, setAdDecision] = useState<string | null>(null);

  const [blText, setBlText] = useState('0.0.0.0 ads.example.com\n||tracker.example.org^\n# comment');
  const [blResult, setBlResult] = useState<{
    validDomainsCount: number;
    validLines: number;
    invalidLines: number;
    commentLines: number;
    sample: string[];
  } | null>(null);

  const [history, setHistory] = useState<ConnectionHistoryEntry[]>([]);

  useEffect(() => {
    api.getConnectionHistory(40).then((r) => setHistory(r.history)).catch(() => {});
  }, []);

  const handleDns = async (e: FormEvent) => {
    e.preventDefault();
    setDnsLoading(true);
    try {
      setDnsResult(await api.dnsLookup(dnsDomain.trim()));
    } finally {
      setDnsLoading(false);
    }
  };

  const handleIpCheck = async () => {
    setIpLoading(true);
    try {
      setIpResult(await api.checkPublicIp());
    } finally {
      setIpLoading(false);
    }
  };

  const handleProbe = async () => {
    setProbeLoading(true);
    try {
      const res = await api.probeLocalProxies();
      setProbes(res.results);
    } finally {
      setProbeLoading(false);
    }
  };

  const handleAdCheck = async (e: FormEvent) => {
    e.preventDefault();
    const res = await api.checkAdBlockDomain(adDomain.trim());
    setAdDecision(
      !res.adblockEnabled
        ? `AdBlock is OFF — '${res.decision.domain}' would be allowed.`
        : res.decision.blocked
          ? `BLOCKED — '${res.decision.domain}' (${res.decision.reason || res.decision.category})`
          : `ALLOWED — '${res.decision.domain}' (${res.decision.reason || 'no rule matched'})`,
    );
  };

  const handleValidateBl = async (e: FormEvent) => {
    e.preventDefault();
    setBlResult(await api.validateBlocklist(blText));
  };

  return (
    <div className="space-y-6">
      <section className="rounded-lg border border-slate-800/80 bg-[#0D1526] p-6">
        <h2 className="text-lg font-semibold text-white">Advanced Network Tools Center</h2>
        <p className="mt-1 text-xs text-slate-400">
          Every tool executes real live probes on the gateway backend (no simulated values). Endpoint:{' '}
          <span className="font-numeric text-cyan-300">{status.publicHost}</span>
        </p>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Proxy Protocol Probe */}
        <section className="rounded-lg border border-slate-800/80 bg-[#0D1526] p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-white">HTTP / SOCKS4 / SOCKS5 Probe</h3>
              <p className="text-xs text-slate-400">Verifies listener reachability and auth enforcement</p>
            </div>
            <button
              type="button"
              disabled={probeLoading}
              onClick={handleProbe}
              className="rounded-md bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-60"
            >
              {probeLoading ? 'Probing...' : 'Run Probe'}
            </button>
          </div>
          {probes.length > 0 && (
            <div className="space-y-2 text-xs">
              {probes.map((p) => (
                <div key={p.protocol} className="rounded border border-slate-800 bg-[#080E1A] p-3">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-white uppercase">{p.protocol} :{p.port}</span>
                    <span className={p.reachable && p.authEnforced ? 'text-cyan-300' : 'text-amber-300'}>
                      {p.latencyMs} ms
                    </span>
                  </div>
                  <p className="mt-1 text-slate-400">{p.detail}</p>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Server Public IP Check */}
        <section className="rounded-lg border border-slate-800/80 bg-[#0D1526] p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-white">Gateway Outbound Public IP</h3>
              <p className="text-xs text-slate-400">Live lookup via ipinfo.io from this server</p>
            </div>
            <button
              type="button"
              disabled={ipLoading}
              onClick={handleIpCheck}
              className="rounded-md bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-60"
            >
              {ipLoading ? 'Checking...' : 'Check IP'}
            </button>
          </div>
          {ipResult && (
            <div className="rounded border border-slate-800 bg-[#080E1A] p-3 text-xs space-y-1">
              {ipResult.ok ? (
                <>
                  <div className="font-numeric text-base text-cyan-300">{ipResult.ip}</div>
                  <div className="text-slate-300">
                    {[ipResult.city, ipResult.region, ipResult.country].filter(Boolean).join(', ')}
                  </div>
                  <div className="text-slate-400">{ipResult.org} · {ipResult.durationMs} ms</div>
                </>
              ) : (
                <div className="text-rose-300">{ipResult.error}</div>
              )}
            </div>
          )}
        </section>

        {/* DNS Lookup Tool */}
        <section className="rounded-lg border border-slate-800/80 bg-[#0D1526] p-5 space-y-3">
          <h3 className="text-sm font-semibold text-white">DNS Lookup Tool</h3>
          <form onSubmit={handleDns} className="flex gap-2">
            <input
              type="text"
              value={dnsDomain}
              onChange={(e) => setDnsDomain(e.target.value)}
              placeholder="example.com"
              className="flex-1 rounded-md border border-slate-700 bg-[#080E1A] px-3 py-2 text-xs font-numeric text-white"
            />
            <button
              type="submit"
              disabled={dnsLoading}
              className="rounded-md bg-cyan-500 px-3.5 py-2 text-xs font-semibold text-slate-950"
            >
              {dnsLoading ? '...' : 'Lookup'}
            </button>
          </form>
          {dnsResult && (
            <pre className="rounded border border-slate-800 bg-[#080E1A] p-3 font-numeric text-[11px] text-slate-200 overflow-x-auto">
              {dnsResult.ok
                ? `Resolver: ${dnsResult.resolver} (${dnsResult.durationMs} ms)\nIPv4: ${dnsResult.ipv4.join(', ') || '—'}\nIPv6: ${dnsResult.ipv6.join(', ') || '—'}\nCNAME: ${dnsResult.cname.join(', ') || '—'}`
                : `Error: ${dnsResult.error}`}
            </pre>
          )}
        </section>

        {/* Blocked Domain Checker */}
        <section className="rounded-lg border border-slate-800/80 bg-[#0D1526] p-5 space-y-3">
          <h3 className="text-sm font-semibold text-white">Blocked Domain Checker</h3>
          <form onSubmit={handleAdCheck} className="flex gap-2">
            <input
              type="text"
              value={adDomain}
              onChange={(e) => setAdDomain(e.target.value)}
              placeholder="ads.doubleclick.net"
              className="flex-1 rounded-md border border-slate-700 bg-[#080E1A] px-3 py-2 text-xs font-numeric text-white"
            />
            <button type="submit" className="rounded-md bg-blue-600 px-3.5 py-2 text-xs font-medium text-white">
              Check
            </button>
          </form>
          {adDecision && <p className="text-xs font-numeric text-cyan-200">{adDecision}</p>}
        </section>
      </div>

      {/* Blocklist Validator */}
      <section className="rounded-lg border border-slate-800/80 bg-[#0D1526] p-5 space-y-3">
        <h3 className="text-sm font-semibold text-white">Blocklist / Hosts Syntax Validator</h3>
        <form onSubmit={handleValidateBl} className="space-y-3">
          <textarea
            rows={4}
            value={blText}
            onChange={(e) => setBlText(e.target.value)}
            className="w-full rounded-md border border-slate-700 bg-[#080E1A] p-3 font-numeric text-xs text-white"
          />
          <button type="submit" className="rounded-md bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950">
            Validate Rules
          </button>
        </form>
        {blResult && (
          <div className="rounded border border-slate-800 bg-[#080E1A] p-3 text-xs text-slate-300 space-y-1">
            <div>
              Valid unique domains: <span className="font-numeric text-cyan-300">{blResult.validDomainsCount}</span> · Invalid lines: <span className="font-numeric text-amber-300">{blResult.invalidLines}</span> · Comments: <span className="font-numeric">{blResult.commentLines}</span>
            </div>
            {blResult.sample.length > 0 && (
              <div className="font-numeric text-[11px] text-slate-400">Sample: {blResult.sample.join(', ')}</div>
            )}
          </div>
        )}
      </section>

      {/* Connection History */}
      <section className="rounded-lg border border-slate-800/80 bg-[#0D1526] overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800/70">
          <h3 className="text-sm font-semibold text-white">Recent Connection History ({history.length})</h3>
        </div>
        {history.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-500">No connection events recorded yet.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800/70 bg-[#09101D] text-slate-400">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Time</th>
                  <th className="px-4 py-2.5 font-medium">Protocol</th>
                  <th className="px-4 py-2.5 font-medium">Destination</th>
                  <th className="px-4 py-2.5 font-medium">Outcome</th>
                  <th className="px-4 py-2.5 font-medium text-right">Duration</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {history.slice(0, 25).map((h) => (
                  <tr key={h.id}>
                    <td className="px-4 py-2 font-numeric text-slate-400">{formatTimestampTime(h.timestamp)}</td>
                    <td className="px-4 py-2 uppercase text-slate-300">{h.protocol}</td>
                    <td className="px-4 py-2 font-numeric text-white">{h.targetHost}:{h.targetPort}</td>
                    <td className="px-4 py-2 text-cyan-300">{h.outcome}</td>
                    <td className="px-4 py-2 font-numeric text-right text-slate-400">{h.durationMs} ms</td>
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
