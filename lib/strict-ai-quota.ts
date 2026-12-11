/**
 * Strict AI Usage Quota Accounting Architecture
 *
 * Distinct from best-effort public API rate limiting:
 * - Cloudflare Workers Rate Limiting is approximate and per-location (PoP).
 * - Cloudflare Workers KV is eventually consistent and cannot perform atomic
 *   read-modify-write increments under concurrent requests.
 *
 * For strict per-subject AI quotas, this module defines:
 * 1. `AiQuotaDurableObject` — a single-threaded per-subject Durable Object actor
 *    providing linearizable atomic `/consume` (with requestId idempotency) and
 *    `/refund` (on upstream LLM failure) across UTC day boundaries.
 * 2. `consumeStrictAiQuota` / `refundStrictAiQuota` — fail-closed client helpers
 *    that NEVER silently allow unlimited AI requests when a configured Durable
 *    Object backend fails.
 */

export interface DurableObjectIdLike {
  toString(): string;
}

export interface DurableObjectStubLike {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}

export interface StrictAiQuotaDurableObjectNamespace {
  idFromName(name: string): DurableObjectIdLike;
  get(id: DurableObjectIdLike): DurableObjectStubLike;
}

export interface DurableObjectStorageLike {
  get<T = unknown>(key: string): Promise<T | undefined>;
  put<T = unknown>(key: string, value: T): Promise<void>;
}

interface QuotaDayState {
  dayKey: string;
  used: number;
  consumedRequestIds: string[];
}

export interface StrictAiQuotaConsumeResult {
  allowed: boolean;
  deduplicated: boolean;
  used: number;
  remaining: number;
  limit: number;
  dayKey: string;
  retryAfterSec: number;
  backend: 'cloudflare-durable-object' | 'in-process-dev-fallback' | 'durable-object-error';
  failClosed: boolean;
}

export interface StrictAiQuotaOptions {
  subjectKey: string;
  limit: number;
  now?: number;
  requestId?: string;
  durableObjectNamespace?: StrictAiQuotaDurableObjectNamespace | null;
}

export function getUtcDayKey(nowMs: number = Date.now()): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

export function secondsUntilNextUtcDay(nowMs: number = Date.now()): number {
  const d = new Date(nowMs);
  const nextMidnightMs = Date.UTC(
    d.getUTCFullYear(),
    d.getUTCMonth(),
    d.getUTCDate() + 1,
    0,
    0,
    0,
    0
  );
  return Math.max(1, Math.ceil((nextMidnightMs - nowMs) / 1000));
}

const STORAGE_KEY = 'daily_quota_state_v1';
const MAX_TRACKED_REQUEST_IDS = 64;

/**
 * Reference Cloudflare Durable Object class for strictly linearizable per-subject
 * AI quota accounting. Deploy by exporting this class from the Worker entrypoint
 * and binding `AI_QUOTA_DO` in `wrangler.jsonc`.
 */
export class AiQuotaDurableObject {
  private readonly storage: DurableObjectStorageLike;
  private pendingChain: Promise<void> = Promise.resolve();

  constructor(state: { storage: DurableObjectStorageLike }) {
    this.storage = state.storage;
  }

  private runSerialized<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.pendingChain.then(fn, fn);
    this.pendingChain = next.then(
      () => undefined,
      () => undefined
    );
    return next;
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (request.method !== 'POST') {
      return new Response(JSON.stringify({ error: 'Method not allowed' }), {
        status: 405,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    let body: {
      limit?: number;
      dayKey?: string;
      requestId?: string;
      nowMs?: number;
    };
    try {
      body = (await request.json()) as typeof body;
    } catch {
      return new Response(JSON.stringify({ error: 'Invalid JSON' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const nowMs = typeof body.nowMs === 'number' && Number.isFinite(body.nowMs) ? body.nowMs : Date.now();
    const dayKey =
      typeof body.dayKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.dayKey)
        ? body.dayKey
        : getUtcDayKey(nowMs);
    const limit =
      typeof body.limit === 'number' && Number.isInteger(body.limit) && body.limit > 0
        ? body.limit
        : 5;
    const requestId =
      typeof body.requestId === 'string' && body.requestId.trim().length > 0
        ? body.requestId.trim().slice(0, 128)
        : undefined;

    if (url.pathname === '/consume') {
      return this.runSerialized(async () => {
        const existing = await this.storage.get<QuotaDayState>(STORAGE_KEY);
        const state: QuotaDayState =
          existing && existing.dayKey === dayKey
            ? {
                dayKey: existing.dayKey,
                used: existing.used,
                consumedRequestIds: [...existing.consumedRequestIds],
              }
            : { dayKey, used: 0, consumedRequestIds: [] };

        if (requestId && state.consumedRequestIds.includes(requestId)) {
          return new Response(
            JSON.stringify({
              allowed: true,
              deduplicated: true,
              used: state.used,
              remaining: Math.max(0, limit - state.used),
              limit,
              dayKey,
              retryAfterSec: 0,
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }

        if (state.used >= limit) {
          return new Response(
            JSON.stringify({
              allowed: false,
              deduplicated: false,
              used: state.used,
              remaining: 0,
              limit,
              dayKey,
              retryAfterSec: secondsUntilNextUtcDay(nowMs),
            }),
            { status: 429, headers: { 'Content-Type': 'application/json' } }
          );
        }

        state.used += 1;
        if (requestId) {
          state.consumedRequestIds.push(requestId);
          if (state.consumedRequestIds.length > MAX_TRACKED_REQUEST_IDS) {
            state.consumedRequestIds.shift();
          }
        }
        await this.storage.put(STORAGE_KEY, state);

        return new Response(
          JSON.stringify({
            allowed: true,
            deduplicated: false,
            used: state.used,
            remaining: Math.max(0, limit - state.used),
            limit,
            dayKey,
            retryAfterSec: 0,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      });
    }

    if (url.pathname === '/refund') {
      return this.runSerialized(async () => {
        if (!requestId) {
          return new Response(JSON.stringify({ refunded: false }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        const existing = await this.storage.get<QuotaDayState>(STORAGE_KEY);
        if (!existing || existing.dayKey !== dayKey) {
          return new Response(JSON.stringify({ refunded: false }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }

        const idx = existing.consumedRequestIds.indexOf(requestId);
        if (idx === -1) {
          return new Response(JSON.stringify({ refunded: false }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }

        const updated: QuotaDayState = {
          dayKey: existing.dayKey,
          used: Math.max(0, existing.used - 1),
          consumedRequestIds: existing.consumedRequestIds.filter((id) => id !== requestId),
        };
        await this.storage.put(STORAGE_KEY, updated);
        return new Response(JSON.stringify({ refunded: true, used: updated.used }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      });
    }

    return new Response(JSON.stringify({ error: 'Not found' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    });
  }
}

// Single-isolate synchronous fallback store (for local Node.js dev / Vitest when AI_QUOTA_DO is not bound).
const localQuotaStore = new Map<string, QuotaDayState>();
const MAX_LOCAL_QUOTA_SUBJECTS = 2000;

export function resetLocalStrictAiQuotaStore(): void {
  localQuotaStore.clear();
}

function pruneLocalQuotaStore(currentDayKey: string) {
  if (localQuotaStore.size <= MAX_LOCAL_QUOTA_SUBJECTS) return;
  for (const [k, v] of localQuotaStore.entries()) {
    if (v.dayKey !== currentDayKey) {
      localQuotaStore.delete(k);
    }
  }
  if (localQuotaStore.size > MAX_LOCAL_QUOTA_SUBJECTS) {
    const excess = localQuotaStore.size - MAX_LOCAL_QUOTA_SUBJECTS;
    let removed = 0;
    for (const k of localQuotaStore.keys()) {
      localQuotaStore.delete(k);
      removed++;
      if (removed >= excess) break;
    }
  }
}

export async function resolveStrictAiQuotaDurableObject(): Promise<StrictAiQuotaDurableObjectNamespace | null> {
  try {
    const mod = await import('@opennextjs/cloudflare');
    const ctx = await mod.getCloudflareContext({ async: true });
    const env = ctx?.env as Record<string, unknown> | undefined;
    if (!env || typeof env !== 'object') return null;

    const raw = env.AI_QUOTA_DO as Partial<StrictAiQuotaDurableObjectNamespace> | undefined;
    if (raw && typeof raw.idFromName === 'function' && typeof raw.get === 'function') {
      return raw as StrictAiQuotaDurableObjectNamespace;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Reserves 1 AI quota unit strictly BEFORE invoking the LLM.
 * - When `AI_QUOTA_DO` is configured: executes atomically inside the per-subject
 *   Durable Object. On any DO error or unexpected status, FAILS CLOSED (`allowed: false`,
 *   `failClosed: true`) so backend outages cannot unlock unlimited AI consumption.
 * - When `AI_QUOTA_DO` is absent (local dev / Vitest / unconfigured staging):
 *   enforces the same atomic consume/idempotency/day-boundary rules in-process
 *   (single-isolate only).
 */
export async function consumeStrictAiQuota(
  options: StrictAiQuotaOptions
): Promise<StrictAiQuotaConsumeResult> {
  const nowMs = options.now ?? Date.now();
  const dayKey = getUtcDayKey(nowMs);
  const { subjectKey, limit, requestId } = options;

  const doNamespace =
    options.durableObjectNamespace !== undefined
      ? options.durableObjectNamespace
      : await resolveStrictAiQuotaDurableObject();

  if (doNamespace) {
    try {
      const id = doNamespace.idFromName(subjectKey);
      const stub = doNamespace.get(id);
      const res = await stub.fetch('https://ai-quota.internal/consume', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ limit, dayKey, requestId, nowMs }),
      });

      if (res.status !== 200 && res.status !== 429) {
        return {
          allowed: false,
          deduplicated: false,
          used: limit,
          remaining: 0,
          limit,
          dayKey,
          retryAfterSec: 60,
          backend: 'durable-object-error',
          failClosed: true,
        };
      }

      const payload = (await res.json()) as {
        allowed: boolean;
        deduplicated?: boolean;
        used: number;
        remaining: number;
        limit: number;
        dayKey: string;
        retryAfterSec: number;
      };

      return {
        allowed: Boolean(payload.allowed),
        deduplicated: Boolean(payload.deduplicated),
        used: payload.used,
        remaining: payload.remaining,
        limit: payload.limit,
        dayKey: payload.dayKey,
        retryAfterSec: payload.retryAfterSec ?? 0,
        backend: 'cloudflare-durable-object',
        failClosed: false,
      };
    } catch {
      // Fail-closed: never silently allow unlimited expensive AI calls when strict DO fails
      return {
        allowed: false,
        deduplicated: false,
        used: limit,
        remaining: 0,
        limit,
        dayKey,
        retryAfterSec: 60,
        backend: 'durable-object-error',
        failClosed: true,
      };
    }
  }

  // Single-isolate dev/test fallback (synchronous JS turn -> atomic within one isolate)
  pruneLocalQuotaStore(dayKey);
  const existing = localQuotaStore.get(subjectKey);
  const state: QuotaDayState =
    existing && existing.dayKey === dayKey
      ? existing
      : { dayKey, used: 0, consumedRequestIds: [] };

  if (requestId && state.consumedRequestIds.includes(requestId)) {
    return {
      allowed: true,
      deduplicated: true,
      used: state.used,
      remaining: Math.max(0, limit - state.used),
      limit,
      dayKey,
      retryAfterSec: 0,
      backend: 'in-process-dev-fallback',
      failClosed: false,
    };
  }

  if (state.used >= limit) {
    localQuotaStore.set(subjectKey, state);
    return {
      allowed: false,
      deduplicated: false,
      used: state.used,
      remaining: 0,
      limit,
      dayKey,
      retryAfterSec: secondsUntilNextUtcDay(nowMs),
      backend: 'in-process-dev-fallback',
      failClosed: false,
    };
  }

  state.used += 1;
  if (requestId) {
    state.consumedRequestIds.push(requestId);
    if (state.consumedRequestIds.length > MAX_TRACKED_REQUEST_IDS) {
      state.consumedRequestIds.shift();
    }
  }
  localQuotaStore.set(subjectKey, state);

  return {
    allowed: true,
    deduplicated: false,
    used: state.used,
    remaining: Math.max(0, limit - state.used),
    limit,
    dayKey,
    retryAfterSec: 0,
    backend: 'in-process-dev-fallback',
    failClosed: false,
  };
}

/**
 * Releases a previously reserved AI quota unit when an upstream LLM call fails
 * with an unhandled exception before returning a reply.
 */
export async function refundStrictAiQuota(
  options: Pick<StrictAiQuotaOptions, 'subjectKey' | 'now' | 'requestId' | 'durableObjectNamespace'>
): Promise<boolean> {
  if (!options.requestId) return false;
  const nowMs = options.now ?? Date.now();
  const dayKey = getUtcDayKey(nowMs);

  const doNamespace =
    options.durableObjectNamespace !== undefined
      ? options.durableObjectNamespace
      : await resolveStrictAiQuotaDurableObject();

  if (doNamespace) {
    try {
      const id = doNamespace.idFromName(options.subjectKey);
      const stub = doNamespace.get(id);
      const res = await stub.fetch('https://ai-quota.internal/refund', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dayKey, requestId: options.requestId, nowMs }),
      });
      if (!res.ok) return false;
      const payload = (await res.json()) as { refunded?: boolean };
      return Boolean(payload.refunded);
    } catch {
      return false;
    }
  }

  const existing = localQuotaStore.get(options.subjectKey);
  if (!existing || existing.dayKey !== dayKey) return false;
  const idx = existing.consumedRequestIds.indexOf(options.requestId);
  if (idx === -1) return false;

  existing.used = Math.max(0, existing.used - 1);
  existing.consumedRequestIds.splice(idx, 1);
  localQuotaStore.set(options.subjectKey, existing);
  return true;
}
