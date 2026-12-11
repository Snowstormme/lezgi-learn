import { describe, expect, it } from 'vitest';
import rawModel from '@/content/ml/lezgi-mt-model.json';
import independentTestSet from '@/content/ml/benchmarks/independent-test-set.json';
import { runDatabaseMlTranslation } from '@/features/ai/ml-engine';
import {
  checkSplitLeakage,
  computeCorpusBleu4,
  computeCorpusChrfPlusPlus,
  computeTokenF1,
} from '@/features/ai/ml-metrics';
import type { SerializedLezgiMlModel } from '@/features/ai/ml-types';

describe('Zero-leakage ML evaluation, metrics & LEZ->RU SVO decoding (P0/P1)', () => {
  it('computes accurate BLEU-4, chrF++, and Token F1 metrics', () => {
    const perfect = [{ reference: 'Заз къайи яд кӀанзава', hypothesis: 'Заз къайи яд кӀанзава' }];
    expect(computeCorpusBleu4(perfect)).toBe(100);
    expect(computeCorpusChrfPlusPlus(perfect)).toBe(100);
    expect(computeTokenF1(perfect)).toBe(100);

    const partial = [{ reference: 'Заз къайи яд кӀанзава', hypothesis: 'Заз чими яд кӀанзава' }];
    expect(computeCorpusChrfPlusPlus(partial)).toBeGreaterThan(60);
    expect(computeCorpusChrfPlusPlus(partial)).toBeLessThan(100);
    expect(computeTokenF1(partial)).toBe(75);
  });

  it('guarantees zero exact-pair leakage between training corpus and independent benchmark', () => {
    const model = rawModel as unknown as SerializedLezgiMlModel;
    const ruLeak = checkSplitLeakage(
      model.corpus,
      independentTestSet.directions.ru_to_lez.map((x) => ({
        ru: x.source,
        lez: x.reference,
      }))
    );
    const lezLeak = checkSplitLeakage(
      model.corpus,
      independentTestSet.directions.lez_to_ru.map((x) => ({
        ru: x.reference,
        lez: x.source,
      }))
    );

    expect(ruLeak.exactPairMatches).toBe(0);
    expect(lezLeak.exactPairMatches).toBe(0);
    expect(ruLeak.nearDuplicateCount).toBe(0);
    expect(lezLeak.nearDuplicateCount).toBe(0);
  });

  it('reorders LEZ->RU SOV clauses into natural Russian SVO with verb person agreement', () => {
    expect(runDatabaseMlTranslation('зун базардиз физва', 'lez_to_ru').translatedText).toBe(
      'Я иду на базар'
    );
    expect(
      runDatabaseMlTranslation('чун шегьерда яшамиш жезва', 'lez_to_ru').translatedText
    ).toBe('Мы живём в городе');
    expect(
      runDatabaseMlTranslation('захъ хъсан дуст ава', 'lez_to_ru').translatedText
    ).toBe('У меня есть хороший друг');
  });

  it('splits multi-clause long sentences cleanly and emits calibrated confidence', () => {
    const res = runDatabaseMlTranslation(
      'Я иду на базар. Мы живём в городе.',
      'ru_to_lez'
    );
    expect(res.translatedText).toContain('Зун базардиз физва.');
    expect(res.translatedText).toContain('Чун шегьерда яшамиш жезва.');
    expect(res.confidence).toBeLessThanOrEqual(86);
    expect(res.confidenceCalibration).toBe('compositional_heuristic');
  });
});
