import type { GatewaySettings, PerformanceMode } from './types.ts';

function parseIntEnv(value: string | undefined, fallback: number, min: number, max: number): number {
  if (!value) return fallback;
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) return fallback;
  return parsed;
}

function parsePortList(value: string | undefined, fallback: number[]): number[] {
  if (!value || !value.trim()) return fallback;
  const ports = value
    .split(',')
    .map((p) => Number.parseInt(p.trim(), 10))
    .filter((p) => Number.isFinite(p) && p >= 1 && p <= 65535);
  return ports.length > 0 ? Array.from(new Set(ports)).sort((a, b) => a - b) : fallback;
}

function parseServerList(value: string | undefined, fallback: string[]): string[] {
  if (!value || !value.trim()) return fallback;
  const servers = value
    .split(',')
    .map((s) => s.trim())
    .filter((s) => /^[0-9a-fA-F.:]+$/.test(s) && s.length <= 64);
  return servers.length > 0 ? Array.from(new Set(servers)).slice(0, 6) : fallback;
}

export const DEFAULT_ALLOWED_PORTS = [
  80, 443, 8080, 8443, 8000, 8888, 21, 53, 123, 587, 993, 995, 5222, 5228,
];

export const DEFAULT_DNS_FALLBACKS = ['1.1.1.1', '8.8.8.8', '9.9.9.9'];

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

export const PERFORMANCE_PROFILES: Record<PerformanceMode, PerformanceProfileSpec> = {
  balanced: {
    id: 'balanced',
    label: 'Balanced',
    description: 'Recommended equilibrium for Railway standard containers (good speed with modest memory).',
    settings: {
      maxConnections: 200,
      connectionTimeoutMs: 15000,
      idleTimeoutMs: 60000,
      dnsCacheMaxEntries: 500,
      dnsCacheTtlMs: 60_000,
      monitoringIntervalMs: 2000,
      rateLimitMaxPerMinute: 180,
      httpKeepAlive: true,
    },
  },
  performance: {
    id: 'performance',
    label: 'Performance',
    description: 'Larger DNS cache, higher concurrency cap, faster timeouts, and persistent upstream HTTP keep-alive.',
    settings: {
      maxConnections: 400,
      connectionTimeoutMs: 10000,
      idleTimeoutMs: 90000,
      dnsCacheMaxEntries: 2000,
      dnsCacheTtlMs: 300_000,
      monitoringIntervalMs: 2000,
      rateLimitMaxPerMinute: 360,
      httpKeepAlive: true,
    },
  },
  max_stability: {
    id: 'max_stability',
    label: 'Maximum Stability',
    description: 'Conservative timeouts, stricter per-IP rate limiting, and resilient socket lifecycle for long sessions.',
    settings: {
      maxConnections: 150,
      connectionTimeoutMs: 25000,
      idleTimeoutMs: 120000,
      dnsCacheMaxEntries: 800,
      dnsCacheTtlMs: 120_000,
      monitoringIntervalMs: 3000,
      rateLimitMaxPerMinute: 120,
      httpKeepAlive: false,
    },
  },
  low_resource: {
    id: 'low_resource',
    label: 'Low Resource',
    description: 'Minimizes RAM, DNS cache footprint, and telemetry frequency for tight free/hobby containers.',
    settings: {
      maxConnections: 80,
      connectionTimeoutMs: 12000,
      idleTimeoutMs: 35000,
      dnsCacheMaxEntries: 150,
      dnsCacheTtlMs: 45_000,
      monitoringIntervalMs: 5000,
      rateLimitMaxPerMinute: 100,
      httpKeepAlive: false,
    },
  },
};

export interface EnvConfig {
  apiPort: number;
  isProduction: boolean;
  isRailway: boolean;
  publicHost: string;
  proxyBindHost: string;
  frontendOrigin: string;
  adminSecret: string;
  proxyUsernameEnv: string;
  proxyPasswordHashEnv: string;
  adblockEnabledEnv: boolean | null;
  adblockAutoUpdateEnv: boolean;
  sessionDefaultTtlHours: number;
  explicitHttpProxyPort: boolean;
  explicitSocks4ProxyPort: boolean;
  explicitSocks5ProxyPort: boolean;
  dataDir: string;
  defaultSettings: GatewaySettings;
}

export function loadEnvConfig(): EnvConfig {
  const apiPort = parseIntEnv(process.env.PORT, 3000, 1, 65535);
  const isProduction = process.env.NODE_ENV?.trim().toLowerCase() === 'production';
  const isRailway = Boolean(
    process.env.RAILWAY_ENVIRONMENT ||
      process.env.RAILWAY_PROJECT_ID ||
      process.env.RAILWAY_SERVICE_ID ||
      process.env.RAILWAY_PUBLIC_DOMAIN,
  );
  const publicHost =
    process.env.PUBLIC_PROXY_HOST?.trim() ||
    process.env.RAILWAY_TCP_PROXY_DOMAIN?.trim() ||
    process.env.RAILWAY_PUBLIC_DOMAIN?.trim() ||
    '';

  const adblockEnvRaw = process.env.ADBLOCK_ENABLED?.trim().toLowerCase();
  const adblockEnabledEnv =
    adblockEnvRaw === 'true' ? true : adblockEnvRaw === 'false' ? false : null;

  const adblockAutoUpdateEnv = process.env.ADBLOCK_AUTO_UPDATE?.trim().toLowerCase() === 'true';
  const sessionDefaultTtlHours = parseIntEnv(process.env.SESSION_DEFAULT_TTL_HOURS, 168, 1, 720);

  return {
    apiPort,
    isProduction,
    isRailway,
    publicHost,
    proxyBindHost: process.env.PROXY_BIND_HOST?.trim() || '0.0.0.0',
    frontendOrigin: process.env.FRONTEND_ORIGIN?.trim() || '',
    adminSecret: process.env.ADMIN_SECRET?.trim() || '',
    proxyUsernameEnv: process.env.PROXY_USERNAME?.trim() || '',
    proxyPasswordHashEnv: process.env.PROXY_PASSWORD_HASH?.trim() || '',
    adblockEnabledEnv,
    adblockAutoUpdateEnv,
    sessionDefaultTtlHours,
    explicitHttpProxyPort: Boolean(process.env.HTTP_PROXY_PORT?.trim()),
    explicitSocks4ProxyPort: Boolean(process.env.SOCKS4_PROXY_PORT?.trim()),
    explicitSocks5ProxyPort: Boolean(process.env.SOCKS5_PROXY_PORT?.trim()),
    dataDir: process.env.DATA_DIR?.trim() || '',
    defaultSettings: {
      publicHost,
      httpProxyPort: parseIntEnv(process.env.HTTP_PROXY_PORT, 10808, 1024, 65535),
      socks4ProxyPort: parseIntEnv(process.env.SOCKS4_PROXY_PORT, 10804, 1024, 65535),
      socks5ProxyPort: parseIntEnv(process.env.SOCKS5_PROXY_PORT, 10805, 1024, 65535),
      maxConnections: parseIntEnv(process.env.MAX_CONNECTIONS, 200, 5, 5000),
      connectionTimeoutMs: parseIntEnv(process.env.CONNECTION_TIMEOUT, 15000, 1000, 120000),
      idleTimeoutMs: parseIntEnv(process.env.IDLE_TIMEOUT, 60000, 5000, 600000),
      allowedDestinationPorts: parsePortList(
        process.env.ALLOWED_DESTINATION_PORTS,
        DEFAULT_ALLOWED_PORTS,
      ),
      rateLimitMaxPerMinute: parseIntEnv(process.env.RATE_LIMIT_PER_MIN, 180, 10, 5000),
      bruteForceMaxAttempts: parseIntEnv(process.env.BRUTE_FORCE_MAX_ATTEMPTS, 8, 3, 50),
      bruteForceLockoutMs: parseIntEnv(process.env.BRUTE_FORCE_LOCKOUT_MS, 5 * 60 * 1000, 10000, 3600000),
      dnsCacheMaxEntries: parseIntEnv(process.env.DNS_CACHE_MAX_ENTRIES, 500, 50, 10000),
      dnsCacheTtlMs: parseIntEnv(process.env.DNS_CACHE_TTL_MS, 60_000, 5_000, 3_600_000),
      dnsFallbackServers: parseServerList(process.env.DNS_FALLBACK_SERVERS, DEFAULT_DNS_FALLBACKS),
      monitoringIntervalMs: 2000,
      allowIpv6: true,
      performanceMode: 'balanced',
      httpKeepAlive: true,
      defaultSessionTtlHours: sessionDefaultTtlHours,
    },
  };
}
