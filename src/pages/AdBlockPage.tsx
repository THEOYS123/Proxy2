import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { RefreshCw, ShieldBan } from 'lucide-react';
import { MetricCard } from '../components/MetricCard';
import { api } from '../lib/api';
import { formatTimestampTime } from '../lib/format';
import type { AdBlockCategory, AdBlockConfig, AdBlockStatistics, FilterListSource } from '../types';

const CATEGORY_LABELS: Record<AdBlockCategory, string> = {
  general_ads: 'General Ads',
  banner_ads: 'Banner Ads',
  popup_ads: 'Pop-up Ads',
  video_ads: 'Video Ad Domains',
  tracking: 'Tracking Protection',
  analytics: 'Analytics Tracking',
  malicious: 'Malicious Domains',
  phishing: 'Phishing Protection',
};

interface AdBlockPageProps {
  onStatusChanged: () => void;
}

export function AdBlockPage({ onStatusChanged }: AdBlockPageProps) {
  const [config, setConfig] = useState<AdBlockConfig | null>(null);
  const [lists, setLists] = useState<FilterListSource[]>([]);
  const [stats, setStats] = useState<AdBlockStatistics | null>(null);
  const [loading, setLoading] = useState(true);
  const [toggling, setToggling] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [customBlockText, setCustomBlockText] = useState('');
  const [allowlistText, setAllowlistText] = useState('');
  const [testDomain, setTestDomain] = useState('');
  const [testResult, setTestResult] = useState<string | null>(null);
  const [fpDomain, setFpDomain] = useState('');
  const [fpNote, setFpNote] = useState('');
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await api.getAdBlockStatus();
      setConfig(res.config);
      setLists(res.lists);
      setStats(res.statistics);
      setCustomBlockText(res.config.customBlocklist.join('\n'));
      setAllowlistText(res.config.allowlist.join('\n'));
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleToggleMaster = async () => {
    if (!config) return;
    setToggling(true);
    setNotice(null);
    try {
      const res = await api.toggleAdBlock(!config.enabled);
      setConfig({ ...config, enabled: res.enabled });
      setStats(res.statistics);
      setNotice(
        res.enabled
          ? 'AX AdBlock enabled. Domain filtering is now active inside the proxy engine.'
          : 'AX AdBlock disabled. Proxy traffic bypasses all ad-filter checks with zero overhead.',
      );
      onStatusChanged();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Failed to toggle AdBlock.');
    } finally {
      setToggling(false);
    }
  };

  const handleCategoryToggle = async (category: AdBlockCategory) => {
    if (!config) return;
    const nextCategories = {
      ...config.categories,
      [category]: !config.categories[category],
    };
    const res = await api.updateAdBlockFilters({ categories: nextCategories });
    setConfig(res.config);
    setLists(res.lists);
    setStats(res.statistics);
    onStatusChanged();
  };

  const handleSaveRules = async (e: FormEvent) => {
    e.preventDefault();
    if (!config) return;
    const customBlocklist = customBlockText
      .split(/[\n,]/)
      .map((s) => s.trim())
      .filter(Boolean);
    const allowlist = allowlistText
      .split(/[\n,]/)
      .map((s) => s.trim())
      .filter(Boolean);
    try {
      const res = await api.updateAdBlockFilters({ customBlocklist, allowlist });
      setConfig(res.config);
      setLists(res.lists);
      setStats(res.statistics);
      setCustomBlockText(res.config.customBlocklist.join('\n'));
      setAllowlistText(res.config.allowlist.join('\n'));
      setNotice('Custom blocklist and allowlist saved and indexed.');
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Failed to save rules.');
    }
  };

  const handleRefreshFilters = async () => {
    setRefreshing(true);
    try {
      const res = await api.refreshAdBlockFilters();
      setLists(res.lists);
      setStats(res.statistics);
      setNotice(res.status);
    } finally {
      setRefreshing(false);
    }
  };

  const handleDomainTest = async (e: FormEvent) => {
    e.preventDefault();
    if (!testDomain.trim()) return;
    const res = await api.checkAdBlockDomain(testDomain.trim());
    if (!res.adblockEnabled) {
      setTestResult(`AdBlock is OFF — '${res.decision.domain}' would be ALLOWED.`);
    } else if (res.decision.blocked) {
      setTestResult(`BLOCKED — '${res.decision.domain}' (${res.decision.reason || res.decision.category})`);
    } else {
      setTestResult(`ALLOWED — '${res.decision.domain}' (${res.decision.reason || 'no matching block rule'})`);
    }
  };

  const handleReportFp = async (e: FormEvent) => {
    e.preventDefault();
    if (!fpDomain.trim()) return;
    const res = await api.reportFalsePositive(fpDomain.trim(), fpNote.trim());
    setStats(res.statistics);
    setFpDomain('');
    setFpNote('');
    setNotice('False positive report recorded. Add the domain to Allowlist below to bypass immediately.');
  };

  if (loading || !config || !stats) {
    return <div className="py-12 text-center text-xs text-slate-500">Loading AX AdBlock module...</div>;
  }

  return (
    <div className="space-y-6">
      {/* Master Switch Banner */}
      <section className="flex flex-col gap-4 rounded-lg border border-slate-800/80 bg-[#0D1526] p-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold text-white">AX AdBlock (Optional Module)</h2>
          <p className="mt-1 text-xs text-slate-400 max-w-2xl leading-relaxed">
            Domain-based DNS/proxy filtering without TLS interception. Turning this OFF removes filtering overhead completely while keeping authentication and security protections active. For cosmetic HTTPS page filtering, pair with a standard browser extension.
          </p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            disabled={refreshing}
            onClick={handleRefreshFilters}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#080E1A] px-3 py-2 text-xs font-medium text-slate-200 hover:border-cyan-500/40"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Rebuild lists
          </button>
          <button
            type="button"
            disabled={toggling}
            onClick={handleToggleMaster}
            className={`inline-flex items-center gap-2 rounded-md px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
              config.enabled
                ? 'bg-cyan-500 text-slate-950 hover:bg-cyan-400'
                : 'bg-slate-800 text-slate-200 border border-slate-600 hover:bg-slate-700'
            }`}
          >
            <ShieldBan className="h-3.5 w-3.5" />
            {config.enabled ? 'Turn AdBlock Off' : 'Turn AdBlock On'}
          </button>
        </div>
      </section>

      {notice && (
        <div className="rounded-md border border-cyan-500/25 bg-cyan-500/5 px-4 py-2.5 text-xs text-cyan-200">
          {notice}
        </div>
      )}

      {/* Real Stats */}
      <section className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <MetricCard
          label="Active Signatures"
          value={String(stats.totalBlockedDomains)}
          detail={`${stats.totalCheckedRequests ?? 0} checked`}
          tone="cyan"
        />
        <MetricCard
          label="Blocked Requests"
          value={String(stats.totalBlockedRequests)}
          detail={`${stats.totalUniqueBlockedDomains ?? 0} unique domains`}
        />
        <MetricCard
          label="Ads / Trackers"
          value={`${stats.totalAdvertisingBlocked} / ${stats.totalTrackerBlocked}`}
          detail={`Phishing: ${stats.totalPhishingBlocked ?? 0}`}
        />
        <MetricCard
          label="Cache Hit Rate"
          value={`${stats.cacheHitRate ?? 0}%`}
          detail={`Avg ${stats.avgFilterTimeMs ?? 0} ms`}
          tone="blue"
        />
        <MetricCard
          label="Allowed / IP Skip"
          value={String(stats.totalAllowedRequests)}
          detail={`IP literal: ${stats.ipLiteralBypassed ?? 0} · Fail-open: ${stats.failOpenCount ?? 0}`}
        />
      </section>

      {/* Categories & Domain Test */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <section className="xl:col-span-2 rounded-lg border border-slate-800/80 bg-[#0D1526] overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-800/70">
            <h3 className="text-sm font-semibold text-white">Filter Categories & Attribution</h3>
            <p className="text-xs text-slate-400">Toggle categories independently; sources retain clear upstream license attribution</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800/70 bg-[#09101D] text-slate-400">
                <tr>
                  <th className="px-5 py-3 font-medium">Category</th>
                  <th className="px-5 py-3 font-medium">List Source / License</th>
                  <th className="px-5 py-3 font-medium text-right">Domains</th>
                  <th className="px-5 py-3 font-medium text-right">State</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {lists.map((list) => (
                  <tr key={list.id} className="hover:bg-[#111C30]/50">
                    <td className="px-5 py-3 font-medium text-white whitespace-nowrap">
                      {CATEGORY_LABELS[list.category]}
                    </td>
                    <td className="px-5 py-3 text-slate-400">
                      <div className="truncate max-w-xs">{list.source}</div>
                      <div className="text-[11px] text-slate-500">License: {list.license}</div>
                    </td>
                    <td className="px-5 py-3 font-numeric text-right text-slate-300">{list.domainCount}</td>
                    <td className="px-5 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => handleCategoryToggle(list.category)}
                        className={`rounded px-2.5 py-1 text-[11px] font-medium transition-colors ${
                          list.enabled
                            ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/30'
                            : 'bg-slate-800 text-slate-400 border border-slate-700'
                        }`}
                      >
                        {list.enabled ? 'Enabled' : 'Disabled'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="rounded-lg border border-slate-800/80 bg-[#0D1526] p-5 space-y-5">
          <div>
            <h3 className="text-sm font-semibold text-white">Rule Lookup Tester</h3>
            <p className="mt-1 text-xs text-slate-400">Verify whether a domain would be allowed or blocked right now.</p>
            <form onSubmit={handleDomainTest} className="mt-3 flex gap-2">
              <input
                type="text"
                value={testDomain}
                onChange={(e) => setTestDomain(e.target.value)}
                placeholder="e.g. ads.doubleclick.net"
                aria-label="Test domain against AdBlock"
                className="flex-1 min-w-0 rounded-md border border-slate-700 bg-[#080E1A] px-3 py-2 text-xs font-numeric text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
              />
              <button
                type="submit"
                className="rounded-md bg-blue-600 px-3 py-2 text-xs font-medium text-white hover:bg-blue-500 shrink-0"
              >
                Check
              </button>
            </form>
            {testResult && (
              <p className="mt-2.5 text-xs font-numeric text-cyan-200">{testResult}</p>
            )}
          </div>

          <div className="border-t border-slate-800/70 pt-4">
            <h4 className="text-xs font-semibold text-white mb-2">Recent Blocked Events</h4>
            {stats.recentBlocked.length === 0 ? (
              <p className="text-xs text-slate-500">No domains blocked during this uptime session.</p>
            ) : (
              <ul className="space-y-2 max-h-48 overflow-y-auto text-xs">
                {stats.recentBlocked.slice(0, 12).map((evt, idx) => (
                  <li key={`${evt.timestamp}-${idx}`} className="flex items-center justify-between gap-2 text-slate-300">
                    <span className="font-numeric truncate">{evt.domain}</span>
                    <span className="text-[11px] text-slate-500 shrink-0">
                      {formatTimestampTime(evt.timestamp)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>

      {/* Custom Blocklist / Allowlist */}
      <form onSubmit={handleSaveRules} className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-lg border border-slate-800/80 bg-[#0D1526] p-5">
          <label htmlFor="custom-blocklist" className="block text-sm font-semibold text-white">
            Custom Blocklist
          </label>
          <p className="text-xs text-slate-400 mt-1 mb-3">One domain per line (matches exact domain and subdomains).</p>
          <textarea
            id="custom-blocklist"
            rows={5}
            value={customBlockText}
            onChange={(e) => setCustomBlockText(e.target.value)}
            placeholder="ads.example.com"
            className="w-full rounded-md border border-slate-700 bg-[#080E1A] p-3 font-numeric text-xs text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
          />
        </div>

        <div className="rounded-lg border border-slate-800/80 bg-[#0D1526] p-5 flex flex-col justify-between">
          <div>
            <label htmlFor="custom-allowlist" className="block text-sm font-semibold text-white">
              Allowlist (Highest Priority)
            </label>
            <p className="text-xs text-slate-400 mt-1 mb-3">Domains listed here bypass all AdBlock categories.</p>
            <textarea
              id="custom-allowlist"
              rows={5}
              value={allowlistText}
              onChange={(e) => setAllowlistText(e.target.value)}
              placeholder="github.com"
              className="w-full rounded-md border border-slate-700 bg-[#080E1A] p-3 font-numeric text-xs text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
            />
          </div>
          <div className="mt-4 flex justify-end">
            <button
              type="submit"
              className="rounded-md bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400 transition-colors"
            >
              Save Domain Rules
            </button>
          </div>
        </div>
      </form>

      {/* False Positive Reporting */}
      <section className="rounded-lg border border-slate-800/80 bg-[#0D1526] p-5 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-white">Report False Positive</h3>
            <p className="text-xs text-slate-400">Track legitimately needed sites blocked by mistake ({stats.falsePositiveCount ?? 0} reported).</p>
          </div>
        </div>
        <form onSubmit={handleReportFp} className="flex flex-wrap gap-2">
          <input
            type="text"
            value={fpDomain}
            onChange={(e) => setFpDomain(e.target.value)}
            placeholder="domain.example"
            aria-label="False positive domain"
            className="flex-1 min-w-[180px] rounded-md border border-slate-700 bg-[#080E1A] px-3 py-2 text-xs font-numeric text-white"
          />
          <input
            type="text"
            value={fpNote}
            onChange={(e) => setFpNote(e.target.value)}
            placeholder="Brief note (optional)"
            aria-label="False positive note"
            className="flex-1 min-w-[180px] rounded-md border border-slate-700 bg-[#080E1A] px-3 py-2 text-xs text-white"
          />
          <button
            type="submit"
            className="rounded-md border border-slate-700 bg-[#080E1A] px-4 py-2 text-xs font-medium text-slate-200 hover:border-cyan-500/40"
          >
            Submit Report
          </button>
        </form>
      </section>
    </div>
  );
}
