import dns from 'node:dns/promises';
import net from 'node:net';
import { isBlockedIp, normalizeHostInput, validateDestinationHost } from '../security/ipGuard.ts';
import { DEFAULT_DNS_FALLBACKS } from '../config.ts';

interface DnsCacheEntry {
  addresses: string[];
  expiresAt: number;
  resolvedAt: number;
  resolverUsed: 'system' | 'fallback';
}

export interface DnsResolveResult {
  allowed: boolean;
  address?: string;
  addresses?: string[];
  dnsTimeMs: number;
  cached: boolean;
  resolverUsed?: 'system' | 'fallback' | 'literal';
  isIpLiteral?: boolean;
  reason?: string;
}

export interface DnsCacheStats {
  entries: number;
  maxEntries: number;
  ttlMs: number;
  hits: number;
  misses: number;
  hitRate: number;
  evictions: number;
  errors: number;
  fallbackUses: number;
  fallbackServers: string[];
  avgDnsTimeMs: number | null;
}

export class SafeDnsResolver {
  private cache = new Map<string, DnsCacheEntry>();
  private recentTimingsMs: number[] = [];
  private hits = 0;
  private misses = 0;
  private evictions = 0;
  private errors = 0;
  private fallbackUses = 0;
  private fallbackServers: string[];

  constructor(
    private maxEntries = 500,
    private ttlMs = 60_000,
    private allowIpv6 = true,
    fallbackServers: string[] = DEFAULT_DNS_FALLBACKS,
  ) {
    this.fallbackServers = [...fallbackServers];
  }

  configure(opts: {
    maxEntries?: number;
    ttlMs?: number;
    allowIpv6?: boolean;
    fallbackServers?: string[];
  }): void {
    if (opts.maxEntries) {
      this.maxEntries = opts.maxEntries;
      while (this.cache.size > this.maxEntries) {
        const oldestKey = this.cache.keys().next().value;
        if (oldestKey) {
          this.cache.delete(oldestKey);
          this.evictions += 1;
        } else {
          break;
        }
      }
    }
    if (opts.ttlMs) this.ttlMs = opts.ttlMs;
    if (typeof opts.allowIpv6 === 'boolean') this.allowIpv6 = opts.allowIpv6;
    if (Array.isArray(opts.fallbackServers) && opts.fallbackServers.length > 0) {
      this.fallbackServers = opts.fallbackServers.slice(0, 6);
    }
  }

  private recordTiming(ms: number): void {
    this.recentTimingsMs.push(ms);
    if (this.recentTimingsMs.length > 100) {
      this.recentTimingsMs.shift();
    }
  }

  getAverageDnsTimeMs(): number | null {
    if (this.recentTimingsMs.length === 0) return null;
    const sum = this.recentTimingsMs.reduce((a, b) => a + b, 0);
    return Math.round((sum / this.recentTimingsMs.length) * 100) / 100;
  }

  getCacheStats(): DnsCacheStats {
    const total = this.hits + this.misses;
    return {
      entries: this.cache.size,
      maxEntries: this.maxEntries,
      ttlMs: this.ttlMs,
      hits: this.hits,
      misses: this.misses,
      hitRate: total > 0 ? Math.round((this.hits / total) * 1000) / 10 : 0,
      evictions: this.evictions,
      errors: this.errors,
      fallbackUses: this.fallbackUses,
      fallbackServers: [...this.fallbackServers],
      avgDnsTimeMs: this.getAverageDnsTimeMs(),
    };
  }

  clearCache(): void {
    this.cache.clear();
  }

  invalidate(rawHost: string): boolean {
    return this.cache.delete(normalizeHostInput(rawHost));
  }

  private async lookupWithFallback(host: string): Promise<{
    records: Array<{ address: string; family: number }>;
    resolverUsed: 'system' | 'fallback';
  }> {
    try {
      const records = await dns.lookup(host, { all: true, verbatim: false });
      if (records && records.length > 0) {
        return { records, resolverUsed: 'system' };
      }
    } catch (primaryErr) {
      if (this.fallbackServers.length === 0) throw primaryErr;
      try {
        const resolver = new dns.Resolver({ timeout: 2500, tries: 1 });
        resolver.setServers(this.fallbackServers);
        const v4 = await resolver.resolve4(host).catch(() => [] as string[]);
        const v6 = this.allowIpv6 ? await resolver.resolve6(host).catch(() => [] as string[]) : [];
        const combined: Array<{ address: string; family: number }> = [
          ...v4.map((address) => ({ address, family: 4 })),
          ...v6.map((address) => ({ address, family: 6 })),
        ];
        if (combined.length > 0) {
          this.fallbackUses += 1;
          return { records: combined, resolverUsed: 'fallback' };
        }
      } catch {
        // Fall through to throw primary error
      }
      throw primaryErr;
    }
    return { records: [], resolverUsed: 'system' };
  }

  async resolveAndValidate(rawHost: string): Promise<DnsResolveResult> {
    const start = performance.now();
    const host = normalizeHostInput(rawHost);

    const hostCheck = validateDestinationHost(host);
    if (!hostCheck.allowed) {
      return {
        allowed: false,
        dnsTimeMs: Math.round((performance.now() - start) * 100) / 100,
        cached: false,
        reason: hostCheck.reason,
      };
    }

    if (net.isIP(host)) {
      const ipCheck = isBlockedIp(host);
      return {
        allowed: ipCheck.allowed,
        address: ipCheck.allowed ? host : undefined,
        addresses: ipCheck.allowed ? [host] : undefined,
        dnsTimeMs: 0,
        cached: false,
        resolverUsed: 'literal',
        isIpLiteral: true,
        reason: ipCheck.reason,
      };
    }

    const now = Date.now();
    const existing = this.cache.get(host);
    if (existing && existing.expiresAt > now && existing.addresses.length > 0) {
      this.hits += 1;
      // Refresh LRU ordering
      this.cache.delete(host);
      this.cache.set(host, existing);
      for (const addr of existing.addresses) {
        const recheck = isBlockedIp(addr);
        if (!recheck.allowed) {
          this.cache.delete(host);
          return {
            allowed: false,
            dnsTimeMs: 0,
            cached: true,
            reason: `DNS rebinding protection: ${recheck.reason}`,
          };
        }
      }
      return {
        allowed: true,
        address: existing.addresses[0],
        addresses: existing.addresses,
        dnsTimeMs: 0.1,
        cached: true,
        resolverUsed: existing.resolverUsed,
      };
    }

    this.misses += 1;
    try {
      const { records, resolverUsed } = await this.lookupWithFallback(host);
      const dnsTimeMs = Math.round((performance.now() - start) * 100) / 100;
      this.recordTiming(dnsTimeMs);

      if (!records || records.length === 0) {
        this.errors += 1;
        return {
          allowed: false,
          dnsTimeMs,
          cached: false,
          reason: `DNS lookup returned no addresses for '${host}'`,
        };
      }

      // Validate ALL returned addresses against SSRF policy before selecting any
      for (const rec of records) {
        const check = isBlockedIp(rec.address);
        if (!check.allowed) {
          return {
            allowed: false,
            dnsTimeMs,
            cached: false,
            reason: `DNS resolution for '${host}' (${rec.address}) blocked: ${check.reason}`,
          };
        }
      }

      const preferred = records.filter((r) => (this.allowIpv6 ? true : r.family === 4));
      const sorted = [
        ...preferred.filter((r) => r.family === 4),
        ...preferred.filter((r) => r.family === 6),
      ];
      if (sorted.length === 0) {
        return {
          allowed: false,
          dnsTimeMs,
          cached: false,
          reason: `No permitted IP family address found for '${host}'`,
        };
      }

      const addresses = sorted.map((r) => r.address);
      if (this.cache.size >= this.maxEntries) {
        const oldestKey = this.cache.keys().next().value;
        if (oldestKey) {
          this.cache.delete(oldestKey);
          this.evictions += 1;
        }
      }
      this.cache.set(host, {
        addresses,
        expiresAt: now + this.ttlMs,
        resolvedAt: now,
        resolverUsed,
      });

      return {
        allowed: true,
        address: addresses[0],
        addresses,
        dnsTimeMs,
        cached: false,
        resolverUsed,
      };
    } catch (err) {
      this.errors += 1;
      const dnsTimeMs = Math.round((performance.now() - start) * 100) / 100;
      this.recordTiming(dnsTimeMs);
      const message = err instanceof Error ? err.message : 'DNS resolution failed';
      return {
        allowed: false,
        dnsTimeMs,
        cached: false,
        reason: message,
      };
    }
  }
}
