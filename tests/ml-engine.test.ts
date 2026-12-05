import { describe, expect, it } from 'vitest';
import {
  getMlModelMetadata,
  runDatabaseMlTranslation,
} from '@/features/ai/ml-engine';

describe('Database-trained Lezgi ML translation model', () => {
  it('loads trained weights exclusively derived from the 327-word database corpus', () => {
    const meta = getMlModelMetadata();
    expect(meta.stats.dictionaryWords).toBe(327);
    expect(meta.stats.totalPairs).toBeGreaterThan(900);
    expect(meta.stats.top1Accuracy).toBeGreaterThan(90);
  });

  it('translates novel compositional and inflected Russian phrases into Lezgi', () => {
    const res = runDatabaseMlTranslation('мой старший брат дома', 'ru_to_lez');
    expect(res.translatedText).toContain('Зи');
    expect(res.translatedText).toContain('чӀехи');
    expect(res.translatedText).toContain('стха');
    expect(res.translatedText).toContain('кӀвале');
    expect(res.unknownTokens).toHaveLength(0);
    expect(res.confidence).toBeGreaterThanOrEqual(80);
  });

  it('translates Lezgi sentences into Russian and retrieves nearest corpus examples', () => {
    const res = runDatabaseMlTranslation('Салам, зи чӀехи стха!', 'lez_to_ru');
    expect(res.translatedText.toLowerCase()).toContain('привет');
    expect(res.translatedText.toLowerCase()).toContain('мой');
    expect(res.translatedText.toLowerCase()).toContain('брат');
    expect(res.nearestExamples.length).toBeGreaterThan(0);
  });

  it('never hallucinates Lezgi words for out-of-database vocabulary', () => {
    const res = runDatabaseMlTranslation('привет космонавт', 'ru_to_lez');
    expect(res.unknownTokens).toContain('космонавт');
    expect(res.mode).toBe('partial_unknown');
    expect(res.translatedText.toLowerCase()).toContain('салам');
  });
});
