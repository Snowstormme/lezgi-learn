import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadAndValidateContentBundle } from '@/content/loader';
import { inspectAndNormalizeLezgiText } from '@/lib/lezgi-orthography';
import {
  CANONICAL_PALOCHKA,
  normalizeLezgiInputForComparison,
  normalizeLezgiOrthography,
  normalizeRussianForLookup,
} from '@/lib/lezgi-utils';
import { normalizeMlText } from '@/features/ai/ml-text';
import { runDatabaseMlTranslation } from '@/features/ai/ml-engine';
import { searchDictionaryUnified } from '@/features/ai/orchestrator';

describe('P3.2: Unicode, Case Sensitivity & Lexical Collision Audit Regressions', () => {
  it('maintains translation consistency across lowercase, UPPERCASE, and Title Case on real dictionary entries', () => {
    const cases: Array<{ dir: 'lez_to_ru' | 'ru_to_lez'; text: string }> = [
      { dir: 'lez_to_ru', text: 'кӀвал' },
      { dir: 'lez_to_ru', text: 'йиф' },
      { dir: 'lez_to_ru', text: 'Вун заз кӀанзава' },
      { dir: 'ru_to_lez', text: 'привет' },
      { dir: 'ru_to_lez', text: 'тёмная ночь' },
    ];

    for (const c of cases) {
      const lower = runDatabaseMlTranslation(c.text.toLowerCase(), c.dir).translatedText;
      const upper = runDatabaseMlTranslation(c.text.toUpperCase(), c.dir).translatedText;
      const title = runDatabaseMlTranslation(
        c.text.charAt(0).toUpperCase() + c.text.slice(1).toLowerCase(),
        c.dir
      ).translatedText;

      expect(lower.toLowerCase()).toBe(upper.toLowerCase());
      expect(lower.toLowerCase()).toBe(title.toLowerCase());
    }
  });

  it('preserves genuinely distinct Lezgi minimal pairs without normalization collisions', () => {
    const bundle = loadAndValidateContentBundle();
    const vah = bundle.words.find((w) => w.lemma_lez === 'вах');
    const vahq = bundle.words.find((w) => w.lemma_lez === 'вахъ');

    expect(vah).toBeDefined();
    expect(vahq).toBeDefined();
    expect(normalizeMlText(vah!.lemma_lez)).not.toBe(normalizeMlText(vahq!.lemma_lez));
    expect(normalizeLezgiInputForComparison(vah!.lemma_lez)).not.toBe(
      normalizeLezgiInputForComparison(vahq!.lemma_lez)
    );
    expect(inspectAndNormalizeLezgiText(vah!.lemma_lez).searchForm).not.toBe(
      inspectAndNormalizeLezgiText(vahq!.lemma_lez).searchForm
    );
  });

  it('preserves NFC/NFD equivalence in inspectAndNormalizeLezgiText and documents the confirmed NFD gap in normalizeMlText', () => {
    const nfcYif = 'йиф'.normalize('NFC');
    const nfdYif = 'йиф'.normalize('NFD');
    expect(nfcYif).not.toBe(nfdYif);

    // Safe orthography & comparison normalizers handle NFD -> NFC properly
    expect(inspectAndNormalizeLezgiText(nfdYif).searchForm).toBe(
      inspectAndNormalizeLezgiText(nfcYif).searchForm
    );
    expect(normalizeLezgiInputForComparison(nfdYif)).toBe(
      normalizeLezgiInputForComparison(nfcYif)
    );

    // Fixed in P3.3 (BUG-01): normalizeMlText now normalizes NFD -> NFC consistently
    expect(normalizeMlText(nfcYif)).toBe('йиф');
    expect(normalizeMlText(nfdYif)).toBe(normalizeMlText(nfcYif));
  });

  it('detects mixed Cyrillic/Latin homoglyphs without silently conflating them in dictionary search', () => {
    const mixedSalam = 'сaлам'; // Latin 'a' (U+0061)
    const inspected = inspectAndNormalizeLezgiText(mixedSalam);
    expect(inspected.raw).toBe(mixedSalam);
    expect(inspected.mixedScriptIssues.length).toBe(1);
    expect(inspected.mixedScriptIssues[0]?.latinChars).toContain('a');

    // Must not silently match Cyrillic 'салам'
    expect(searchDictionaryUnified({ query: mixedSalam, limit: 5 }).items.length).toBe(0);

    // Palochka lookalike 'к1вал' IS recognized as palochka substitution (not mixed-script error)
    const palochkaSub = inspectAndNormalizeLezgiText('к1вал');
    expect(palochkaSub.raw).toBe('к1вал');
    expect(palochkaSub.canonical).toBe(`к${CANONICAL_PALOCHKA}вал`);
    expect(palochkaSub.palochkaIssues.length).toBe(1);
    expect(palochkaSub.mixedScriptIssues.length).toBe(0);
  });

  it('verifies JS toLowerCase palochka drift (U+04C0 -> U+04CF) and documents canonical preservation in inspectAndNormalizeLezgiText', () => {
    // Native JS toLowerCase() drifts U+04C0 -> U+04CF
    expect('КӀвал'.toLowerCase()).toBe('к\u04CFвал');
    expect('КӀвал'.toLowerCase()).not.toBe(`к${CANONICAL_PALOCHKA}вал`);

    // inspectAndNormalizeLezgiText restores canonical U+04C0 in searchForm while preserving raw
    const res = inspectAndNormalizeLezgiText('КӀвал');
    expect(res.raw).toBe('КӀвал');
    expect(res.searchForm).toBe(`к${CANONICAL_PALOCHKA}вал`);
    expect(normalizeLezgiOrthography('к\u04CFвал')).toBe(`к${CANONICAL_PALOCHKA}вал`);
  });

  it('confirms zero unintended Lezgi collisions among published dictionary entries and validates machine-readable collision report', () => {
    const bundle = loadAndValidateContentBundle();
    const published = bundle.words.filter((w) => w.status === 'published');

    const byLezNorm = new Map<string, string[]>();
    for (const w of published) {
      const k = inspectAndNormalizeLezgiText(w.lemma_lez).searchForm;
      const arr = byLezNorm.get(k) ?? [];
      arr.push(w.slug);
      byLezNorm.set(k, arr);
    }
    const publishedLezCollisions = [...byLezNorm.entries()].filter(([, slugs]) => slugs.length > 1);
    expect(publishedLezCollisions).toEqual([]);

    // Russian lookup collisions represent distinct Lezgi synonym groups (never duplicate Lezgi lemmas)
    const byRuNorm = new Map<string, string[]>();
    for (const w of published) {
      const k = normalizeRussianForLookup(w.translation_ru);
      const arr = byRuNorm.get(k) ?? [];
      arr.push(w.lemma_lez);
      byRuNorm.set(k, arr);
    }
    const ruCollisions = [...byRuNorm.entries()]
      .filter(([, lemmas]) => lemmas.length > 1);
    const ruCollisionKeys = ruCollisions.map(([k]) => k);
    expect(ruCollisionKeys).toEqual(
      expect.arrayContaining(['бабушка', 'гость', 'женщина'])
    );
    for (const [, lemmas] of ruCollisions) {
      const uniqueLez = new Set(lemmas.map((l) => inspectAndNormalizeLezgiText(l).searchForm));
      expect(uniqueLez.size).toBe(lemmas.length);
    }

    // Validate machine-readable collision report exists and reports 0 colliding minimal pairs
    const reportPath = path.join(
      process.cwd(),
      'content/audits/p3-2-lexical-collision-report.json'
    );
    const report = JSON.parse(fs.readFileSync(reportPath, 'utf8')) as {
      minimalPairsCount: number;
      minimalPairsColliding: unknown[];
    };
    expect(report.minimalPairsCount).toBeGreaterThan(50);
    expect(report.minimalPairsColliding.length).toBe(0);
  });
});
