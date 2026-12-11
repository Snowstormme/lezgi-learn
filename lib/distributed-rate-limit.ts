import { checkRateLimit, type RateLimitResult } from '@/lib/rate-limit';

/**
 * Minimal interface matching Cloudflare Workers Rate Limiting binding (`ratelimits` in wrangler.jsonc).
 * See docs/cloudflare-security-and-rate-limiting.md for binding configuration.
 */
export interface CloudflareRateLimitBinding {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

/**
 * Minimal interface matching Cloudflare Workers KVNamespace for low-cost cross-isolate counters
 * (e.g. daily AI quota enforcement).
 */
export interface CloudflareKvCounterBinding {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
}

export interface DistributedRateLimitResult extends RateLimitResult {
  backend: 'cloudflare-ratelimit' | 'cloudflare-kv' | 'isolate-memory';
}

export interface DistributedRateLimitOptions {
  key: string;
  limit: number;
  windowMs: number;
  now?: number;
  cfRateLimitBinding?: CloudflareRateLimitBinding | null;
  kvBinding?: CloudflareKvCounterBinding | null;
}

/**
 * Distributed rate-limit check with graceful degradation:
 * 1. If a Cloudflare Workers Rate Limiting binding is provided, enforces it first.
 * 2. Else if a Cloudflare KV namespace binding is provided, enforces a fixed-window
 *    TTL counter across isolates (best-effort eventual consistency, very low cost).
 * 3. Always falls back to (and pairs with) the isolate-local sliding-window limiter
 *    so local Node.js dev, Vitest, and unconfigured deployments remain protected.
 */
export async function checkDistributedRateLimit(
  options: DistributedRateLimitOptions
): Promise<DistributedRateLimitResult> {
  const now = options.now ?? Date.now();
  const { key, limit, windowMs, cfRateLimitBinding, kvBinding } = options;

  // 1. Native Cloudflare Workers Rate Limiting binding (recommended for burst API limits)
  if (cfRateLimitBinding) {
    try {
      const outcome = await cfRateLimitBinding.limit({ key });
      const resetAtMs = now + windowMs;
      if (!outcome.success) {
        return {
          allowed: false,
          limit,
          remaining: 0,
          resetAtMs,
          retryAfterSec: Math.max(1, Math.ceil(windowMs / 1000)),
          backend: 'cloudflare-ratelimit',
        };
      }
      return {
        allowed: true,
        limit,
        remaining: Math.max(0, limit - 1),
        resetAtMs,
        retryAfterSec: 0,
        backend: 'cloudflare-ratelimit',
      };
    } catch {
      // Fall through to isolate-local guard if binding call fails transiently
    }
  }

  // 2. Cloudflare KV counter (recommended for low-volume daily quotas such as 5 AI msgs/day)
  if (kvBinding) {
    try {
      const windowBucket = Math.floor(now / windowMs);
      const kvKey = `rl:${key}:${windowBucket}`;
      const raw = await kvBinding.get(kvKey);
      const count = raw ? Number.parseInt(raw, 10) || 0 : 0;
      const resetAtMs = (windowBucket + 1) * windowMs;

      if (count >= limit) {
        return {
          allowed: false,
          limit,
          remaining: 0,
          resetAtMs,
          retryAfterSec: Math.max(1, Math.ceil((resetAtMs - now) / 1000)),
          backend: 'cloudflare-kv',
        };
      }

      const ttlSeconds = Math.max(60, Math.ceil((resetAtMs - now) / 1000) + 30);
      await kvBinding.put(kvKey, String(count + 1), { expirationTtl: ttlSeconds });

      return {
        allowed: true,
        limit,
        remaining: Math.max(0, limit - (count + 1)),
        resetAtMs,
        retryAfterSec: 0,
        backend: 'cloudflare-kv',
      };
    } catch {
      // Fall through to isolate-local guard
    }
  }

  // 3. Isolate-local sliding-window fallback (Node.js / Vitest / unconfigured Worker)
  const local = checkRateLimit(key, limit, windowMs, now);
  return {
    ...local,
    backend: 'isolate-memory',
  };
}
