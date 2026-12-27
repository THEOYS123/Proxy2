import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight, Play, RotateCw, Square } from 'lucide-react';
import { MetricCard } from '../components/MetricCard';
import {
  formatBitsPerSecond,
  formatBytes,
  formatMs,
  formatTimestampTime,
  formatUptime,
} from '../lib/format';
import type { GatewayStatusPayload, NavPage, NetworkSample } from '../types';

interface OverviewPageProps {
  status: GatewayStatusPayload;
  history: NetworkSample[];
  busyAction: string | null;
  onProxyAction: (action: 'start' | 'stop' | 'restart') => void;
  onNavigate: (page: NavPage) => void;
}

export function OverviewPage({
  status,
  history,
  busyAction,
  onProxyAction,
  onNavigate,
}: OverviewPageProps) {
  const { telemetry, traffic, protocols, adblockEnabled, adblockStats } = status;

  const chartData = history.map((s) => ({
    time: formatTimestampTime(s.timestamp),
    downloadKbps: Math.round(s.downloadBps / 1000 * 10) / 10,
    uploadKbps: Math.round(s.uploadBps / 1000 * 10) / 10,
  }));

  return (
    <div className="space-y-6">
      {/* Control Banner */}
      <section className="flex flex-col gap-4 rounded-lg border border-slate-800/80 bg-[#0D1526] p-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
            <span>
              Endpoint: <span className="font-numeric text-slate-200">{status.publicHost}</span>
            </span>
            <span className="text-slate-600" aria-hidden="true">·</span>
            <span>{status.proxyCredentialsConfigured ? 'Authentication active' : 'Proxy credentials not set'}</span>
          </div>
          <h2 className="mt-1 text-xl font-semibold text-white">
            {status.proxyRunning ? 'Gateway listeners are accepting traffic' : 'Gateway listeners are stopped'}
          </h2>
          {!status.proxyCredentialsConfigured && (
            <p className="mt-1.5 text-xs text-amber-300">
              Configure a proxy username and password in Proxy Manager before connecting clients.
            </p>
          )}
          {telemetry.resourceWarning && (
            <p className="mt-1.5 text-xs text-rose-300">
              Resource warning: CPU ({telemetry.cpuPercent}%) or RAM ({telemetry.ramPercent}%) is near capacity.
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {!status.proxyRunning ? (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => onProxyAction('start')}
              className="inline-flex items-center gap-2 rounded-md bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              <Play className="h-3.5 w-3.5" />
              {busyAction === 'start' ? 'Starting...' : 'Start Proxy'}
            </button>
          ) : (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => onProxyAction('stop')}
              className="inline-flex items-center gap-2 rounded-md border border-slate-700 bg-[#080E1A] px-4 py-2 text-xs font-medium text-slate-200 hover:border-rose-500/50 hover:text-rose-200 disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              <Square className="h-3.5 w-3.5" />
              {busyAction === 'stop' ? 'Stopping...' : 'Stop'}
            </button>
          )}
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => onProxyAction('restart')}
            className="inline-flex items-center gap-2 rounded-md border border-slate-700 bg-[#080E1A] px-4 py-2 text-xs font-medium text-slate-200 hover:border-cyan-500/40 hover:text-white disabled:opacity-60 transition-colors whitespace-nowrap"
          >
            <RotateCw className="h-3.5 w-3.5" />
            {busyAction === 'restart' ? 'Restarting...' : 'Restart'}
          </button>
        </div>
      </section>

      {/* Primary KPI Grid */}
      <section className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <MetricCard
          label="Active Connections"
          value={String(telemetry.activeConnections)}
          detail={`${traffic.totalConnections} total handled`}
          tone="cyan"
        />
        <MetricCard
          label="Download Speed"
          value={formatBitsPerSecond(telemetry.downloadBps)}
          detail={`Peak ${formatBitsPerSecond(telemetry.peakDownloadBps)}`}
        />
        <MetricCard
          label="Upload Speed"
          value={formatBitsPerSecond(telemetry.uploadBps)}
          detail={`Peak ${formatBitsPerSecond(telemetry.peakUploadBps)}`}
        />
        <MetricCard
          label="Latency (TCP)"
          value={formatMs(telemetry.tcpConnectAvgMs)}
          detail={`DNS ${formatMs(telemetry.dnsAvgMs)}`}
          tone="blue"
        />
        <MetricCard
          label="AX AdBlock"
          value={adblockEnabled ? 'On' : 'Off'}
          detail={`${adblockStats.totalBlockedRequests} requests blocked`}
          tone={adblockEnabled ? 'cyan' : 'default'}
        />
      </section>

      {/* Live Throughput Chart + Server Resources */}
      <section className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <div className="xl:col-span-2 rounded-lg border border-slate-800/80 bg-[#0D1526] p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4">
            <div>
              <h3 className="text-sm font-semibold text-white">Proxy Throughput (Kbps)</h3>
              <p className="text-xs text-slate-400">Real-time aggregate inbound and outbound traffic</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('monitor')}
              className="inline-flex items-center gap-1 text-xs font-medium text-cyan-400 hover:text-cyan-300"
            >
              Open monitor
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="h-64 w-full">
            {chartData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                  <defs>
                    <linearGradient id="axDlGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#06B6D4" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#06B6D4" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="axUlGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#3B82F6" stopOpacity={0.25} />
                      <stop offset="95%" stopColor="#3B82F6" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke="#1E293B" strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="time" tick={{ fill: '#64748B', fontSize: 11 }} tickLine={false} axisLine={false} minTickGap={24} />
                  <YAxis tick={{ fill: '#64748B', fontSize: 11 }} tickLine={false} axisLine={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#080E1A',
                      border: '1px solid #334155',
                      borderRadius: '6px',
                      fontSize: '12px',
                      color: '#F8FAFC',
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="downloadKbps"
                    name="Download (Kbps)"
                    stroke="#06B6D4"
                    strokeWidth={2}
                    fill="url(#axDlGrad)"
                    isAnimationActive={false}
                  />
                  <Area
                    type="monotone"
                    dataKey="uploadKbps"
                    name="Upload (Kbps)"
                    stroke="#3B82F6"
                    strokeWidth={2}
                    fill="url(#axUlGrad)"
                    isAnimationActive={false}
                  />
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex h-full items-center justify-center text-xs text-slate-500">
                Waiting for first telemetry sample...
              </div>
            )}
          </div>
        </div>

        <div className="rounded-lg border border-slate-800/80 bg-[#0D1526] p-5 flex flex-col justify-between">
          <div>
            <h3 className="text-sm font-semibold text-white">Host Resources</h3>
            <p className="text-xs text-slate-400">
              {telemetry.platform} · {telemetry.arch} · Node {telemetry.nodeVersion}
            </p>

            <dl className="mt-5 space-y-4 text-sm">
              <div className="flex items-center justify-between border-b border-slate-800/70 pb-3">
                <dt className="text-slate-400">CPU Usage</dt>
                <dd className={`font-numeric font-medium ${telemetry.cpuPercent >= 85 ? 'text-rose-300' : 'text-white'}`}>
                  {telemetry.cpuPercent.toFixed(1)}% ({telemetry.cpuCores} cores)
                </dd>
              </div>
              <div className="flex items-center justify-between border-b border-slate-800/70 pb-3">
                <dt className="text-slate-400">RAM Usage</dt>
                <dd className={`font-numeric font-medium ${telemetry.ramPercent >= 88 ? 'text-rose-300' : 'text-white'}`}>
                  {telemetry.ramPercent.toFixed(1)}%
                </dd>
              </div>
              <div className="flex items-center justify-between border-b border-slate-800/70 pb-3">
                <dt className="text-slate-400">Memory Allocated</dt>
                <dd className="font-numeric text-slate-200">
                  {formatBytes(telemetry.ramUsedBytes)} / {formatBytes(telemetry.ramTotalBytes)}
                </dd>
              </div>
              <div className="flex items-center justify-between border-b border-slate-800/70 pb-3">
                <dt className="text-slate-400">Server Uptime</dt>
                <dd className="font-numeric text-slate-200">{formatUptime(telemetry.uptimeSeconds)}</dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-slate-400">Blocked / Errors</dt>
                <dd className="font-numeric text-slate-200">
                  {traffic.blockedConnections} / {traffic.failedConnections}
                </dd>
              </div>
            </dl>
          </div>

          <div className="mt-5 pt-4 border-t border-slate-800/70 flex items-center justify-between text-xs text-slate-400">
            <span>Total transferred</span>
            <span className="font-numeric text-slate-200">
              In {formatBytes(traffic.bytesIn)} · Out {formatBytes(traffic.bytesOut)}
            </span>
          </div>
        </div>
      </section>

      {/* Protocol Listeners Table */}
      <section className="rounded-lg border border-slate-800/80 bg-[#0D1526] overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800/70">
          <div>
            <h3 className="text-sm font-semibold text-white">Proxy Protocol Listeners</h3>
            <p className="text-xs text-slate-400">Live native TCP proxy engines</p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('proxy')}
            className="text-xs font-medium text-cyan-400 hover:text-cyan-300"
          >
            Configure clients
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800/70 bg-[#09101D] text-slate-400">
              <tr>
                <th className="px-5 py-3 font-medium">Protocol</th>
                <th className="px-5 py-3 font-medium">Port</th>
                <th className="px-5 py-3 font-medium">State</th>
                <th className="px-5 py-3 font-medium">Authentication</th>
                <th className="px-5 py-3 font-medium text-right">Active</th>
                <th className="px-5 py-3 font-medium text-right">Total</th>
                <th className="px-5 py-3 font-medium text-right">Traffic</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {protocols.map((proto) => (
                <tr key={proto.id} className="hover:bg-[#111C30]/60 transition-colors">
                  <td className="px-5 py-3 font-medium text-white whitespace-nowrap">{proto.name}</td>
                  <td className="px-5 py-3 font-numeric text-cyan-300">{proto.port}</td>
                  <td className="px-5 py-3 whitespace-nowrap">
                    <span
                      className={
                        proto.status === 'running'
                          ? 'text-cyan-300 font-medium'
                          : proto.status === 'error'
                            ? 'text-rose-300 font-medium'
                            : 'text-slate-400'
                      }
                    >
                      {proto.status === 'running' ? 'Running' : proto.status === 'error' ? 'Error' : 'Stopped'}
                    </span>
                  </td>
                  <td className="px-5 py-3 text-slate-400 whitespace-nowrap">{proto.authMethod}</td>
                  <td className="px-5 py-3 font-numeric text-right text-white">{proto.activeConnections}</td>
                  <td className="px-5 py-3 font-numeric text-right text-slate-300">{proto.totalConnections}</td>
                  <td className="px-5 py-3 font-numeric text-right text-slate-300 whitespace-nowrap">
                    {formatBytes(proto.bytesIn + proto.bytesOut)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
