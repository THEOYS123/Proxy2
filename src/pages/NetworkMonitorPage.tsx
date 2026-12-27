import { useEffect, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { MetricCard } from '../components/MetricCard';
import { api } from '../lib/api';
import {
  formatBitsPerSecond,
  formatBytes,
  formatMs,
  formatTimestampTime,
  formatUptime,
} from '../lib/format';
import type { GatewayStatusPayload, NetworkSample } from '../types';

type HistoryRange = '1m' | '5m' | '1h' | '24h';

interface NetworkMonitorPageProps {
  status: GatewayStatusPayload;
}

export function NetworkMonitorPage({ status }: NetworkMonitorPageProps) {
  const [range, setRange] = useState<HistoryRange>('5m');
  const [samples, setSamples] = useState<NetworkSample[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .getNetworkHistory(range)
      .then((res) => {
        if (!cancelled) setSamples(res.samples);
      })
      .catch(() => {
        // leave existing samples
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [range, status.telemetry.timestamp]);

  const { telemetry, traffic } = status;
  const chartData = samples.map((s) => ({
    time: formatTimestampTime(s.timestamp),
    downloadMbps: Math.round((s.downloadBps / 1_000_000) * 1000) / 1000,
    uploadMbps: Math.round((s.uploadBps / 1_000_000) * 1000) / 1000,
    cpu: s.cpuPercent,
    ramPct: s.ramTotalBytes > 0 ? Math.round((s.ramUsedBytes / s.ramTotalBytes) * 1000) / 10 : 0,
  }));

  return (
    <div className="space-y-6">
      <section className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold text-white">AX Network Monitor</h2>
          <p className="text-xs text-slate-400">
            Host-level metrics reflect this backend server instance. Client-to-server throughput is measured separately in Speed Test.
          </p>
        </div>
        <div className="inline-flex rounded-md bg-[#0D1526] p-1 border border-slate-800 shrink-0">
          {(['1m', '5m', '1h', '24h'] as HistoryRange[]).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setRange(r)}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors ${
                range === r ? 'bg-[#162744] text-cyan-300' : 'text-slate-400 hover:text-white'
              }`}
            >
              {r}
            </button>
          ))}
        </div>
      </section>

      {/* Bandwidth Readouts */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard
          label="Download Speed"
          value={formatBitsPerSecond(telemetry.downloadBps)}
          detail={`Avg ${formatBitsPerSecond(telemetry.avgDownloadBps)} · Peak ${formatBitsPerSecond(telemetry.peakDownloadBps)}`}
          tone="cyan"
        />
        <MetricCard
          label="Upload Speed"
          value={formatBitsPerSecond(telemetry.uploadBps)}
          detail={`Avg ${formatBitsPerSecond(telemetry.avgUploadBps)} · Peak ${formatBitsPerSecond(telemetry.peakUploadBps)}`}
          tone="blue"
        />
        <MetricCard
          label="Incoming Traffic"
          value={formatBytes(traffic.bytesIn)}
          detail="Cumulative upstream → client"
        />
        <MetricCard
          label="Outgoing Traffic"
          value={formatBytes(traffic.bytesOut)}
          detail="Cumulative client → upstream"
        />
      </section>

      {/* Throughput History Chart */}
      <section className="rounded-lg border border-slate-800/80 bg-[#0D1526] p-5">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-sm font-semibold text-white">Bandwidth History ({range})</h3>
          <span className="text-xs text-slate-500 font-numeric">{samples.length} samples</span>
        </div>
        <div className="h-72 w-full">
          {loading && samples.length === 0 ? (
            <div className="flex h-full items-center justify-center text-xs text-slate-500">Loading history...</div>
          ) : chartData.length > 0 ? (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartData} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                <defs>
                  <linearGradient id="monDl" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#06B6D4" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#06B6D4" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="monUl" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#3B82F6" stopOpacity={0.22} />
                    <stop offset="95%" stopColor="#3B82F6" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="#1E293B" strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="time" tick={{ fill: '#64748B', fontSize: 11 }} tickLine={false} axisLine={false} minTickGap={28} />
                <YAxis tick={{ fill: '#64748B', fontSize: 11 }} tickLine={false} axisLine={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#080E1A',
                    border: '1px solid #334155',
                    borderRadius: '6px',
                    fontSize: '12px',
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="downloadMbps"
                  name="Download (Mbps)"
                  stroke="#06B6D4"
                  strokeWidth={2}
                  fill="url(#monDl)"
                  isAnimationActive={false}
                />
                <Area
                  type="monotone"
                  dataKey="uploadMbps"
                  name="Upload (Mbps)"
                  stroke="#3B82F6"
                  strokeWidth={2}
                  fill="url(#monUl)"
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          ) : (
            <div className="flex h-full items-center justify-center text-xs text-slate-500">
              No samples collected for this window yet.
            </div>
          )}
        </div>
      </section>

      {/* Connection Quality & Resource Chart */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <section className="rounded-lg border border-slate-800/80 bg-[#0D1526] p-5">
          <h3 className="text-sm font-semibold text-white mb-4">CPU & Memory Utilization (%)</h3>
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chartData} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                <CartesianGrid stroke="#1E293B" strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="time" tick={{ fill: '#64748B', fontSize: 11 }} tickLine={false} axisLine={false} minTickGap={30} />
                <YAxis domain={[0, 100]} tick={{ fill: '#64748B', fontSize: 11 }} tickLine={false} axisLine={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#080E1A',
                    border: '1px solid #334155',
                    borderRadius: '6px',
                    fontSize: '12px',
                  }}
                />
                <Line type="monotone" dataKey="cpu" name="CPU %" stroke="#06B6D4" strokeWidth={2} dot={false} isAnimationActive={false} />
                <Line type="monotone" dataKey="ramPct" name="RAM %" stroke="#3B82F6" strokeWidth={2} dot={false} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="rounded-lg border border-slate-800/80 bg-[#0D1526] p-5">
          <h3 className="text-sm font-semibold text-white mb-4">Connection Quality & Server State</h3>
          <dl className="divide-y divide-slate-800/70 text-xs">
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-slate-400">DNS Resolution Time (avg)</dt>
              <dd className="font-numeric text-white">{formatMs(telemetry.dnsAvgMs)}</dd>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-slate-400">Upstream TCP Connect Time (avg)</dt>
              <dd className="font-numeric text-white">{formatMs(telemetry.tcpConnectAvgMs)}</dd>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-slate-400">Active / Total Connections</dt>
              <dd className="font-numeric text-white">
                {telemetry.activeConnections} / {traffic.totalConnections}
              </dd>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-slate-400">Connection Errors</dt>
              <dd className="font-numeric text-slate-200">{traffic.failedConnections}</dd>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-slate-400">Timeout Count</dt>
              <dd className="font-numeric text-slate-200">{traffic.timeoutCount}</dd>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-slate-400">Blocked Connections</dt>
              <dd className="font-numeric text-cyan-300">{traffic.blockedConnections}</dd>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-slate-400">Server Uptime</dt>
              <dd className="font-numeric text-slate-200">{formatUptime(telemetry.uptimeSeconds)}</dd>
            </div>
          </dl>
        </section>
      </div>
    </div>
  );
}
