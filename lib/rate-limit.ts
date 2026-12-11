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

const VALID_IP_RE =
  /^(?:(?:\d{1,3}\.){3}\d{1,3}|[0-9a-fA-F:]{2,45})$/;

function sanitizeIpCandidate(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 45 || !VALID_IP_RE.test(trimmed)) {
    return null;
  }
  return trimmed;
}

export function extractClientIp(headersLike: {
  get(name: string): string | null;
}): string {
  // Always trust Cloudflare's edge-injected client IP first (cannot be spoofed behind CF)
  const cfIp = sanitizeIpCandidate(headersLike.get('cf-connecting-ip'));
  if (cfIp) return cfIp;

  // In production without Cloudflare, do NOT trust arbitrary client-supplied
  // X-Forwarded-For / X-Real-IP headers unless the deployment explicitly opts in
  // via TRUST_PROXY_IP_HEADERS=1 (prevents trivial IP-spoofing rate-limit bypass).
  const allowProxyHeaders =
    process.env.NODE_ENV !== 'production' ||
    process.env.TRUST_PROXY_IP_HEADERS === '1';

  if (allowProxyHeaders) {
    const forwarded = headersLike.get('x-forwarded-for');
    if (forwarded && forwarded.length <= 256) {
      const parts = forwarded.split(',');
      const first = sanitizeIpCandidate(parts[0]);
      if (first) return first;
    }

    const realIp = sanitizeIpCandidate(headersLike.get('x-real-ip'));
    if (realIp) return realIp;
  }

  return 'anonymous';
}
