import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  checkDistributedRateLimit,
  type CloudflareKvCounterBinding,
  type CloudflareRateLimitBinding,
} from '@/lib/distributed-rate-limit';
import { resetRateLimitBuckets } from '@/lib/rate-limit';
import { analyzeLezgiSentence } from '@/features/nlp/morphology-engine';

describe('P2: Distributed Rate Limiting Adapter (Cloudflare + Fallback)', () => {
  it('enforces Cloudflare Rate Limiting binding when configured', async () => {
    let calls = 0;
    const cfBinding: CloudflareRateLimitBinding = {
      async limit({ key }) {
        calls++;
        expect(key).toBe('api-v1:translate:198.51.100.1');
        return { success: calls <= 2 };
      },
    };

    const r1 = await checkDistributedRateLimit({
      key: 'api-v1:translate:198.51.100.1',
      limit: 2,
      windowMs: 60_000,
      cfRateLimitBinding: cfBinding,
    });
    const r2 = await checkDistributedRateLimit({
      key: 'api-v1:translate:198.51.100.1',
      limit: 2,
      windowMs: 60_000,
      cfRateLimitBinding: cfBinding,
    });
    const r3 = await checkDistributedRateLimit({
      key: 'api-v1:translate:198.51.100.1',
      limit: 2,
      windowMs: 60_000,
      cfRateLimitBinding: cfBinding,
    });

    expect(r1.allowed).toBe(true);
    expect(r1.backend).toBe('cloudflare-ratelimit');
    expect(r2.allowed).toBe(true);
    expect(r3.allowed).toBe(false);
    expect(r3.backend).toBe('cloudflare-ratelimit');
    expect(r3.retryAfterSec).toBeGreaterThanOrEqual(1);
  });

  it('enforces Cloudflare KV counter across simulated isolates', async () => {
    const store = new Map<string, string>();
    const kv: CloudflareKvCounterBinding = {
      async get(k) {
        return store.get(k) ?? null;
      },
      async put(k, v) {
        store.set(k, v);
      },
    };

    const fixedNow = 1_765_000_000_000;
    for (let i = 0; i < 5; i++) {
      const res = await checkDistributedRateLimit({
        key: 'ai-daily:2026-12-12:user-1',
        limit: 5,
        windowMs: 86_400_000,
        now: fixedNow,
        kvBinding: kv,
      });
      expect(res.allowed).toBe(true);
      expect(res.backend).toBe('cloudflare-kv');
    }

    const blocked = await checkDistributedRateLimit({
      key: 'ai-daily:2026-12-12:user-1',
      limit: 5,
      windowMs: 86_400_000,
      now: fixedNow,
      kvBinding: kv,
    });
    expect(blocked.allowed).toBe(false);
    expect(blocked.remaining).toBe(0);
    expect(blocked.backend).toBe('cloudflare-kv');
  });

  it('falls back cleanly to isolate-memory when no Cloudflare binding is present or binding throws', async () => {
    resetRateLimitBuckets();
    const brokenBinding: CloudflareRateLimitBinding = {
      async limit() {
        throw new Error('simulated transient binding failure');
      },
    };

    const r1 = await checkDistributedRateLimit({
      key: 'fallback-key',
      limit: 1,
      windowMs: 60_000,
      cfRateLimitBinding: brokenBinding,
    });
    const r2 = await checkDistributedRateLimit({
      key: 'fallback-key',
      limit: 1,
      windowMs: 60_000,
      cfRateLimitBinding: brokenBinding,
    });

    expect(r1.allowed).toBe(true);
    expect(r1.backend).toBe('isolate-memory');
    expect(r2.allowed).toBe(false);
    expect(r2.backend).toBe('isolate-memory');
  });
});

describe('P2: Lezgi Linguistic Validation Dataset Integrity', () => {
  const datasetPath = path.join(
    process.cwd(),
    'content/linguistic-review/lezgi-validation-dataset.json'
  );
  const dataset = JSON.parse(fs.readFileSync(datasetPath, 'utf8')) as {
    allowedValidationStatuses: string[];
    entries: Array<{
      id: string;
      category: string;
      sourceExample: string;
      currentImplementation: string;
      expectedAnalysis: string;
      confidence: string;
      validationStatus: string;
      reviewedBy: string | null;
      reviewedAt: string | null;
    }>;
  };

  it('covers all 10 required linguistic categories with valid labels and no fabricated native verification', () => {
    const requiredCategories = [
      'nouns_and_cases',
      'pronouns',
      'verb_paradigms',
      'negation',
      'tense_and_aspect',
      'ergative_constructions',
      'osv_and_word_order',
      'multi_clause_sentences',
      'punctuation_and_orthography',
      'dialect_variation',
    ];

    const categoriesPresent = new Set(dataset.entries.map((e) => e.category));
    for (const cat of requiredCategories) {
      expect(categoriesPresent.has(cat)).toBe(true);
    }

    const allowed = new Set([
      'verified_by_native_speaker',
      'supported_by_corpus',
      'heuristic_unverified',
      'unknown',
    ]);

    for (const entry of dataset.entries) {
      expect(allowed.has(entry.validationStatus)).toBe(true);
      expect(entry.sourceExample.length).toBeGreaterThan(0);
      expect(entry.currentImplementation.length).toBeGreaterThan(0);
      expect(entry.expectedAnalysis.length).toBeGreaterThan(0);

      // Never allow fabricated native-speaker verification without reviewer attribution
      if (entry.validationStatus === 'verified_by_native_speaker') {
        expect(entry.reviewedBy).toBeTruthy();
        expect(entry.reviewedAt).toBeTruthy();
      }
    }
  });

  it('runs every dataset example cleanly through analyzeLezgiSentence without throwing', () => {
    for (const entry of dataset.entries) {
      const report = analyzeLezgiSentence(entry.sourceExample);
      expect(report.raw).toBe(entry.sourceExample);
      expect(Array.isArray(report.tokens)).toBe(true);
    }
  });
});
