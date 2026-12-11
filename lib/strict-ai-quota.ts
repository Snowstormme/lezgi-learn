/**
 * Strict AI Usage Quota Accounting Architecture (Durable Objects + Lifecycle)
 *
 * Distinct from best-effort public API rate limiting:
 * - Cloudflare Workers Rate Limiting is approximate and per-location (PoP).
 * - Cloudflare Workers KV is eventually consistent and cannot perform atomic
 *   read-modify-write increments under concurrent requests.
 *
 * Reservation lifecycle per `requestId`:
 *   reserved (TTL-bounded) -> completed (permanent for UTC day, non-refundable)
 *                          -> refunded  (slot freed once; duplicate refunds are no-ops)
 *                          -> expired   (auto-reclaimed after TTL if server crashed mid-request)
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

export interface DurableObjectStateLike {
  storage: DurableObjectStorageLike;
  blockConcurrencyWhile?<T>(callback: () => Promise<T>): Promise<T>;
}

export type QuotaReservationStatus = 'reserved' | 'completed' | 'refunded' | 'expired';

export interface QuotaReservationRecord {
  requestId: string;
  status: QuotaReservationStatus;
  reservedAtMs: number;
  expiresAtMs: number;
  updatedAtMs: number;
}

interface QuotaDayState {
  dayKey: string;
  records: Record<string, QuotaReservationRecord>;
}

export interface StrictAiQuotaConsumeResult {
  allowed: boolean;
  deduplicated: boolean;
  state: QuotaReservationStatus | 'denied';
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
  reservationTtlMs?: number;
  durableObjectNamespace?: StrictAiQuotaDurableObjectNamespace | null;
}

export interface StrictAiQuotaFinalizeOptions {
  subjectKey: string;
  dayKey: string;
  requestId: string;
  now?: number;
  durableObjectNamespace?: StrictAiQuotaDurableObjectNamespace | null;
}

export const DEFAULT_RESERVATION_TTL_MS = 120_000; // 2 minutes max in-flight LLM reservation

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

const STORAGE_KEY = 'daily_quota_lifecycle_v2';
const MAX_TRACKED_RECORDS = 128;

function expireStaleReservations(state: QuotaDayState, nowMs: number): void {
  for (const rec of Object.values(state.records)) {
    if (rec.status === 'reserved' && rec.expiresAtMs <= nowMs) {
      rec.status = 'expired';
      rec.updatedAtMs = nowMs;
    }
  }
}

function countActiveUsage(state: QuotaDayState): number {
  let count = 0;
  for (const rec of Object.values(state.records)) {
    if (rec.status === 'reserved' || rec.status === 'completed') {
      count++;
    }
  }
  return count;
}

function trimOldNonActiveRecords(state: QuotaDayState): void {
  const keys = Object.keys(state.records);
  if (keys.length <= MAX_TRACKED_RECORDS) return;
  for (const k of keys) {
    const rec = state.records[k];
    if (rec && (rec.status === 'refunded' || rec.status === 'expired')) {
      delete state.records[k];
      if (Object.keys(state.records).length <= MAX_TRACKED_RECORDS) break;
    }
  }
}

/**
 * Cloudflare Workers Durable Object class for strictly linearizable per-subject
 * AI quota accounting with full `reserved -> completed | refunded | expired` lifecycle.
 *
 * OpenNext Cloudflare note: `.open-next/worker.js` does not auto-export custom Durable
 * Object classes. To deploy on Cloudflare Workers, use a thin custom worker entrypoint
 * that re-exports `default` from `./.open-next/worker.js` AND `export { AiQuotaDurableObject }`.
 */
export class AiQuotaDurableObject {
  private readonly storage: DurableObjectStorageLike;
  private pendingChain: Promise<void> = Promise.resolve();

  constructor(state: DurableObjectStateLike, _env?: unknown) {
    void _env;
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
      reservationTtlMs?: number;
    };
    try {
      body = (await request.json()) as typeof body;
    } catch {
      return new Response(JSON.stringify({ error: 'Invalid JSON' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const nowMs =
      typeof body.nowMs === 'number' && Number.isFinite(body.nowMs) ? body.nowMs : Date.now();
    const dayKey =
      typeof body.dayKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.dayKey)
        ? body.dayKey
        : getUtcDayKey(nowMs);
    const limit =
      typeof body.limit === 'number' && Number.isInteger(body.limit) && body.limit > 0
        ? body.limit
        : 5;
    const ttlMs =
      typeof body.reservationTtlMs === 'number' &&
      Number.isFinite(body.reservationTtlMs) &&
      body.reservationTtlMs >= 1000
        ? Math.min(body.reservationTtlMs, 600_000)
        : DEFAULT_RESERVATION_TTL_MS;
    const requestId =
      typeof body.requestId === 'string' && body.requestId.trim().length > 0
        ? body.requestId.trim().slice(0, 128)
        : `anon-${nowMs}-${Math.random().toString(36).slice(2, 10)}`;

    if (url.pathname === '/consume') {
      return this.runSerialized(async () => {
        const existing = await this.storage.get<QuotaDayState>(STORAGE_KEY);
        const state: QuotaDayState =
          existing && existing.dayKey === dayKey
            ? { dayKey: existing.dayKey, records: { ...existing.records } }
            : { dayKey, records: {} };

        expireStaleReservations(state, nowMs);

        const existingRec = state.records[requestId];
        if (existingRec && (existingRec.status === 'reserved' || existingRec.status === 'completed')) {
          const used = countActiveUsage(state);
          return new Response(
            JSON.stringify({
              allowed: true,
              deduplicated: true,
              state: existingRec.status,
              used,
              remaining: Math.max(0, limit - used),
              limit,
              dayKey,
              retryAfterSec: 0,
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }

        const usedBefore = countActiveUsage(state);
        if (usedBefore >= limit) {
          await this.storage.put(STORAGE_KEY, state);
          return new Response(
            JSON.stringify({
              allowed: false,
              deduplicated: false,
              state: 'denied',
              used: usedBefore,
              remaining: 0,
              limit,
              dayKey,
              retryAfterSec: secondsUntilNextUtcDay(nowMs),
            }),
            { status: 429, headers: { 'Content-Type': 'application/json' } }
          );
        }

        state.records[requestId] = {
          requestId,
          status: 'reserved',
          reservedAtMs: nowMs,
          expiresAtMs: nowMs + ttlMs,
          updatedAtMs: nowMs,
        };
        trimOldNonActiveRecords(state);
        await this.storage.put(STORAGE_KEY, state);

        const usedAfter = countActiveUsage(state);
        return new Response(
          JSON.stringify({
            allowed: true,
            deduplicated: false,
            state: 'reserved',
            used: usedAfter,
            remaining: Math.max(0, limit - usedAfter),
            limit,
            dayKey,
            retryAfterSec: 0,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      });
    }

    if (url.pathname === '/complete') {
      return this.runSerialized(async () => {
        const existing = await this.storage.get<QuotaDayState>(STORAGE_KEY);
        if (!existing || existing.dayKey !== dayKey) {
          return new Response(JSON.stringify({ completed: false }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        const rec = existing.records[requestId];
        if (!rec) {
          return new Response(JSON.stringify({ completed: false }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (rec.status === 'completed') {
          return new Response(JSON.stringify({ completed: true, alreadyCompleted: true }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (rec.status !== 'reserved') {
          return new Response(JSON.stringify({ completed: false }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }

        const updated: QuotaDayState = {
          dayKey: existing.dayKey,
          records: {
            ...existing.records,
            [requestId]: { ...rec, status: 'completed', updatedAtMs: nowMs },
          },
        };
        await this.storage.put(STORAGE_KEY, updated);
        return new Response(
          JSON.stringify({ completed: true, used: countActiveUsage(updated) }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      });
    }

    if (url.pathname === '/refund') {
      return this.runSerialized(async () => {
        const existing = await this.storage.get<QuotaDayState>(STORAGE_KEY);
        if (!existing || existing.dayKey !== dayKey) {
          return new Response(JSON.stringify({ refunded: false }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }

        const rec = existing.records[requestId];
        // Only an active 'reserved' slot can be refunded. Duplicate refunds,
        // already-completed requests, and expired reservations are safe no-ops.
        if (!rec || rec.status !== 'reserved') {
          return new Response(
            JSON.stringify({ refunded: false, used: countActiveUsage(existing) }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }

        const updated: QuotaDayState = {
          dayKey: existing.dayKey,
          records: {
            ...existing.records,
            [requestId]: { ...rec, status: 'refunded', updatedAtMs: nowMs },
          },
        };
        await this.storage.put(STORAGE_KEY, updated);
        return new Response(
          JSON.stringify({ refunded: true, used: countActiveUsage(updated) }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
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
 * Reserves 1 AI quota unit (`status: 'reserved'`) strictly BEFORE invoking the LLM.
 * Fails closed (`allowed: false, failClosed: true`) if a configured Durable Object errors.
 */
export async function consumeStrictAiQuota(
  options: StrictAiQuotaOptions
): Promise<StrictAiQuotaConsumeResult> {
  const nowMs = options.now ?? Date.now();
  const dayKey = getUtcDayKey(nowMs);
  const { subjectKey, limit, reservationTtlMs } = options;
  const requestId =
    options.requestId && options.requestId.trim().length > 0
      ? options.requestId.trim().slice(0, 128)
      : `anon-${nowMs}-${Math.random().toString(36).slice(2, 10)}`;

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
        body: JSON.stringify({ limit, dayKey, requestId, nowMs, reservationTtlMs }),
      });

      if (res.status !== 200 && res.status !== 429) {
        return {
          allowed: false,
          deduplicated: false,
          state: 'denied',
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
        state?: QuotaReservationStatus | 'denied';
        used: number;
        remaining: number;
        limit: number;
        dayKey: string;
        retryAfterSec: number;
      };

      return {
        allowed: Boolean(payload.allowed),
        deduplicated: Boolean(payload.deduplicated),
        state: payload.state ?? (payload.allowed ? 'reserved' : 'denied'),
        used: payload.used,
        remaining: payload.remaining,
        limit: payload.limit,
        dayKey: payload.dayKey,
        retryAfterSec: payload.retryAfterSec ?? 0,
        backend: 'cloudflare-durable-object',
        failClosed: false,
      };
    } catch {
      return {
        allowed: false,
        deduplicated: false,
        state: 'denied',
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

  // Single-isolate dev/test fallback with identical reservation lifecycle
  pruneLocalQuotaStore(dayKey);
  const existing = localQuotaStore.get(subjectKey);
  const state: QuotaDayState =
    existing && existing.dayKey === dayKey ? existing : { dayKey, records: {} };

  expireStaleReservations(state, nowMs);

  const existingRec = state.records[requestId];
  if (existingRec && (existingRec.status === 'reserved' || existingRec.status === 'completed')) {
    const used = countActiveUsage(state);
    return {
      allowed: true,
      deduplicated: true,
      state: existingRec.status,
      used,
      remaining: Math.max(0, limit - used),
      limit,
      dayKey,
      retryAfterSec: 0,
      backend: 'in-process-dev-fallback',
      failClosed: false,
    };
  }

  const usedBefore = countActiveUsage(state);
  if (usedBefore >= limit) {
    localQuotaStore.set(subjectKey, state);
    return {
      allowed: false,
      deduplicated: false,
      state: 'denied',
      used: usedBefore,
      remaining: 0,
      limit,
      dayKey,
      retryAfterSec: secondsUntilNextUtcDay(nowMs),
      backend: 'in-process-dev-fallback',
      failClosed: false,
    };
  }

  const ttlMs =
    typeof reservationTtlMs === 'number' && reservationTtlMs >= 1000
      ? Math.min(reservationTtlMs, 600_000)
      : DEFAULT_RESERVATION_TTL_MS;

  state.records[requestId] = {
    requestId,
    status: 'reserved',
    reservedAtMs: nowMs,
    expiresAtMs: nowMs + ttlMs,
    updatedAtMs: nowMs,
  };
  trimOldNonActiveRecords(state);
  localQuotaStore.set(subjectKey, state);

  const usedAfter = countActiveUsage(state);
  return {
    allowed: true,
    deduplicated: false,
    state: 'reserved',
    used: usedAfter,
    remaining: Math.max(0, limit - usedAfter),
    limit,
    dayKey,
    retryAfterSec: 0,
    backend: 'in-process-dev-fallback',
    failClosed: false,
  };
}

/**
 * Transitions a `reserved` slot to `completed` (permanent for `dayKey`, non-refundable).
 */
export async function completeStrictAiQuota(
  options: StrictAiQuotaFinalizeOptions
): Promise<boolean> {
  const nowMs = options.now ?? Date.now();
  const doNamespace =
    options.durableObjectNamespace !== undefined
      ? options.durableObjectNamespace
      : await resolveStrictAiQuotaDurableObject();

  if (doNamespace) {
    try {
      const id = doNamespace.idFromName(options.subjectKey);
      const stub = doNamespace.get(id);
      const res = await stub.fetch('https://ai-quota.internal/complete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          dayKey: options.dayKey,
          requestId: options.requestId,
          nowMs,
        }),
      });
      if (!res.ok) return false;
      const payload = (await res.json()) as { completed?: boolean };
      return Boolean(payload.completed);
    } catch {
      return false;
    }
  }

  const existing = localQuotaStore.get(options.subjectKey);
  if (!existing || existing.dayKey !== options.dayKey) return false;
  const rec = existing.records[options.requestId];
  if (!rec) return false;
  if (rec.status === 'completed') return true;
  if (rec.status !== 'reserved') return false;

  rec.status = 'completed';
  rec.updatedAtMs = nowMs;
  localQuotaStore.set(options.subjectKey, existing);
  return true;
}

/**
 * Transitions a `reserved` slot to `refunded` when an upstream LLM call fails.
 * Duplicate refunds and refunds on already-completed requests are safe no-ops (`false`).
 */
export async function refundStrictAiQuota(
  options: StrictAiQuotaFinalizeOptions
): Promise<boolean> {
  const nowMs = options.now ?? Date.now();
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
        body: JSON.stringify({
          dayKey: options.dayKey,
          requestId: options.requestId,
          nowMs,
        }),
      });
      if (!res.ok) return false;
      const payload = (await res.json()) as { refunded?: boolean };
      return Boolean(payload.refunded);
    } catch {
      return false;
    }
  }

  const existing = localQuotaStore.get(options.subjectKey);
  if (!existing || existing.dayKey !== options.dayKey) return false;
  const rec = existing.records[options.requestId];
  if (!rec || rec.status !== 'reserved') return false;

  rec.status = 'refunded';
  rec.updatedAtMs = nowMs;
  localQuotaStore.set(options.subjectKey, existing);
  return true;
}
