/**
 * Lightweight sliding-window rate limiter compatible with Node.js and Cloudflare Workers isolates.
 * Protects public API routes and AI/learning Server Actions against burst abuse without paid external stores.
 */

interface BucketEntry {
  timestamps: number[];
  lastSeen: number;
}

const buckets = new Map<string, BucketEntry>();
const MAX_BUCKETS = 2000;

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAtMs: number;
  retryAfterSec: number;
}

function pruneStaleBuckets(now: number, maxAgeMs: number) {
  if (buckets.size <= MAX_BUCKETS) return;
  for (const [k, entry] of buckets.entries()) {
    if (now - entry.lastSeen > maxAgeMs) {
      buckets.delete(k);
    }
  }
  // Hard cap eviction: if IP rotation floods > MAX_BUCKETS within maxAgeMs,
  // evict oldest entries unconditionally so isolate memory stays strictly bounded.
  if (buckets.size > MAX_BUCKETS) {
    const excess = buckets.size - MAX_BUCKETS;
    let removed = 0;
    for (const k of buckets.keys()) {
      buckets.delete(k);
      removed++;
      if (removed >= excess) break;
    }
  }
}

export function getRateLimitBucketCount(): number {
  return buckets.size;
}

export function checkRateLimit(
  key: string,
  limit: number,
  windowMs: number,
  now: number = Date.now()
): RateLimitResult {
  pruneStaleBuckets(now, Math.max(windowMs * 2, 300_000));

  const windowStart = now - windowMs;
  const entry = buckets.get(key) ?? { timestamps: [], lastSeen: now };
  const recent = entry.timestamps.filter((ts) => ts > windowStart);

  if (recent.length >= limit) {
    const oldest = recent[0] ?? now;
    const resetAtMs = oldest + windowMs;
    const retryAfterSec = Math.max(1, Math.ceil((resetAtMs - now) / 1000));
    entry.timestamps = recent;
    entry.lastSeen = now;
    buckets.set(key, entry);
    return {
      allowed: false,
      limit,
      remaining: 0,
      resetAtMs,
      retryAfterSec,
    };
  }

  recent.push(now);
  entry.timestamps = recent;
  entry.lastSeen = now;
  buckets.set(key, entry);

  const resetAtMs = (recent[0] ?? now) + windowMs;
  return {
    allowed: true,
    limit,
    remaining: Math.max(0, limit - recent.length),
    resetAtMs,
    retryAfterSec: 0,
  };
}

export function resetRateLimitBuckets(): void {
  buckets.clear();
}

export function extractClientIp(headersLike: {
  get(name: string): string | null;
}): string {
  const cfIp = headersLike.get('cf-connecting-ip');
  if (cfIp) return cfIp.trim();
  const forwarded = headersLike.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  const realIp = headersLike.get('x-real-ip');
  if (realIp) return realIp.trim();
  return 'anonymous';
}
