import { useCallback, useEffect, useState } from 'react';
import { Search, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import { formatBytes, formatMs, formatTimestampTime } from '../lib/format';
import type { ActiveConnection } from '../types';

export function ConnectionsPage() {
  const [connections, setConnections] = useState<ActiveConnection[]>([]);
  const [maxConnections, setMaxConnections] = useState(200);
  const [search, setSearch] = useState('');
  const [protoFilter, setProtoFilter] = useState<'all' | 'http' | 'https-connect' | 'socks4' | 'socks4a' | 'socks5'>('all');
  const [loading, setLoading] = useState(true);

  const loadConnections = useCallback(async () => {
    try {
      const res = await api.getConnections();
      setConnections(res.connections);
      setMaxConnections(res.maxConnections);
    } catch {
      // ignore transient errors
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadConnections();
    const timer = setInterval(() => void loadConnections(), 3000);
    return () => clearInterval(timer);
  }, [loadConnections]);

  const handleTerminate = async (id: string) => {
    try {
      await api.terminateConnection(id);
      setConnections((prev) => prev.filter((c) => c.id !== id));
    } catch {
      // ignore
    }
  };

  const filtered = connections.filter((c) => {
    if (protoFilter !== 'all' && c.protocol !== protoFilter) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      return (
        c.targetHost.toLowerCase().includes(q) ||
        c.clientIp.toLowerCase().includes(q) ||
        c.username.toLowerCase().includes(q)
      );
    }
    return true;
  });

  return (
    <div className="space-y-6">
      <section className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold text-white">Active Connections</h2>
          <p className="text-xs text-slate-400">
            <span className="font-numeric text-cyan-300">{connections.length}</span> active out of{' '}
            <span className="font-numeric">{maxConnections}</span> max concurrent sockets.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="h-3.5 w-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter host, IP, user"
              aria-label="Filter connections"
              className="rounded-md border border-slate-700 bg-[#0D1526] pl-8 pr-3 py-1.5 text-xs text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
            />
          </div>
          <select
            aria-label="Filter by protocol"
            value={protoFilter}
            onChange={(e) => setProtoFilter(e.target.value as typeof protoFilter)}
            className="rounded-md border border-slate-700 bg-[#0D1526] px-3 py-1.5 text-xs text-slate-200 focus:border-cyan-500 focus:outline-none"
          >
            <option value="all">All protocols</option>
            <option value="http">HTTP</option>
            <option value="https-connect">HTTPS CONNECT</option>
            <option value="socks4">SOCKS4</option>
            <option value="socks4a">SOCKS4a</option>
            <option value="socks5">SOCKS5</option>
          </select>
        </div>
      </section>

      <section className="rounded-lg border border-slate-800/80 bg-[#0D1526] overflow-hidden">
        <div className="overflow-x-auto">
          {loading ? (
            <div className="px-5 py-12 text-center text-xs text-slate-500">Loading active sockets...</div>
          ) : filtered.length === 0 ? (
            <div className="px-5 py-14 text-center text-xs text-slate-500">
              No active proxy connections right now. Connect a client through HTTP, SOCKS4/4a, or SOCKS5 to inspect live sessions.
            </div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800/70 bg-[#09101D] text-slate-400">
                <tr>
                  <th className="px-5 py-3 font-medium">Started</th>
                  <th className="px-5 py-3 font-medium">Protocol</th>
                  <th className="px-5 py-3 font-medium">Client</th>
                  <th className="px-5 py-3 font-medium">Destination</th>
                  <th className="px-5 py-3 font-medium">User</th>
                  <th className="px-5 py-3 font-medium text-right">DNS / TCP</th>
                  <th className="px-5 py-3 font-medium text-right">In / Out</th>
                  <th className="px-5 py-3 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {filtered.map((c) => (
                  <tr key={c.id} className="hover:bg-[#111C30]/60">
                    <td className="px-5 py-3 font-numeric text-slate-400 whitespace-nowrap">
                      {formatTimestampTime(c.startedAt)}
                    </td>
                    <td className="px-5 py-3 font-numeric text-cyan-300 uppercase whitespace-nowrap">
                      {c.protocol}
                    </td>
                    <td className="px-5 py-3 font-numeric text-slate-300 whitespace-nowrap">
                      {c.clientIp}:{c.clientPort}
                    </td>
                    <td className="px-5 py-3 font-numeric text-white whitespace-nowrap">
                      {c.targetHost}:{c.targetPort}
                    </td>
                    <td className="px-5 py-3 text-slate-300 whitespace-nowrap">{c.username}</td>
                    <td className="px-5 py-3 font-numeric text-right text-slate-400 whitespace-nowrap">
                      {formatMs(c.dnsTimeMs)} / {formatMs(c.tcpConnectMs)}
                    </td>
                    <td className="px-5 py-3 font-numeric text-right text-slate-200 whitespace-nowrap">
                      {formatBytes(c.bytesIn)} / {formatBytes(c.bytesOut)}
                    </td>
                    <td className="px-5 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => handleTerminate(c.id)}
                        aria-label={`Disconnect ${c.targetHost}`}
                        className="inline-flex items-center gap-1 rounded border border-slate-700 px-2 py-1 text-[11px] text-slate-300 hover:border-rose-500/50 hover:text-rose-200"
                      >
                        <Trash2 className="h-3 w-3" /> Close
                      </button>
                    </td>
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
