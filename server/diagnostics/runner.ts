import net from 'node:net';
import http from 'node:http';
import type { DiagnosticCheckResult } from '../types.ts';
import type { ProxyManager } from '../proxy/proxyManager.ts';
import type { AdBlockEngine } from '../adblock/filterEngine.ts';
import type { StateStore } from '../store.ts';
import { isBlockedIp, validateDestinationHost, validateDestinationPort } from '../security/ipGuard.ts';
import { SecurityRateLimiter } from '../security/rateLimiter.ts';

function timed(fn: () => Promise<{ status: 'PASS' | 'FAILED' | 'ERROR'; detail: string }>, meta: Pick<DiagnosticCheckResult, 'id' | 'group' | 'name'>): Promise<DiagnosticCheckResult> {
  const start = performance.now();
  return fn()
    .then((res) => ({
      ...meta,
      status: res.status,
      detail: res.detail,
      responseTimeMs: Math.round((performance.now() - start) * 100) / 100,
      checkedAt: Date.now(),
    }))
    .catch((err) => ({
      ...meta,
      status: 'ERROR' as const,
      detail: err instanceof Error ? err.message : String(err),
      responseTimeMs: Math.round((performance.now() - start) * 100) / 100,
      checkedAt: Date.now(),
    }));
}

function testTcpConnect(host: string, port: number, timeoutMs = 2500): Promise<{ ok: boolean; error?: string }> {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port });
    let settled = false;
    const finish = (ok: boolean, error?: string) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve({ ok, error });
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false, 'Timed out'));
    socket.once('error', (err) => finish(false, err.message));
  });
}

function testHttpProxyNoAuth(port: number): Promise<{ statusCode: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path: 'http://example.com/',
        method: 'GET',
        timeout: 2500,
      },
      (res) => {
        let body = '';
        res.on('data', (chunk) => {
          body += chunk.toString();
        });
        res.on('end', () => resolve({ statusCode: res.statusCode || 0, body }));
      },
    );
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('HTTP proxy check timed out'));
    });
    req.on('error', reject);
    req.end();
  });
}

function testSocks4HandshakeReject(port: number): Promise<number> {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host: '127.0.0.1', port });
    socket.setTimeout(2500);
    socket.once('connect', () => {
      // SOCKS4 CONNECT to 127.0.0.1:80 with invalid userId -> MUST reject (0x5B)
      const packet = Buffer.from([0x04, 0x01, 0x00, 0x50, 127, 0, 0, 1, 0x62, 0x61, 0x64, 0x00]);
      socket.write(packet);
    });
    socket.once('data', (chunk) => {
      socket.destroy();
      resolve(chunk[1] ?? -1);
    });
    socket.once('timeout', () => {
      socket.destroy();
      reject(new Error('SOCKS4 handshake timed out'));
    });
    socket.once('error', reject);
  });
}

function testSocks4aHandshakeReject(port: number): Promise<number> {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host: '127.0.0.1', port });
    socket.setTimeout(2500);
    socket.once('connect', () => {
      // SOCKS4a CONNECT to 0.0.0.1 + domain 'localhost' with unknown user -> MUST reject (0x5B)
      const user = Buffer.from('unauth\0', 'ascii');
      const domain = Buffer.from('localhost\0', 'ascii');
      const header = Buffer.from([0x04, 0x01, 0x00, 0x50, 0, 0, 0, 1]);
      socket.write(Buffer.concat([header, user, domain]));
    });
    socket.once('data', (chunk) => {
      socket.destroy();
      resolve(chunk[1] ?? -1);
    });
    socket.once('timeout', () => {
      socket.destroy();
      reject(new Error('SOCKS4a handshake timed out'));
    });
    socket.once('error', reject);
  });
}

function testSocks5NoAuthReject(port: number): Promise<number> {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host: '127.0.0.1', port });
    socket.setTimeout(2500);
    socket.once('connect', () => {
      // Offer ONLY NO_AUTH (0x00) -> MUST be rejected with 0xFF (no open proxy)
      socket.write(Buffer.from([0x05, 0x01, 0x00]));
    });
    socket.once('data', (chunk) => {
      socket.destroy();
      resolve(chunk[1] ?? -1);
    });
    socket.once('timeout', () => {
      socket.destroy();
      reject(new Error('SOCKS5 handshake timed out'));
    });
    socket.once('error', reject);
  });
}

export async function runDiagnosticsSuite(params: {
  proxyManager: ProxyManager;
  adblock: AdBlockEngine;
  store: StateStore;
  apiPort: number;
}): Promise<DiagnosticCheckResult[]> {
  const { proxyManager, adblock, store, apiPort } = params;
  const settings = store.getState().settings;
  const results: DiagnosticCheckResult[] = [];

  // PROXY checks
  results.push(
    await timed(async () => {
      const check = await testTcpConnect('127.0.0.1', settings.httpProxyPort);
      return check.ok
        ? { status: 'PASS', detail: `HTTP/HTTPS CONNECT listener reachable on port ${settings.httpProxyPort}` }
        : { status: 'FAILED', detail: `Listener unreachable on port ${settings.httpProxyPort}: ${check.error}` };
    }, { id: 'proxy-http-port', group: 'proxy', name: 'HTTP Proxy Listener' }),
  );

  results.push(
    await timed(async () => {
      const res = await testHttpProxyNoAuth(settings.httpProxyPort);
      if (res.statusCode === 407) {
        return { status: 'PASS', detail: 'Unauthenticated HTTP proxy request rejected with 407 Proxy Authentication Required' };
      }
      if (res.statusCode === 503) {
        return { status: 'FAILED', detail: 'Proxy credentials not yet configured (503). Configure credentials in Proxy Manager.' };
      }
      return { status: 'FAILED', detail: `Unexpected HTTP status ${res.statusCode}: ${res.body.slice(0, 80)}` };
    }, { id: 'proxy-http-auth', group: 'proxy', name: 'HTTP Proxy Auth Enforcement' }),
  );

  results.push(
    await timed(async () => {
      const code = await testSocks4HandshakeReject(settings.socks4ProxyPort);
      return code === 0x5b
        ? { status: 'PASS', detail: 'SOCKS4 frame parsed and unauthorized request rejected (reply 0x5B)' }
        : { status: 'FAILED', detail: `Unexpected SOCKS4 reply code: 0x${code.toString(16)}` };
    }, { id: 'proxy-socks4', group: 'proxy', name: 'SOCKS4 Protocol & Rejection' }),
  );

  results.push(
    await timed(async () => {
      const code = await testSocks4aHandshakeReject(settings.socks4ProxyPort);
      return code === 0x5b
        ? { status: 'PASS', detail: 'SOCKS4a domain frame parsed and unauthorized request rejected (reply 0x5B)' }
        : { status: 'FAILED', detail: `Unexpected SOCKS4a reply code: 0x${code.toString(16)}` };
    }, { id: 'proxy-socks4a', group: 'proxy', name: 'SOCKS4a Protocol & Rejection' }),
  );

  results.push(
    await timed(async () => {
      const method = await testSocks5NoAuthReject(settings.socks5ProxyPort);
      return method === 0xff
        ? { status: 'PASS', detail: 'SOCKS5 rejected NO_AUTH (0x00) negotiation with 0xFF (open proxy prevented)' }
        : { status: 'FAILED', detail: `Unexpected SOCKS5 method selection: 0x${method.toString(16)}` };
    }, { id: 'proxy-socks5', group: 'proxy', name: 'SOCKS5 Auth Enforcement' }),
  );

  results.push(
    await timed(async () => {
      const res = await proxyManager.dnsResolver.resolveAndValidate('example.com');
      return res.allowed && res.address
        ? { status: 'PASS', detail: `Resolved example.com -> ${res.address} in ${res.dnsTimeMs} ms (${res.cached ? 'cached' : 'fresh'})` }
        : { status: 'FAILED', detail: res.reason || 'DNS lookup failed' };
    }, { id: 'proxy-dns', group: 'proxy', name: 'DNS Resolution & Cache' }),
  );

  // NETWORK checks
  results.push(
    await timed(async () => {
      const check = await testTcpConnect('127.0.0.1', apiPort);
      return check.ok
        ? { status: 'PASS', detail: `API TCP socket accepting connections on port ${apiPort}` }
        : { status: 'FAILED', detail: `API port unreachable: ${check.error}` };
    }, { id: 'net-tcp-api', group: 'network', name: 'Local TCP Connectivity' }),
  );

  results.push(
    await timed(async () => {
      const res = await fetch(`http://127.0.0.1:${apiPort}/api/health`);
      if (res.ok) {
        return { status: 'PASS', detail: `Health endpoint returned HTTP ${res.status}` };
      }
      return { status: 'FAILED', detail: `Health endpoint returned HTTP ${res.status}` };
    }, { id: 'net-health', group: 'network', name: 'API Health Check' }),
  );

  // SECURITY checks
  results.push(
    await timed(async () => {
      const blockedCases = ['127.0.0.1', '10.0.0.1', '172.16.5.4', '192.168.1.1', '::1', '::ffff:127.0.0.1'];
      const failures = blockedCases.filter((ip) => isBlockedIp(ip).allowed);
      return failures.length === 0
        ? { status: 'PASS', detail: `All ${blockedCases.length} loopback/private/mapped IPv6 targets blocked` }
        : { status: 'FAILED', detail: `Unblocked private targets: ${failures.join(', ')}` };
    }, { id: 'sec-private-ip', group: 'security', name: 'Private IP & Loopback Blocking' }),
  );

  results.push(
    await timed(async () => {
      const metaTargets = ['169.254.169.254', 'metadata.google.internal', 'localhost'];
      const failures = metaTargets.filter((t) => validateDestinationHost(t).allowed);
      return failures.length === 0
        ? { status: 'PASS', detail: 'Cloud metadata and localhost endpoints blocked' }
        : { status: 'FAILED', detail: `Unblocked metadata targets: ${failures.join(', ')}` };
    }, { id: 'sec-metadata', group: 'security', name: 'Cloud Metadata SSRF Guard' }),
  );

  results.push(
    await timed(async () => {
      const port22 = validateDestinationPort(22, settings.allowedDestinationPorts);
      const port443 = validateDestinationPort(443, settings.allowedDestinationPorts);
      return !port22.allowed && port443.allowed
        ? { status: 'PASS', detail: 'Port 22 restricted while port 443 permitted by outbound policy' }
        : { status: 'FAILED', detail: `Unexpected port policy (22 allowed=${port22.allowed}, 443 allowed=${port443.allowed})` };
    }, { id: 'sec-port-policy', group: 'security', name: 'Outbound Port Restrictions' }),
  );

  results.push(
    await timed(async () => {
      const rl = new SecurityRateLimiter(60_000, 2, 2, 10_000);
      const r1 = rl.checkRateLimit('diag-test');
      const r2 = rl.checkRateLimit('diag-test');
      const r3 = rl.checkRateLimit('diag-test');
      return r1.allowed && r2.allowed && !r3.allowed
        ? { status: 'PASS', detail: 'Sliding-window rate limiter enforced threshold cleanly' }
        : { status: 'FAILED', detail: 'Rate limiter did not block request exceeding threshold' };
    }, { id: 'sec-ratelimit', group: 'security', name: 'Rate Limiting Policy' }),
  );

  results.push(
    await timed(async () => {
      const res = await fetch(`http://127.0.0.1:${apiPort}/api/status`);
      return res.status === 401
        ? { status: 'PASS', detail: 'Unauthenticated dashboard API call rejected with HTTP 401' }
        : { status: 'FAILED', detail: `Expected HTTP 401 on /api/status, received ${res.status}` };
    }, { id: 'sec-api-auth', group: 'security', name: 'Unauthorized API Access Block' }),
  );

  // ADBLOCK checks
  results.push(
    await timed(async () => {
      const lists = adblock.getFilterLists();
      const total = lists.reduce((acc, l) => acc + l.domainCount, 0);
      return lists.length > 0 && total > 0
        ? { status: 'PASS', detail: `${lists.length} curated filter lists loaded (${total} total domain signatures)` }
        : { status: 'FAILED', detail: 'No AdBlock filter lists loaded' };
    }, { id: 'adb-lists', group: 'adblock', name: 'AdBlock Filter List Loading' }),
  );

  results.push(
    await timed(async () => {
      const wasEnabled = adblock.isEnabled();
      adblock.setEnabled(true);
      const blocked = adblock.evaluateDomain('ads.doubleclick.net', false);
      const allowed = adblock.evaluateDomain('github.com', false);
      adblock.setEnabled(false);
      const bypassed = adblock.evaluateDomain('ads.doubleclick.net', false);
      adblock.setEnabled(wasEnabled);

      const ok = blocked.blocked && !allowed.blocked && !bypassed.blocked;
      return ok
        ? { status: 'PASS', detail: 'ON blocks ad subdomains, allowlist overrides, OFF bypasses cleanly' }
        : { status: 'FAILED', detail: `Unexpected decision (blocked=${blocked.blocked}, allowlisted=${allowed.blocked}, offBypass=${bypassed.blocked})` };
    }, { id: 'adb-toggle', group: 'adblock', name: 'AdBlock ON/OFF & Allowlist Behavior' }),
  );

  return results;
}
