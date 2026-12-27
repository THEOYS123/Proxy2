import crypto from 'node:crypto';
import type net from 'node:net';
import type { ActiveConnection, ConnectionHistoryEntry, ProxyProtocol } from '../types.ts';

interface ManagedConnection {
  meta: ActiveConnection;
  clientSocket: net.Socket;
  targetSocket: net.Socket | null;
}

export interface ProtocolCounters {
  totalConnections: number;
  failedConnections: number;
  blockedConnections: number;
  adblockBlocked: number;
  authFailures: number;
  dnsErrors: number;
  timeoutCount: number;
  bytesIn: number;
  bytesOut: number;
}

const MAX_HISTORY = 150;

export class ConnectionManager {
  private active = new Map<string, ManagedConnection>();
  private history: ConnectionHistoryEntry[] = [];
  private counters: Record<'http' | 'socks4' | 'socks5', ProtocolCounters> = {
    http: this.emptyCounters(),
    socks4: this.emptyCounters(),
    socks5: this.emptyCounters(),
  };
  private recentTcpTimesMs: number[] = [];
  private maxConnections = 200;

  private emptyCounters(): ProtocolCounters {
    return {
      totalConnections: 0,
      failedConnections: 0,
      blockedConnections: 0,
      adblockBlocked: 0,
      authFailures: 0,
      dnsErrors: 0,
      timeoutCount: 0,
      bytesIn: 0,
      bytesOut: 0,
    };
  }

  setMaxConnections(limit: number): void {
    this.maxConnections = limit;
  }

  private bucketFor(protocol: ProxyProtocol): 'http' | 'socks4' | 'socks5' {
    if (protocol === 'http' || protocol === 'https-connect') return 'http';
    if (protocol === 'socks4' || protocol === 'socks4a') return 'socks4';
    return 'socks5';
  }

  private pushHistory(entry: ConnectionHistoryEntry): void {
    this.history.unshift(entry);
    if (this.history.length > MAX_HISTORY) {
      this.history.length = MAX_HISTORY;
    }
  }

  canAccept(): boolean {
    return this.active.size < this.maxConnections;
  }

  getActiveCount(): number {
    return this.active.size;
  }

  getActiveCountByBucket(bucket: 'http' | 'socks4' | 'socks5'): number {
    let count = 0;
    for (const item of this.active.values()) {
      if (this.bucketFor(item.meta.protocol) === bucket) count += 1;
    }
    return count;
  }

  register(params: {
    protocol: ProxyProtocol;
    clientSocket: net.Socket;
    targetHost: string;
    targetPort: number;
    resolvedIp?: string | null;
    dnsTimeMs?: number | null;
    dnsFiltered?: boolean;
    username: string;
  }): ActiveConnection {
    const id = crypto.randomBytes(6).toString('hex');
    const meta: ActiveConnection = {
      id,
      protocol: params.protocol,
      clientIp: params.clientSocket.remoteAddress || 'unknown',
      clientPort: params.clientSocket.remotePort || 0,
      targetHost: params.targetHost,
      targetPort: params.targetPort,
      resolvedIp: params.resolvedIp ?? null,
      startedAt: Date.now(),
      bytesIn: 0,
      bytesOut: 0,
      dnsTimeMs: params.dnsTimeMs ?? null,
      tcpConnectMs: null,
      state: 'connecting',
      username: params.username,
      dnsFiltered: params.dnsFiltered,
    };

    const bucket = this.bucketFor(params.protocol);
    this.counters[bucket].totalConnections += 1;
    this.active.set(id, { meta, clientSocket: params.clientSocket, targetSocket: null });
    return meta;
  }

  attachTarget(id: string, targetSocket: net.Socket, tcpConnectMs: number): void {
    const entry = this.active.get(id);
    if (!entry) return;
    entry.targetSocket = targetSocket;
    entry.meta.tcpConnectMs = tcpConnectMs;
    entry.meta.state = 'active';
    this.recentTcpTimesMs.push(tcpConnectMs);
    if (this.recentTcpTimesMs.length > 100) this.recentTcpTimesMs.shift();
  }

  addBytes(id: string, bytesInDelta: number, bytesOutDelta: number): void {
    const entry = this.active.get(id);
    if (!entry) return;
    const bucket = this.bucketFor(entry.meta.protocol);
    if (bytesInDelta > 0) {
      entry.meta.bytesIn += bytesInDelta;
      this.counters[bucket].bytesIn += bytesInDelta;
    }
    if (bytesOutDelta > 0) {
      entry.meta.bytesOut += bytesOutDelta;
      this.counters[bucket].bytesOut += bytesOutDelta;
    }
  }

  recordFailure(protocol: ProxyProtocol): void {
    this.counters[this.bucketFor(protocol)].failedConnections += 1;
  }

  recordBlocked(protocol: ProxyProtocol): void {
    this.counters[this.bucketFor(protocol)].blockedConnections += 1;
  }

  recordAdBlock(protocol: ProxyProtocol, clientIp: string, targetHost: string, targetPort: number, reason?: string): void {
    const bucket = this.bucketFor(protocol);
    this.counters[bucket].adblockBlocked += 1;
    this.counters[bucket].blockedConnections += 1;
    this.pushHistory({
      id: crypto.randomBytes(5).toString('hex'),
      timestamp: Date.now(),
      protocol,
      clientIp,
      targetHost,
      targetPort,
      outcome: 'blocked_adblock',
      bytesIn: 0,
      bytesOut: 0,
      durationMs: 0,
      dnsTimeMs: null,
      tcpConnectMs: null,
      reason,
    });
  }

  recordAuthFailure(protocol: ProxyProtocol, clientIp?: string): void {
    this.counters[this.bucketFor(protocol)].authFailures += 1;
    this.counters[this.bucketFor(protocol)].blockedConnections += 1;
    if (clientIp) {
      this.pushHistory({
        id: crypto.randomBytes(5).toString('hex'),
        timestamp: Date.now(),
        protocol,
        clientIp,
        targetHost: '(auth)',
        targetPort: 0,
        outcome: 'auth_failed',
        bytesIn: 0,
        bytesOut: 0,
        durationMs: 0,
        dnsTimeMs: null,
        tcpConnectMs: null,
        reason: 'Authentication failed',
      });
    }
  }

  recordDnsError(protocol: ProxyProtocol, clientIp: string, targetHost: string, targetPort: number, reason?: string): void {
    this.counters[this.bucketFor(protocol)].dnsErrors += 1;
    this.pushHistory({
      id: crypto.randomBytes(5).toString('hex'),
      timestamp: Date.now(),
      protocol,
      clientIp,
      targetHost,
      targetPort,
      outcome: 'dns_error',
      bytesIn: 0,
      bytesOut: 0,
      durationMs: 0,
      dnsTimeMs: null,
      tcpConnectMs: null,
      reason,
    });
  }

  recordTimeout(protocol: ProxyProtocol): void {
    this.counters[this.bucketFor(protocol)].timeoutCount += 1;
  }

  remove(id: string, outcome: ConnectionHistoryEntry['outcome'] = 'completed', reason?: string): void {
    const entry = this.active.get(id);
    if (!entry) return;
    this.active.delete(id);
    this.pushHistory({
      id: entry.meta.id,
      timestamp: Date.now(),
      protocol: entry.meta.protocol,
      clientIp: entry.meta.clientIp,
      targetHost: entry.meta.targetHost,
      targetPort: entry.meta.targetPort,
      outcome,
      bytesIn: entry.meta.bytesIn,
      bytesOut: entry.meta.bytesOut,
      durationMs: Math.max(0, Date.now() - entry.meta.startedAt),
      dnsTimeMs: entry.meta.dnsTimeMs,
      tcpConnectMs: entry.meta.tcpConnectMs,
      reason,
    });
  }

  terminate(id: string): boolean {
    const entry = this.active.get(id);
    if (!entry) return false;
    entry.meta.state = 'closing';
    try {
      entry.targetSocket?.destroy();
    } catch {
      // ignore
    }
    try {
      entry.clientSocket.destroy();
    } catch {
      // ignore
    }
    this.remove(id, 'completed', 'Terminated by admin');
    return true;
  }

  terminateAll(): number {
    const count = this.active.size;
    for (const id of Array.from(this.active.keys())) {
      this.terminate(id);
    }
    return count;
  }

  getActiveConnections(): ActiveConnection[] {
    return Array.from(this.active.values())
      .map((item) => ({ ...item.meta }))
      .sort((a, b) => b.startedAt - a.startedAt);
  }

  getHistory(limit = 100): ConnectionHistoryEntry[] {
    return this.history.slice(0, Math.max(1, Math.min(MAX_HISTORY, limit)));
  }

  getBucketCounters(bucket: 'http' | 'socks4' | 'socks5'): ProtocolCounters {
    return { ...this.counters[bucket] };
  }

  getAggregateCounters(): ProtocolCounters {
    const values = Object.values(this.counters);
    return values.reduce(
      (acc, cur) => ({
        totalConnections: acc.totalConnections + cur.totalConnections,
        failedConnections: acc.failedConnections + cur.failedConnections,
        blockedConnections: acc.blockedConnections + cur.blockedConnections,
        adblockBlocked: acc.adblockBlocked + cur.adblockBlocked,
        authFailures: acc.authFailures + cur.authFailures,
        dnsErrors: acc.dnsErrors + cur.dnsErrors,
        timeoutCount: acc.timeoutCount + cur.timeoutCount,
        bytesIn: acc.bytesIn + cur.bytesIn,
        bytesOut: acc.bytesOut + cur.bytesOut,
      }),
      this.emptyCounters(),
    );
  }

  getAverageTcpConnectMs(): number | null {
    if (this.recentTcpTimesMs.length === 0) return null;
    const sum = this.recentTcpTimesMs.reduce((a, b) => a + b, 0);
    return Math.round((sum / this.recentTcpTimesMs.length) * 100) / 100;
  }
}
