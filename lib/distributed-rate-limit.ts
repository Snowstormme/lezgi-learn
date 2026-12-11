import { checkRateLimit, type RateLimitResult } from '@/lib/rate-limit';

/**
 * BEST-EFFORT ABUSE PROTECTION FOR PUBLIC API & MCP TRAFFIC.
 *
 * IMPORTANT ARCHITECTURAL DISTINCTION:
 * - Cloudflare Workers Rate Limiting (`API_RATE_LIMITER`) is approximate and per-location (PoP).
 * - Cloudflare Workers KV is eventually consistent and NOT an atomic counter.
 * - Isolate-local memory (`checkRateLimit`) is single-isolate best-effort only.
 *
 * Do NOT use this module for globally strict AI usage accounting.
 * For strict per-subject AI quotas, use `lib/strict-ai-quota.ts` (Durable Objects).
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

export interface CloudflareRateLimitEnvBindings {
  cfRateLimitBinding: CloudflareRateLimitBinding | null;
  kvBinding: CloudflareKvCounterBinding | null;
}

/**
 * Safely resolves optional Cloudflare Workers bindings (`API_RATE_LIMITER`, `AI_QUOTA_KV`)
 * from `@opennextjs/cloudflare` context. Returns nulls cleanly outside Cloudflare Workers
 * (Node.js dev, Vitest, or deployments where bindings are not yet provisioned).
 */
export async function resolveCloudflareRateLimitBindings(): Promise<CloudflareRateLimitEnvBindings> {
  try {
    const mod = await import('@opennextjs/cloudflare');
    const ctx = await mod.getCloudflareContext({ async: true });
    const env = ctx?.env as Record<string, unknown> | undefined;
    if (!env || typeof env !== 'object') {
      return { cfRateLimitBinding: null, kvBinding: null };
    }

    const rawRl = env.API_RATE_LIMITER as Partial<CloudflareRateLimitBinding> | undefined;
    const cfRateLimitBinding =
      rawRl && typeof rawRl.limit === 'function'
        ? (rawRl as CloudflareRateLimitBinding)
        : null;

    const rawKv = env.AI_QUOTA_KV as Partial<CloudflareKvCounterBinding> | undefined;
    const kvBinding =
      rawKv && typeof rawKv.get === 'function' && typeof rawKv.put === 'function'
        ? (rawKv as CloudflareKvCounterBinding)
        : null;

    return { cfRateLimitBinding, kvBinding };
  } catch {
    return { cfRateLimitBinding: null, kvBinding: null };
  }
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
