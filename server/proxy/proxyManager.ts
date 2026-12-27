import type { ProtocolRuntimeStatus } from '../types.ts';
import type { StateStore } from '../store.ts';
import type { AdBlockEngine } from '../adblock/filterEngine.ts';
import { ConnectionManager } from './connectionManager.ts';
import { SafeDnsResolver } from './dnsCache.ts';
import type { SecurityRateLimiter } from '../security/rateLimiter.ts';
import { safeCompareStrings, verifyPasswordHash } from '../security/auth.ts';
import { HttpProxyServer, type ProxySharedDeps } from './httpProxy.ts';
import { Socks4ProxyServer } from './socks4Proxy.ts';
import { Socks5ProxyServer } from './socks5Proxy.ts';

export class ProxyManager {
  public readonly connectionManager = new ConnectionManager();
  public readonly dnsResolver: SafeDnsResolver;
  private httpProxy: HttpProxyServer;
  private socks4Proxy: Socks4ProxyServer;
  private socks5Proxy: Socks5ProxyServer;
  private bindHost: string;

  constructor(
    private store: StateStore,
    private rateLimiter: SecurityRateLimiter,
    private adblock: AdBlockEngine,
    bindHost = '0.0.0.0',
  ) {
    this.bindHost = bindHost;
    const settings = store.getState().settings;
    this.connectionManager.setMaxConnections(settings.maxConnections);
    this.dnsResolver = new SafeDnsResolver(
      settings.dnsCacheMaxEntries,
      settings.dnsCacheTtlMs,
      settings.allowIpv6,
      settings.dnsFallbackServers,
    );

    const deps: ProxySharedDeps = {
      connectionManager: this.connectionManager,
      dnsResolver: this.dnsResolver,
      rateLimiter: this.rateLimiter,
      adblock: this.adblock,
      verifyProxyCredentials: (username, password) => {
        const auth = this.store.getProxyAuthStatus();
        if (auth.state !== 'configured' || !auth.passwordHash) return false;
        const userOk = safeCompareStrings(username, auth.username);
        const passOk = verifyPasswordHash(password, auth.passwordHash);
        return userOk && passOk;
      },
      verifySocks4UserId: (userId) => {
        const auth = this.store.getProxyAuthStatus();
        if (auth.state !== 'configured') return false;
        return Boolean(userId) && safeCompareStrings(userId, auth.username);
      },
      hasProxyCredentials: () => this.store.getProxyAuthStatus().state === 'configured',
      getProxyAuthState: () => {
        const auth = this.store.getProxyAuthStatus();
        return { state: auth.state, source: auth.source };
      },
      getAllowedPorts: () => this.store.getState().settings.allowedDestinationPorts,
      getTimeouts: () => ({
        connectionTimeoutMs: this.store.getState().settings.connectionTimeoutMs,
        idleTimeoutMs: this.store.getState().settings.idleTimeoutMs,
      }),
      getHttpKeepAlive: () => Boolean(this.store.getState().settings.httpKeepAlive),
    };

    this.httpProxy = new HttpProxyServer(deps);
    this.socks4Proxy = new Socks4ProxyServer(deps);
    this.socks5Proxy = new Socks5ProxyServer(deps);
  }

  applySettings(): void {
    const settings = this.store.getState().settings;
    this.connectionManager.setMaxConnections(settings.maxConnections);
    this.dnsResolver.configure({
      maxEntries: settings.dnsCacheMaxEntries,
      ttlMs: settings.dnsCacheTtlMs,
      allowIpv6: settings.allowIpv6,
      fallbackServers: settings.dnsFallbackServers,
    });
    this.rateLimiter.updateLimits({
      maxRequestsPerWindow: settings.rateLimitMaxPerMinute,
      maxFailedAttempts: settings.bruteForceMaxAttempts,
      lockoutMs: settings.bruteForceLockoutMs,
    });
  }

  async startAll(): Promise<{ ok: boolean; errors: string[] }> {
    this.applySettings();
    const settings = this.store.getState().settings;
    const errors: string[] = [];

    const tasks = [
      { label: 'HTTP/HTTPS CONNECT', fn: () => this.httpProxy.start(settings.httpProxyPort, this.bindHost) },
      { label: 'SOCKS4/4a', fn: () => this.socks4Proxy.start(settings.socks4ProxyPort, this.bindHost) },
      { label: 'SOCKS5', fn: () => this.socks5Proxy.start(settings.socks5ProxyPort, this.bindHost) },
    ];

    for (const task of tasks) {
      try {
        await task.fn();
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        errors.push(`${task.label}: ${msg}`);
      }
    }

    return { ok: errors.length === 0, errors };
  }

  async stopAll(): Promise<void> {
    this.connectionManager.terminateAll();
    await Promise.all([
      this.httpProxy.stop(),
      this.socks4Proxy.stop(),
      this.socks5Proxy.stop(),
    ]);
  }

  async restartAll(): Promise<{ ok: boolean; errors: string[] }> {
    await this.stopAll();
    return this.startAll();
  }

  isAnyRunning(): boolean {
    return (
      this.httpProxy.getStatus().status === 'running' ||
      this.socks4Proxy.getStatus().status === 'running' ||
      this.socks5Proxy.getStatus().status === 'running'
    );
  }

  getProtocolStatuses(displayHost: string): ProtocolRuntimeStatus[] {
    const http = this.httpProxy.getStatus();
    const socks4 = this.socks4Proxy.getStatus();
    const socks5 = this.socks5Proxy.getStatus();
    const httpCounters = this.connectionManager.getBucketCounters('http');
    const s4Counters = this.connectionManager.getBucketCounters('socks4');
    const s5Counters = this.connectionManager.getBucketCounters('socks5');
    const settings = this.store.getState().settings;

    return [
      {
        id: 'http',
        name: 'HTTP / HTTPS CONNECT',
        protocolsSupported: ['http', 'https-connect'],
        port: http.port || settings.httpProxyPort,
        host: displayHost,
        status: http.status,
        activeConnections: this.connectionManager.getActiveCountByBucket('http'),
        totalConnections: httpCounters.totalConnections,
        failedConnections: httpCounters.failedConnections,
        blockedConnections: httpCounters.blockedConnections,
        adblockBlocked: httpCounters.adblockBlocked,
        authFailures: httpCounters.authFailures,
        dnsErrors: httpCounters.dnsErrors,
        timeoutCount: httpCounters.timeoutCount,
        bytesIn: httpCounters.bytesIn,
        bytesOut: httpCounters.bytesOut,
        authMethod: 'Basic Proxy-Authorization',
        lastError: http.lastError,
      },
      {
        id: 'socks4',
        name: 'SOCKS4 / SOCKS4a',
        protocolsSupported: ['socks4', 'socks4a'],
        port: socks4.port || settings.socks4ProxyPort,
        host: displayHost,
        status: socks4.status,
        activeConnections: this.connectionManager.getActiveCountByBucket('socks4'),
        totalConnections: s4Counters.totalConnections,
        failedConnections: s4Counters.failedConnections,
        blockedConnections: s4Counters.blockedConnections,
        adblockBlocked: s4Counters.adblockBlocked,
        authFailures: s4Counters.authFailures,
        dnsErrors: s4Counters.dnsErrors,
        timeoutCount: s4Counters.timeoutCount,
        bytesIn: s4Counters.bytesIn,
        bytesOut: s4Counters.bytesOut,
        authMethod: 'User ID match (configured proxy username)',
        lastError: socks4.lastError,
      },
      {
        id: 'socks5',
        name: 'SOCKS5 (RFC 1928 / 1929)',
        protocolsSupported: ['socks5'],
        port: socks5.port || settings.socks5ProxyPort,
        host: displayHost,
        status: socks5.status,
        activeConnections: this.connectionManager.getActiveCountByBucket('socks5'),
        totalConnections: s5Counters.totalConnections,
        failedConnections: s5Counters.failedConnections,
        blockedConnections: s5Counters.blockedConnections,
        adblockBlocked: s5Counters.adblockBlocked,
        authFailures: s5Counters.authFailures,
        dnsErrors: s5Counters.dnsErrors,
        timeoutCount: s5Counters.timeoutCount,
        bytesIn: s5Counters.bytesIn,
        bytesOut: s5Counters.bytesOut,
        authMethod: 'Username / Password (0x02)',
        lastError: socks5.lastError,
      },
    ];
  }
}
