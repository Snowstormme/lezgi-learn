import { describe, expect, it } from 'vitest';
import { loadAndValidateContentBundle } from '@/content/loader';
import {
  AI_DICTIONARY_THEME_VALUES,
  aiDictionaryBatchFileSchema,
  aiDictionaryEntrySchema,
  validateAiDictionaryIntegrity,
  type AiDictionaryEntry,
} from '@/content/ai-dictionary/schema';
import {
  groupAiDictionaryEntriesByTheme,
  loadAiDictionaryBatches,
  loadAiDictionaryEntries,
  searchAiDictionaryEntries,
} from '@/content/ai-dictionary/loader';
import {
  getAiDictionaryEntries,
  getPublishedDictionaryWords,
} from '@/features/dictionary/queries';
import {
  normalizeLezgiForSearch,
  toCanonicalLezgiSearchForm,
} from '@/lib/lezgi-utils';

describe('P4.0: AI Dictionary Expansion ("AI — Новые слова")', () => {
  it('validates Batch 1 strictly against the AI dictionary schema with full provenance & license metadata', () => {
    const batches = loadAiDictionaryBatches();
    expect(batches.length).toBeGreaterThanOrEqual(1);

    for (const batch of batches) {
      const parsed = aiDictionaryBatchFileSchema.safeParse(batch);
      expect(parsed.success).toBe(true);
    }

    const entries = loadAiDictionaryEntries();
    expect(entries.length).toBeGreaterThanOrEqual(300);
    expect(entries.length).toBeLessThanOrEqual(500);

    for (const entry of entries) {
      expect(entry.review_status).toBe('awaiting_review');
      expect(entry.source.license).toBe('CC BY-SA 4.0');
      expect(entry.source.url).toMatch(/^https:\/\/ru\.wiktionary\.org\/wiki\//);
      expect(entry.original_spelling.length).toBeGreaterThan(0);
    }

    // Rejects invalid schema payloads
    const badEntry = aiDictionaryEntrySchema.safeParse({
      id: 'BAD ID',
      lemma_lez: '',
      translation_ru: 'тест',
      part_of_speech: 'noun',
      theme: 'general',
      original_spelling: 'тест',
      source: {
        name: 'Test',
        id: 't1',
        url: 'not-a-url',
        license: 'CC BY-SA 4.0',
        retrieved_at: '2026-12-12',
      },
    });
    expect(badEntry.success).toBe(false);
  });

  it('enforces zero duplicates internally and zero overlap against the 1,737-word main dictionary', () => {
    const mainBundle = loadAndValidateContentBundle();
    const mainNormSet = new Set<string>();
    for (const w of mainBundle.words) {
      mainNormSet.add(normalizeLezgiForSearch(w.lemma_lez));
      mainNormSet.add(toCanonicalLezgiSearchForm(w.lemma_lez));
    }

    const aiEntries = loadAiDictionaryEntries();
    const report = validateAiDictionaryIntegrity(aiEntries, mainNormSet);
    expect(report.duplicateIds).toEqual([]);
    expect(report.duplicateNormalizedLemmas).toEqual([]);
    expect(report.overlappingMainDictionary).toEqual([]);

    // Verify duplicate detector catches capitalization, NFD, and palochka variants
    const syntheticDup: AiDictionaryEntry[] = [
      {
        id: 'ai-test-1',
        lemma_lez: 'К\u04C0вал',
        translation_ru: 'дом',
        alternative_translations_ru: [],
        part_of_speech: 'noun',
        theme: 'household_everyday',
        definition_ru: null,
        examples: [],
        synonyms: [],
        dialect: null,
        original_spelling: 'К\u04C0вал',
        source: {
          name: 'Test',
          id: 't1',
          url: 'https://ru.wiktionary.org/wiki/test1',
          license: 'CC BY-SA 4.0',
          retrieved_at: '2026-12-12',
        },
        review_status: 'awaiting_review',
      },
      {
        id: 'ai-test-2',
        lemma_lez: 'к\u04CFвал'.normalize('NFD'),
        translation_ru: 'дом',
        alternative_translations_ru: [],
        part_of_speech: 'noun',
        theme: 'household_everyday',
        definition_ru: null,
        examples: [],
        synonyms: [],
        dialect: null,
        original_spelling: 'к\u04CFвал',
        source: {
          name: 'Test',
          id: 't2',
          url: 'https://ru.wiktionary.org/wiki/test2',
          license: 'CC BY-SA 4.0',
          retrieved_at: '2026-12-12',
        },
        review_status: 'awaiting_review',
      },
    ];
    const dupReport = validateAiDictionaryIntegrity(syntheticDup, mainNormSet);
    expect(dupReport.duplicateNormalizedLemmas.length).toBe(1);
    expect(dupReport.overlappingMainDictionary.length).toBe(2);
  });

  it('preserves NFC Unicode normalization and canonical U+04C0 palochka without U+04CF drift', () => {
    const entries = loadAiDictionaryEntries();
    for (const entry of entries) {
      expect(entry.lemma_lez).toBe(entry.lemma_lez.normalize('NFC'));
      expect(entry.lemma_lez.includes('\u04CF')).toBe(false);
    }
  });

  it('supports Unicode-safe search by Lezgi, Russian, punctuation, and POS/theme filters', () => {
    const entries = loadAiDictionaryEntries();
    const sample = entries.find((e) => e.lemma_lez === 'рук') ?? entries[0];
    expect(sample).toBeDefined();

    // Case-insensitive, punctuation-tolerant, and NFD-tolerant Lezgi search
    const byUpper = searchAiDictionaryEntries(entries, {
      query: `${sample.lemma_lez.toUpperCase()}!`,
    });
    expect(byUpper.some((e) => e.id === sample.id)).toBe(true);

    const byNfd = searchAiDictionaryEntries(entries, {
      query: sample.lemma_lez.normalize('NFD'),
    });
    expect(byNfd.some((e) => e.id === sample.id)).toBe(true);

    // Russian search
    const byRu = searchAiDictionaryEntries(entries, {
      query: sample.translation_ru,
    });
    expect(byRu.some((e) => e.id === sample.id)).toBe(true);

    // Combined theme + POS filter
    const filtered = searchAiDictionaryEntries(entries, {
      theme: sample.theme,
      partOfSpeech: sample.part_of_speech,
    });
    expect(filtered.every((e) => e.theme === sample.theme)).toBe(true);
    expect(filtered.every((e) => e.part_of_speech === sample.part_of_speech)).toBe(
      true
    );
  });

  it('keeps the AI dictionary strictly separated from the main dictionary queries', async () => {
    const [mainWords, aiEntries] = await Promise.all([
      getPublishedDictionaryWords(),
      getAiDictionaryEntries(),
    ]);

    expect(mainWords.length).toBeGreaterThan(1850);
    expect(aiEntries.length).toBe(328);

    // None of the AI entry IDs appear in the main dictionary slugs
    const mainSlugs = new Set(mainWords.map((w) => w.slug));
    for (const entry of aiEntries) {
      expect(mainSlugs.has(entry.id)).toBe(false);
    }

    // Promoted & deleted entries are absent from AI section, while user edits exist in main dictionary
    const aiLemmas = new Set(aiEntries.map((e) => normalizeLezgiForSearch(e.lemma_lez)));
    for (const removed of ['хзан', 'мерез', 'серкер', 'уьгьуь', 'къай', 'рук', 'кӀвачер', 'магнитламишун', 'микьнатӀисламишун']) {
      expect(aiLemmas.has(normalizeLezgiForSearch(removed))).toBe(false);
    }
    const mainLemmas = new Set(mainWords.map((w) => normalizeLezgiForSearch(w.lemma_lez)));
    for (const added of ['еб', 'гам', 'пер', 'серг', 'угьуьяр', 'цьук', 'пепе', 'чарх', 'ттар', 'кӀарас', 'зверин', 'катиз', 'цуру авун', 'хъуьткьуьнун']) {
      expect(mainLemmas.has(normalizeLezgiForSearch(added))).toBe(true);
    }
  });

  it('groups all AI dictionary entries cleanly across thematic categories without loss', () => {
    const entries = loadAiDictionaryEntries();
    const grouped = groupAiDictionaryEntriesByTheme(entries);

    let totalGrouped = 0;
    let nonEmptyThemes = 0;
    for (const theme of AI_DICTIONARY_THEME_VALUES) {
      expect(Array.isArray(grouped[theme])).toBe(true);
      totalGrouped += grouped[theme].length;
      if (grouped[theme].length > 0) nonEmptyThemes++;
    }
    expect(totalGrouped).toBe(entries.length);
    expect(nonEmptyThemes).toBeGreaterThanOrEqual(6);
  });
});
