import test from 'node:test';
import assert from 'node:assert/strict';
import { formatBitsPerSecond, formatBytes, formatUptime } from './format';

test('formats bandwidth across bps, Kbps, Mbps, Gbps', () => {
  assert.equal(formatBitsPerSecond(512), '512 bps');
  assert.equal(formatBitsPerSecond(12_500), '12.5 Kbps');
  assert.equal(formatBitsPerSecond(42_500_000), '42.50 Mbps');
  assert.equal(formatBitsPerSecond(1_500_000_000), '1.50 Gbps');
});

test('formats byte volumes accurately', () => {
  assert.equal(formatBytes(500), '500 B');
  assert.equal(formatBytes(2048), '2.0 KB');
  assert.equal(formatBytes(5 * 1024 * 1024), '5.00 MB');
});

test('formats uptime durations cleanly', () => {
  assert.equal(formatUptime(45), '45s');
  assert.equal(formatUptime(125), '2m 5s');
  assert.equal(formatUptime(3665), '1h 1m 5s');
  assert.equal(formatUptime(90000), '1d 1h 0m');
});
