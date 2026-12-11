import { describe, expect, it } from 'vitest';
import {
  AiQuotaDurableObject,
  completeStrictAiQuota,
  consumeStrictAiQuota,
  refundStrictAiQuota,
  resetLocalStrictAiQuotaStore,
  type DurableObjectStorageLike,
  type StrictAiQuotaDurableObjectNamespace,
} from '@/lib/strict-ai-quota';

function createMockDurableObjectNamespace(
  asyncLatencyMs = 0
): StrictAiQuotaDurableObjectNamespace {
  const instances = new Map<string, AiQuotaDurableObject>();

  return {
    idFromName(name: string) {
      return { toString: () => name };
    },
    get(id) {
      const key = id.toString();
      let actor = instances.get(key);
      if (!actor) {
        const mem = new Map<string, unknown>();
        const storage: DurableObjectStorageLike = {
          async get<T>(k: string) {
            if (asyncLatencyMs > 0) {
              await new Promise((r) => setTimeout(r, asyncLatencyMs));
            }
            return mem.get(k) as T | undefined;
          },
          async put<T>(k: string, v: T) {
            if (asyncLatencyMs > 0) {
              await new Promise((r) => setTimeout(r, asyncLatencyMs));
            }
            mem.set(k, v);
          },
        };
        actor = new AiQuotaDurableObject({ storage });
        instances.set(key, actor);
      }
      return {
        fetch: (input, init) => actor!.fetch(new Request(input, init)),
      };
    },
  };
}

describe('P2.3: Strict AI Quota Lifecycle & Abuse Resistance', () => {
  it('enforces exact concurrency serialization: 15 parallel requests with async storage allow exactly 5', async () => {
    const ns = createMockDurableObjectNamespace(5);
    const fixedNow = Date.UTC(2026, 11, 12, 12, 0, 0);

    const results = await Promise.all(
      Array.from({ length: 15 }, (_, idx) =>
        consumeStrictAiQuota({
          subjectKey: 'user:concurrent-learner-1',
          limit: 5,
          now: fixedNow,
          requestId: `req-conc-${idx}`,
          durableObjectNamespace: ns,
        })
      )
    );

    const allowed = results.filter((r) => r.allowed);
    const denied = results.filter((r) => !r.allowed);

    expect(allowed.length).toBe(5);
    expect(denied.length).toBe(10);
    expect(allowed.every((r) => r.state === 'reserved')).toBe(true);
    expect(allowed.every((r) => r.backend === 'cloudflare-durable-object')).toBe(true);
    expect(denied.every((r) => r.remaining === 0 && r.retryAfterSec > 0)).toBe(true);
  });

  it('fails closed when a configured Durable Object throws or returns 500 during reservation, and handles refund outage safely', async () => {
    const throwingNs: StrictAiQuotaDurableObjectNamespace = {
      idFromName: (n) => ({ toString: () => n }),
      get: () => ({
        fetch: async () => {
          throw new Error('simulated DO network partition');
        },
      }),
    };

    const r1 = await consumeStrictAiQuota({
      subjectKey: 'user:outage-1',
      limit: 5,
      requestId: 'req-outage-1',
      durableObjectNamespace: throwingNs,
    });
    expect(r1.allowed).toBe(false);
    expect(r1.failClosed).toBe(true);
    expect(r1.backend).toBe('durable-object-error');

    const refundOutage = await refundStrictAiQuota({
      subjectKey: 'user:outage-1',
      dayKey: '2026-12-12',
      requestId: 'req-outage-1',
      durableObjectNamespace: throwingNs,
    });
    expect(refundOutage).toBe(false);

    const error500Ns: StrictAiQuotaDurableObjectNamespace = {
      idFromName: (n) => ({ toString: () => n }),
      get: () => ({
        fetch: async () => new Response('Internal Error', { status: 500 }),
      }),
    };

    const r2 = await consumeStrictAiQuota({
      subjectKey: 'user:outage-2',
      limit: 5,
      requestId: 'req-outage-2',
      durableObjectNamespace: error500Ns,
    });
    expect(r2.allowed).toBe(false);
    expect(r2.failClosed).toBe(true);
    expect(r2.backend).toBe('durable-object-error');
  });

  it('deduplicates retried requests with the same requestId without double-counting', async () => {
    const ns = createMockDurableObjectNamespace();
    const fixedNow = Date.UTC(2026, 11, 12, 14, 0, 0);

    const first = await consumeStrictAiQuota({
      subjectKey: 'user:retry-user',
      limit: 5,
      now: fixedNow,
      requestId: 'idempotent-req-123',
      durableObjectNamespace: ns,
    });
    const retry1 = await consumeStrictAiQuota({
      subjectKey: 'user:retry-user',
      limit: 5,
      now: fixedNow,
      requestId: 'idempotent-req-123',
      durableObjectNamespace: ns,
    });

    expect(first.allowed).toBe(true);
    expect(first.deduplicated).toBe(false);
    expect(first.used).toBe(1);

    expect(retry1.allowed).toBe(true);
    expect(retry1.deduplicated).toBe(true);
    expect(retry1.used).toBe(1);
    expect(retry1.remaining).toBe(4);
  });

  it('blocks duplicate refunds and rejects refunds on already-completed requests', async () => {
    const ns = createMockDurableObjectNamespace();
    const fixedNow = Date.UTC(2026, 11, 12, 15, 0, 0);

    // Reserve req-1 and complete it
    const r1 = await consumeStrictAiQuota({
      subjectKey: 'user:lifecycle-user',
      limit: 2,
      now: fixedNow,
      requestId: 'req-1',
      durableObjectNamespace: ns,
    });
    expect(r1.allowed).toBe(true);

    const comp1 = await completeStrictAiQuota({
      subjectKey: 'user:lifecycle-user',
      dayKey: r1.dayKey,
      requestId: 'req-1',
      now: fixedNow + 1000,
      durableObjectNamespace: ns,
    });
    expect(comp1).toBe(true);

    // Refund on completed req-1 MUST be rejected
    const refCompleted = await refundStrictAiQuota({
      subjectKey: 'user:lifecycle-user',
      dayKey: r1.dayKey,
      requestId: 'req-1',
      now: fixedNow + 2000,
      durableObjectNamespace: ns,
    });
    expect(refCompleted).toBe(false);

    // Reserve req-2 and refund it twice: first succeeds, second is a no-op
    const r2 = await consumeStrictAiQuota({
      subjectKey: 'user:lifecycle-user',
      limit: 2,
      now: fixedNow + 3000,
      requestId: 'req-2',
      durableObjectNamespace: ns,
    });
    expect(r2.used).toBe(2);

    const refFirst = await refundStrictAiQuota({
      subjectKey: 'user:lifecycle-user',
      dayKey: r2.dayKey,
      requestId: 'req-2',
      now: fixedNow + 4000,
      durableObjectNamespace: ns,
    });
    const refDuplicate = await refundStrictAiQuota({
      subjectKey: 'user:lifecycle-user',
      dayKey: r2.dayKey,
      requestId: 'req-2',
      now: fixedNow + 4500,
      durableObjectNamespace: ns,
    });
    expect(refFirst).toBe(true);
    expect(refDuplicate).toBe(false);

    // Next reservation sees used=2 (req-1 completed + req-3 reserved; req-2 refunded once)
    const r3 = await consumeStrictAiQuota({
      subjectKey: 'user:lifecycle-user',
      limit: 2,
      now: fixedNow + 5000,
      requestId: 'req-3',
      durableObjectNamespace: ns,
    });
    expect(r3.allowed).toBe(true);
    expect(r3.used).toBe(2);
    expect(r3.remaining).toBe(0);
  });

  it('reclaims expired reservations after a simulated server crash without losing completed slots', async () => {
    const ns = createMockDurableObjectNamespace();
    const t0 = Date.UTC(2026, 11, 12, 16, 0, 0);

    // Slot 1: reserved and completed
    const r1 = await consumeStrictAiQuota({
      subjectKey: 'user:crash-recovery',
      limit: 2,
      now: t0,
      requestId: 'req-done',
      reservationTtlMs: 30_000,
      durableObjectNamespace: ns,
    });
    await completeStrictAiQuota({
      subjectKey: 'user:crash-recovery',
      dayKey: r1.dayKey,
      requestId: 'req-done',
      now: t0 + 1000,
      durableObjectNamespace: ns,
    });

    // Slot 2: reserved, then server crashes (never completed or refunded)
    const r2 = await consumeStrictAiQuota({
      subjectKey: 'user:crash-recovery',
      limit: 2,
      now: t0 + 2000,
      requestId: 'req-crashed',
      reservationTtlMs: 30_000,
      durableObjectNamespace: ns,
    });
    expect(r2.used).toBe(2);

    // While within TTL (t0 + 10s), slot 2 is still held -> 3rd request denied
    const blockedBeforeTtl = await consumeStrictAiQuota({
      subjectKey: 'user:crash-recovery',
      limit: 2,
      now: t0 + 10_000,
      requestId: 'req-too-early',
      durableObjectNamespace: ns,
    });
    expect(blockedBeforeTtl.allowed).toBe(false);

    // After TTL expires (t0 + 35s), crashed reservation is reclaimed; completed slot stays counted
    const recoveredAfterTtl = await consumeStrictAiQuota({
      subjectKey: 'user:crash-recovery',
      limit: 2,
      now: t0 + 35_000,
      requestId: 'req-after-ttl',
      durableObjectNamespace: ns,
    });
    expect(recoveredAfterTtl.allowed).toBe(true);
    expect(recoveredAfterTtl.used).toBe(2);
    expect(recoveredAfterTtl.remaining).toBe(0);
  });

  it('handles UTC day boundary cleanly during an active request and across day rollover', async () => {
    const ns = createMockDurableObjectNamespace();
    const beforeMidnight = Date.UTC(2026, 11, 12, 23, 59, 59);
    const afterMidnight = Date.UTC(2026, 11, 13, 0, 0, 2);

    // Reserve at 23:59:59Z
    const r1 = await consumeStrictAiQuota({
      subjectKey: 'user:midnight-user',
      limit: 1,
      now: beforeMidnight,
      requestId: 'midnight-req-1',
      durableObjectNamespace: ns,
    });
    expect(r1.dayKey).toBe('2026-12-12');
    expect(r1.allowed).toBe(true);

    // Complete at 00:00:02Z using the reserved dayKey (2026-12-12) -> succeeds without touching 2026-12-13
    const comp = await completeStrictAiQuota({
      subjectKey: 'user:midnight-user',
      dayKey: r1.dayKey,
      requestId: 'midnight-req-1',
      now: afterMidnight,
      durableObjectNamespace: ns,
    });
    expect(comp).toBe(true);

    // New request on 2026-12-13 gets fresh quota
    const nextDay = await consumeStrictAiQuota({
      subjectKey: 'user:midnight-user',
      limit: 1,
      now: afterMidnight,
      requestId: 'midnight-req-2',
      durableObjectNamespace: ns,
    });
    expect(nextDay.allowed).toBe(true);
    expect(nextDay.dayKey).toBe('2026-12-13');
    expect(nextDay.used).toBe(1);

    // Also verify local dev fallback preserves identical lifecycle
    resetLocalStrictAiQuotaStore();
    const local1 = await consumeStrictAiQuota({
      subjectKey: 'guest-ip:198.51.100.5',
      limit: 1,
      now: beforeMidnight,
      requestId: 'local-1',
      durableObjectNamespace: null,
    });
    expect(local1.allowed).toBe(true);
    expect(local1.backend).toBe('in-process-dev-fallback');
    expect(
      await completeStrictAiQuota({
        subjectKey: 'guest-ip:198.51.100.5',
        dayKey: local1.dayKey,
        requestId: 'local-1',
        now: afterMidnight,
        durableObjectNamespace: null,
      })
    ).toBe(true);
    expect(
      await refundStrictAiQuota({
        subjectKey: 'guest-ip:198.51.100.5',
        dayKey: local1.dayKey,
        requestId: 'local-1',
        now: afterMidnight,
        durableObjectNamespace: null,
      })
    ).toBe(false);
  });
});
