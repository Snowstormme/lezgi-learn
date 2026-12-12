import { z } from 'zod';
import {
  normalizeLezgiForSearch,
  toCanonicalLezgiSearchForm,
} from '@/lib/lezgi-utils';

export const AI_DICTIONARY_POS_VALUES = [
  'noun',
  'verb',
  'adjective',
  'adverb',
  'pronoun',
  'numeral',
  'conjunction',
  'particle',
  'phrase',
  'other',
] as const;

export type AiDictionaryPartOfSpeech =
  (typeof AI_DICTIONARY_POS_VALUES)[number];

export const AI_DICTIONARY_THEME_VALUES = [
  'family_people',
  'household_everyday',
  'food_drink',
  'nature_animals',
  'actions_verbs',
  'qualities_adjectives',
  'abstract_society',
  'modern_tech',
  'grammar_function',
  'general',
] as const;

export type AiDictionaryTheme = (typeof AI_DICTIONARY_THEME_VALUES)[number];

export const AI_DICTIONARY_THEME_LABELS: Record<AiDictionaryTheme, string> = {
  family_people: 'Семья и люди',
  household_everyday: 'Дом и быт',
  food_drink: 'Еда и напитки',
  nature_animals: 'Природа и животные',
  actions_verbs: 'Действия и глаголы',
  qualities_adjectives: 'Качества и признаки',
  abstract_society: 'Общество и понятия',
  modern_tech: 'Современная лексика',
  grammar_function: 'Местоимения, наречия и служебные',
  general: 'Общая лексика',
};

export const AI_DICTIONARY_POS_LABELS: Record<
  AiDictionaryPartOfSpeech,
  string
> = {
  noun: 'Сущ.',
  verb: 'Глагол',
  adjective: 'Прил.',
  adverb: 'Наречие',
  pronoun: 'Мест.',
  numeral: 'Числ.',
  conjunction: 'Союз',
  particle: 'Частица',
  phrase: 'Фраза',
  other: 'Другое',
};

const nonEmptyTrimmed = z.string().trim().min(1);

export const aiDictionaryExampleSchema = z.object({
  sentence_lez: nonEmptyTrimmed,
  translation_ru: z.string().trim().min(1).nullable().default(null),
});

export const aiDictionarySourceSchema = z.object({
  name: nonEmptyTrimmed,
  id: nonEmptyTrimmed,
  url: z.string().url(),
  license: nonEmptyTrimmed,
  retrieved_at: nonEmptyTrimmed,
  notes: z.string().trim().min(1).nullable().optional(),
});

export const aiDictionaryEntrySchema = z.object({
  id: z
    .string()
    .regex(/^[a-z0-9-]+$/, 'AI dictionary entry ID must be lowercase kebab-case'),
  lemma_lez: nonEmptyTrimmed,
  translation_ru: nonEmptyTrimmed,
  alternative_translations_ru: z.array(nonEmptyTrimmed).default([]),
  part_of_speech: z.enum(AI_DICTIONARY_POS_VALUES),
  theme: z.enum(AI_DICTIONARY_THEME_VALUES),
  definition_ru: z.string().trim().min(1).nullable().default(null),
  examples: z.array(aiDictionaryExampleSchema).default([]),
  synonyms: z.array(nonEmptyTrimmed).default([]),
  dialect: z.string().trim().min(1).nullable().default(null),
  original_spelling: nonEmptyTrimmed,
  source: aiDictionarySourceSchema,
  review_status: z.literal('awaiting_review').default('awaiting_review'),
});

export const aiDictionaryBatchFileSchema = z.object({
  schema_version: z.literal('1.0'),
  batch_id: nonEmptyTrimmed,
  description: nonEmptyTrimmed,
  generated_at: nonEmptyTrimmed,
  entries: z.array(aiDictionaryEntrySchema),
});

export type AiDictionaryEntry = z.infer<typeof aiDictionaryEntrySchema>;
export type AiDictionaryBatchFile = z.infer<typeof aiDictionaryBatchFileSchema>;

/**
 * Validates an array of AI dictionary entries for internal uniqueness
 * (by ID and by normalized Lezgi lemma) and optionally checks against
 * existing main-dictionary normalized lemmas.
 */
export function validateAiDictionaryIntegrity(
  entries: AiDictionaryEntry[],
  mainDictionaryNormalizedLemmas?: Set<string>
): {
  duplicateIds: string[];
  duplicateNormalizedLemmas: Array<{ normalized: string; ids: string[] }>;
  overlappingMainDictionary: Array<{ id: string; lemma_lez: string; normalized: string }>;
} {
  const seenIds = new Set<string>();
  const duplicateIds: string[] = [];
  const lemmaMap = new Map<string, string[]>();
  const overlappingMainDictionary: Array<{
    id: string;
    lemma_lez: string;
    normalized: string;
  }> = [];

  for (const entry of entries) {
    if (seenIds.has(entry.id)) {
      duplicateIds.push(entry.id);
    }
    seenIds.add(entry.id);

    const norm = normalizeLezgiForSearch(entry.lemma_lez);
    const canonical = toCanonicalLezgiSearchForm(entry.lemma_lez);
    const list = lemmaMap.get(norm) ?? [];
    list.push(entry.id);
    lemmaMap.set(norm, list);

    if (
      mainDictionaryNormalizedLemmas &&
      (mainDictionaryNormalizedLemmas.has(norm) ||
        mainDictionaryNormalizedLemmas.has(canonical))
    ) {
      overlappingMainDictionary.push({
        id: entry.id,
        lemma_lez: entry.lemma_lez,
        normalized: norm,
      });
    }
  }

  const duplicateNormalizedLemmas: Array<{ normalized: string; ids: string[] }> = [];
  for (const [normalized, ids] of lemmaMap.entries()) {
    if (ids.length > 1) {
      duplicateNormalizedLemmas.push({ normalized, ids });
    }
  }

  return {
    duplicateIds,
    duplicateNormalizedLemmas,
    overlappingMainDictionary,
  };
}
