interface BucketRecord {
  timestamps: number[];
  failedAttempts: number;
  lockedUntil: number;
  lastActivity: number;
}

export class SecurityRateLimiter {
  private buckets = new Map<string, BucketRecord>();
  private readonly maxBuckets = 5000;

  constructor(
    private windowMs = 60_000,
    private maxRequestsPerWindow = 180,
    private maxFailedAttempts = 8,
    private lockoutMs = 5 * 60 * 1000,
  ) {}

  updateLimits(opts: {
    maxRequestsPerWindow?: number;
    maxFailedAttempts?: number;
    lockoutMs?: number;
  }): void {
    if (opts.maxRequestsPerWindow) this.maxRequestsPerWindow = opts.maxRequestsPerWindow;
    if (opts.maxFailedAttempts) this.maxFailedAttempts = opts.maxFailedAttempts;
    if (opts.lockoutMs) this.lockoutMs = opts.lockoutMs;
  }

  private getBucket(key: string): BucketRecord {
    const now = Date.now();
    let bucket = this.buckets.get(key);
    if (!bucket) {
      if (this.buckets.size >= this.maxBuckets) {
        this.prune(now);
      }
      bucket = { timestamps: [], failedAttempts: 0, lockedUntil: 0, lastActivity: now };
      this.buckets.set(key, bucket);
    }
    bucket.lastActivity = now;
    return bucket;
  }

  isLockedOut(key: string): { locked: boolean; retryAfterMs: number } {
    const bucket = this.buckets.get(key);
    if (!bucket) return { locked: false, retryAfterMs: 0 };
    const now = Date.now();
    if (bucket.lockedUntil > now) {
      return { locked: true, retryAfterMs: bucket.lockedUntil - now };
    }
    return { locked: false, retryAfterMs: 0 };
  }

  checkRateLimit(key: string, customLimit?: number): { allowed: boolean; remaining: number; retryAfterMs: number } {
    const now = Date.now();
    const bucket = this.getBucket(key);
    if (bucket.lockedUntil > now) {
      return { allowed: false, remaining: 0, retryAfterMs: bucket.lockedUntil - now };
    }
    const cutoff = now - this.windowMs;
    while (bucket.timestamps.length > 0 && bucket.timestamps[0] < cutoff) {
      bucket.timestamps.shift();
    }
    const limit = customLimit ?? this.maxRequestsPerWindow;
    if (bucket.timestamps.length >= limit) {
      const retryAfterMs = Math.max(500, bucket.timestamps[0] + this.windowMs - now);
      return { allowed: false, remaining: 0, retryAfterMs };
    }
    bucket.timestamps.push(now);
    return { allowed: true, remaining: Math.max(0, limit - bucket.timestamps.length), retryAfterMs: 0 };
  }

  recordAuthFailure(key: string): { locked: boolean; attempts: number } {
    const bucket = this.getBucket(key);
    const now = Date.now();
    if (bucket.lockedUntil > now) {
      return { locked: true, attempts: bucket.failedAttempts };
    }
    bucket.failedAttempts += 1;
    if (bucket.failedAttempts >= this.maxFailedAttempts) {
      bucket.lockedUntil = now + this.lockoutMs;
      return { locked: true, attempts: bucket.failedAttempts };
    }
    return { locked: false, attempts: bucket.failedAttempts };
  }

  recordAuthSuccess(key: string): void {
    const bucket = this.buckets.get(key);
    if (bucket) {
      bucket.failedAttempts = 0;
      bucket.lockedUntil = 0;
    }
  }

  getStats(): { trackedIps: number; lockedIps: number } {
    const now = Date.now();
    let lockedIps = 0;
    for (const bucket of this.buckets.values()) {
      if (bucket.lockedUntil > now) lockedIps += 1;
    }
    return { trackedIps: this.buckets.size, lockedIps };
  }

  prune(now = Date.now()): void {
    const staleThreshold = now - Math.max(this.windowMs, this.lockoutMs);
    for (const [key, bucket] of this.buckets.entries()) {
      if (bucket.lastActivity < staleThreshold && bucket.lockedUntil <= now) {
        this.buckets.delete(key);
      }
    }
    if (this.buckets.size >= this.maxBuckets) {
      const dropCount = Math.floor(this.maxBuckets * 0.2);
      let dropped = 0;
      for (const key of this.buckets.keys()) {
        this.buckets.delete(key);
        dropped += 1;
        if (dropped >= dropCount) break;
      }
    }
  }

  clear(key?: string): void {
    if (key) {
      this.buckets.delete(key);
    } else {
      this.buckets.clear();
    }
  }
}
