import { describe, expect, it } from 'vitest';
import { loadAndValidateContentBundle } from '@/content/loader';
import {
  validateContentBundleIntegrity,
  wordSeedSchema,
} from '@/content/schema';

describe('Content JSON bundle & Zod schema integrity (Stage 3)', () => {
  it('loads and validates all 1737 words, 11 units, 88 lessons, and 528 exercises in Section 1 without errors', () => {
    const bundle = loadAndValidateContentBundle();

    expect(bundle.words.length).toBe(1737);
    expect(bundle.units.length).toBe(11);
    expect(bundle.lessons.length).toBe(88);
    expect(bundle.phrases.length).toBe(40);

    const publishedWords = bundle.words.filter((w) => w.status === 'published');
    const nonPublishedWords = bundle.words.filter(
      (w) => w.status !== 'published'
    );

    expect(publishedWords.length).toBe(1731);
    expect(publishedWords.every((w) => w.verified === true)).toBe(true);
    expect(nonPublishedWords.length).toBe(6);

    const allExercises = bundle.lessons.flatMap((l) => l.exercises);
    expect(allExercises.length).toBe(528);

    const mcCount = allExercises.filter(
      (e) => e.type === 'multiple_choice'
    ).length;
    const matchingCount = allExercises.filter(
      (e) => e.type === 'matching'
    ).length;
    const inputCount = allExercises.filter(
      (e) => e.type === 'word_input'
    ).length;

    expect(mcCount).toBe(176);
    expect(matchingCount).toBe(176);
    expect(inputCount).toBe(176);
  });

  it('preserves original raw Lezgi text on Zod parse without silent mutation (BUG-06)', () => {
    const parsed = wordSeedSchema.parse({
      slug: 'kval-test',
      lemma_lez: 'к1вал',
      translation_ru: 'дом',
      status: 'draft',
    });

    expect(parsed.lemma_lez).toBe('к1вал');
  });

  it('rejects dangling word_slug references in exercises', () => {
    const bundle = loadAndValidateContentBundle();
    const brokenBundle = structuredClone(bundle);
    brokenBundle.lessons[0].exercises[0].word_slug = 'non-existent-word';

    expect(() => validateContentBundleIntegrity(brokenBundle)).toThrow(
      /references unknown word_slug/
    );
  });
});
