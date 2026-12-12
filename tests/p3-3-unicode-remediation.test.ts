import { describe, expect, it } from 'vitest';
import { wordSeedSchema } from '@/content/schema';
import { loadAndValidateContentBundle } from '@/content/loader';
import {
  CANONICAL_PALOCHKA,
  isLezgiAnswerCorrect,
  normalizeLezgiInputForComparison,
  normalizeRussianForLookup,
  toCanonicalLezgiSearchForm,
} from '@/lib/lezgi-utils';
import { inspectAndNormalizeLezgiText } from '@/lib/lezgi-orthography';
import { normalizeMlText } from '@/features/ai/ml-text';
import { runDatabaseMlTranslation } from '@/features/ai/ml-engine';
import { searchDictionaryUnified } from '@/features/ai/orchestrator';

describe('P3.3: Unicode & Orthography Normalization Remediation (BUG-01..BUG-06)', () => {
  it('BUG-01: normalizes NFD decomposed Cyrillic й/ё to NFC consistently in ML text and translation', () => {
    const nfcYif = 'йиф'.normalize('NFC');
    const nfdYif = 'йиф'.normalize('NFD');
    expect(nfcYif).not.toBe(nfdYif);

    expect(normalizeMlText(nfdYif)).toBe('йиф');
    expect(runDatabaseMlTranslation(nfdYif, 'lez_to_ru').translatedText).toBe('Ночь');
    expect(runDatabaseMlTranslation('Йиф'.normalize('NFD'), 'lez_to_ru').translatedText).toBe('Ночь');

    const nfdTemnaya = 'тёмная ночь'.normalize('NFD');
    expect(normalizeMlText(nfdTemnaya)).toBe('темная ночь');
  });

  it('BUG-02: preserves English (I, l, Hello) and Azerbaijani Latin text without palochka corruption', () => {
    expect(normalizeMlText('Hello')).toBe('hello');
    expect(normalizeMlText('I love Lezgi language')).toBe('i love lezgi language');
    expect(normalizeMlText('İlkin salam şəhər')).toBe('i̇lkin salam şəhər');

    expect(normalizeLezgiInputForComparison('Hello')).toBe('hello');
    expect(toCanonicalLezgiSearchForm('Hello')).toBe('hello');
    expect(toCanonicalLezgiSearchForm('Salam, İlkin!')).toBe('salam, i̇lkin!');
  });

  it('BUG-03: enforces canonical U+04C0 Palochka consistently across all search & comparison helpers', () => {
    const variants = ['кӀвал', 'КӀвал', 'КӀВАЛ', 'к\u04CFвал', 'к1вал', 'кIвал', 'кlвал', 'к|вал'];
    const expected = `к${CANONICAL_PALOCHKA}вал`;

    for (const v of variants) {
      expect(toCanonicalLezgiSearchForm(v)).toBe(expected);
      expect(normalizeLezgiInputForComparison(v)).toBe(expected);
      expect(normalizeMlText(v)).toBe(expected);
      expect(inspectAndNormalizeLezgiText(v).searchForm).toBe(expected);
    }

    // Answer checking still accepts all keyboard substitutes
    expect(isLezgiAnswerCorrect('к1вал', ['кӀвал'])).toBe(true);
    expect(isLezgiAnswerCorrect('КIВАЛ', ['кӀвал'])).toBe(true);
    expect(isLezgiAnswerCorrect('к\u04CFвал', ['кӀвал'])).toBe(true);
  });

  it('BUG-04: never corrupts numeric values like 10 or mixed alphanumeric strings', () => {
    expect(normalizeLezgiInputForComparison('10')).toBe('10');
    expect(normalizeLezgiInputForComparison('100 кӀвал')).toBe(`100 к${CANONICAL_PALOCHKA}вал`);
    expect(toCanonicalLezgiSearchForm('10')).toBe('10');
    expect(normalizeMlText('10')).toBe('10');
    expect(normalizeMlText('123 к1вал')).toBe(`123 к${CANONICAL_PALOCHKA}вал`);
  });

  it('BUG-05: unifies frontend dictionary search logic with backend searchDictionaryUnified on к1вал and NFD input', () => {
    const bundle = loadAndValidateContentBundle();
    const published = bundle.words.filter((w) => w.status === 'published');

    const frontendFilter = (q: string) => {
      const lq = toCanonicalLezgiSearchForm(q);
      const rq = normalizeRussianForLookup(q);
      return published.filter(
        (w) =>
          toCanonicalLezgiSearchForm(w.lemma_lez).includes(lq) ||
          normalizeRussianForLookup(w.translation_ru).includes(rq)
      );
    };

    // Palochka substitute 'к1вал' matches identically on frontend and backend
    const feKval = frontendFilter('к1вал');
    const beKval = searchDictionaryUnified({ query: 'к1вал', limit: 50 }).items;
    expect(feKval.some((w) => w.lemma_lez === 'кӀвал')).toBe(true);
    expect(beKval.some((w) => w.lemmaLez === 'кӀвал')).toBe(true);

    // NFD 'йиф' matches identically on frontend and backend
    const nfdYif = 'йиф'.normalize('NFD');
    const feYif = frontendFilter(nfdYif);
    const beYif = searchDictionaryUnified({ query: nfdYif, limit: 50 }).items;
    expect(feYif.some((w) => w.lemma_lez === 'йиф')).toBe(true);
    expect(beYif.some((w) => w.lemmaLez === 'йиф')).toBe(true);
  });

  it('BUG-06: preserves original raw text in Zod schema without silent mutation', () => {
    const rawInput = 'к1вал';
    const parsed = wordSeedSchema.parse({
      slug: 'raw-preserve-test',
      lemma_lez: rawInput,
      translation_ru: 'дом',
      status: 'draft',
    });
    expect(parsed.lemma_lez).toBe(rawInput);
    expect(toCanonicalLezgiSearchForm(parsed.lemma_lez)).toBe(`к${CANONICAL_PALOCHKA}вал`);
  });
});
