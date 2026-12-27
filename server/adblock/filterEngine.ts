import net from 'node:net';
import crypto from 'node:crypto';
import { CURATED_FILTER_LISTS } from './defaultLists.ts';
import { validateDestinationHost } from '../security/ipGuard.ts';
import { systemLogger } from '../monitoring/logger.ts';
import type {
  AdBlockCategory,
  AdBlockConfig,
  AdBlockFalsePositive,
  AdBlockRegexRule,
  AdBlockStatistics,
  FilterListSource,
} from '../types.ts';

export interface AdBlockDecision {
  blocked: boolean;
  domain: string;
  category?: AdBlockCategory | 'custom' | 'regex';
  source?: string;
  reason?: string;
  cached?: boolean;
  dnsFiltered?: boolean;
  failOpenTriggered?: boolean;
}

export const ALL_ADBLOCK_CATEGORIES: AdBlockCategory[] = [
  'general_ads',
  'banner_ads',
  'popup_ads',
  'video_ads',
  'tracking',
  'analytics',
  'malicious',
  'phishing',
];

const MAX_REMOTE_DOMAINS_PER_SOURCE = 25_000;
const MAX_REGEX_RULES = 50;
const MAX_REGEX_LEN = 120;
const MAX_REMOTE_BYTES = 8 * 1024 * 1024; // 8 MB safety cap per blocklist download
const REMOTE_FETCH_TIMEOUT_MS = 12_000;

export function normalizeDomain(raw: string): string {
  let d = raw.trim().toLowerCase();
  if (d.startsWith('http://') || d.startsWith('https://')) {
    try {
      d = new URL(d).hostname;
    } catch {
      // fall through
    }
  }
  if (d.startsWith('||')) d = d.slice(2);
  if (d.endsWith('^')) d = d.slice(0, -1);
  if (d.startsWith('*.')) d = d.slice(2);
  if (d.endsWith('.')) d = d.slice(0, -1);
  return d;
}

export function isValidDomainPattern(domain: string): boolean {
  if (!domain || domain.length > 253) return false;
  return /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(domain);
}

/**
 * Validates regex patterns to prevent catastrophic backtracking (ReDoS).
 * Rejects oversized patterns, backreferences, lookarounds, and nested quantifiers.
 */
export function isSafeRegexPattern(pattern: string): { safe: boolean; reason?: string } {
  const trimmed = pattern.trim();
  if (!trimmed) return { safe: false, reason: 'Empty pattern' };
  if (trimmed.length > MAX_REGEX_LEN) {
    return { safe: false, reason: `Pattern exceeds max length (${MAX_REGEX_LEN})` };
  }
  if (/\\[1-9]/.test(trimmed)) {
    return { safe: false, reason: 'Backreferences are not allowed' };
  }
  if (/\(\?[=!<]/.test(trimmed)) {
    return { safe: false, reason: 'Lookaround assertions are not allowed' };
  }
  // Reject nested quantifiers such as (a+)+, (.*)*, (\w+){2,}, etc.
  if (/\([^)]*[+*?][^)]*\)[+*{]/.test(trimmed)) {
    return { safe: false, reason: 'Nested quantifiers are rejected for safety' };
  }
  if (/(\.\*){2,}|(\.\+){2,}/.test(trimmed)) {
    return { safe: false, reason: 'Repeated unbounded wildcards are rejected for safety' };
  }
  try {
    new RegExp(trimmed, 'i');
    return { safe: true };
  } catch (err) {
    return { safe: false, reason: err instanceof Error ? err.message : 'Invalid regex' };
  }
}

/**
 * Parses hosts files, plain domain lists, or AdGuard/ABP domain rules (`||example.com^`).
 */
export function parseBlocklistContent(content: string, maxDomains = MAX_REMOTE_DOMAINS_PER_SOURCE): {
  domains: string[];
  validLines: number;
  invalidLines: number;
  commentLines: number;
} {
  const lines = content.split(/\r?\n/);
  const domainsSet = new Set<string>();
  let validLines = 0;
  let invalidLines = 0;
  let commentLines = 0;

  for (const rawLine of lines) {
    if (domainsSet.size >= maxDomains) break;
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith('!') || line.startsWith('[')) {
      commentLines += 1;
      continue;
    }

    let candidate = '';
    if (line.startsWith('||') && line.includes('^')) {
      const m = /^\|\|([a-z0-9.-]+)\^/i.exec(line);
      candidate = m ? m[1] : '';
    } else if (/^(?:0\.0\.0\.0|127\.0\.0\.1)\s+/.test(line)) {
      const parts = line.split(/\s+/);
      candidate = parts[1]?.split('#')[0] || '';
    } else if (!line.includes('/') && !line.includes('$') && !line.includes('##')) {
      candidate = line.split(/\s+/)[0]?.split('#')[0] || '';
    }

    const norm = normalizeDomain(candidate);
    if (
      norm &&
      norm !== 'localhost' &&
      norm !== 'localhost.localdomain' &&
      norm !== 'local' &&
      norm !== 'broadcasthost' &&
      !net.isIP(norm) &&
      isValidDomainPattern(norm)
    ) {
      domainsSet.add(norm);
      validLines += 1;
    } else {
      invalidLines += 1;
    }
  }

  return {
    domains: Array.from(domainsSet),
    validLines,
    invalidLines,
    commentLines,
  };
}

function lookupDomainInSet(domain: string, set: Set<string>): string | null {
  if (set.has(domain)) return domain;
  let dotIdx = domain.indexOf('.');
  while (dotIdx !== -1) {
    const parent = domain.slice(dotIdx + 1);
    if (set.has(parent)) return parent;
    dotIdx = domain.indexOf('.', dotIdx + 1);
  }
  return null;
}

interface CompiledRegexRule {
  rule: AdBlockRegexRule;
  regex: RegExp;
}

interface RemoteSourceCache {
  domains: Set<string>;
  lastUpdated: number;
  status: 'active' | 'error';
  validationStatus: 'valid' | 'fallback';
  lastError: string | null;
}

export class AdBlockEngine {
  private config: AdBlockConfig;
  private allowSet = new Set<string>();
  private customBlockSet = new Set<string>();
  private categorySets = new Map<AdBlockCategory, Set<string>>();
  private compiledRegex: CompiledRegexRule[] = [];
  private remoteSourceCaches = new Map<string, RemoteSourceCache>();
  private decisionCache = new Map<string, AdBlockDecision>();

  private lastFilterUpdate = Date.now();
  private filterUpdateStatus = 'Loaded curated local definitions';
  private updatingSources = new Set<string>();

  private totalCheckedRequests = 0;
  private totalBlockedRequests = 0;
  private totalAllowedRequests = 0;
  private ipLiteralBypassed = 0;
  private cacheHits = 0;
  private cacheMisses = 0;
  private filterErrorCount = 0;
  private failOpenCount = 0;
  private uniqueBlockedDomains = new Set<string>();
  private recentTimingsMs: number[] = [];
  private falsePositives: AdBlockFalsePositive[] = [];

  private byCategory: Record<AdBlockCategory, number> = {
    general_ads: 0,
    banner_ads: 0,
    popup_ads: 0,
    video_ads: 0,
    tracking: 0,
    analytics: 0,
    malicious: 0,
    phishing: 0,
  };
  private recentBlocked: AdBlockStatistics['recentBlocked'] = [];
  private autoUpdateTimer: NodeJS.Timeout | null = null;

  constructor(initialConfig: AdBlockConfig, initialFalsePositives: AdBlockFalsePositive[] = []) {
    this.config = {
      enabled: Boolean(initialConfig.enabled),
      autoUpdateEnabled: Boolean(initialConfig.autoUpdateEnabled),
      autoUpdateIntervalHours: initialConfig.autoUpdateIntervalHours ?? 24,
      decisionCacheMaxEntries: initialConfig.decisionCacheMaxEntries ?? 4000,
      failOpen: initialConfig.failOpen ?? true,
      categories: {
        general_ads: initialConfig.categories?.general_ads ?? true,
        banner_ads: initialConfig.categories?.banner_ads ?? true,
        popup_ads: initialConfig.categories?.popup_ads ?? true,
        video_ads: initialConfig.categories?.video_ads ?? true,
        tracking: initialConfig.categories?.tracking ?? true,
        analytics: initialConfig.categories?.analytics ?? true,
        malicious: initialConfig.categories?.malicious ?? true,
        phishing: initialConfig.categories?.phishing ?? true,
      },
      customBlocklist: [...(initialConfig.customBlocklist ?? [])],
      allowlist: [...(initialConfig.allowlist ?? [])],
      regexRules: [...(initialConfig.regexRules ?? [])],
      disabledSourceIds: [...(initialConfig.disabledSourceIds ?? [])],
      remoteSources: [...(initialConfig.remoteSources ?? [])],
    };
    this.falsePositives = initialFalsePositives.slice(0, 100);
    this.rebuildIndexes();
  }

  private getDecisionCacheLimit(): number {
    return Math.max(100, Math.min(20000, this.config.decisionCacheMaxEntries ?? 4000));
  }

  private rebuildIndexes(): void {
    const nextAllow = new Set(
      this.config.allowlist.map(normalizeDomain).filter(isValidDomainPattern),
    );
    const nextCustom = new Set(
      this.config.customBlocklist.map(normalizeDomain).filter(isValidDomainPattern),
    );
    const nextCategories = new Map<AdBlockCategory, Set<string>>();
    const disabledSet = new Set(this.config.disabledSourceIds ?? []);

    for (const list of CURATED_FILTER_LISTS) {
      if (!this.config.categories[list.category] || disabledSet.has(list.id)) continue;
      let set = nextCategories.get(list.category);
      if (!set) {
        set = new Set<string>();
        nextCategories.set(list.category, set);
      }
      for (const domain of list.domains) {
        set.add(normalizeDomain(domain));
      }
      // Merge atomically-cached remote domains if available
      const cachedRemote = this.remoteSourceCaches.get(list.id);
      if (cachedRemote && cachedRemote.status === 'active') {
        for (const d of cachedRemote.domains) {
          set.add(d);
        }
      }
    }

    // Also include custom remote sources
    for (const src of this.config.remoteSources ?? []) {
      if (!src.enabled || !this.config.categories[src.category]) continue;
      const cachedRemote = this.remoteSourceCaches.get(src.id);
      if (!cachedRemote || cachedRemote.status !== 'active') continue;
      let set = nextCategories.get(src.category);
      if (!set) {
        set = new Set<string>();
        nextCategories.set(src.category, set);
      }
      for (const d of cachedRemote.domains) {
        set.add(d);
      }
    }

    // Safely compile bounded regex rules
    const nextRegex: CompiledRegexRule[] = [];
    for (const rule of (this.config.regexRules ?? []).slice(0, MAX_REGEX_RULES)) {
      if (!rule.enabled) continue;
      const safety = isSafeRegexPattern(rule.pattern);
      if (!safety.safe) continue;
      try {
        nextRegex.push({ rule, regex: new RegExp(rule.pattern.trim(), 'i') });
      } catch {
        // skip invalid rule
      }
    }

    // Atomic swap
    this.allowSet = nextAllow;
    this.customBlockSet = nextCustom;
    this.categorySets = nextCategories;
    this.compiledRegex = nextRegex;
    this.decisionCache.clear();
    this.lastFilterUpdate = Date.now();
  }

  updateConfig(nextConfig: AdBlockConfig): void {
    this.config = {
      enabled: Boolean(nextConfig.enabled),
      autoUpdateEnabled: Boolean(nextConfig.autoUpdateEnabled ?? this.config.autoUpdateEnabled),
      autoUpdateIntervalHours: nextConfig.autoUpdateIntervalHours ?? this.config.autoUpdateIntervalHours ?? 24,
      decisionCacheMaxEntries: nextConfig.decisionCacheMaxEntries ?? this.config.decisionCacheMaxEntries ?? 4000,
      failOpen: nextConfig.failOpen ?? this.config.failOpen ?? true,
      categories: { ...this.config.categories, ...nextConfig.categories },
      customBlocklist: Array.from(
        new Set(nextConfig.customBlocklist.map(normalizeDomain).filter(isValidDomainPattern)),
      ),
      allowlist: Array.from(
        new Set(nextConfig.allowlist.map(normalizeDomain).filter(isValidDomainPattern)),
      ),
      regexRules: (nextConfig.regexRules ?? this.config.regexRules ?? []).slice(0, MAX_REGEX_RULES),
      disabledSourceIds: nextConfig.disabledSourceIds ?? this.config.disabledSourceIds ?? [],
      remoteSources: nextConfig.remoteSources ?? this.config.remoteSources ?? [],
    };
    this.rebuildIndexes();
    this.filterUpdateStatus = `Rules rebuilt (${this.getTotalActiveDomainCount()} active domains, ${this.compiledRegex.length} regex rules)`;
    systemLogger.info('adblock', this.filterUpdateStatus);
  }

  setEnabled(enabled: boolean): void {
    this.config.enabled = enabled;
    this.decisionCache.clear();
    systemLogger.info('adblock', enabled ? 'AX AdBlock enabled' : 'AX AdBlock disabled (bypass mode)');
  }

  isEnabled(): boolean {
    return this.config.enabled;
  }

  getConfig(): AdBlockConfig {
    return {
      enabled: this.config.enabled,
      autoUpdateEnabled: this.config.autoUpdateEnabled,
      autoUpdateIntervalHours: this.config.autoUpdateIntervalHours,
      decisionCacheMaxEntries: this.config.decisionCacheMaxEntries,
      failOpen: this.config.failOpen,
      categories: { ...this.config.categories },
      customBlocklist: [...this.config.customBlocklist],
      allowlist: [...this.config.allowlist],
      regexRules: [...(this.config.regexRules ?? [])],
      disabledSourceIds: [...(this.config.disabledSourceIds ?? [])],
      remoteSources: [...(this.config.remoteSources ?? [])],
    };
  }

  getTotalActiveDomainCount(): number {
    let count = this.customBlockSet.size;
    for (const set of this.categorySets.values()) {
      count += set.size;
    }
    return count;
  }

  getFilterLists(): FilterListSource[] {
    const disabledSet = new Set(this.config.disabledSourceIds ?? []);
    const builtIn: FilterListSource[] = CURATED_FILTER_LISTS.map((list) => {
      const cached = this.remoteSourceCaches.get(list.id);
      const isEnabled = Boolean(this.config.categories[list.category]) && !disabledSet.has(list.id);
      return {
        id: list.id,
        name: list.name,
        category: list.category,
        source: list.source,
        remoteUrl: list.remoteUrl,
        license: list.license,
        enabled: isEnabled,
        domainCount: cached ? Math.max(list.domains.length, cached.domains.size) : list.domains.length,
        lastUpdated: cached?.lastUpdated ?? this.lastFilterUpdate,
        status: this.updatingSources.has(list.id)
          ? 'updating'
          : !isEnabled
            ? 'disabled'
            : cached?.status === 'error'
              ? 'error'
              : 'active',
        validationStatus: cached ? cached.validationStatus : 'fallback',
        lastError: cached?.lastError ?? null,
        isRemoteLoaded: Boolean(cached && cached.domains.size > 0),
      };
    });

    const custom: FilterListSource[] = (this.config.remoteSources ?? []).map((src) => {
      const cached = this.remoteSourceCaches.get(src.id);
      return {
        id: src.id,
        name: src.name,
        category: src.category,
        source: src.url,
        remoteUrl: src.url,
        license: 'User configured',
        enabled: src.enabled && Boolean(this.config.categories[src.category]),
        domainCount: cached?.domains.size ?? 0,
        lastUpdated: cached?.lastUpdated ?? 0,
        status: this.updatingSources.has(src.id)
          ? 'updating'
          : !src.enabled
            ? 'disabled'
            : cached?.status === 'error'
              ? 'error'
              : 'active',
        validationStatus: cached ? cached.validationStatus : 'fallback',
        lastError: cached?.lastError ?? null,
        isRemoteLoaded: Boolean(cached && cached.domains.size > 0),
      };
    });

    return [...builtIn, ...custom];
  }

  /**
   * Atomically fetches and validates a remote blocklist source over HTTPS.
   * On failure, preserves the previous valid cache untouched.
   */
  async updateSource(sourceId: string): Promise<{ ok: boolean; domainCount: number; message: string }> {
    const builtIn = CURATED_FILTER_LISTS.find((l) => l.id === sourceId);
    const custom = (this.config.remoteSources ?? []).find((s) => s.id === sourceId);
    const url = builtIn?.remoteUrl || custom?.url;
    const name = builtIn?.name || custom?.name || sourceId;

    if (!url) {
      return { ok: false, domainCount: 0, message: `No remote URL configured for source '${sourceId}'.` };
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(url);
    } catch {
      return { ok: false, domainCount: 0, message: 'Invalid blocklist URL.' };
    }
    if (parsedUrl.protocol !== 'https:') {
      return { ok: false, domainCount: 0, message: 'Only HTTPS blocklist URLs are permitted.' };
    }
    const hostCheck = validateDestinationHost(parsedUrl.hostname);
    if (!hostCheck.allowed) {
      return { ok: false, domainCount: 0, message: `Blocked unsafe blocklist host: ${hostCheck.reason}` };
    }

    this.updatingSources.add(sourceId);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REMOTE_FETCH_TIMEOUT_MS);

    try {
      const res = await fetch(url, {
        signal: controller.signal,
        headers: { 'User-Agent': 'AX-Proxy-Gateway/2.0' },
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} ${res.statusText}`);
      }
      const reader = res.body?.getReader();
      if (!reader) {
        throw new Error('Empty response stream');
      }
      const chunks: Uint8Array[] = [];
      let totalBytes = 0;
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        totalBytes += value.byteLength;
        if (totalBytes > MAX_REMOTE_BYTES) {
          await reader.cancel();
          break;
        }
        chunks.push(value);
      }
      const text = Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf8');
      const parsed = parseBlocklistContent(text, MAX_REMOTE_DOMAINS_PER_SOURCE);
      if (parsed.domains.length < 5) {
        throw new Error(`Validation failed: only ${parsed.domains.length} valid domains parsed.`);
      }

      // Atomic cache commit
      this.remoteSourceCaches.set(sourceId, {
        domains: new Set(parsed.domains),
        lastUpdated: Date.now(),
        status: 'active',
        validationStatus: 'valid',
        lastError: null,
      });
      this.rebuildIndexes();
      this.filterUpdateStatus = `Updated '${name}' (${parsed.domains.length.toLocaleString()} domains validated)`;
      systemLogger.info('adblock', this.filterUpdateStatus);
      return { ok: true, domainCount: parsed.domains.length, message: this.filterUpdateStatus };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Download failed';
      const prev = this.remoteSourceCaches.get(sourceId);
      // Preserve last valid domains on error
      if (prev) {
        prev.status = 'error';
        prev.lastError = msg;
      } else {
        this.remoteSourceCaches.set(sourceId, {
          domains: new Set(),
          lastUpdated: Date.now(),
          status: 'error',
          validationStatus: 'fallback',
          lastError: msg,
        });
      }
      systemLogger.warn('adblock', `Failed to update '${name}', keeping last valid rules: ${msg}`);
      return { ok: false, domainCount: prev?.domains.size ?? 0, message: `Kept last valid list: ${msg}` };
    } finally {
      clearTimeout(timeout);
      this.updatingSources.delete(sourceId);
    }
  }

  async updateAllEnabledSources(): Promise<Array<{ id: string; ok: boolean; domainCount: number; message: string }>> {
    const lists = this.getFilterLists().filter((l) => l.enabled && l.remoteUrl);
    const results = [];
    for (const list of lists) {
      const r = await this.updateSource(list.id);
      results.push({ id: list.id, ...r });
    }
    return results;
  }

  startAutoUpdate(intervalHours = 24): void {
    this.stopAutoUpdate();
    const ms = Math.max(1, Math.min(168, intervalHours)) * 60 * 60 * 1000;
    this.autoUpdateTimer = setInterval(() => {
      if (this.config.enabled && this.config.autoUpdateEnabled) {
        void this.updateAllEnabledSources();
      }
    }, ms);
  }

  stopAutoUpdate(): void {
    if (this.autoUpdateTimer) {
      clearInterval(this.autoUpdateTimer);
      this.autoUpdateTimer = null;
    }
  }

  private recordTiming(ms: number): void {
    this.recentTimingsMs.push(ms);
    if (this.recentTimingsMs.length > 200) {
      this.recentTimingsMs.shift();
    }
  }

  private recordBlockedStats(decision: AdBlockDecision, protocol?: string): void {
    this.totalBlockedRequests += 1;
    if (this.uniqueBlockedDomains.size < 10_000) {
      this.uniqueBlockedDomains.add(decision.domain);
    }
    if (decision.category && decision.category !== 'custom' && decision.category !== 'regex') {
      this.byCategory[decision.category] += 1;
    } else {
      this.byCategory.general_ads += 1;
    }
    this.pushRecent({
      timestamp: Date.now(),
      domain: decision.domain,
      category: decision.category || 'custom',
      source: decision.source || 'AX AdBlock',
      protocol,
    });
  }

  /**
   * Evaluates a target host against AX AdBlock rules.
   * Zero-overhead bypass when master switch is OFF.
   * IP literals are explicitly marked dnsFiltered=false.
   */
  evaluateDomain(rawHost: string, recordStats = true, protocol?: string): AdBlockDecision {
    if (!this.config.enabled) {
      return { blocked: false, domain: rawHost, dnsFiltered: false };
    }

    const start = performance.now();
    const domain = normalizeDomain(rawHost);
    if (!domain) {
      return { blocked: false, domain: rawHost, dnsFiltered: false };
    }

    // Never pretend raw IP literals passed DNS domain filtering
    if (net.isIP(domain)) {
      if (recordStats) {
        this.totalCheckedRequests += 1;
        this.ipLiteralBypassed += 1;
        this.totalAllowedRequests += 1;
      }
      return {
        blocked: false,
        domain,
        dnsFiltered: false,
        reason: 'IP literal (hostname unknown — domain filtering skipped)',
      };
    }

    if (recordStats) this.totalCheckedRequests += 1;

    // Check bounded decision cache first
    const cached = this.decisionCache.get(domain);
    if (cached) {
      if (recordStats) {
        this.cacheHits += 1;
        if (cached.blocked) {
          this.recordBlockedStats(cached, protocol);
        } else {
          this.totalAllowedRequests += 1;
        }
        this.recordTiming(Math.round((performance.now() - start) * 1000) / 1000);
      }
      return { ...cached, cached: true, dnsFiltered: true };
    }
    if (recordStats) this.cacheMisses += 1;

    let decision: AdBlockDecision;

    if (lookupDomainInSet(domain, this.allowSet)) {
      decision = {
        blocked: false,
        domain,
        reason: 'Allowlisted domain',
        dnsFiltered: true,
      };
    } else {
      const customMatch = lookupDomainInSet(domain, this.customBlockSet);
      if (customMatch) {
        decision = {
          blocked: true,
          domain,
          category: 'custom',
          source: 'Custom Blocklist',
          reason: `Matched custom block rule '${customMatch}'`,
          dnsFiltered: true,
        };
      } else {
        let matchedCat: AdBlockDecision | null = null;
        for (const [category, set] of this.categorySets.entries()) {
          const matched = lookupDomainInSet(domain, set);
          if (matched) {
            matchedCat = {
              blocked: true,
              domain,
              category,
              source: `AX ${category.replace('_', ' ')}`,
              reason: `Matched ${category} rule '${matched}'`,
              dnsFiltered: true,
            };
            break;
          }
        }
        if (matchedCat) {
          decision = matchedCat;
        } else {
          // Safe bounded regex evaluation
          let regexMatch: AdBlockDecision | null = null;
          for (const entry of this.compiledRegex) {
            if (entry.regex.test(domain)) {
              regexMatch = {
                blocked: true,
                domain,
                category: entry.rule.category,
                source: 'Custom Regex',
                reason: `Matched regex rule '${entry.rule.pattern}'`,
                dnsFiltered: true,
              };
              break;
            }
          }
          decision = regexMatch ?? { blocked: false, domain, dnsFiltered: true };
        }
      }
    }

    // Store in bounded LRU cache
    if (this.decisionCache.size >= this.getDecisionCacheLimit()) {
      const oldestKey = this.decisionCache.keys().next().value;
      if (oldestKey) this.decisionCache.delete(oldestKey);
    }
    this.decisionCache.set(domain, decision);

    if (recordStats) {
      if (decision.blocked) {
        this.recordBlockedStats(decision, protocol);
      } else {
        this.totalAllowedRequests += 1;
      }
      this.recordTiming(Math.round((performance.now() - start) * 1000) / 1000);
    }

    return { ...decision, cached: false };
  }

  /**
   * Fail-open wrapper used by the live proxy engine so any filtering exception
   * NEVER crashes or drops legitimate proxy traffic.
   */
  evaluateDomainSafe(rawHost: string, protocol?: string): AdBlockDecision {
    try {
      return this.evaluateDomain(rawHost, true, protocol);
    } catch (err) {
      this.filterErrorCount += 1;
      if (this.config.failOpen !== false) {
        this.failOpenCount += 1;
        systemLogger.warn(
          'adblock',
          `Fail-open triggered during evaluation: ${err instanceof Error ? err.message : 'unknown error'}`,
        );
        return {
          blocked: false,
          domain: rawHost,
          failOpenTriggered: true,
          dnsFiltered: false,
          reason: 'Fail-open due to filter engine error',
        };
      }
      return {
        blocked: true,
        domain: rawHost,
        category: 'custom',
        reason: 'Fail-closed policy active',
      };
    }
  }

  reportFalsePositive(domain: string, note: string): AdBlockFalsePositive {
    const entry: AdBlockFalsePositive = {
      id: crypto.randomBytes(5).toString('hex'),
      timestamp: Date.now(),
      domain: normalizeDomain(domain),
      note: note.trim().slice(0, 200),
    };
    this.falsePositives.unshift(entry);
    if (this.falsePositives.length > 100) this.falsePositives.length = 100;
    systemLogger.info('adblock', `False positive reported for '${entry.domain}'`);
    return entry;
  }

  clearDecisionCache(): void {
    this.decisionCache.clear();
  }

  private pushRecent(entry: AdBlockStatistics['recentBlocked'][number]): void {
    this.recentBlocked.unshift(entry);
    if (this.recentBlocked.length > 100) {
      this.recentBlocked.length = 100;
    }
  }

  getStatistics(): AdBlockStatistics {
    const totalAdvertisingBlocked =
      this.byCategory.general_ads +
      this.byCategory.banner_ads +
      this.byCategory.popup_ads +
      this.byCategory.video_ads;
    const totalTrackerBlocked = this.byCategory.tracking + this.byCategory.analytics;
    const totalMaliciousBlocked = this.byCategory.malicious;
    const totalPhishingBlocked = this.byCategory.phishing;
    const cacheLookups = this.cacheHits + this.cacheMisses;
    const cacheHitRate = cacheLookups > 0 ? Math.round((this.cacheHits / cacheLookups) * 1000) / 10 : 0;
    const avgFilterTimeMs =
      this.recentTimingsMs.length > 0
        ? Math.round((this.recentTimingsMs.reduce((a, b) => a + b, 0) / this.recentTimingsMs.length) * 1000) / 1000
        : 0;

    return {
      enabled: this.config.enabled,
      failOpen: this.config.failOpen !== false,
      totalBlockedDomains: this.getTotalActiveDomainCount(),
      totalCheckedRequests: this.totalCheckedRequests,
      totalBlockedRequests: this.totalBlockedRequests,
      totalUniqueBlockedDomains: this.uniqueBlockedDomains.size,
      totalTrackerBlocked,
      totalAdvertisingBlocked,
      totalMaliciousBlocked,
      totalPhishingBlocked,
      totalAllowedRequests: this.totalAllowedRequests,
      ipLiteralBypassed: this.ipLiteralBypassed,
      cacheHits: this.cacheHits,
      cacheMisses: this.cacheMisses,
      cacheHitRate,
      cacheSize: this.decisionCache.size,
      avgFilterTimeMs,
      filterErrorCount: this.filterErrorCount,
      failOpenCount: this.failOpenCount,
      falsePositiveCount: this.falsePositives.length,
      lastFilterUpdate: this.lastFilterUpdate,
      filterUpdateStatus: this.filterUpdateStatus,
      byCategory: { ...this.byCategory },
      recentBlocked: [...this.recentBlocked],
      falsePositives: [...this.falsePositives],
    };
  }

  refreshFilters(): { updatedAt: number; totalDomains: number; status: string } {
    this.rebuildIndexes();
    this.filterUpdateStatus = `Verified ${this.getTotalActiveDomainCount()} active domains`;
    return {
      updatedAt: this.lastFilterUpdate,
      totalDomains: this.getTotalActiveDomainCount(),
      status: this.filterUpdateStatus,
    };
  }
}
