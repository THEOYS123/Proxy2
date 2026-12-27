import test from 'node:test';
import assert from 'node:assert/strict';
import { isBlockedIp, validateDestinationHost, validateDestinationPort } from '../security/ipGuard';

test('blocks loopback, private RFC1918, link-local, and metadata IPv4 ranges', () => {
  const blocked = [
    '0.0.0.0',
    '10.0.0.1',
    '10.255.255.255',
    '100.64.0.1',
    '127.0.0.1',
    '127.1.2.3',
    '169.254.169.254',
    '172.16.0.1',
    '172.31.255.254',
    '192.168.0.1',
    '192.168.1.250',
    '224.0.0.1',
    '240.0.0.1',
  ];
  for (const ip of blocked) {
    assert.equal(isBlockedIp(ip).allowed, false, `Expected ${ip} to be blocked`);
  }
});

test('blocks IPv6 loopback, ULA, link-local, and IPv4-mapped private addresses', () => {
  const blocked = ['::', '::1', 'fc00::1', 'fd12:3456::1', 'fe80::1', '::ffff:127.0.0.1', '::ffff:169.254.169.254', '::ffff:7f00:1'];
  for (const ip of blocked) {
    assert.equal(isBlockedIp(ip).allowed, false, `Expected ${ip} to be blocked`);
  }
});

test('allows valid public IPv4 and IPv6 addresses', () => {
  assert.equal(isBlockedIp('93.184.216.34').allowed, true);
  assert.equal(isBlockedIp('1.1.1.1').allowed, true);
  assert.equal(isBlockedIp('8.8.8.8').allowed, true);
  assert.equal(isBlockedIp('2606:2800:220:1:248:1893:25c8:1946').allowed, true);
});

test('validates destination hostnames against internal/metadata names', () => {
  assert.equal(validateDestinationHost('localhost').allowed, false);
  assert.equal(validateDestinationHost('metadata.google.internal').allowed, false);
  assert.equal(validateDestinationHost('internal.service.local').allowed, false);
  assert.equal(validateDestinationHost('example.com').allowed, true);
  assert.equal(validateDestinationHost('sub.domain.org').allowed, true);
});

test('enforces outbound destination port allowlist', () => {
  const allowed = [80, 443, 8080];
  assert.equal(validateDestinationPort(443, allowed).allowed, true);
  assert.equal(validateDestinationPort(80, allowed).allowed, true);
  assert.equal(validateDestinationPort(22, allowed).allowed, false);
  assert.equal(validateDestinationPort(3306, allowed).allowed, false);
  assert.equal(validateDestinationPort(0, allowed).allowed, false);
  assert.equal(validateDestinationPort(70000, allowed).allowed, false);
});
