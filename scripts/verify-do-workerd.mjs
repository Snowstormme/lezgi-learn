#!/usr/bin/env node
/**
 * Real Cloudflare `workerd` Durable Object verification script.
 * Bundles `AiQuotaDurableObject` directly from `lib/strict-ai-quota.ts` and runs it
 * inside an isolated local `workerd` instance (via `wrangler`'s `unstable_startWorker`)
 * with real SQLite-backed Durable Object storage.
 *
 * Never touches production, never deploys, and deletes its temporary directory on exit.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const esbuild = require('esbuild');
const { unstable_startWorker } = require('wrangler');

async function main() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lezgi-workerd-do-'));
  let worker;

  try {
    const workerOut = path.join(tmpDir, 'worker.mjs');
    const configPath = path.join(tmpDir, 'wrangler.jsonc');

    await esbuild.build({
      stdin: {
        contents: `
          import { AiQuotaDurableObject, consumeStrictAiQuota } from './lib/strict-ai-quota';
          export { AiQuotaDurableObject };
          export default {
            async fetch(request, env) {
              const url = new URL(request.url);
              if (url.pathname === '/fail-closed-test') {
                const brokenNs = {
                  idFromName: (n) => ({ toString: () => n }),
                  get: () => ({ fetch: async () => new Response('DO Down', { status: 500 }) }),
                };
                const res = await consumeStrictAiQuota({
                  subjectKey: 'user:outage',
                  limit: 5,
                  requestId: 'fc-1',
                  durableObjectNamespace: brokenNs,
                });
                return Response.json(res);
              }
              const subject = url.searchParams.get('subject') || 'user:default';
              const id = env.AI_QUOTA_DO.idFromName(subject);
              const stub = env.AI_QUOTA_DO.get(id);
              return stub.fetch(request);
            },
          };
        `,
        resolveDir: process.cwd(),
        loader: 'ts',
      },
      bundle: true,
      format: 'esm',
      outfile: workerOut,
      external: ['@opennextjs/cloudflare'],
    });

    fs.writeFileSync(
      configPath,
      JSON.stringify(
        {
          name: 'lezgi-do-workerd-verify',
          main: 'worker.mjs',
          compatibility_date: '2026-01-01',
          durable_objects: {
            bindings: [{ name: 'AI_QUOTA_DO', class_name: 'AiQuotaDurableObject' }],
          },
          migrations: [{ tag: 'v1', new_sqlite_classes: ['AiQuotaDurableObject'] }],
        },
        null,
        2
      )
    );

    worker = await unstable_startWorker({
      config: configPath,
      dev: {
        remote: false,
        persist: path.join(tmpDir, 'state'),
        logLevel: 'error',
      },
    });

    const callDo = async (pathname, subject, payload) => {
      const res = await worker.fetch(
        `http://local.test${pathname}?subject=${encodeURIComponent(subject)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }
      );
      return { status: res.status, body: await res.json() };
    };

    const t0 = Date.UTC(2026, 11, 12, 12, 0, 0);

    // 1. 12-way concurrent reservations in real workerd SQLite DO
    const conc = await Promise.all(
      Array.from({ length: 12 }, (_, i) =>
        callDo('/consume', 'user:workerd-conc', {
          limit: 5,
          dayKey: '2026-12-12',
          requestId: `conc-${i}`,
          nowMs: t0,
        })
      )
    );
    const allowedCount = conc.filter((r) => r.status === 200 && r.body.allowed).length;
    const deniedCount = conc.filter((r) => r.status === 429 && !r.body.allowed).length;
    assert.equal(allowedCount, 5, `Expected 5 allowed, got ${allowedCount}`);
    assert.equal(deniedCount, 7, `Expected 7 denied, got ${deniedCount}`);
    console.log('PASS [workerd 1/7]: 12-way concurrent DO reservations -> 5 allowed (200), 7 denied (429)');

    // 2. Stable object naming & cross-subject isolation (auth user vs guest IP)
    const guest1 = await callDo('/consume', 'guest-ip:198.51.100.10', {
      limit: 5,
      dayKey: '2026-12-12',
      requestId: 'guest-req-1',
      nowMs: t0,
    });
    assert.equal(guest1.status, 200);
    assert.equal(guest1.body.used, 1);
    console.log('PASS [workerd 2/7]: Stable per-subject idFromName isolation & persistence verified');

    // 3. Duplicate requestId idempotency (no double-counting)
    const dup = await callDo('/consume', 'user:workerd-conc', {
      limit: 5,
      dayKey: '2026-12-12',
      requestId: 'conc-0',
      nowMs: t0 + 100,
    });
    assert.equal(dup.status, 200);
    assert.equal(dup.body.deduplicated, true);
    assert.equal(dup.body.used, 5);
    console.log('PASS [workerd 3/7]: Duplicate requestId deduplicated (used=5, deduplicated=true)');

    // 4. Completed-request lock & duplicate refund protection
    const comp = await callDo('/complete', 'user:workerd-conc', {
      dayKey: '2026-12-12',
      requestId: 'conc-0',
      nowMs: t0 + 200,
    });
    assert.equal(comp.body.completed, true);

    const refCompleted = await callDo('/refund', 'user:workerd-conc', {
      dayKey: '2026-12-12',
      requestId: 'conc-0',
      nowMs: t0 + 300,
    });
    assert.equal(refCompleted.body.refunded, false);

    const ref1 = await callDo('/refund', 'guest-ip:198.51.100.10', {
      dayKey: '2026-12-12',
      requestId: 'guest-req-1',
      nowMs: t0 + 400,
    });
    const ref2 = await callDo('/refund', 'guest-ip:198.51.100.10', {
      dayKey: '2026-12-12',
      requestId: 'guest-req-1',
      nowMs: t0 + 500,
    });
    assert.equal(ref1.body.refunded, true);
    assert.equal(ref1.body.used, 0);
    assert.equal(ref2.body.refunded, false);
    assert.equal(ref2.body.used, 0);
    console.log('PASS [workerd 4/7]: Completed-request non-refundable & duplicate refund blocked');

    // 5. TTL crash recovery
    const crashSubj = 'user:workerd-crash';
    const rCrash = await callDo('/consume', crashSubj, {
      limit: 1,
      dayKey: '2026-12-12',
      requestId: 'crashed-req',
      nowMs: t0,
      reservationTtlMs: 2000,
    });
    assert.equal(rCrash.status, 200);
    const blockedBefore = await callDo('/consume', crashSubj, {
      limit: 1,
      dayKey: '2026-12-12',
      requestId: 'early-req',
      nowMs: t0 + 1000,
      reservationTtlMs: 2000,
    });
    assert.equal(blockedBefore.status, 429);
    const recoveredAfter = await callDo('/consume', crashSubj, {
      limit: 1,
      dayKey: '2026-12-12',
      requestId: 'after-ttl-req',
      nowMs: t0 + 3000,
      reservationTtlMs: 2000,
    });
    assert.equal(recoveredAfter.status, 200);
    assert.equal(recoveredAfter.body.used, 1);
    console.log('PASS [workerd 5/7]: Stale crashed reservation reclaimed after TTL');

    // 6. UTC day boundary rollover
    const beforeMid = Date.UTC(2026, 11, 12, 23, 59, 59);
    const afterMid = Date.UTC(2026, 11, 13, 0, 0, 2);
    const midSubj = 'user:workerd-midnight';
    const d1 = await callDo('/consume', midSubj, {
      limit: 1,
      dayKey: '2026-12-12',
      requestId: 'mid-1',
      nowMs: beforeMid,
    });
    assert.equal(d1.status, 200);
    const compMid = await callDo('/complete', midSubj, {
      dayKey: '2026-12-12',
      requestId: 'mid-1',
      nowMs: afterMid,
    });
    assert.equal(compMid.body.completed, true);
    const d2 = await callDo('/consume', midSubj, {
      limit: 1,
      dayKey: '2026-12-13',
      requestId: 'mid-2',
      nowMs: afterMid,
    });
    assert.equal(d2.status, 200);
    assert.equal(d2.body.dayKey, '2026-12-13');
    assert.equal(d2.body.used, 1);
    console.log('PASS [workerd 6/7]: UTC day boundary completion + next-day reset verified');

    // 7. Fail-closed behavior inside workerd runtime
    const fcRes = await worker.fetch('http://local.test/fail-closed-test');
    const fcBody = await fcRes.json();
    assert.equal(fcBody.allowed, false);
    assert.equal(fcBody.failClosed, true);
    assert.equal(fcBody.backend, 'durable-object-error');
    console.log('PASS [workerd 7/7]: Fail-closed on DO 500 verified inside workerd');

    console.log('ALL 7 REAL WORKERD DURABLE OBJECT CHECKS PASSED.');
  } finally {
    if (worker) {
      await worker.dispose();
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('WORKERD DO VERIFICATION FAILED:', err);
  process.exit(1);
});
