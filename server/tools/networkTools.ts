import dns from 'node:dns/promises';
import net from 'node:net';
import http from 'node:http';
import { validateDestinationHost } from '../security/ipGuard.ts';
import { parseBlocklistContent } from '../adblock/filterEngine.ts';
import { systemLogger } from '../monitoring/logger.ts';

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

export async function runDnsLookupTool(rawDomain: string, customResolver?: string): Promise<DnsLookupToolResult> {
  const domain = rawDomain.trim().toLowerCase().replace(/^https?:\/\//, '').split('/')[0].split(':')[0];
  const hostCheck = validateDestinationHost(domain);
  if (!hostCheck.allowed) {
    return {
      domain,
      resolver: customResolver || 'system',
      durationMs: 0,
      ipv4: [],
      ipv6: [],
      cname: [],
      ok: false,
      error: hostCheck.reason || 'Disallowed hostname',
    };
  }

  const start = performance.now();
  try {
    let ipv4: string[] = [];
    let ipv6: string[] = [];
    let cname: string[] = [];
    let usedResolver = 'system';

    if (customResolver && /^[0-9a-fA-F.:]+$/.test(customResolver.trim())) {
      const resolver = new dns.Resolver({ timeout: 3000, tries: 1 });
      resolver.setServers([customResolver.trim()]);
      usedResolver = customResolver.trim();
      [ipv4, ipv6, cname] = await Promise.all([
        resolver.resolve4(domain).catch(() => []),
        resolver.resolve6(domain).catch(() => []),
        resolver.resolveCname(domain).catch(() => []),
      ]);
    } else {
      const records = await dns.lookup(domain, { all: true });
      ipv4 = records.filter((r) => r.family === 4).map((r) => r.address);
      ipv6 = records.filter((r) => r.family === 6).map((r) => r.address);
      cname = await dns.resolveCname(domain).catch(() => []);
    }

    const durationMs = Math.round((performance.now() - start) * 100) / 100;
    const ok = ipv4.length > 0 || ipv6.length > 0 || cname.length > 0;
    return {
      domain,
      resolver: usedResolver,
      durationMs,
      ipv4,
      ipv6,
      cname,
      ok,
      error: ok ? undefined : 'No DNS records returned',
    };
  } catch (err) {
    return {
      domain,
      resolver: customResolver || 'system',
      durationMs: Math.round((performance.now() - start) * 100) / 100,
      ipv4: [],
      ipv6: [],
      cname: [],
      ok: false,
      error: err instanceof Error ? err.message : 'DNS lookup failed',
    };
  }
}

export interface ResolverCompareResult {
  domain: string;
  results: DnsLookupToolResult[];
}

export async function runDnsResolverComparison(domain: string, fallbacks: string[]): Promise<ResolverCompareResult> {
  const targets = [undefined, ...fallbacks.slice(0, 3)];
  const results = await Promise.all(targets.map((r) => runDnsLookupTool(domain, r)));
  return { domain, results };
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

export async function checkServerPublicIp(): Promise<PublicIpResult> {
  const start = performance.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch('https://ipinfo.io/json', {
      signal: controller.signal,
      headers: { Accept: 'application/json', 'User-Agent': 'AX-Proxy-Gateway/2.0' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as {
      ip?: string;
      city?: string;
      region?: string;
      country?: string;
      org?: string;
    };
    return {
      ok: true,
      ip: data.ip,
      city: data.city,
      region: data.region,
      country: data.country,
      org: data.org,
      source: 'ipinfo.io',
      durationMs: Math.round((performance.now() - start) * 100) / 100,
    };
  } catch (err) {
    systemLogger.warn('tools', `Public IP check failed: ${err instanceof Error ? err.message : 'error'}`);
    return {
      ok: false,
      source: 'ipinfo.io',
      durationMs: Math.round((performance.now() - start) * 100) / 100,
      error: err instanceof Error ? err.message : 'Unable to reach ipinfo.io',
    };
  } finally {
    clearTimeout(timeout);
  }
}

export interface LocalProxyProbeResult {
  protocol: 'http' | 'socks4' | 'socks5';
  port: number;
  reachable: boolean;
  authEnforced: boolean;
  latencyMs: number;
  detail: string;
}

export async function probeLocalProxyProtocol(
  protocol: 'http' | 'socks4' | 'socks5',
  port: number,
): Promise<LocalProxyProbeResult> {
  const start = performance.now();
  if (protocol === 'http') {
    return new Promise((resolve) => {
      const req = http.request(
        { host: '127.0.0.1', port, path: 'http://example.com/', method: 'GET', timeout: 2500 },
        (res) => {
          res.resume();
          const code = res.statusCode || 0;
          resolve({
            protocol,
            port,
            reachable: true,
            authEnforced: code === 407 || code === 503,
            latencyMs: Math.round((performance.now() - start) * 100) / 100,
            detail:
              code === 407
                ? 'Listener reachable; unauthenticated request properly rejected (407).'
                : code === 503
                  ? 'Listener reachable; proxy credentials not yet configured (503 closed).'
                  : `Listener returned HTTP ${code}.`,
          });
        },
      );
      req.on('timeout', () => {
        req.destroy();
        resolve({ protocol, port, reachable: false, authEnforced: false, latencyMs: 2500, detail: 'Timed out' });
      });
      req.on('error', (err) => {
        resolve({
          protocol,
          port,
          reachable: false,
          authEnforced: false,
          latencyMs: Math.round((performance.now() - start) * 100) / 100,
          detail: err.message,
        });
      });
      req.end();
    });
  }

  return new Promise((resolve) => {
    const socket = net.connect({ host: '127.0.0.1', port });
    socket.setTimeout(2500);
    socket.once('connect', () => {
      if (protocol === 'socks4') {
        socket.write(Buffer.from([0x04, 0x01, 0x00, 0x50, 127, 0, 0, 1, 0x78, 0x00]));
      } else {
        socket.write(Buffer.from([0x05, 0x01, 0x00]));
      }
    });
    socket.once('data', (chunk) => {
      socket.destroy();
      const reply = chunk[1] ?? -1;
      const enforced = protocol === 'socks4' ? reply === 0x5b : reply === 0xff;
      resolve({
        protocol,
        port,
        reachable: true,
        authEnforced: enforced,
        latencyMs: Math.round((performance.now() - start) * 100) / 100,
        detail: enforced
          ? `${protocol.toUpperCase()} handshake verified; unauthorized access rejected (0x${reply.toString(16).toUpperCase()}).`
          : `Unexpected reply code 0x${reply.toString(16)}.`,
      });
    });
    socket.once('timeout', () => {
      socket.destroy();
      resolve({ protocol, port, reachable: false, authEnforced: false, latencyMs: 2500, detail: 'Timed out' });
    });
    socket.once('error', (err) => {
      resolve({
        protocol,
        port,
        reachable: false,
        authEnforced: false,
        latencyMs: Math.round((performance.now() - start) * 100) / 100,
        detail: err.message,
      });
    });
  });
}

export function validateBlocklistText(content: string) {
  const parsed = parseBlocklistContent(content, 5000);
  return {
    validDomainsCount: parsed.domains.length,
    validLines: parsed.validLines,
    invalidLines: parsed.invalidLines,
    commentLines: parsed.commentLines,
    sample: parsed.domains.slice(0, 12),
    status: parsed.domains.length > 0 ? 'valid' : 'invalid',
  };
}
