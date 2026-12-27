import crypto from 'node:crypto';
import type { PersistedSessionRecord, PublicSessionInfo } from '../types.ts';

const SCRYPT_KEYLEN = 64;
const DEFAULT_ACCESS_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours rolling access token
const NON_REMEMBER_REFRESH_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours when Remember Me is off
const MAX_SESSIONS = 100;

export const ACCESS_COOKIE_NAME = 'ax_access';
export const REFRESH_COOKIE_NAME = 'ax_refresh';

export function hashPassword(plain: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plain, salt, SCRYPT_KEYLEN).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function hashSessionToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function isValidScryptHash(storedHash: string | null | undefined): boolean {
  if (!storedHash || typeof storedHash !== 'string') return false;
  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hexKey] = parts;
  if (!salt || salt.length < 8 || /\s/.test(salt)) return false;
  if (!hexKey || hexKey.length !== SCRYPT_KEYLEN * 2 || !/^[0-9a-f]+$/i.test(hexKey)) return false;
  return true;
}

export function verifyPasswordHash(plain: string, storedHash: string): boolean {
  if (!plain || !isValidScryptHash(storedHash)) return false;
  const [, salt, hexKey] = storedHash.split(':');
  try {
    const derived = crypto.scryptSync(plain, salt, SCRYPT_KEYLEN);
    const expected = Buffer.from(hexKey, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function safeCompareStrings(a: string, b: string): boolean {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const digestA = crypto.createHash('sha256').update(a).digest();
  const digestB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(digestA, digestB);
}

export function deriveDeviceLabel(userAgent: string): string {
  const ua = userAgent || '';
  const os = /Android/i.test(ua)
    ? 'Android'
    : /iPhone|iPad|iOS/i.test(ua)
      ? 'iOS'
      : /Windows/i.test(ua)
        ? 'Windows'
        : /Mac OS X|Macintosh/i.test(ua)
          ? 'macOS'
          : /Linux/i.test(ua)
            ? 'Linux'
            : 'Device';
  const browser = /Edg\//i.test(ua)
    ? 'Edge'
    : /Firefox\//i.test(ua)
      ? 'Firefox'
      : /Chrome\//i.test(ua)
        ? 'Chrome'
        : /Safari\//i.test(ua)
          ? 'Safari'
          : /curl\//i.test(ua)
            ? 'CLI'
            : 'Browser';
  return `${browser} on ${os}`;
}

export interface SessionBundle {
  sessionId: string;
  accessToken: string;
  refreshToken: string;
  token: string; // backwards-compatible alias for accessToken
  expiresAt: number;
  refreshExpiresAt: number;
  rememberMe: boolean;
}

export interface SessionStoreHooks {
  onPersist?: (sessions: PersistedSessionRecord[]) => void;
}

export class SessionStore {
  private sessions = new Map<string, PersistedSessionRecord>();
  private onPersist?: (sessions: PersistedSessionRecord[]) => void;

  constructor(initialSessions: PersistedSessionRecord[] = [], hooks?: SessionStoreHooks) {
    this.onPersist = hooks?.onPersist;
    const now = Date.now();
    for (const rec of initialSessions) {
      if (rec && rec.id && rec.accessTokenHash && rec.refreshTokenHash && rec.refreshExpiresAt > now) {
        this.sessions.set(rec.id, { ...rec });
      }
    }
  }

  private persist(): void {
    this.onPersist?.(Array.from(this.sessions.values()));
  }

  createSession(opts?: {
    rememberMe?: boolean;
    durationHours?: number;
    userAgent?: string;
    ip?: string;
    label?: string;
  }): SessionBundle {
    this.pruneExpired();
    if (this.sessions.size >= MAX_SESSIONS) {
      const oldestKey = this.sessions.keys().next().value;
      if (oldestKey) this.sessions.delete(oldestKey);
    }

    const rememberMe = Boolean(opts?.rememberMe);
    const requestedHours = opts?.durationHours ?? (rememberMe ? 168 : 12);
    const clampedHours = Math.max(1, Math.min(720, requestedHours));
    const refreshTtlMs = rememberMe ? clampedHours * 60 * 60 * 1000 : NON_REMEMBER_REFRESH_TTL_MS;
    const now = Date.now();
    const expiresAt = now + Math.min(DEFAULT_ACCESS_TTL_MS, refreshTtlMs);
    const refreshExpiresAt = now + refreshTtlMs;

    const id = crypto.randomBytes(8).toString('hex');
    const accessToken = crypto.randomBytes(32).toString('hex');
    const refreshToken = crypto.randomBytes(32).toString('hex');
    const userAgent = (opts?.userAgent || 'Unknown').slice(0, 200);
    const label = (opts?.label || deriveDeviceLabel(userAgent)).slice(0, 80);

    const record: PersistedSessionRecord = {
      id,
      accessTokenHash: hashSessionToken(accessToken),
      refreshTokenHash: hashSessionToken(refreshToken),
      role: 'admin',
      label,
      userAgent,
      ip: (opts?.ip || 'unknown').slice(0, 64),
      rememberMe,
      createdAt: now,
      lastSeenAt: now,
      expiresAt,
      refreshExpiresAt,
    };

    this.sessions.set(id, record);
    this.persist();

    return {
      sessionId: id,
      accessToken,
      refreshToken,
      token: accessToken,
      expiresAt,
      refreshExpiresAt,
      rememberMe,
    };
  }

  private findByAccessToken(token: string | undefined): PersistedSessionRecord | null {
    if (!token || token.length < 32) return null;
    const hash = hashSessionToken(token);
    const now = Date.now();
    for (const rec of this.sessions.values()) {
      if (safeCompareStrings(rec.accessTokenHash, hash)) {
        if (now > rec.expiresAt || now > rec.refreshExpiresAt) {
          return null;
        }
        return rec;
      }
    }
    return null;
  }

  validateToken(token: string | undefined): boolean {
    const rec = this.findByAccessToken(token);
    if (!rec) return false;
    const now = Date.now();
    if (now - rec.lastSeenAt > 60_000) {
      rec.lastSeenAt = now;
      this.persist();
    } else {
      rec.lastSeenAt = now;
    }
    return true;
  }

  getSessionIdForAccessToken(token: string | undefined): string | null {
    return this.findByAccessToken(token)?.id ?? null;
  }

  /**
   * Validates refresh token and rotates BOTH access & refresh tokens atomically.
   * Re-use of a rotated refresh token fails immediately.
   */
  rotateRefreshToken(refreshToken: string | undefined, meta?: { ip?: string; userAgent?: string }): SessionBundle | null {
    if (!refreshToken || refreshToken.length < 32) return null;
    const hash = hashSessionToken(refreshToken);
    const now = Date.now();
    let matched: PersistedSessionRecord | null = null;
    for (const rec of this.sessions.values()) {
      if (safeCompareStrings(rec.refreshTokenHash, hash)) {
        matched = rec;
        break;
      }
    }
    if (!matched) return null;
    if (now > matched.refreshExpiresAt) {
      this.sessions.delete(matched.id);
      this.persist();
      return null;
    }

    const newAccessToken = crypto.randomBytes(32).toString('hex');
    const newRefreshToken = crypto.randomBytes(32).toString('hex');
    const remainingMs = matched.refreshExpiresAt - now;
    const newExpiresAt = now + Math.min(DEFAULT_ACCESS_TTL_MS, remainingMs);

    matched.accessTokenHash = hashSessionToken(newAccessToken);
    matched.refreshTokenHash = hashSessionToken(newRefreshToken);
    matched.expiresAt = newExpiresAt;
    matched.lastSeenAt = now;
    if (meta?.ip) matched.ip = meta.ip.slice(0, 64);
    if (meta?.userAgent) {
      matched.userAgent = meta.userAgent.slice(0, 200);
      matched.label = deriveDeviceLabel(matched.userAgent);
    }

    this.persist();
    return {
      sessionId: matched.id,
      accessToken: newAccessToken,
      refreshToken: newRefreshToken,
      token: newAccessToken,
      expiresAt: newExpiresAt,
      refreshExpiresAt: matched.refreshExpiresAt,
      rememberMe: matched.rememberMe,
    };
  }

  listSessions(currentSessionId?: string | null): PublicSessionInfo[] {
    this.pruneExpired();
    return Array.from(this.sessions.values())
      .map((rec) => ({
        id: rec.id,
        label: rec.label,
        userAgent: rec.userAgent,
        ip: rec.ip,
        rememberMe: rec.rememberMe,
        createdAt: rec.createdAt,
        lastSeenAt: rec.lastSeenAt,
        expiresAt: rec.expiresAt,
        refreshExpiresAt: rec.refreshExpiresAt,
        current: Boolean(currentSessionId && rec.id === currentSessionId),
      }))
      .sort((a, b) => b.lastSeenAt - a.lastSeenAt);
  }

  revokeById(id: string): boolean {
    const deleted = this.sessions.delete(id);
    if (deleted) this.persist();
    return deleted;
  }

  revokeToken(token: string | undefined): void {
    const rec = this.findByAccessToken(token);
    if (rec) {
      this.sessions.delete(rec.id);
      this.persist();
    }
  }

  revokeByRefreshToken(refreshToken: string | undefined): void {
    if (!refreshToken || refreshToken.length < 32) return;
    const hash = hashSessionToken(refreshToken);
    for (const [id, rec] of this.sessions.entries()) {
      if (safeCompareStrings(rec.refreshTokenHash, hash)) {
        this.sessions.delete(id);
        this.persist();
        return;
      }
    }
  }

  revokeAll(): number {
    const count = this.sessions.size;
    this.sessions.clear();
    this.persist();
    return count;
  }

  pruneExpired(): void {
    const now = Date.now();
    let changed = false;
    for (const [key, rec] of this.sessions.entries()) {
      if (now > rec.refreshExpiresAt) {
        this.sessions.delete(key);
        changed = true;
      }
    }
    if (changed) this.persist();
  }

  exportRecords(): PersistedSessionRecord[] {
    return Array.from(this.sessions.values());
  }
}

export function extractBearerToken(authHeader: string | undefined): string | undefined {
  if (!authHeader) return undefined;
  const match = /^Bearer\s+([a-f0-9]{32,128})$/i.exec(authHeader.trim());
  return match?.[1];
}

export function parseCookieHeader(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    }
  }
  return out;
}

export function buildAuthCookies(params: {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  refreshExpiresAt: number;
  rememberMe: boolean;
  secure?: boolean;
}): string[] {
  const now = Date.now();
  const accessMaxAge = Math.max(60, Math.floor((params.expiresAt - now) / 1000));
  const refreshMaxAge = Math.max(60, Math.floor((params.refreshExpiresAt - now) / 1000));
  const isSecure = params.secure !== false;
  const attrs = isSecure
    ? 'HttpOnly; Secure; SameSite=None; Partitioned; Path=/'
    : 'HttpOnly; SameSite=Lax; Path=/';

  const accessCookie = `${ACCESS_COOKIE_NAME}=${encodeURIComponent(params.accessToken)}; Max-Age=${accessMaxAge}; ${attrs}`;
  const refreshCookie = params.rememberMe
    ? `${REFRESH_COOKIE_NAME}=${encodeURIComponent(params.refreshToken)}; Max-Age=${refreshMaxAge}; ${attrs}`
    : `${REFRESH_COOKIE_NAME}=${encodeURIComponent(params.refreshToken)}; ${attrs}`;
  return [accessCookie, refreshCookie];
}

export function buildClearAuthCookies(secure = true): string[] {
  const attrs = secure
    ? 'HttpOnly; Secure; SameSite=None; Partitioned; Path=/; Max-Age=0'
    : 'HttpOnly; SameSite=Lax; Path=/; Max-Age=0';
  return [
    `${ACCESS_COOKIE_NAME}=; ${attrs}`,
    `${REFRESH_COOKIE_NAME}=; ${attrs}`,
  ];
}

export function redactSecret(value: string | undefined): string {
  if (!value) return 'Not configured';
  if (value.length <= 4) return '••••';
  return `${value.slice(0, 2)}${'•'.repeat(Math.min(8, value.length - 4))}${value.slice(-2)}`;
}
