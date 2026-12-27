import crypto from 'node:crypto';
import type { RedirectEvent } from '../types.ts';
import { normalizeDomain } from './filterEngine.ts';

const KNOWN_PHISHING_DOMAINS = new Set([
  'phishing-check.ax-guard.invalid',
  'secure-login-verify-account.example',
  'bank-update-alert.invalid',
]);

const KNOWN_MALWARE_DOMAINS = new Set([
  'malware-test.ax-guard.invalid',
  'coinhive.com',
  'coin-hive.com',
  'cryptoloot.pro',
]);

const SUSPICIOUS_TLDS = new Set(['.zip', '.mov', '.click', '.country', '.gq', '.tk', '.ml']);
const SUSPICIOUS_KEYWORDS = ['login-verify', 'account-suspended', 'free-gift-claim', 'wallet-sync', 'urgent-verify'];

export interface RedirectEvaluationResult {
  domain: string;
  category: RedirectEvent['category'];
  severity: RedirectEvent['severity'];
  action: RedirectEvent['action'];
  allowBypass: boolean;
  reason: string;
  event: RedirectEvent;
}

export function evaluateRedirectRisk(params: {
  rawUrlOrDomain: string;
  sourceDomain?: string;
  redirectCount?: number;
}): RedirectEvaluationResult {
  const domain = normalizeDomain(params.rawUrlOrDomain);
  const redirectCount = Math.max(0, Math.min(50, params.redirectCount ?? 0));

  let category: RedirectEvent['category'] = 'safe';
  let severity: RedirectEvent['severity'] = 'low';
  let action: RedirectEvent['action'] = 'allowed';
  let allowBypass = true;
  let reason = 'No known phishing, malware, or excessive redirect indicators detected.';

  if (KNOWN_MALWARE_DOMAINS.has(domain)) {
    category = 'malware';
    severity = 'critical';
    action = 'blocked';
    allowBypass = false;
    reason = 'Domain matches known malware distribution list. Bypass is disabled for safety.';
  } else if (KNOWN_PHISHING_DOMAINS.has(domain)) {
    category = 'phishing';
    severity = 'critical';
    action = 'blocked';
    allowBypass = false;
    reason = 'Domain matches known phishing list. Bypass is disabled for safety.';
  } else if (redirectCount >= 5) {
    category = 'excessive_redirect';
    severity = 'medium';
    action = 'warned';
    allowBypass = true;
    reason = `Excessive redirect chain detected (${redirectCount} hops). Verify destination before continuing.`;
  } else {
    const matchedTld = Array.from(SUSPICIOUS_TLDS).find((tld) => domain.endsWith(tld));
    const matchedKeyword = SUSPICIOUS_KEYWORDS.find((kw) => domain.includes(kw));
    const isPunycode = domain.includes('xn--');

    if (matchedKeyword || isPunycode || matchedTld) {
      category = 'suspicious';
      severity = 'medium';
      action = 'warned';
      allowBypass = true;
      const clues: string[] = [];
      if (isPunycode) clues.push('punycode/IDN homograph pattern');
      if (matchedKeyword) clues.push(`suspicious keyword "${matchedKeyword}"`);
      if (matchedTld) clues.push(`high-abuse TLD "${matchedTld}"`);
      reason = `Suspicious domain heuristic triggered: ${clues.join(', ')}.`;
    }
  }

  const event: RedirectEvent = {
    id: crypto.randomBytes(6).toString('hex'),
    timestamp: Date.now(),
    domain,
    sourceDomain: params.sourceDomain ? normalizeDomain(params.sourceDomain) : undefined,
    reason,
    category,
    action,
    severity,
    redirectCount: redirectCount > 0 ? redirectCount : undefined,
  };

  return { domain, category, severity, action, allowBypass, reason, event };
}
