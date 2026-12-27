import crypto from 'node:crypto';
import type { LogCategory, LogLevel, SystemLogEntry } from '../types.ts';

const SECRET_PATTERNS: Array<[RegExp, string]> = [
  [/scrypt:[a-zA-Z0-9]+:[a-f0-9]+/gi, 'scrypt:[REDACTED]'],
  [/Bearer\s+[a-f0-9]{16,}/gi, 'Bearer [REDACTED]'],
  [/Basic\s+[A-Za-z0-9+/=]{8,}/gi, 'Basic [REDACTED]'],
  [/(password|secret|token|authorization|cookie)\s*[:=]\s*[^\s,;]+/gi, '$1=[REDACTED]'],
  [/\/\/([^:/@\s]+):([^@/\s]+)@/g, '//$1:[REDACTED]@'],
];

export function redactLogMessage(raw: string): string {
  let msg = String(raw || '').slice(0, 600);
  for (const [pattern, replacement] of SECRET_PATTERNS) {
    msg = msg.replace(pattern, replacement);
  }
  return msg;
}

export class SystemLogger {
  private entries: SystemLogEntry[] = [];
  private readonly maxEntries: number;

  constructor(maxEntries = 300) {
    this.maxEntries = maxEntries;
  }

  log(level: LogLevel, category: LogCategory, message: string): SystemLogEntry {
    const entry: SystemLogEntry = {
      id: crypto.randomBytes(5).toString('hex'),
      timestamp: Date.now(),
      level,
      category,
      message: redactLogMessage(message),
    };
    this.entries.unshift(entry);
    if (this.entries.length > this.maxEntries) {
      this.entries.length = this.maxEntries;
    }
    return entry;
  }

  info(category: LogCategory, message: string): SystemLogEntry {
    return this.log('info', category, message);
  }

  warn(category: LogCategory, message: string): SystemLogEntry {
    return this.log('warn', category, message);
  }

  error(category: LogCategory, message: string): SystemLogEntry {
    return this.log('error', category, message);
  }

  security(category: LogCategory, message: string): SystemLogEntry {
    return this.log('security', category, message);
  }

  getLogs(opts?: { level?: LogLevel; category?: LogCategory; limit?: number }): SystemLogEntry[] {
    let out = this.entries;
    if (opts?.level) out = out.filter((e) => e.level === opts.level);
    if (opts?.category) out = out.filter((e) => e.category === opts.category);
    const limit = Math.max(1, Math.min(300, opts?.limit ?? 150));
    return out.slice(0, limit);
  }

  clear(): void {
    this.entries = [];
  }
}

export const systemLogger = new SystemLogger(300);
