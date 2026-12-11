import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadAndValidateContentBundle } from '@/content/loader';
import { verifiedPhraseSeedSchema, wordSeedSchema } from '@/content/schema';
import { runDatabaseMlTranslation } from '@/features/ai/ml-engine';

describe('P3.1: Backward-Compatible Provenance Schema & Dataset Quality', () => {
  it('validates both legacy entries (no metadata) and new entries with provenance metadata', () => {
    const legacyWord = wordSeedSchema.safeParse({
      slug: 'legacy-word',
      lemma_lez: 'салам',
      translation_ru: 'привет',
      status: 'published',
    });
    expect(legacyWord.success).toBe(true);
    if (legacyWord.success) {
      expect(legacyWord.data.sourceId).toBeUndefined();
      expect(legacyWord.data.validationStatus).toBeUndefined();
    }

    const modernWord = wordSeedSchema.safeParse({
      slug: 'modern-word',
      lemma_lez: 'кӀвал',
      translation_ru: 'дом',
      status: 'published',
      sourceId: 'talibov-gadzhiev-1966',
      sourceReference: 'p. 142',
      license: 'dictionary-reference',
      dialectId: 'kyurin_literary',
      validationStatus: 'supported_by_corpus',
      validationNotes: 'Awaiting native speaker sign-off',
    });
    expect(modernWord.success).toBe(true);

    // Must reject fabricated native-speaker approval without reviewerReference
    const unattributedNative = wordSeedSchema.safeParse({
      slug: 'bad-native',
      lemma_lez: 'кӀвал',
      translation_ru: 'дом',
      validationStatus: 'verified_by_native_speaker',
    });
    expect(unattributedNative.success).toBe(false);

    const attributedPhrase = verifiedPhraseSeedSchema.safeParse({
      slug: 'good-phrase',
      category: 'greetings',
      source_ru: 'Привет',
      target_lez: 'Салам',
      validationStatus: 'verified_by_native_speaker',
      reviewerReference: 'native-reviewer-01',
    });
    expect(attributedPhrase.success).toBe(true);
  });

  it('archives genuine duplicate v-rahun while preserving canonical raxun and distinct Lezgi synonyms', () => {
    const bundle = loadAndValidateContentBundle();
    const raxun = bundle.words.find((w) => w.slug === 'raxun');
    const vRahun = bundle.words.find((w) => w.slug === 'v-rahun');

    expect(raxun?.status).toBe('published');
    expect(raxun?.transcription_ru).toBe('раху́н');
    expect(vRahun?.status).toBe('archived');
    expect(vRahun?.transcription_ru).toBe('раху́н');

    // Distinct Lezgi synonyms sharing a Russian gloss must remain published
    for (const slug of ['muhman', 'qunagh', 'dishegli', 'pab', 'bade', 'chexi-dide']) {
      const entry = bundle.words.find((w) => w.slug === slug);
      expect(entry?.status).toBe('published');
    }
  });

  it('contains exactly 100 prioritized unreviewed entries in lezgi-validation-dataset.json', () => {
    const dsPath = path.join(
      process.cwd(),
      'content/linguistic-review/lezgi-validation-dataset.json'
    );
    const ds = JSON.parse(fs.readFileSync(dsPath, 'utf8')) as {
      entries: Array<{
        id: string;
        sourceExample: string;
        context: string;
        reviewerQuestions: string[];
        validationStatus: string;
        reviewerDecision: string;
      }>;
    };

    expect(ds.entries.length).toBe(100);
    const ids = new Set(ds.entries.map((e) => e.id));
    expect(ids.size).toBe(100);

    for (const entry of ds.entries) {
      expect(entry.context.length).toBeGreaterThan(0);
      expect(Array.isArray(entry.reviewerQuestions)).toBe(true);
      expect(entry.reviewerQuestions.length).toBeGreaterThanOrEqual(1);
      expect(entry.validationStatus).not.toBe('verified_by_native_speaker');
      expect(entry.reviewerDecision).toBe('pending');
    }
  });
});

describe('P3.1: Translation Engine Structural Repairs (ml-engine.ts)', () => {
  it('preserves comma-separated clause boundaries and punctuation without cross-clause verb mixing', () => {
    const res = runDatabaseMlTranslation('Зун кӀвале ава, за фу незва.', 'lez_to_ru');
    expect(res.translatedText).toContain(',');
    expect(res.translatedText.endsWith('.')).toBe(true);
    const [clause1, clause2] = res.translatedText.split(',');
    expect(clause1?.toLowerCase()).not.toContain('ем');
    expect(clause2?.toLowerCase()).toContain('ем');
    expect(clause2?.toLowerCase()).toContain('хлеб');
  });

  it('decodes grammatical OSV sentences in LEZ->RU using case governance instead of blind position', () => {
    const dativeOsv = runDatabaseMlTranslation('Вун заз кӀанзава', 'lez_to_ru');
    expect(dativeOsv.translatedText).toBe('Я хочу тебя');

    const ergativeOsv = runDatabaseMlTranslation('Ам за кӀелзава', 'lez_to_ru');
    expect(ergativeOsv.translatedText).toBe('Я читаю его');
  });

  it('resolves conservative Russian inflections via dictionary lemmas while keeping true OOV untouched', () => {
    const adjNoun = runDatabaseMlTranslation('большую книгу', 'ru_to_lez');
    expect(adjNoun.queryText).toBe('большую книгу');
    expect(adjNoun.unknownTokens).toEqual([]);
    expect(adjNoun.translatedText).toContain('ЧӀехи');
    expect(adjNoun.translatedText).toContain('ктаб');

    const oov = runDatabaseMlTranslation('квантовый компьютер', 'ru_to_lez');
    expect(oov.unknownTokens).toEqual(['квантовый', 'компьютер']);
    expect(oov.translatedText).toContain('[квантовый]');
    expect(oov.translatedText).toContain('[компьютер]');
  });
});
