import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import {
  extractClientIp,
  PUBLIC_CLAIM_RATE_LIMIT,
  PUBLIC_CLAIM_WINDOW_MS,
  SlidingWindowRateLimiter,
} from '@/server/rate-limit';

describe('SlidingWindowRateLimiter', () => {
  it('allows up to the configured limit and blocks the next request with retryAfterSec', () => {
    let clock = 1_000_000;
    const limiter = new SlidingWindowRateLimiter({
      limit: PUBLIC_CLAIM_RATE_LIMIT,
      windowMs: PUBLIC_CLAIM_WINDOW_MS,
      now: () => clock,
    });

    for (let i = 1; i <= PUBLIC_CLAIM_RATE_LIMIT; i += 1) {
      const res = limiter.check('203.0.113.10');
      expect(res.allowed).toBe(true);
      expect(res.remaining).toBe(PUBLIC_CLAIM_RATE_LIMIT - i);
      expect(res.retryAfterSec).toBe(0);
    }

    const blocked = limiter.check('203.0.113.10');
    expect(blocked.allowed).toBe(false);
    expect(blocked.remaining).toBe(0);
    expect(blocked.retryAfterSec).toBe(60);

    // Advance 25 seconds — still blocked, retryAfterSec drops to 35s
    clock += 25_000;
    const stillBlocked = limiter.check('203.0.113.10');
    expect(stillBlocked.allowed).toBe(false);
    expect(stillBlocked.retryAfterSec).toBe(35);

    // Advance past the 60s window — allowed again
    clock += 35_001;
    const recovered = limiter.check('203.0.113.10');
    expect(recovered.allowed).toBe(true);
    expect(recovered.remaining).toBe(PUBLIC_CLAIM_RATE_LIMIT - 1);
  });

  it('isolates rate-limit buckets per IP address', () => {
    const limiter = new SlidingWindowRateLimiter({
      limit: 2,
      windowMs: 60_000,
      now: () => 10_000,
    });

    expect(limiter.check('1.1.1.1').allowed).toBe(true);
    expect(limiter.check('1.1.1.1').allowed).toBe(true);
    expect(limiter.check('1.1.1.1').allowed).toBe(false);

    // Different IP is unaffected
    expect(limiter.check('2.2.2.2').allowed).toBe(true);
  });

  it('prunes expired buckets when maxBuckets is exceeded', () => {
    let clock = 0;
    const limiter = new SlidingWindowRateLimiter({
      limit: 1,
      windowMs: 1_000,
      maxBuckets: 2,
      now: () => clock,
    });

    expect(limiter.check('ip-1').allowed).toBe(true);
    expect(limiter.check('ip-2').allowed).toBe(true);
    expect(limiter.check('ip-3').allowed).toBe(true);

    clock = 2_000;
    expect(limiter.check('ip-1').allowed).toBe(true);
  });
});

describe('extractClientIp', () => {
  it('prefers the left-most IP in x-forwarded-for', () => {
    const req = new Request('https://example.com', {
      headers: {
        'x-forwarded-for': ' 198.51.100.42 , 10.0.0.1 ',
        'x-real-ip': '10.0.0.2',
      },
    });
    expect(extractClientIp(req)).toBe('198.51.100.42');
  });

  it('falls back to x-real-ip and then unknown', () => {
    const withRealIp = new Request('https://example.com', {
      headers: { 'x-real-ip': ' 192.0.2.5 ' },
    });
    expect(extractClientIp(withRealIp)).toBe('192.0.2.5');

    const noHeaders = new Request('https://example.com');
    expect(extractClientIp(noHeaders)).toBe('unknown');
  });
});
