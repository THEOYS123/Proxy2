import net from 'node:net';

export interface IpValidationResult {
  allowed: boolean;
  reason?: string;
}

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'metadata.goog',
  'metadata',
  'instance-data',
]);

function ipv4ToInt(ip: string): number {
  const parts = ip.split('.').map((octet) => Number.parseInt(octet, 10));
  if (parts.length !== 4 || parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255)) {
    return -1;
  }
  return (((parts[0] << 24) >>> 0) + (parts[1] << 16) + (parts[2] << 8) + parts[3]) >>> 0;
}

function inCidr4(ipInt: number, baseIp: string, prefixLen: number): boolean {
  const baseInt = ipv4ToInt(baseIp);
  if (baseInt < 0 || ipInt < 0) return false;
  const mask = prefixLen === 0 ? 0 : (0xffffffff << (32 - prefixLen)) >>> 0;
  return (ipInt & mask) === (baseInt & mask);
}

const BLOCKED_IPV4_CIDRS: Array<{ base: string; prefix: number; reason: string }> = [
  { base: '0.0.0.0', prefix: 8, reason: 'Unspecified/current network (0.0.0.0/8) blocked' },
  { base: '10.0.0.0', prefix: 8, reason: 'Private network RFC1918 (10.0.0.0/8) blocked' },
  { base: '100.64.0.0', prefix: 10, reason: 'Carrier-grade NAT (100.64.0.0/10) blocked' },
  { base: '127.0.0.0', prefix: 8, reason: 'Loopback address (127.0.0.0/8) blocked' },
  { base: '169.254.0.0', prefix: 16, reason: 'Link-local / cloud metadata (169.254.0.0/16) blocked' },
  { base: '172.16.0.0', prefix: 12, reason: 'Private network RFC1918 (172.16.0.0/12) blocked' },
  { base: '192.0.0.0', prefix: 24, reason: 'IETF protocol assignment (192.0.0.0/24) blocked' },
  { base: '192.0.2.0', prefix: 24, reason: 'Documentation range TEST-NET-1 blocked' },
  { base: '192.168.0.0', prefix: 16, reason: 'Private network RFC1918 (192.168.0.0/16) blocked' },
  { base: '198.18.0.0', prefix: 15, reason: 'Benchmark network (198.18.0.0/15) blocked' },
  { base: '198.51.100.0', prefix: 24, reason: 'Documentation range TEST-NET-2 blocked' },
  { base: '203.0.113.0', prefix: 24, reason: 'Documentation range TEST-NET-3 blocked' },
  { base: '224.0.0.0', prefix: 4, reason: 'Multicast range (224.0.0.0/4) blocked' },
  { base: '240.0.0.0', prefix: 4, reason: 'Reserved range (240.0.0.0/4) blocked' },
];

export function extractMappedIpv4(ip: string): string | null {
  const lower = ip.toLowerCase();
  const mappedPrefix = '::ffff:';
  if (!lower.startsWith(mappedPrefix)) return null;
  const tail = lower.slice(mappedPrefix.length);
  if (net.isIPv4(tail)) {
    return tail;
  }
  const hexParts = tail.split(':');
  if (hexParts.length === 2) {
    const hi = Number.parseInt(hexParts[0], 16);
    const lo = Number.parseInt(hexParts[1], 16);
    if (Number.isInteger(hi) && Number.isInteger(lo) && hi >= 0 && hi <= 0xffff && lo >= 0 && lo <= 0xffff) {
      return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
    }
  }
  return null;
}

export function normalizeHostInput(rawHost: string): string {
  let host = rawHost.trim().toLowerCase();
  if (host.startsWith('[') && host.endsWith(']')) {
    host = host.slice(1, -1);
  }
  if (host.endsWith('.')) {
    host = host.slice(0, -1);
  }
  const zoneIdx = host.indexOf('%');
  if (zoneIdx !== -1) {
    host = host.slice(0, zoneIdx);
  }
  return host;
}

export function isBlockedIp(rawIp: string): IpValidationResult {
  const ip = normalizeHostInput(rawIp);
  const family = net.isIP(ip);

  if (family === 4) {
    const ipInt = ipv4ToInt(ip);
    if (ipInt < 0) return { allowed: false, reason: 'Invalid IPv4 address' };
    for (const range of BLOCKED_IPV4_CIDRS) {
      if (inCidr4(ipInt, range.base, range.prefix)) {
        return { allowed: false, reason: range.reason };
      }
    }
    return { allowed: true };
  }

  if (family === 6) {
    const mapped = extractMappedIpv4(ip);
    if (mapped) {
      return isBlockedIp(mapped);
    }
    if (ip === '::' || ip === '0:0:0:0:0:0:0:0') {
      return { allowed: false, reason: 'IPv6 unspecified address blocked' };
    }
    if (ip === '::1' || ip === '0:0:0:0:0:0:0:1') {
      return { allowed: false, reason: 'IPv6 loopback address (::1) blocked' };
    }
    const firstHextet = Number.parseInt(ip.split(':')[0] || '0', 16);
    if (Number.isInteger(firstHextet)) {
      if ((firstHextet & 0xfe00) === 0xfc00) {
        return { allowed: false, reason: 'IPv6 unique local address (fc00::/7) blocked' };
      }
      if ((firstHextet & 0xffc0) === 0xfe80) {
        return { allowed: false, reason: 'IPv6 link-local address (fe80::/10) blocked' };
      }
      if ((firstHextet & 0xff00) === 0xff00) {
        return { allowed: false, reason: 'IPv6 multicast address (ff00::/8) blocked' };
      }
    }
    if (ip.startsWith('64:ff9b:') || ip.startsWith('2002:')) {
      return { allowed: false, reason: 'IPv6 transition/NAT64 embedded address blocked' };
    }
    return { allowed: true };
  }

  return { allowed: false, reason: 'Malformed IP address' };
}

export function validateDestinationHost(rawHost: string): IpValidationResult {
  const host = normalizeHostInput(rawHost);
  if (!host || host.length > 255) {
    return { allowed: false, reason: 'Empty or oversized destination host' };
  }
  if (host.includes('\0') || /\s/.test(host)) {
    return { allowed: false, reason: 'Invalid characters in destination host' };
  }
  if (BLOCKED_HOSTNAMES.has(host) || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    return { allowed: false, reason: `Internal hostname '${host}' blocked by SSRF policy` };
  }
  if (net.isIP(host)) {
    return isBlockedIp(host);
  }
  if (!/^[a-z0-9.-]+$/.test(host) || host.startsWith('.') || host.startsWith('-') || host.includes('..')) {
    return { allowed: false, reason: 'Invalid hostname syntax' };
  }
  return { allowed: true };
}

export function validateDestinationPort(port: number, allowedPorts: number[]): IpValidationResult {
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return { allowed: false, reason: 'Destination port out of range (1-65535)' };
  }
  if (allowedPorts.length > 0 && !allowedPorts.includes(port)) {
    return { allowed: false, reason: `Destination port ${port} is not allowed by outbound policy` };
  }
  return { allowed: true };
}
