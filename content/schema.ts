import { z } from 'zod';

export const contentStatusSchema = z.enum([
  'draft',
  'pending_review',
  'published',
  'rejected',
  'archived',
]);

export const linguisticValidationStatusSchema = z.enum([
  'unknown',
  'heuristic_unverified',
  'supported_by_corpus',
  'pending_native_review',
  'verified_by_native_speaker',
]);

export const dialectIdSchema = z.enum([
  'unknown',
  'kyurin_literary',
  'samur_akhty',
  'quba',
  'other',
]);

export const linguisticProvenanceFields = {
  sourceId: z.string().trim().min(1).max(120).nullable().optional(),
  sourceReference: z.string().trim().min(1).max(300).nullable().optional(),
  license: z.string().trim().min(1).max(120).nullable().optional(),
  dialectId: dialectIdSchema.nullable().optional(),
  validationStatus: linguisticValidationStatusSchema.nullable().optional(),
  reviewerReference: z.string().trim().min(1).max(160).nullable().optional(),
  validationNotes: z.string().trim().max(500).nullable().optional(),
};

function hasValidNativeReviewAttribution(entry: {
  validationStatus?: string | null;
  reviewerReference?: string | null;
}): boolean {
  if (entry.validationStatus === 'verified_by_native_speaker') {
    return Boolean(entry.reviewerReference && entry.reviewerReference.trim().length > 0);
  }
  return true;
}

export type LinguisticValidationStatus = z.infer<typeof linguisticValidationStatusSchema>;
export type DialectId = z.infer<typeof dialectIdSchema>;

export const slugSchema = z
  .string()
  .min(2)
  .max(80)
  .regex(
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    'Slug must be kebab-case (lowercase letters, digits, hyphens)'
  );

// Preserves original stored text verbatim without silent mutation (P3.2 BUG-06).
// Normalized search/comparison forms are computed separately via `toCanonicalLezgiSearchForm()`.
const lezgiTextSchema = z.string().min(1, 'Lezgi text cannot be empty');

export const wordExampleSeedSchema = z
  .object({
    slug: slugSchema,
    sentence_lez: lezgiTextSchema,
    translation_ru: z.string().min(1),
    audio_path: z.string().nullable().optional(),
    status: contentStatusSchema.default('draft'),
    ...linguisticProvenanceFields,
  })
  .refine(hasValidNativeReviewAttribution, {
    message: 'verified_by_native_speaker requires a non-empty reviewerReference',
    path: ['reviewerReference'],
  });

export const wordSeedSchema = z
  .object({
    slug: slugSchema,
    lemma_lez: lezgiTextSchema,
    translation_ru: z.string().min(1),
    translation_az: z.string().nullable().optional(),
    translation_en: z.string().nullable().optional(),
    transcription_ru: z.string().nullable().optional(),
    part_of_speech: z
      .enum([
        'noun',
        'verb',
        'adjective',
        'pronoun',
        'adverb',
        'particle',
        'phrase',
        'numeral',
        'animal',
      ])
      .nullable()
      .optional(),
    grammar_notes_ru: z.string().nullable().optional(),
    image_path: z.string().nullable().optional(),
    audio_path: z.string().nullable().optional(),
    audio_status: contentStatusSchema.default('draft'),
    status: contentStatusSchema.default('draft'),
    verified: z.boolean().default(false),
    examples: z.array(wordExampleSeedSchema).default([]),
    ...linguisticProvenanceFields,
  })
  .refine(hasValidNativeReviewAttribution, {
    message: 'verified_by_native_speaker requires a non-empty reviewerReference',
    path: ['reviewerReference'],
  });

export const dictionaryFileSchema = z.array(wordSeedSchema).min(1);

export const teachWordItemSchema = z.object({
  lez: lezgiTextSchema,
  ru: z.string().min(1),
  transcription_ru: z.string().optional(),
  image_path: z.string().optional(),
  example_lez: lezgiTextSchema.optional(),
  example_ru: z.string().optional(),
});

export type TeachWordItem = z.infer<typeof teachWordItemSchema>;

const pedagogicalPayloadFields = {
  teach_title_ru: z.string().optional(),
  teach_note_ru: z.string().optional(),
  teach_words: z.array(teachWordItemSchema).min(1).max(6).optional(),
  word_hints: z.record(z.string(), z.string()).optional(),
};

export const multipleChoicePayloadSchema = z
  .object({
    ...pedagogicalPayloadFields,
    question: z.string().min(1),
    options: z.array(z.string().min(1)).min(2).max(6),
    correct_index: z.number().int().nonnegative(),
  })
  .refine((data) => data.correct_index < data.options.length, {
    message: 'correct_index must point to a valid index in options array',
    path: ['correct_index'],
  });

export const matchingPayloadSchema = z.object({
  ...pedagogicalPayloadFields,
  pairs: z
    .array(
      z.object({
        left: lezgiTextSchema,
        right: z.string().min(1),
      })
    )
    .min(2)
    .max(6),
});

export const wordInputPayloadSchema = z.object({
  ...pedagogicalPayloadFields,
  accepted_answers: z.array(lezgiTextSchema).min(1),
  hint_lez: z.string().optional(),
  question_ru: z.string().optional(),
  word_bank: z.array(lezgiTextSchema).min(2).max(10).optional(),
});

const baseExerciseFields = {
  slug: slugSchema,
  order_index: z.number().int().positive(),
  word_slug: slugSchema.nullable().optional(),
  prompt_ru: z.string().min(1),
  status: contentStatusSchema.default('draft'),
};

export const exerciseSeedSchema = z.discriminatedUnion('type', [
  z.object({
    ...baseExerciseFields,
    type: z.literal('multiple_choice'),
    payload: multipleChoicePayloadSchema,
  }),
  z.object({
    ...baseExerciseFields,
    type: z.literal('matching'),
    payload: matchingPayloadSchema,
  }),
  z.object({
    ...baseExerciseFields,
    type: z.literal('word_input'),
    payload: wordInputPayloadSchema,
  }),
]);

export const unitSeedSchema = z.object({
  slug: slugSchema,
  order_index: z.number().int().positive(),
  title_ru: z.string().min(1),
  description_ru: z.string().nullable().optional(),
  status: contentStatusSchema.default('draft'),
});

export const lessonSeedSchema = z.object({
  slug: slugSchema,
  unit_slug: slugSchema,
  order_index: z.number().int().positive(),
  title_ru: z.string().min(1),
  grammar_tip_ru: z.string().nullable().optional(),
  status: contentStatusSchema.default('draft'),
  exercises: z.array(exerciseSeedSchema).min(1),
});

export const phraseCategorySchema = z.enum([
  'greetings',
  'family',
  'guest',
  'road',
  'daily',
]);

export const verifiedPhraseSeedSchema = z
  .object({
    slug: slugSchema,
    category: phraseCategorySchema,
    source_ru: z.string().min(1),
    target_lez: lezgiTextSchema,
    transcription_ru: z.string().nullable().optional(),
    context_note_ru: z.string().nullable().optional(),
    audio_path: z.string().nullable().optional(),
    audio_status: contentStatusSchema.default('draft'),
    status: contentStatusSchema.default('draft'),
    ...linguisticProvenanceFields,
  })
  .refine(hasValidNativeReviewAttribution, {
    message: 'verified_by_native_speaker requires a non-empty reviewerReference',
    path: ['reviewerReference'],
  });

export const phrasebookFileSchema = z.array(verifiedPhraseSeedSchema).min(1);

export type WordSeed = z.infer<typeof wordSeedSchema>;
export type WordExampleSeed = z.infer<typeof wordExampleSeedSchema>;
export type UnitSeed = z.infer<typeof unitSeedSchema>;
export type LessonSeed = z.infer<typeof lessonSeedSchema>;
export type ExerciseSeed = z.infer<typeof exerciseSeedSchema>;
export type VerifiedPhraseSeed = z.infer<typeof verifiedPhraseSeedSchema>;

export interface ContentBundle {
  words: WordSeed[];
  units: UnitSeed[];
  lessons: LessonSeed[];
  phrases: VerifiedPhraseSeed[];
}

/**
 * Validates referential integrity across all dictionary words, units, and lessons.
 * Throws a descriptive error if duplicate slugs or dangling references exist.
 */
export function validateContentBundleIntegrity(bundle: ContentBundle): void {
  const wordSlugs = new Set<string>();
  const exampleSlugs = new Set<string>();
  const unitSlugs = new Set<string>();
  const lessonSlugs = new Set<string>();
  const exerciseSlugs = new Set<string>();
  const phraseSlugs = new Set<string>();

  for (const phrase of bundle.phrases ?? []) {
    if (phraseSlugs.has(phrase.slug)) {
      throw new Error(`Duplicate verified_phrase slug found: "${phrase.slug}"`);
    }
    phraseSlugs.add(phrase.slug);
  }

  for (const word of bundle.words) {
    if (wordSlugs.has(word.slug)) {
      throw new Error(`Duplicate word slug found: "${word.slug}"`);
    }
    wordSlugs.add(word.slug);

    for (const ex of word.examples) {
      if (exampleSlugs.has(ex.slug)) {
        throw new Error(`Duplicate word_example slug found: "${ex.slug}"`);
      }
      exampleSlugs.add(ex.slug);
    }
  }

  for (const unit of bundle.units) {
    if (unitSlugs.has(unit.slug)) {
      throw new Error(`Duplicate unit slug found: "${unit.slug}"`);
    }
    unitSlugs.add(unit.slug);
  }

  for (const lesson of bundle.lessons) {
    if (lessonSlugs.has(lesson.slug)) {
      throw new Error(`Duplicate lesson slug found: "${lesson.slug}"`);
    }
    lessonSlugs.add(lesson.slug);

    if (!unitSlugs.has(lesson.unit_slug)) {
      throw new Error(
        `Lesson "${lesson.slug}" references unknown unit_slug "${lesson.unit_slug}"`
      );
    }

    const orderIndexes = new Set<number>();
    for (const exercise of lesson.exercises) {
      if (exerciseSlugs.has(exercise.slug)) {
        throw new Error(`Duplicate exercise slug found: "${exercise.slug}"`);
      }
      exerciseSlugs.add(exercise.slug);

      if (orderIndexes.has(exercise.order_index)) {
        throw new Error(
          `Duplicate exercise order_index ${exercise.order_index} in lesson "${lesson.slug}"`
        );
      }
      orderIndexes.add(exercise.order_index);

      if (exercise.word_slug && !wordSlugs.has(exercise.word_slug)) {
        throw new Error(
          `Exercise "${exercise.slug}" in lesson "${lesson.slug}" references unknown word_slug "${exercise.word_slug}"`
        );
      }
    }
  }
}
