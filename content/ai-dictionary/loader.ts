import batch01RuWiktionary from './batch-01-ruwiktionary.json';
import {
  AI_DICTIONARY_THEME_VALUES,
  aiDictionaryBatchFileSchema,
  type AiDictionaryBatchFile,
  type AiDictionaryEntry,
  type AiDictionaryPartOfSpeech,
  type AiDictionaryTheme,
} from './schema';
import {
  normalizeLezgiForSearch,
  normalizeRussianForLookup,
} from '@/lib/lezgi-utils';

const RAW_BATCHES: unknown[] = [batch01RuWiktionary];

let cachedAiEntries: AiDictionaryEntry[] | null = null;
let cachedAiBatches: AiDictionaryBatchFile[] | null = null;

/**
 * Loads and validates all AI dictionary batch files completely separately from
 * the main curated dictionary bundle (`content/loader.ts`).
 */
export function loadAiDictionaryBatches(): AiDictionaryBatchFile[] {
  if (cachedAiBatches) return cachedAiBatches;

  const isProd = process.env.NODE_ENV === 'production';
  cachedAiBatches = isProd
    ? (RAW_BATCHES as AiDictionaryBatchFile[])
    : RAW_BATCHES.map((raw) => aiDictionaryBatchFileSchema.parse(raw));
  return cachedAiBatches;
}

export function loadAiDictionaryEntries(): AiDictionaryEntry[] {
  if (cachedAiEntries) return cachedAiEntries;

  const batches = loadAiDictionaryBatches();
  const entries: AiDictionaryEntry[] = [];
  for (const batch of batches) {
    entries.push(...batch.entries);
  }
  entries.sort((a, b) => a.lemma_lez.localeCompare(b.lemma_lez, 'ru'));
  cachedAiEntries = entries;
  return cachedAiEntries;
}

export function searchAiDictionaryEntries(
  entries: AiDictionaryEntry[],
  options: {
    query?: string;
    theme?: AiDictionaryTheme | 'all';
    partOfSpeech?: AiDictionaryPartOfSpeech | 'all';
  } = {}
): AiDictionaryEntry[] {
  const { query = '', theme = 'all', partOfSpeech = 'all' } = options;
  const trimmed = query.trim();
  const lezgiQuery = trimmed ? normalizeLezgiForSearch(trimmed) : '';
  const russianQuery = trimmed ? normalizeRussianForLookup(trimmed) : '';

  return entries.filter((entry) => {
    if (theme !== 'all' && entry.theme !== theme) return false;
    if (partOfSpeech !== 'all' && entry.part_of_speech !== partOfSpeech) {
      return false;
    }
    if (!trimmed) return true;

    const matchesLez =
      lezgiQuery.length > 0 &&
      (normalizeLezgiForSearch(entry.lemma_lez).includes(lezgiQuery) ||
        normalizeLezgiForSearch(entry.original_spelling).includes(lezgiQuery) ||
        entry.synonyms.some((s) =>
          normalizeLezgiForSearch(s).includes(lezgiQuery)
        ));

    const matchesRu =
      russianQuery.length > 0 &&
      (normalizeRussianForLookup(entry.translation_ru).includes(russianQuery) ||
        entry.alternative_translations_ru.some((alt) =>
          normalizeRussianForLookup(alt).includes(russianQuery)
        ) ||
        (entry.definition_ru !== null &&
          normalizeRussianForLookup(entry.definition_ru).includes(
            russianQuery
          )));

    const matchesExamples = entry.examples.some(
      (ex) =>
        (lezgiQuery.length > 0 &&
          normalizeLezgiForSearch(ex.sentence_lez).includes(lezgiQuery)) ||
        (russianQuery.length > 0 &&
          ex.translation_ru !== null &&
          normalizeRussianForLookup(ex.translation_ru).includes(russianQuery))
    );

    return matchesLez || matchesRu || matchesExamples;
  });
}

export function groupAiDictionaryEntriesByTheme(
  entries: AiDictionaryEntry[]
): Record<AiDictionaryTheme, AiDictionaryEntry[]> {
  const grouped = {} as Record<AiDictionaryTheme, AiDictionaryEntry[]>;
  for (const theme of AI_DICTIONARY_THEME_VALUES) {
    grouped[theme] = [];
  }
  for (const entry of entries) {
    grouped[entry.theme].push(entry);
  }
  return grouped;
}
