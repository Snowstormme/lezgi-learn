import { describe, expect, it } from 'vitest';
import { loadAndValidateContentBundle } from '@/content/loader';
import {
  CANONICAL_PALOCHKA,
  isLezgiAnswerCorrect,
  normalizeAzerbaijaniForLookup,
  normalizeLezgiForSearch,
  normalizeLezgiInputForComparison,
  normalizeRussianForLookup,
  toCanonicalLezgiSearchForm,
} from '@/lib/lezgi-utils';
import { inspectAndNormalizeLezgiText } from '@/lib/lezgi-orthography';
import { normalizeMlText } from '@/features/ai/ml-text';
import { searchDictionaryUnified } from '@/features/ai/orchestrator';
import { getPublishedLessonDetail } from '@/features/learning/queries';
import { gradeLessonSubmissionOnServer } from '@/features/learning/grading';

describe('P3.5: Cross-Layer Normalization Consistency Fixes (FINDING-01..03)', () => {
  it('FINDING-01: achieves punctuation and whitespace parity across FE search, BE search, ML, and grading', () => {
    const raw = '  Салам,   стха!  ';
    expect(normalizeLezgiForSearch(raw)).toBe('салам стха');
    expect(inspectAndNormalizeLezgiText(raw).searchForm).toBe('салам стха');
    expect(normalizeMlText(raw)).toBe('салам стха');
    expect(normalizeLezgiInputForComparison(raw)).toBe('салам стха');

    // Frontend dictionary search with trailing punctuation matches backend searchDictionaryUnified
    const bundle = loadAndValidateContentBundle();
    const published = bundle.words.filter((w) => w.status === 'published');
    const feHits = published.filter((w) =>
      normalizeLezgiForSearch(w.lemma_lez).includes(normalizeLezgiForSearch('Салам!'))
    );
    const beHits = searchDictionaryUnified({ query: 'Салам!', limit: 50 }).items;
    expect(feHits.some((w) => normalizeLezgiForSearch(w.lemma_lez) === 'салам')).toBe(true);
    expect(beHits.some((w) => normalizeLezgiForSearch(w.lemmaLez) === 'салам')).toBe(true);
    expect(feHits.length).toBeGreaterThan(0);
    expect(beHits.length).toBeGreaterThan(0);
  });

  it('FINDING-02: preserves canonical U+04C0 palochka in learning queries word_images and word_transcriptions maps', async () => {
    const bundle = loadAndValidateContentBundle();
    const firstPublishedLesson = bundle.lessons.find((l) => l.status === 'published');
    expect(firstPublishedLesson).toBeDefined();
    const lesson = await getPublishedLessonDetail(firstPublishedLesson!.slug);
    expect(lesson).not.toBeNull();
    const transcriptions = lesson?.word_transcriptions ?? {};
    const keys = Object.keys(transcriptions);
    expect(keys.length).toBeGreaterThan(0);

    // Zero U+04CF lowercase palochka drift in generated lookup keys
    const driftedKeys = keys.filter((k) => k.includes('\u04CF'));
    expect(driftedKeys).toEqual([]);

    // Canonical U+04C0 lookup works identically for U+04C0 and U+04CF input variants
    expect(toCanonicalLezgiSearchForm('К\u04C0вал')).toBe(`к${CANONICAL_PALOCHKA}вал`);
    expect(toCanonicalLezgiSearchForm('к\u04CFвал')).toBe(`к${CANONICAL_PALOCHKA}вал`);
  });

  it('FINDING-03: handles Azerbaijani dotted İ and dotless I/ı cleanly without leaking U+0307 or affecting English/Lezgi', () => {
    // Dotted capital İ (U+0130) -> plain 'i' (U+0069), NO U+0307 combining dot above
    const az = normalizeAzerbaijaniForLookup('İlkin salam şəhər');
    expect(az).toBe('ilkin salam şəhər');
    expect(az.includes('\u0307')).toBe(false);

    // Dotless capital I (U+0049) -> dotless lowercase ı (U+0131); preserves i, ı, ə, ş, ç, ğ, ö, ü
    expect(normalizeAzerbaijaniForLookup('IŞIQ')).toBe('ışıq');
    expect(normalizeAzerbaijaniForLookup('İşiQ')).toBe('işiq');
    expect(normalizeAzerbaijaniForLookup('Bakı, Gəncə, Şəki!')).toBe('bakı gəncə şəki');

    // NFD decomposed Azerbaijani input is normalized cleanly
    expect(normalizeAzerbaijaniForLookup('Şəhər'.normalize('NFD'))).toBe('şəhər');

    // Original input string is never mutated
    const orig = 'İlkin IŞIQ';
    expect(normalizeAzerbaijaniForLookup(orig)).toBe('ilkin ışıq');
    expect(orig).toBe('İlkin IŞIQ');

    // English & numeric & Russian ё/е remain unaffected by Azerbaijani rules
    expect(normalizeMlText('Hello')).toBe('hello');
    expect(normalizeMlText('10')).toBe('10');
    expect(normalizeRussianForLookup('тёмная ночь')).toBe('темная ночь');
  });

  it('preserves strict lesson answer validation and grading integrity', () => {
    expect(isLezgiAnswerCorrect('к1вал', ['кӀвал'])).toBe(true);
    expect(isLezgiAnswerCorrect('КӀВАЛ', ['кӀвал'])).toBe(true);
    expect(isLezgiAnswerCorrect('йиф'.normalize('NFD'), ['йиф'])).toBe(true);
    expect(isLezgiAnswerCorrect('вах', ['вахъ'])).toBe(false);

    // Server-side grading still rejects empty/forged submissions on real published lessons
    const bundle = loadAndValidateContentBundle();
    const firstPublishedLesson = bundle.lessons.find((l) => l.status === 'published');
    expect(firstPublishedLesson).toBeDefined();
    const emptyGraded = gradeLessonSubmissionOnServer(firstPublishedLesson!.slug, []);
    expect(emptyGraded.found).toBe(true);
    expect(emptyGraded.correctCount).toBe(0);
    expect(emptyGraded.score).toBe(0);
  });
});
