import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  hashPassword,
  isValidScryptHash,
  safeCompareStrings,
  SessionStore,
  verifyPasswordHash,
} from '../security/auth';
import { SecurityRateLimiter } from '../security/rateLimiter';
import { loadEnvConfig } from '../config';
import { StateStore } from '../store';

test('hashes and verifies passwords with scrypt', () => {
  const hash = hashPassword('super-strong-password-123');
  assert.ok(hash.startsWith('scrypt:'));
  assert.equal(isValidScryptHash(hash), true);
  assert.equal(verifyPasswordHash('super-strong-password-123', hash), true);
  assert.equal(verifyPasswordHash('wrong-password', hash), false);
});

test('isValidScryptHash rejects malformed hashes and plaintext passwords', () => {
  assert.equal(isValidScryptHash('plaintext-password'), false);
  assert.equal(isValidScryptHash('$2b$10$abcdef'), false);
  assert.equal(isValidScryptHash('scrypt:short:1234'), false);
  assert.equal(isValidScryptHash('scrypt:goodsalttok:zzzz'), false);
  assert.equal(isValidScryptHash(`scrypt:bad salt:${'a'.repeat(128)}`), false);
  assert.equal(isValidScryptHash(`scrypt:valid12345:${'a'.repeat(128)}`), true);
});

test('safeCompareStrings handles equal and unequal strings', () => {
  assert.equal(safeCompareStrings('alpha', 'alpha'), true);
  assert.equal(safeCompareStrings('alpha', 'beta'), false);
  assert.equal(safeCompareStrings('short', 'much-longer-string'), false);
});

test('SessionStore creates, validates, and revokes bearer tokens', () => {
  const store = new SessionStore();
  const { token } = store.createSession();
  assert.equal(store.validateToken(token), true);
  assert.equal(store.validateToken('invalid'), false);
  store.revokeToken(token);
  assert.equal(store.validateToken(token), false);
});

test('SecurityRateLimiter enforces request limit and brute-force lockout', () => {
  const limiter = new SecurityRateLimiter(60_000, 2, 2, 10_000);
  assert.equal(limiter.checkRateLimit('1.2.3.4').allowed, true);
  assert.equal(limiter.checkRateLimit('1.2.3.4').allowed, true);
  assert.equal(limiter.checkRateLimit('1.2.3.4').allowed, false);

  assert.equal(limiter.recordAuthFailure('5.6.7.8').locked, false);
  assert.equal(limiter.recordAuthFailure('5.6.7.8').locked, true);
  assert.equal(limiter.isLockedOut('5.6.7.8').locked, true);
  limiter.recordAuthSuccess('5.6.7.8');
  assert.equal(limiter.isLockedOut('5.6.7.8').locked, false);
});

test('StateStore enforces single source of truth with no public default username', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ax-auth-test-'));
  try {
    const baseEnv = { ...loadEnvConfig(), dataDir: tmpDir, proxyUsernameEnv: '', proxyPasswordHashEnv: '' };

    // Missing credentials — no default 'axuser'
    const missingStore = new StateStore(baseEnv);
    assert.deepEqual(missingStore.getProxyAuthStatus(), {
      state: 'missing',
      source: 'none',
      username: '',
      passwordHash: null,
    });

    // Save dashboard credentials
    const dashHash = hashPassword('DashPass#2026');
    missingStore.setProxyCredentials('dashuser', dashHash);
    assert.equal(missingStore.getProxyAuthStatus().state, 'configured');
    assert.equal(missingStore.getProxyAuthStatus().source, 'dashboard');
    assert.equal(missingStore.getProxyAuthStatus().username, 'dashuser');

    // Partial env overrides dashboard and fails closed
    const partialEnvStore = new StateStore({ ...baseEnv, proxyUsernameEnv: 'envuser', proxyPasswordHashEnv: '' });
    assert.equal(partialEnvStore.getProxyAuthStatus().state, 'partial');
    assert.equal(partialEnvStore.getProxyAuthStatus().source, 'env');
    assert.throws(() => partialEnvStore.setProxyCredentials('other', dashHash));

    // Invalid hash env fails closed
    const badHashStore = new StateStore({
      ...baseEnv,
      proxyUsernameEnv: 'envuser',
      proxyPasswordHashEnv: 'not-a-scrypt-hash',
    });
    assert.equal(badHashStore.getProxyAuthStatus().state, 'invalid_hash');
    assert.equal(badHashStore.getProxyAuthStatus().source, 'env');

    // Valid env overrides dashboard cleanly
    const envHash = hashPassword('EnvPass#2026');
    const envStore = new StateStore({
      ...baseEnv,
      proxyUsernameEnv: 'envuser',
      proxyPasswordHashEnv: envHash,
    });
    assert.equal(envStore.getProxyAuthStatus().state, 'configured');
    assert.equal(envStore.getProxyAuthStatus().source, 'env');
    assert.equal(envStore.getProxyAuthStatus().username, 'envuser');
    assert.equal(verifyPasswordHash('EnvPass#2026', envStore.getProxyAuthStatus().passwordHash || ''), true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
