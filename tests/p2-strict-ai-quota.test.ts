import { describe, expect, it } from 'vitest';
import {
  AiQuotaDurableObject,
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

describe('P2.2: Strict AI Quota Architecture (Durable Object + Fail-Closed)', () => {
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
    expect(allowed.every((r) => r.backend === 'cloudflare-durable-object')).toBe(true);
    expect(denied.every((r) => r.remaining === 0 && r.retryAfterSec > 0)).toBe(true);
  });

  it('fails closed when a configured Durable Object throws or returns 500 (never permits unlimited AI calls)', async () => {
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

  it('deduplicates retried requests with the same requestId (no double-counting)', async () => {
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
    const retry2 = await consumeStrictAiQuota({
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

    expect(retry2.allowed).toBe(true);
    expect(retry2.deduplicated).toBe(true);
    expect(retry2.used).toBe(1);
    expect(retry2.remaining).toBe(4);
  });

  it('refunds reserved slot cleanly when an upstream AI call fails and ignores unknown requestIds', async () => {
    const ns = createMockDurableObjectNamespace();
    const fixedNow = Date.UTC(2026, 11, 12, 15, 0, 0);

    for (let i = 1; i <= 5; i++) {
      const r = await consumeStrictAiQuota({
        subjectKey: 'user:refund-user',
        limit: 5,
        now: fixedNow,
        requestId: `req-${i}`,
        durableObjectNamespace: ns,
      });
      expect(r.allowed).toBe(true);
    }

    // 6th is blocked
    const blocked = await consumeStrictAiQuota({
      subjectKey: 'user:refund-user',
      limit: 5,
      now: fixedNow,
      requestId: 'req-6',
      durableObjectNamespace: ns,
    });
    expect(blocked.allowed).toBe(false);

    // Refund unknown requestId -> false, still blocked
    const bogusRefund = await refundStrictAiQuota({
      subjectKey: 'user:refund-user',
      now: fixedNow,
      requestId: 'req-nonexistent',
      durableObjectNamespace: ns,
    });
    expect(bogusRefund).toBe(false);

    // Refund failed req-5 -> true, new req-7 now allowed
    const validRefund = await refundStrictAiQuota({
      subjectKey: 'user:refund-user',
      now: fixedNow,
      requestId: 'req-5',
      durableObjectNamespace: ns,
    });
    expect(validRefund).toBe(true);

    const recovered = await consumeStrictAiQuota({
      subjectKey: 'user:refund-user',
      limit: 5,
      now: fixedNow,
      requestId: 'req-7',
      durableObjectNamespace: ns,
    });
    expect(recovered.allowed).toBe(true);
    expect(recovered.used).toBe(5);
    expect(recovered.remaining).toBe(0);
  });

  it('resets strictly across UTC day window boundaries for both DO and local fallback', async () => {
    const ns = createMockDurableObjectNamespace();
    const beforeMidnight = Date.UTC(2026, 11, 12, 23, 59, 59);
    const afterMidnight = Date.UTC(2026, 11, 13, 0, 0, 1);

    for (let i = 0; i < 5; i++) {
      await consumeStrictAiQuota({
        subjectKey: 'user:midnight-user',
        limit: 5,
        now: beforeMidnight,
        requestId: `d1-${i}`,
        durableObjectNamespace: ns,
      });
    }

    const blockedDay1 = await consumeStrictAiQuota({
      subjectKey: 'user:midnight-user',
      limit: 5,
      now: beforeMidnight,
      requestId: 'd1-extra',
      durableObjectNamespace: ns,
    });
    expect(blockedDay1.allowed).toBe(false);
    expect(blockedDay1.retryAfterSec).toBe(1);

    const allowedDay2 = await consumeStrictAiQuota({
      subjectKey: 'user:midnight-user',
      limit: 5,
      now: afterMidnight,
      requestId: 'd2-1',
      durableObjectNamespace: ns,
    });
    expect(allowedDay2.allowed).toBe(true);
    expect(allowedDay2.dayKey).toBe('2026-12-13');
    expect(allowedDay2.used).toBe(1);
    expect(allowedDay2.remaining).toBe(4);

    // Also verify in-process dev fallback window reset & refund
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

    const localBlocked = await consumeStrictAiQuota({
      subjectKey: 'guest-ip:198.51.100.5',
      limit: 1,
      now: beforeMidnight,
      requestId: 'local-2',
      durableObjectNamespace: null,
    });
    expect(localBlocked.allowed).toBe(false);

    const localDay2 = await consumeStrictAiQuota({
      subjectKey: 'guest-ip:198.51.100.5',
      limit: 1,
      now: afterMidnight,
      requestId: 'local-3',
      durableObjectNamespace: null,
    });
    expect(localDay2.allowed).toBe(true);
    expect(localDay2.used).toBe(1);
  });
});
