export type NavPage =
  | 'overview'
  | 'proxy'
  | 'connections'
  | 'monitor'
  | 'speedtest'
  | 'adblock'
  | 'blocklist-manager'
  | 'dns-protection'
  | 'security-center'
  | 'sessions'
  | 'devices'
  | 'tools'
  | 'diagnostics'
  | 'logs'
  | 'performance'
  | 'settings';

export type ProxyProtocol = 'http' | 'https-connect' | 'socks4' | 'socks4a' | 'socks5';
export type ServerState = 'running' | 'stopped' | 'starting' | 'stopping' | 'error';
export type PerformanceMode = 'balanced' | 'performance' | 'max_stability' | 'low_resource';

export type AdBlockCategory =
  | 'general_ads'
  | 'banner_ads'
  | 'popup_ads'
  | 'video_ads'
  | 'tracking'
  | 'analytics'
  | 'malicious'
  | 'phishing';

export interface ProtocolRuntimeStatus {
  id: 'http' | 'socks4' | 'socks5';
  name: string;
  protocolsSupported: ProxyProtocol[];
  port: number;
  host: string;
  status: ServerState;
  activeConnections: number;
  totalConnections: number;
  failedConnections: number;
  blockedConnections: number;
  adblockBlocked?: number;
  authFailures?: number;
  dnsErrors?: number;
  timeoutCount?: number;
  bytesIn: number;
  bytesOut: number;
  authMethod: string;
  lastError: string | null;
}

export interface NetworkSample {
  timestamp: number;
  downloadBps: number;
  uploadBps: number;
  cpuPercent: number;
  ramUsedBytes: number;
  ramTotalBytes: number;
  activeConnections: number;
  latencyMs: number | null;
  dnsAvgMs: number | null;
  eventLoopLagMs?: number | null;
}

export interface TelemetrySnapshot extends NetworkSample {
  avgDownloadBps: number;
  avgUploadBps: number;
  peakDownloadBps: number;
  peakUploadBps: number;
  uptimeSeconds: number;
  nodeVersion: string;
  platform: string;
  arch: string;
  cpuCores: number;
  ramPercent: number;
  processRssBytes?: number;
  processHeapUsedBytes?: number;
  resourceWarning: boolean;
  tcpConnectAvgMs: number | null;
}

export interface AggregateTraffic {
  totalConnections: number;
  failedConnections: number;
  blockedConnections: number;
  adblockBlocked?: number;
  authFailures?: number;
  dnsErrors?: number;
  timeoutCount: number;
  bytesIn: number;
  bytesOut: number;
}

export interface AdBlockRegexRule {
  id: string;
  pattern: string;
  category: AdBlockCategory;
  enabled: boolean;
  note?: string;
}

export interface AdBlockFalsePositive {
  id: string;
  timestamp: number;
  domain: string;
  note: string;
}

export interface AdBlockStatistics {
  enabled: boolean;
  failOpen?: boolean;
  totalBlockedDomains: number;
  totalCheckedRequests?: number;
  totalBlockedRequests: number;
  totalUniqueBlockedDomains?: number;
  totalTrackerBlocked: number;
  totalAdvertisingBlocked: number;
  totalMaliciousBlocked: number;
  totalPhishingBlocked?: number;
  totalAllowedRequests: number;
  ipLiteralBypassed?: number;
  cacheHits?: number;
  cacheMisses?: number;
  cacheHitRate?: number;
  cacheSize?: number;
  avgFilterTimeMs?: number;
  filterErrorCount?: number;
  failOpenCount?: number;
  falsePositiveCount?: number;
  lastFilterUpdate: number;
  filterUpdateStatus: string;
  byCategory: Record<AdBlockCategory, number>;
  recentBlocked: Array<{
    timestamp: number;
    domain: string;
    category: AdBlockCategory | 'custom' | 'regex';
    source: string;
    protocol?: string;
  }>;
  falsePositives?: AdBlockFalsePositive[];
}

export interface AdBlockConfig {
  enabled: boolean;
  autoUpdateEnabled?: boolean;
  autoUpdateIntervalHours?: number;
  decisionCacheMaxEntries?: number;
  failOpen?: boolean;
  categories: Record<AdBlockCategory, boolean>;
  customBlocklist: string[];
  allowlist: string[];
  regexRules?: AdBlockRegexRule[];
  disabledSourceIds?: string[];
  remoteSources?: Array<{
    id: string;
    name: string;
    url: string;
    category: AdBlockCategory;
    enabled: boolean;
  }>;
}

export interface FilterListSource {
  id: string;
  name: string;
  category: AdBlockCategory;
  source: string;
  remoteUrl?: string;
  license: string;
  enabled: boolean;
  domainCount: number;
  lastUpdated: number;
  status: 'active' | 'disabled' | 'updating' | 'error';
  validationStatus?: 'valid' | 'fallback' | 'invalid';
  lastError?: string | null;
  isRemoteLoaded?: boolean;
}

export interface DnsCacheStats {
  entries: number;
  maxEntries: number;
  ttlMs?: number;
  hits?: number;
  misses?: number;
  hitRate?: number;
  evictions?: number;
  errors?: number;
  fallbackUses?: number;
  fallbackServers?: string[];
  avgDnsTimeMs?: number | null;
}

export interface GatewayStatusPayload {
  proxyRunning: boolean;
  publicHost: string;
  usingPublicEnvHost: boolean;
  proxyUsername: string;
  proxyCredentialsConfigured: boolean;
  proxyPasswordRedacted: string;
  protocols: ProtocolRuntimeStatus[];
  telemetry: TelemetrySnapshot;
  traffic: AggregateTraffic;
  performanceMode?: PerformanceMode;
  activeSessionCount?: number;
  security: {
    rateLimiter: { trackedIps: number; lockedIps: number };
    dnsCache: DnsCacheStats;
    allowedDestinationPorts: number[];
    envSecretActive: boolean;
  };
  adblockEnabled: boolean;
  adblockStats: AdBlockStatistics;
}

export interface ActiveConnection {
  id: string;
  protocol: ProxyProtocol;
  clientIp: string;
  clientPort: number;
  targetHost: string;
  targetPort: number;
  resolvedIp: string | null;
  startedAt: number;
  bytesIn: number;
  bytesOut: number;
  dnsTimeMs: number | null;
  tcpConnectMs: number | null;
  state: 'connecting' | 'active' | 'closing';
  username: string;
  dnsFiltered?: boolean;
}

export interface ConnectionHistoryEntry {
  id: string;
  timestamp: number;
  protocol: ProxyProtocol;
  clientIp: string;
  targetHost: string;
  targetPort: number;
  outcome: 'completed' | 'blocked_adblock' | 'blocked_policy' | 'auth_failed' | 'dns_error' | 'error' | 'timeout';
  bytesIn: number;
  bytesOut: number;
  durationMs: number;
  dnsTimeMs: number | null;
  tcpConnectMs: number | null;
  reason?: string;
}

export interface SpeedTestResult {
  id: string;
  timestamp: number;
  downloadMbps: number;
  uploadMbps: number;
  pingMs: number;
  jitterMs: number;
  packetLossPercent: number | null;
  dnsTimeMs: number | null;
  tcpConnectMs: number | null;
  durationMs: number;
  testServer: string;
  bytesDownloaded: number;
  bytesUploaded: number;
  scope: 'client_to_server' | 'server_outbound';
  note?: string;
}

export interface RedirectEvent {
  id: string;
  timestamp: number;
  domain: string;
  sourceDomain?: string;
  reason: string;
  category: 'suspicious' | 'phishing' | 'malware' | 'excessive_redirect' | 'safe';
  action: 'blocked' | 'warned' | 'allowed';
  severity: 'critical' | 'medium' | 'low';
  redirectCount?: number;
}

export interface RedirectCheckResponse {
  domain: string;
  category: RedirectEvent['category'];
  severity: RedirectEvent['severity'];
  action: RedirectEvent['action'];
  allowBypass: boolean;
  reason: string;
  event: RedirectEvent;
}

export interface DiagnosticCheckResult {
  id: string;
  group: 'proxy' | 'network' | 'security' | 'adblock';
  name: string;
  status: 'PASS' | 'FAILED' | 'ERROR';
  responseTimeMs: number;
  detail: string;
  checkedAt: number;
}

export interface GatewaySettings {
  publicHost: string;
  httpProxyPort: number;
  socks4ProxyPort: number;
  socks5ProxyPort: number;
  maxConnections: number;
  connectionTimeoutMs: number;
  idleTimeoutMs: number;
  allowedDestinationPorts: number[];
  rateLimitMaxPerMinute: number;
  bruteForceMaxAttempts: number;
  bruteForceLockoutMs: number;
  dnsCacheMaxEntries: number;
  dnsCacheTtlMs: number;
  dnsFallbackServers?: string[];
  monitoringIntervalMs: number;
  allowIpv6: boolean;
  performanceMode?: PerformanceMode;
  httpKeepAlive?: boolean;
  defaultSessionTtlHours?: number;
}

export interface PublicSessionInfo {
  id: string;
  label: string;
  userAgent: string;
  ip: string;
  rememberMe: boolean;
  createdAt: number;
  lastSeenAt: number;
  expiresAt: number;
  refreshExpiresAt: number;
  current: boolean;
}

export interface SystemLogEntry {
  id: string;
  timestamp: number;
  level: 'info' | 'warn' | 'error' | 'security';
  category: 'proxy' | 'adblock' | 'auth' | 'dns' | 'system' | 'performance' | 'tools';
  message: string;
}

export interface PerformanceProfileSpec {
  id: PerformanceMode;
  label: string;
  description: string;
  settings: {
    maxConnections: number;
    connectionTimeoutMs: number;
    idleTimeoutMs: number;
    dnsCacheMaxEntries: number;
    dnsCacheTtlMs: number;
    monitoringIntervalMs: number;
    rateLimitMaxPerMinute: number;
    httpKeepAlive: boolean;
  };
}

export interface DnsLookupToolResult {
  domain: string;
  resolver: string;
  durationMs: number;
  ipv4: string[];
  ipv6: string[];
  cname: string[];
  ok: boolean;
  error?: string;
}

export interface PublicIpResult {
  ok: boolean;
  ip?: string;
  city?: string;
  region?: string;
  country?: string;
  org?: string;
  source: string;
  durationMs: number;
  error?: string;
}

export interface LocalProxyProbeResult {
  protocol: 'http' | 'socks4' | 'socks5';
  port: number;
  reachable: boolean;
  authEnforced: boolean;
  latencyMs: number;
  detail: string;
}

export interface EcosystemStatusResponse {
  gatewayHost: string;
  ports: { http: number; socks4: number; socks5: number };
  platforms: Array<{
    id: string;
    name: string;
    status: string;
    path: string;
    capabilities: string[];
    note: string;
  }>;
}
