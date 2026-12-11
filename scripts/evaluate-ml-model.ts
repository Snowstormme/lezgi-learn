import fs from 'node:fs';
import path from 'node:path';
import rawModel from '../content/ml/lezgi-mt-model.json';
import { runDatabaseMlTranslation } from '../features/ai/ml-engine';
import {
  checkSplitLeakage,
  evaluateDirectionSamples,
  tokenJaccard,
  type DirectionBenchmarkMetrics,
  type SplitLeakageReport,
  type TranslationEvalSample,
} from '../features/ai/ml-metrics';
import { extractSubwordFeatures, normalizeMlText } from '../features/ai/ml-text';
import type { SerializedLezgiMlModel } from '../features/ai/ml-types';

const ROOT = process.cwd();
const TEST_SET_PATH = path.join(
  ROOT,
  'content',
  'ml',
  'benchmarks',
  'independent-test-set.json'
);
const REPORT_OUT_PATH = path.join(
  ROOT,
  'content',
  'ml',
  'benchmarks',
  'latest-eval-report.json'
);

interface IndependentTestFile {
  version: string;
  nativeVerificationStatus: string;
  directions: Record<
    string,
    Array<{ id: string; source: string; reference: string; phenomenon: string }>
  >;
}

// Deterministic PRNG for leak-free held-out retrieval experiment
function createRng(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Trains an isolated 56-dim dual-encoder (matching production architecture) strictly on
 * `trainPairs` and evaluates retrieval Recall@1 / Recall@3 on unseen `evalPairs` against
 * the FULL gallery (`trainPairs + evalPairs`) so distractor difficulty reflects production.
 */
function runZeroLeakageHeldOutRetrieval(
  trainPairs: Array<{ ru: string; lez: string }>,
  evalPairs: Array<{ ru: string; lez: string }>
): {
  trainSize: number;
  evalSize: number;
  gallerySize: number;
  recallAt1Pct: number;
  recallAt3Pct: number;
  leakage: SplitLeakageReport;
} {
  const leakage = checkSplitLeakage(trainPairs, evalPairs);
  if (evalPairs.length === 0 || trainPairs.length === 0) {
    return {
      trainSize: trainPairs.length,
      evalSize: evalPairs.length,
      gallerySize: trainPairs.length + evalPairs.length,
      recallAt1Pct: 0,
      recallAt3Pct: 0,
      leakage,
    };
  }

  const DIM = 56;
  const EPOCHS = 24;
  const BATCH = 64;
  const LR = 0.018;
  const TAU = 0.08;
  const rng = createRng(20261211);

  function buildVocab(texts: string[], maxVocab: number) {
    const df = new Map<string, number>();
    for (const t of texts) {
      for (const k of extractSubwordFeatures(t).keys()) {
        df.set(k, (df.get(k) ?? 0) + 1);
      }
    }
    const sorted = Array.from(df.entries())
      .filter(([k, c]) => (k.startsWith('w:') ? c >= 1 : c >= 2))
      .sort((a, b) => b[1] - a[1])
      .slice(0, maxVocab);
    const vocabIndex = new Map<string, number>();
    const idf = new Float32Array(sorted.length);
    for (let i = 0; i < sorted.length; i++) {
      vocabIndex.set(sorted[i][0], i);
      idf[i] = Math.log((texts.length + 1) / (sorted[i][1] + 1)) + 1;
    }
    return { vocabIndex, idf, size: sorted.length };
  }

  function vectorize(text: string, vocabIndex: Map<string, number>, idf: Float32Array) {
    const feats = extractSubwordFeatures(text);
    const idx: number[] = [];
    const val: number[] = [];
    let normSq = 0;
    for (const [k, tf] of feats.entries()) {
      const i = vocabIndex.get(k);
      if (i === undefined) continue;
      const w = tf * idf[i];
      idx.push(i);
      val.push(w);
      normSq += w * w;
    }
    const inv = normSq > 0 ? 1 / Math.sqrt(normSq) : 1;
    return {
      idx: new Int32Array(idx),
      val: Float32Array.from(val, (v) => v * inv),
    };
  }

  function encode(
    sp: { idx: Int32Array; val: Float32Array },
    W: Float32Array,
    out: Float32Array,
    off = 0
  ) {
    for (let d = 0; d < DIM; d++) out[off + d] = 0;
    for (let k = 0; k < sp.idx.length; k++) {
      const ro = sp.idx[k] * DIM;
      const x = sp.val[k];
      for (let d = 0; d < DIM; d++) out[off + d] += x * W[ro + d];
    }
    let sq = 0;
    for (let d = 0; d < DIM; d++) sq += out[off + d] * out[off + d];
    const norm = Math.sqrt(sq) + 1e-8;
    for (let d = 0; d < DIM; d++) out[off + d] /= norm;
    return norm;
  }

  const ruV = buildVocab(trainPairs.map((p) => p.ru), 2400);
  const lezV = buildVocab(trainPairs.map((p) => p.lez), 2200);
  const spRu = trainPairs.map((p) => vectorize(p.ru, ruV.vocabIndex, ruV.idf));
  const spLez = trainPairs.map((p) => vectorize(p.lez, lezV.vocabIndex, lezV.idf));

  const Wru = new Float32Array(ruV.size * DIM);
  const Wlez = new Float32Array(lezV.size * DIM);
  const init = 1 / Math.sqrt(DIM);
  for (let i = 0; i < Wru.length; i++) Wru[i] = (rng() * 2 - 1) * init;
  for (let i = 0; i < Wlez.length; i++) Wlez[i] = (rng() * 2 - 1) * init;

  const mRu = new Float32Array(Wru.length);
  const vRu = new Float32Array(Wru.length);
  const mLez = new Float32Array(Wlez.length);
  const vLez = new Float32Array(Wlez.length);
  let step = 0;

  const order = Array.from({ length: trainPairs.length }, (_, i) => i);
  for (let ep = 1; ep <= EPOCHS; ep++) {
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    const lr = LR * (1 - 0.6 * ((ep - 1) / EPOCHS));
    for (let s = 0; s < order.length; s += BATCH) {
      const B = Math.min(BATCH, order.length - s);
      if (B < 4) continue;
      step++;
      const zR = new Float32Array(B * DIM);
      const zL = new Float32Array(B * DIM);
      const nR = new Float32Array(B);
      const nL = new Float32Array(B);
      for (let b = 0; b < B; b++) {
        const idx = order[s + b];
        nR[b] = encode(spRu[idx], Wru, zR, b * DIM);
        nL[b] = encode(spLez[idx], Wlez, zL, b * DIM);
      }
      const logits = new Float32Array(B * B);
      for (let i = 0; i < B; i++) {
        for (let j = 0; j < B; j++) {
          let dot = 0;
          for (let d = 0; d < DIM; d++) dot += zR[i * DIM + d] * zL[j * DIM + d];
          logits[i * B + j] = dot / TAU;
        }
      }
      const dLog = new Float32Array(B * B);
      for (let i = 0; i < B; i++) {
        let m = -Infinity;
        for (let j = 0; j < B; j++) if (logits[i * B + j] > m) m = logits[i * B + j];
        let sum = 0;
        for (let j = 0; j < B; j++) sum += Math.exp(logits[i * B + j] - m);
        for (let j = 0; j < B; j++) {
          dLog[i * B + j] += (Math.exp(logits[i * B + j] - m) / sum - (i === j ? 1 : 0)) / (2 * B * TAU);
        }
      }
      for (let j = 0; j < B; j++) {
        let m = -Infinity;
        for (let i = 0; i < B; i++) if (logits[i * B + j] > m) m = logits[i * B + j];
        let sum = 0;
        for (let i = 0; i < B; i++) sum += Math.exp(logits[i * B + j] - m);
        for (let i = 0; i < B; i++) {
          dLog[i * B + j] += (Math.exp(logits[i * B + j] - m) / sum - (i === j ? 1 : 0)) / (2 * B * TAU);
        }
      }
      const gR = new Map<number, Float32Array>();
      const gL = new Map<number, Float32Array>();
      for (let i = 0; i < B; i++) {
        const dz = new Float32Array(DIM);
        for (let j = 0; j < B; j++) {
          const g = dLog[i * B + j];
          for (let d = 0; d < DIM; d++) dz[d] += g * zL[j * DIM + d];
        }
        let dot = 0;
        for (let d = 0; d < DIM; d++) dot += zR[i * DIM + d] * dz[d];
        const inv = 1 / nR[i];
        const sp = spRu[order[s + i]];
        for (let k = 0; k < sp.idx.length; k++) {
          const r = sp.idx[k];
          let arr = gR.get(r);
          if (!arr) { arr = new Float32Array(DIM); gR.set(r, arr); }
          for (let d = 0; d < DIM; d++) arr[d] += sp.val[k] * (dz[d] - zR[i * DIM + d] * dot) * inv;
        }
      }
      for (let j = 0; j < B; j++) {
        const dz = new Float32Array(DIM);
        for (let i = 0; i < B; i++) {
          const g = dLog[i * B + j];
          for (let d = 0; d < DIM; d++) dz[d] += g * zR[i * DIM + d];
        }
        let dot = 0;
        for (let d = 0; d < DIM; d++) dot += zL[j * DIM + d] * dz[d];
        const inv = 1 / nL[j];
        const sp = spLez[order[s + j]];
        for (let k = 0; k < sp.idx.length; k++) {
          const r = sp.idx[k];
          let arr = gL.get(r);
          if (!arr) { arr = new Float32Array(DIM); gL.set(r, arr); }
          for (let d = 0; d < DIM; d++) arr[d] += sp.val[k] * (dz[d] - zL[j * DIM + d] * dot) * inv;
        }
      }
      const bc1 = 1 - Math.pow(0.9, step);
      const bc2 = 1 - Math.pow(0.999, step);
      for (const [r, arr] of gR.entries()) {
        const off = r * DIM;
        for (let d = 0; d < DIM; d++) {
          const g = arr[d];
          mRu[off + d] = 0.9 * mRu[off + d] + 0.1 * g;
          vRu[off + d] = 0.999 * vRu[off + d] + 0.001 * g * g;
          Wru[off + d] -= (lr * (mRu[off + d] / bc1)) / (Math.sqrt(vRu[off + d] / bc2) + 1e-8);
        }
      }
      for (const [r, arr] of gL.entries()) {
        const off = r * DIM;
        for (let d = 0; d < DIM; d++) {
          const g = arr[d];
          mLez[off + d] = 0.9 * mLez[off + d] + 0.1 * g;
          vLez[off + d] = 0.999 * vLez[off + d] + 0.001 * g * g;
          Wlez[off + d] -= (lr * (mLez[off + d] / bc1)) / (Math.sqrt(vLez[off + d] / bc2) + 1e-8);
        }
      }
    }
  }

  // Evaluate retrieval against the FULL gallery (train + eval) for realistic distractor pressure
  const M = evalPairs.length;
  const galleryPairs = [...trainPairs, ...evalPairs];
  const G = galleryPairs.length;
  const evRu = new Float32Array(M * DIM);
  const galleryLez = new Float32Array(G * DIM);
  for (let i = 0; i < M; i++) {
    encode(vectorize(evalPairs[i].ru, ruV.vocabIndex, ruV.idf), Wru, evRu, i * DIM);
  }
  for (let j = 0; j < G; j++) {
    encode(vectorize(galleryPairs[j].lez, lezV.vocabIndex, lezV.idf), Wlez, galleryLez, j * DIM);
  }

  let hit1 = 0;
  let hit3 = 0;
  for (let i = 0; i < M; i++) {
    const tgt = normalizeMlText(evalPairs[i].lez);
    const scores: Array<{ j: number; s: number }> = [];
    for (let j = 0; j < G; j++) {
      let dot = 0;
      for (let d = 0; d < DIM; d++) dot += evRu[i * DIM + d] * galleryLez[j * DIM + d];
      scores.push({ j, s: dot });
    }
    scores.sort((a, b) => b.s - a.s);
    const top3 = scores.slice(0, 3).map((x) => normalizeMlText(galleryPairs[x.j].lez));
    if (top3[0] === tgt) hit1++;
    if (top3.includes(tgt)) hit3++;
  }

  return {
    trainSize: trainPairs.length,
    evalSize: evalPairs.length,
    gallerySize: G,
    recallAt1Pct: Number(((hit1 / M) * 100).toFixed(1)),
    recallAt3Pct: Number(((hit3 / M) * 100).toFixed(1)),
    leakage,
  };
}

function main() {
  const model = rawModel as unknown as SerializedLezgiMlModel;
  const testFile = JSON.parse(
    fs.readFileSync(TEST_SET_PATH, 'utf8')
  ) as IndependentTestFile;

  console.log('=== Lezgi Learn Independent ML Evaluation (Zero-Leakage) ===');

  // 1. Check leakage between production model corpus and independent test set
  const ruToLezItems = testFile.directions.ru_to_lez ?? [];
  const lezToRuItems = testFile.directions.lez_to_ru ?? [];

  const leakageRuToLez = checkSplitLeakage(
    model.corpus,
    ruToLezItems.map((x) => ({ ru: x.source, lez: x.reference }))
  );
  const leakageLezToRu = checkSplitLeakage(
    model.corpus,
    lezToRuItems.map((x) => ({ ru: x.reference, lez: x.source }))
  );

  // 2. Evaluate baseline model on independent compositional test set (RU->LEZ and LEZ->RU)
  const ruToLezSamples: TranslationEvalSample[] = ruToLezItems.map((item) => {
    const out = runDatabaseMlTranslation(item.source, 'ru_to_lez');
    return {
      id: item.id,
      direction: 'ru_to_lez',
      source: item.source,
      reference: item.reference,
      hypothesis: out.translatedText,
      confidence: out.confidence,
      unknownTokens: out.unknownTokens,
    };
  });

  const lezToRuSamples: TranslationEvalSample[] = lezToRuItems.map((item) => {
    const out = runDatabaseMlTranslation(item.source, 'lez_to_ru');
    return {
      id: item.id,
      direction: 'lez_to_ru',
      source: item.source,
      reference: item.reference,
      hypothesis: out.translatedText,
      confidence: out.confidence,
      unknownTokens: out.unknownTokens,
    };
  });

  const directionMetrics: DirectionBenchmarkMetrics[] = [
    evaluateDirectionSamples('ru_to_lez', ruToLezSamples, true),
    evaluateDirectionSamples('lez_to_ru', lezToRuSamples, true),
    evaluateDirectionSamples('az_to_lez', [], false),
    evaluateDirectionSamples('lez_to_az', [], false),
    evaluateDirectionSamples('en_to_lez', [], false),
    evaluateDirectionSamples('lez_to_en', [], false),
  ];

  // 3. Document-grouped zero-leakage Train / Dev / Test split on multi-word sentences
  // Strictly filters out BOTH exact overlaps AND bidirectional phrase-order near-duplicates
  // (Jaccard >= 0.85 on RU or LEZ, eliminating leaks like "спокойная ночь" vs "ночь спокойная").
  const lessonOnly = model.corpus.filter((c) => c.source === 'lesson' && c.ru.includes(' '));
  const nonLesson = model.corpus.filter((c) => c.source !== 'lesson');
  const nonLessonRu = new Set(nonLesson.map((c) => normalizeMlText(c.ru)));
  const nonLessonLez = new Set(nonLesson.map((c) => normalizeMlText(c.lez)));
  const nonLessonMultiRu = nonLesson
    .map((c) => normalizeMlText(c.ru))
    .filter((s) => s.includes(' '));
  const nonLessonMultiLez = nonLesson
    .map((c) => normalizeMlText(c.lez))
    .filter((s) => s.includes(' '));

  const unseenLesson = lessonOnly.filter((c) => {
    const nr = normalizeMlText(c.ru);
    const nl = normalizeMlText(c.lez);
    if (nonLessonRu.has(nr) || nonLessonLez.has(nl)) return false;
    if (nonLessonMultiRu.some((tr) => tokenJaccard(nr, tr) >= 0.85)) return false;
    if (nonLessonMultiLez.some((tl) => tokenJaccard(nl, tl) >= 0.85)) return false;
    return true;
  });

  // Deduplicate Dev vs Test as well so no near-duplicate straddles Dev and Test
  const dedupedUnseen: typeof unseenLesson = [];
  for (const item of unseenLesson) {
    const nr = normalizeMlText(item.ru);
    const nl = normalizeMlText(item.lez);
    const isNearExisting = dedupedUnseen.some(
      (prev) =>
        tokenJaccard(nr, normalizeMlText(prev.ru)) >= 0.85 ||
        tokenJaccard(nl, normalizeMlText(prev.lez)) >= 0.85
    );
    if (!isNearExisting) dedupedUnseen.push(item);
  }

  const mid = Math.floor(dedupedUnseen.length / 2);
  const devSplit = dedupedUnseen.slice(0, mid);
  const testSplit = dedupedUnseen.slice(mid);

  const heldOutDev = runZeroLeakageHeldOutRetrieval(nonLesson, devSplit);
  const heldOutTest = runZeroLeakageHeldOutRetrieval(nonLesson, testSplit);

  const ruToLezFailures = ruToLezSamples
    .filter(
      (s) => s.reference.normalize('NFC').trim() !== s.hypothesis.normalize('NFC').trim()
    )
    .map((s) => ({
      id: s.id,
      source: s.source,
      reference: s.reference,
      hypothesis: s.hypothesis,
      confidence: s.confidence,
    }));

  const lezToRuFailures = lezToRuSamples
    .filter(
      (s) => s.reference.normalize('NFC').trim() !== s.hypothesis.normalize('NFC').trim()
    )
    .map((s) => ({
      id: s.id,
      source: s.source,
      reference: s.reference,
      hypothesis: s.hypothesis,
      confidence: s.confidence,
    }));

  const report = {
    evaluatedAt: new Date().toISOString(),
    modelVersion: model.version,
    modelTrainedAt: model.trainedAt,
    evaluationProtocol: {
      bleu4:
        'Case- & punctuation-sensitive corpus BLEU-4 (`tokenizeEvalSurface`) with SacreBLEU exp-equivalent smoothing strictly over observed n-gram orders (never fabricates 1.0 precision when total[n]===0).',
      chrfPlusPlus:
        'Case- & punctuation-sensitive Popovic (2017) chrF++ (char 1..6 whitespace=True + word 1..2, beta=2; SacreBLEU `--chrf-word-order 2 --chrf-whitespace` equivalent).',
      sacreBleuDifference:
        'Uses lightweight Unicode punctuation splitting (`tokenizeEvalSurface`) instead of full Python SacreBLEU 13a regex table; clipping, brevity penalty, and exponential zero-match smoothing math match SacreBLEU.',
      qualityDisclaimer:
        'independent-test-set.json (n=40 RU->LEZ, n=20 LEZ->RU, status=pending_native_review) is a small, self-authored compositional smoke set and MUST NOT be treated as evidence of production open-domain translation quality.',
    },
    inSampleWarning:
      'model.stats.top1Accuracy (94.7%) in the original artifact was computed on the training index itself (in-sample memorization). Use the independent held-out metrics below for true generalization quality.',
    inSampleArtifactStats: {
      top1AccuracyInSample: model.stats.top1Accuracy,
      top3AccuracyInSample: model.stats.top3Accuracy,
      totalPairs: model.stats.totalPairs,
      dictionaryWords: model.stats.dictionaryWords,
    },
    leakageAudit: {
      independentRuToLez: leakageRuToLez,
      independentLezToRu: leakageLezToRu,
    },
    documentGroupedHeldOutRetrieval: {
      splitStrategy:
        'Train = dictionary + examples + phrasebook; Dev & Test = unseen multi-word lesson sentences strictly disjoint on exact AND bidirectional RU/LEZ near-duplicates (Jaccard < 0.85), evaluated against full (Train + Eval) gallery with production 56-dim architecture.',
      dev: heldOutDev,
      test: heldOutTest,
    },
    independentCompositionalBenchmark: {
      testSetVersion: testFile.version,
      nativeVerificationStatus: testFile.nativeVerificationStatus,
      directions: directionMetrics,
      ruToLezErrorsSample: ruToLezFailures.slice(0, 12),
      lezToRuErrorsSample: lezToRuFailures.slice(0, 12),
    },
  };

  fs.mkdirSync(path.dirname(REPORT_OUT_PATH), { recursive: true });
  fs.writeFileSync(REPORT_OUT_PATH, JSON.stringify(report, null, 2) + '\n', 'utf8');

  console.log('\n--- Leakage Audit (Independent Test Set vs Training Index) ---');
  console.log('RU->LEZ exact pair matches:', leakageRuToLez.exactPairMatches, '| near-dups:', leakageRuToLez.nearDuplicateCount);
  console.log('LEZ->RU exact pair matches:', leakageLezToRu.exactPairMatches, '| near-dups:', leakageLezToRu.nearDuplicateCount);

  console.log('\n--- Document-Grouped Held-Out Retrieval (Zero Leakage, Full Gallery) ---');
  console.log(`Dev  (n=${heldOutDev.evalSize}, train=${heldOutDev.trainSize}, gallery=${heldOutDev.gallerySize}): Recall@1 = ${heldOutDev.recallAt1Pct}%, Recall@3 = ${heldOutDev.recallAt3Pct}%, nearDups=${heldOutDev.leakage.nearDuplicateCount}`);
  console.log(`Test (n=${heldOutTest.evalSize}, train=${heldOutTest.trainSize}, gallery=${heldOutTest.gallerySize}): Recall@1 = ${heldOutTest.recallAt1Pct}%, Recall@3 = ${heldOutTest.recallAt3Pct}%, nearDups=${heldOutTest.leakage.nearDuplicateCount}`);

  console.log('\n--- Independent Compositional Translation Benchmark ---');
  for (const dm of directionMetrics) {
    if (!dm.supportedByModel) {
      console.log(`${dm.direction.padEnd(10)} | NOT SUPPORTED YET (n=${dm.sampleCount}, awaiting multilingual corpus)`);
    } else {
      console.log(
        `${dm.direction.padEnd(10)} | n=${String(dm.sampleCount).padEnd(2)} | BLEU-4=${dm.bleu4.toFixed(2)} | chrF++=${dm.chrfPlusPlus.toFixed(2)} | Exact=${dm.exactMatchPct.toFixed(1)}% | TokF1=${dm.tokenF1.toFixed(1)}% | OOV=${dm.oovTokenRatePct.toFixed(1)}% | MeanConf=${dm.meanConfidence}% (exact:${dm.meanConfidenceExact ?? '-'}%, err:${dm.meanConfidenceNonExact ?? '-'}%)`
      );
    }
  }
  console.log(`\nSaved evaluation report to ${REPORT_OUT_PATH}`);
}

main();
