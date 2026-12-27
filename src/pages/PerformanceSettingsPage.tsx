import { useCallback, useEffect, useState } from 'react';
import { MetricCard } from '../components/MetricCard';
import { api } from '../lib/api';
import { formatBytes, formatMs } from '../lib/format';
import type { DnsCacheStats, GatewayStatusPayload, PerformanceMode, PerformanceProfileSpec } from '../types';

export function PerformanceSettingsPage({ onUpdated }: { onUpdated: () => void }) {
  const [activeMode, setActiveMode] = useState<PerformanceMode>('balanced');
  const [profiles, setProfiles] = useState<PerformanceProfileSpec[]>([]);
  const [current, setCurrent] = useState<PerformanceProfileSpec['settings'] | null>(null);
  const [dnsCache, setDnsCache] = useState<DnsCacheStats | null>(null);
  const [telemetry, setTelemetry] = useState<GatewayStatusPayload['telemetry'] | null>(null);
  const [applying, setApplying] = useState<PerformanceMode | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await api.getPerformanceProfiles();
    setActiveMode(res.activeMode);
    setProfiles(res.profiles);
    setCurrent(res.currentSettings);
    setDnsCache(res.dnsCache);
    setTelemetry(res.telemetry);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleApply = async (mode: PerformanceMode) => {
    setApplying(mode);
    setNotice(null);
    try {
      await api.setPerformanceMode(mode);
      await load();
      onUpdated();
      setNotice(`Applied '${mode.replace('_', ' ')}' profile to live proxy engine, DNS cache, and telemetry loop.`);
    } finally {
      setApplying(null);
    }
  };

  if (!current || !telemetry || !dnsCache) {
    return <div className="py-12 text-center text-xs text-slate-500">Loading performance metrics...</div>;
  }

  return (
    <div className="space-y-6">
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard
          label="Active Mode"
          value={profiles.find((p) => p.id === activeMode)?.label || activeMode}
          detail={`Max conn: ${current.maxConnections}`}
          tone="cyan"
        />
        <MetricCard
          label="Event Loop Lag"
          value={formatMs(telemetry.eventLoopLagMs ?? 0)}
          detail="Live Node.js monitorEventLoopDelay"
          tone="blue"
        />
        <MetricCard
          label="Process RSS"
          value={formatBytes(telemetry.processRssBytes ?? 0)}
          detail={`Heap: ${formatBytes(telemetry.processHeapUsedBytes ?? 0)}`}
        />
        <MetricCard
          label="DNS Cache Hit Rate"
          value={`${dnsCache.hitRate ?? 0}%`}
          detail={`${dnsCache.entries}/${dnsCache.maxEntries} entries`}
        />
      </section>

      {notice && (
        <div className="rounded-md border border-cyan-500/25 bg-cyan-500/5 px-4 py-2.5 text-xs text-cyan-200">
          {notice}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {profiles.map((profile) => {
          const isActive = profile.id === activeMode;
          return (
            <section
              key={profile.id}
              className={`rounded-lg border p-6 flex flex-col justify-between gap-4 ${
                isActive ? 'border-cyan-500/50 bg-[#101C33]' : 'border-slate-800/80 bg-[#0D1526]'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-base font-semibold text-white">{profile.label}</h3>
                  {isActive && <span className="text-xs font-medium text-cyan-300">Active</span>}
                </div>
                <p className="mt-1.5 text-xs text-slate-400 leading-relaxed">{profile.description}</p>
                <dl className="mt-4 grid grid-cols-2 gap-2.5 text-[11px] font-numeric">
                  <div className="rounded bg-[#080E1A] px-3 py-2 border border-slate-800">
                    <dt className="text-slate-500 font-sans">Max Conns</dt>
                    <dd className="text-white mt-0.5">{profile.settings.maxConnections}</dd>
                  </div>
                  <div className="rounded bg-[#080E1A] px-3 py-2 border border-slate-800">
                    <dt className="text-slate-500 font-sans">DNS Cache</dt>
                    <dd className="text-white mt-0.5">{profile.settings.dnsCacheMaxEntries} / {profile.settings.dnsCacheTtlMs / 1000}s</dd>
                  </div>
                  <div className="rounded bg-[#080E1A] px-3 py-2 border border-slate-800">
                    <dt className="text-slate-500 font-sans">Timeouts</dt>
                    <dd className="text-white mt-0.5">{profile.settings.connectionTimeoutMs / 1000}s / {profile.settings.idleTimeoutMs / 1000}s</dd>
                  </div>
                  <div className="rounded bg-[#080E1A] px-3 py-2 border border-slate-800">
                    <dt className="text-slate-500 font-sans">HTTP Keep-Alive</dt>
                    <dd className="text-white mt-0.5">{profile.settings.httpKeepAlive ? 'Enabled' : 'Disabled'}</dd>
                  </div>
                </dl>
              </div>
              <button
                type="button"
                disabled={isActive || applying !== null}
                onClick={() => handleApply(profile.id)}
                className={`w-full rounded-md px-4 py-2 text-xs font-semibold transition-colors ${
                  isActive
                    ? 'bg-slate-800 text-slate-400 cursor-default'
                    : 'bg-cyan-500 text-slate-950 hover:bg-cyan-400 disabled:opacity-60'
                }`}
              >
                {isActive ? 'Currently Active' : applying === profile.id ? 'Applying...' : `Activate ${profile.label}`}
              </button>
            </section>
          );
        })}
      </div>
    </div>
  );
}
