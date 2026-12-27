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
  adblockBlocked: number;
  authFailures: number;
  dnsErrors: number;
  timeoutCount: number;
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
  validationStatus: 'valid' | 'fallback' | 'invalid';
  lastError?: string | null;
  isRemoteLoaded?: boolean;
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

export interface AdBlockStatistics {
  enabled: boolean;
  failOpen: boolean;
  totalBlockedDomains: number;
  totalCheckedRequests: number;
  totalBlockedRequests: number;
  totalUniqueBlockedDomains: number;
  totalTrackerBlocked: number;
  totalAdvertisingBlocked: number;
  totalMaliciousBlocked: number;
  totalPhishingBlocked: number;
  totalAllowedRequests: number;
  ipLiteralBypassed: number;
  cacheHits: number;
  cacheMisses: number;
  cacheHitRate: number;
  cacheSize: number;
  avgFilterTimeMs: number;
  filterErrorCount: number;
  failOpenCount: number;
  falsePositiveCount: number;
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
  falsePositives: AdBlockFalsePositive[];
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

export interface DiagnosticCheckResult {
  id: string;
  group: 'proxy' | 'network' | 'security' | 'adblock';
  name: string;
  status: 'PASS' | 'FAILED' | 'ERROR';
  responseTimeMs: number;
  detail: string;
  checkedAt: number;
}

export type LogLevel = 'info' | 'warn' | 'error' | 'security';
export type LogCategory = 'proxy' | 'adblock' | 'auth' | 'dns' | 'system' | 'performance' | 'tools';

export interface SystemLogEntry {
  id: string;
  timestamp: number;
  level: LogLevel;
  category: LogCategory;
  message: string;
}

export interface PersistedSessionRecord {
  id: string;
  accessTokenHash: string;
  refreshTokenHash: string;
  role: 'admin';
  label: string;
  userAgent: string;
  ip: string;
  rememberMe: boolean;
  createdAt: number;
  lastSeenAt: number;
  expiresAt: number;
  refreshExpiresAt: number;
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
