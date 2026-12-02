import 'server-only';

export const PUBLIC_CLAIM_RATE_LIMIT = 10;
export const PUBLIC_CLAIM_WINDOW_MS = 60_000;
const DEFAULT_MAX_BUCKETS = 10_000;

export type RateLimitResult = {
  allowed: boolean;
  remaining: number;
  retryAfterSec: number;
};

export type SlidingWindowRateLimiterOptions = {
  limit: number;
  windowMs: number;
  maxBuckets?: number;
  now?: () => number;
};

/**
 * Lightweight in-memory sliding-window rate limiter used as defense-in-depth
 * alongside Vercel Firewall on public unauthenticated write endpoints.
 */
export class SlidingWindowRateLimiter {
  private readonly limit: number;
  private readonly windowMs: number;
  private readonly maxBuckets: number;
  private readonly now: () => number;
  private readonly buckets = new Map<string, number[]>();

  constructor(options: SlidingWindowRateLimiterOptions) {
    if (!Number.isInteger(options.limit) || options.limit <= 0) {
      throw new RangeError('Rate limit must be a positive integer');
    }
    if (!Number.isInteger(options.windowMs) || options.windowMs <= 0) {
      throw new RangeError('Rate limit windowMs must be a positive integer');
    }
    this.limit = options.limit;
    this.windowMs = options.windowMs;
    this.maxBuckets = options.maxBuckets ?? DEFAULT_MAX_BUCKETS;
    this.now = options.now ?? Date.now;
  }

  /**
   * Checks and records a single hit for `key` within the active sliding window.
   */
  check(key: string): RateLimitResult {
    const currentTime = this.now();
    const cutoff = currentTime - this.windowMs;

    if (this.buckets.size > this.maxBuckets) {
      this.pruneExpired(cutoff);
    }

    const existing = this.buckets.get(key) ?? [];
    const active = existing.filter((timestamp) => timestamp > cutoff);

    if (active.length >= this.limit) {
      this.buckets.set(key, active);
      const oldest = active[0] ?? currentTime;
      const retryAfterMs = Math.max(1, oldest + this.windowMs - currentTime);
      return {
        allowed: false,
        remaining: 0,
        retryAfterSec: Math.ceil(retryAfterMs / 1000),
      };
    }

    active.push(currentTime);
    this.buckets.set(key, active);

    return {
      allowed: true,
      remaining: Math.max(0, this.limit - active.length),
      retryAfterSec: 0,
    };
  }

  /** Clears all recorded buckets (primarily for deterministic tests). */
  reset(): void {
    this.buckets.clear();
  }

  private pruneExpired(cutoff: number): void {
    for (const [key, timestamps] of this.buckets.entries()) {
      const active = timestamps.filter((timestamp) => timestamp > cutoff);
      if (active.length === 0) {
        this.buckets.delete(key);
      } else {
        this.buckets.set(key, active);
      }
    }
  }
}

/**
 * Extracts the client IP address from standard reverse-proxy headers (`x-forwarded-for`,
 * `x-real-ip`), falling back to `'unknown'` when neither header is present.
 */
export function extractClientIp(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first && first.length > 0) {
      return first;
    }
  }

  const realIp = request.headers.get('x-real-ip')?.trim();
  if (realIp && realIp.length > 0) {
    return realIp;
  }

  return 'unknown';
}

/** Shared limiter for `POST /api/v1/public/sessions/:slug/claims` (10 req / 60s / IP). */
export const publicClaimRateLimiter = new SlidingWindowRateLimiter({
  limit: PUBLIC_CLAIM_RATE_LIMIT,
  windowMs: PUBLIC_CLAIM_WINDOW_MS,
});
