import test from 'node:test';
import assert from 'node:assert/strict';
import { AdBlockEngine, normalizeDomain } from '../adblock/filterEngine';
import { createDefaultAdBlockConfig } from '../store';

test('bypasses all filtering when master switch is OFF', () => {
  const engine = new AdBlockEngine(createDefaultAdBlockConfig(false));
  const res = engine.evaluateDomain('ads.doubleclick.net');
  assert.equal(res.blocked, false);
  assert.equal(engine.getStatistics().totalBlockedRequests, 0);
});

test('blocks matching ad domains and subdomains when ON', () => {
  const engine = new AdBlockEngine(createDefaultAdBlockConfig(true));
  const exact = engine.evaluateDomain('doubleclick.net');
  const sub = engine.evaluateDomain('pixel.ads.doubleclick.net');
  assert.equal(exact.blocked, true);
  assert.equal(sub.blocked, true);
  assert.equal(engine.getStatistics().totalBlockedRequests, 2);
});

test('allowlist overrides category and custom blocklists', () => {
  const cfg = createDefaultAdBlockConfig(true);
  cfg.customBlocklist = ['custom-ad.example', 'github.com'];
  cfg.allowlist = ['github.com'];
  const engine = new AdBlockEngine(cfg);

  assert.equal(engine.evaluateDomain('github.com').blocked, false);
  assert.equal(engine.evaluateDomain('sub.github.com').blocked, false);
  assert.equal(engine.evaluateDomain('custom-ad.example').blocked, true);
});

test('disabling a category stops blocking its signatures', () => {
  const cfg = createDefaultAdBlockConfig(true);
  cfg.categories.analytics = false;
  const engine = new AdBlockEngine(cfg);
  assert.equal(engine.evaluateDomain('hotjar.com').blocked, false);
  assert.equal(engine.evaluateDomain('doubleclick.net').blocked, true);
});

test('normalizes URLs and wildcard domains cleanly', () => {
  assert.equal(normalizeDomain('https://*.Ads.Example.COM./path'), 'ads.example.com');
});
