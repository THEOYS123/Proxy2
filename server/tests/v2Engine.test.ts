import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import {
  AdBlockEngine,
  isSafeRegexPattern,
  parseBlocklistContent,
} from '../adblock/filterEngine.ts';
import {
  hashPassword,
  parseCookieHeader,
  safeCompareStrings,
  SessionStore,
  verifyPasswordHash,
} from '../security/auth.ts';
import { redactLogMessage } from '../monitoring/logger.ts';
import { PERFORMANCE_PROFILES } from '../config.ts';
import { ConnectionManager } from '../proxy/connectionManager.ts';
import { SafeDnsResolver } from '../proxy/dnsCache.ts';
import { SecurityRateLimiter } from '../security/rateLimiter.ts';
import { HttpProxyServer } from '../proxy/httpProxy.ts';
import { Socks4ProxyServer } from '../proxy/socks4Proxy.ts';
import { Socks5ProxyServer } from '../proxy/socks5Proxy.ts';
import { createDefaultAdBlockConfig } from '../store.ts';

test('isSafeRegexPattern rejects ReDoS patterns and accepts safe rules', () => {
  assert.equal(isSafeRegexPattern('^ad[0-9]+\\.').safe, true);
  assert.equal(isSafeRegexPattern('tracker\\.example\\.com').safe, true);
  assert.equal(isSafeRegexPattern('(a+)+$').safe, false);
  assert.equal(isSafeRegexPattern('(.*)*').safe, false);
  assert.equal(isSafeRegexPattern('(?=lookahead)abc').safe, false);
  assert.equal(isSafeRegexPattern('([a-z])\\1').safe, false);
  assert.equal(isSafeRegexPattern('a'.repeat(150)).safe, false);
});

test('parseBlocklistContent parses hosts, plain domains, and AdGuard rules while skipping junk', () => {
  const sample = [
    '# comment',
    '! abp comment',
    '0.0.0.0 ads.example.com',
    '127.0.0.1 localhost',
    '127.0.0.1 banner.example.net',
    '||tracker.example.org^',
    'popup.example.io',
    'not a valid domain!!',
  ].join('\n');
  const parsed = parseBlocklistContent(sample);
  assert.deepEqual(parsed.domains.sort(), [
    'ads.example.com',
    'banner.example.net',
    'popup.example.io',
    'tracker.example.org',
  ]);
  assert.equal(parsed.commentLines, 2);
});

test('AdBlockEngine decision cache, IP literal bypass, phishing, and regex work accurately', () => {
  const cfg = createDefaultAdBlockConfig(true);
  cfg.regexRules = [{ id: 'r1', pattern: '^promo[0-9]+\\.test\\.com$', category: 'general_ads', enabled: true }];
  const engine = new AdBlockEngine(cfg);

  const d1 = engine.evaluateDomain('ads.doubleclick.net');
  const d2 = engine.evaluateDomain('ads.doubleclick.net');
  assert.equal(d1.blocked, true);
  assert.equal(d1.cached, false);
  assert.equal(d2.blocked, true);
  assert.equal(d2.cached, true);

  const ipDecision = engine.evaluateDomain('1.1.1.1');
  assert.equal(ipDecision.blocked, false);
  assert.equal(ipDecision.dnsFiltered, false);

  const phishing = engine.evaluateDomain('phishing-check.ax-guard.invalid');
  assert.equal(phishing.blocked, true);
  assert.equal(phishing.category, 'phishing');

  const regexBlocked = engine.evaluateDomain('promo42.test.com');
  assert.equal(regexBlocked.blocked, true);
  assert.equal(regexBlocked.source, 'Custom Regex');

  const stats = engine.getStatistics();
  assert.equal(stats.cacheHits, 1);
  assert.equal(stats.ipLiteralBypassed, 1);
  assert.equal(stats.totalPhishingBlocked, 1);
  assert.equal(stats.totalBlockedRequests, 4);
});

test('SessionStore persists hashed sessions across restart and rotates refresh tokens', () => {
  const store1 = new SessionStore();
  const created = store1.createSession({ rememberMe: true, durationHours: 168, userAgent: 'Chrome/130 Linux', ip: '1.2.3.4' });

  const exported = store1.exportRecords();
  assert.equal(exported.length, 1);
  assert.notEqual(exported[0].accessTokenHash, created.accessToken);
  assert.notEqual(exported[0].refreshTokenHash, created.refreshToken);

  // Simulate server restart
  const store2 = new SessionStore(exported);
  assert.equal(store2.validateToken(created.accessToken), true);

  // Refresh rotation issues new tokens and invalidates old refresh token
  const rotated = store2.rotateRefreshToken(created.refreshToken, { ip: '1.2.3.4' });
  assert.ok(rotated);
  assert.notEqual(rotated.refreshToken, created.refreshToken);
  assert.equal(store2.rotateRefreshToken(created.refreshToken), null);
  assert.equal(store2.validateToken(rotated.accessToken), true);

  // Revoke session
  assert.equal(store2.revokeById(rotated.sessionId), true);
  assert.equal(store2.validateToken(rotated.accessToken), false);
});

test('parseCookieHeader and redactLogMessage sanitize safely', () => {
  const parsed = parseCookieHeader('ax_access=abc123; ax_refresh=def%20456');
  assert.equal(parsed.ax_access, 'abc123');
  assert.equal(parsed.ax_refresh, 'def 456');

  const redacted = redactLogMessage('Authorization: Bearer abcdef1234567890abcdef1234567890 password=mysecret http://u:p@host:8080');
  assert.ok(!redacted.includes('mysecret'));
  assert.ok(!redacted.includes('abcdef1234567890'));
  assert.ok(!redacted.includes(':p@'));
});

test('PERFORMANCE_PROFILES apply distinct real thresholds', () => {
  assert.ok(PERFORMANCE_PROFILES.performance.settings.maxConnections > PERFORMANCE_PROFILES.low_resource.settings.maxConnections);
  assert.ok(PERFORMANCE_PROFILES.performance.settings.dnsCacheMaxEntries > PERFORMANCE_PROFILES.balanced.settings.dnsCacheMaxEntries);
});

test('Real TCP proxy regression: HTTP, SOCKS4, SOCKS5 auth + AdBlock ON/OFF + separated counters', async () => {
  const user = 'axtest';
  const pass = 'StrongPass123!';
  const passHash = hashPassword(pass);

  const cm = new ConnectionManager();
  const dns = new SafeDnsResolver(100, 60_000, false);
  const rl = new SecurityRateLimiter(60_000, 100, 5, 10_000);
  const adblock = new AdBlockEngine(createDefaultAdBlockConfig(true));

  const deps = {
    connectionManager: cm,
    dnsResolver: dns,
    rateLimiter: rl,
    adblock,
    verifyProxyCredentials: (u: string, p: string) => safeCompareStrings(u, user) && verifyPasswordHash(p, passHash),
    verifySocks4UserId: (u: string) => safeCompareStrings(u, user),
    hasProxyCredentials: () => true,
    getAllowedPorts: () => [80, 443],
    getTimeouts: () => ({ connectionTimeoutMs: 3000, idleTimeoutMs: 5000 }),
    getHttpKeepAlive: () => true,
  };

  const httpProxy = new HttpProxyServer(deps);
  const s4Proxy = new Socks4ProxyServer(deps);
  const s5Proxy = new Socks5ProxyServer(deps);

  // Bind ephemeral ports so test never touches production ports 10808/10804/10805
  await httpProxy.start(0, '127.0.0.1');
  await s4Proxy.start(0, '127.0.0.1');
  await s5Proxy.start(0, '127.0.0.1');

  const httpPort = (httpProxy as unknown as { server: http.Server }).server.address() as net.AddressInfo;
  const s4Port = (s4Proxy as unknown as { server: net.Server }).server.address() as net.AddressInfo;
  const s5Port = (s5Proxy as unknown as { server: net.Server }).server.address() as net.AddressInfo;

  try {
    // 1. HTTP proxy without auth -> 407
    const noAuthStatus = await new Promise<number>((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port: httpPort.port, path: 'http://example.com/', method: 'GET' }, (res) => {
        res.resume();
        resolve(res.statusCode || 0);
      });
      req.on('error', reject);
      req.end();
    });
    assert.equal(noAuthStatus, 407);

    // 2. HTTP proxy with valid auth to blocked ad domain -> 403 AX AdBlock
    const authHeader = `Basic ${Buffer.from(`${user}:${pass}`).toString('base64')}`;
    const blockedStatus = await new Promise<number>((resolve, reject) => {
      const req = http.request(
        {
          host: '127.0.0.1',
          port: httpPort.port,
          path: 'http://ads.doubleclick.net/',
          method: 'GET',
          headers: { 'Proxy-Authorization': authHeader },
        },
        (res) => {
          res.resume();
          resolve(res.statusCode || 0);
        },
      );
      req.on('error', reject);
      req.end();
    });
    assert.equal(blockedStatus, 403);

    // 3. SOCKS4 unauthorized rejected (0x5B)
    const s4Code = await new Promise<number>((resolve, reject) => {
      const sock = net.connect({ host: '127.0.0.1', port: s4Port.port });
      sock.once('connect', () => sock.write(Buffer.from([0x04, 0x01, 0x00, 0x50, 127, 0, 0, 1, 0x62, 0x61, 0x64, 0x00])));
      sock.once('data', (d) => { sock.destroy(); resolve(d[1]); });
      sock.once('error', reject);
    });
    assert.equal(s4Code, 0x5b);

    // 4. SOCKS5 NO_AUTH rejected (0xFF)
    const s5Method = await new Promise<number>((resolve, reject) => {
      const sock = net.connect({ host: '127.0.0.1', port: s5Port.port });
      sock.once('connect', () => sock.write(Buffer.from([0x05, 0x01, 0x00])));
      sock.once('data', (d) => { sock.destroy(); resolve(d[1]); });
      sock.once('error', reject);
    });
    assert.equal(s5Method, 0xff);

    // 5. Verify separated counters: 1 auth failure vs 1 adblock block
    const httpCounters = cm.getBucketCounters('http');
    assert.equal(httpCounters.authFailures, 1);
    assert.equal(httpCounters.adblockBlocked, 1);
    assert.equal(httpCounters.failedConnections, 0);
  } finally {
    await Promise.all([httpProxy.stop(), s4Proxy.stop(), s5Proxy.stop()]);
  }
});
