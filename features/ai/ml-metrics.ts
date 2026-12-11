import { normalizeMlText, tokenizeMlWords } from './ml-text';

export interface TranslationEvalSample {
  id: string;
  direction: 'ru_to_lez' | 'lez_to_ru' | 'az_to_lez' | 'lez_to_az' | 'en_to_lez' | 'lez_to_en';
  source: string;
  reference: string;
  hypothesis: string;
  confidence?: number;
  unknownTokens?: string[];
}

export interface DirectionBenchmarkMetrics {
  direction: string;
  sampleCount: number;
  supportedByModel: boolean;
  bleu4: number;
  chrfPlusPlus: number;
  exactMatchPct: number;
  tokenF1: number;
  oovTokenRatePct: number;
  meanConfidence: number;
  meanConfidenceExact: number | null;
  meanConfidenceNonExact: number | null;
}

export interface SplitLeakageReport {
  exactSourceMatches: number;
  exactTargetMatches: number;
  exactPairMatches: number;
  nearDuplicateCount: number;
  nearDuplicateSamples: Array<{
    testText: string;
    trainText: string;
    jaccard: number;
  }>;
}

function getNgrams(items: string[], n: number): Map<string, number> {
  const counts = new Map<string, number>();
  if (items.length < n) return counts;
  for (let i = 0; i <= items.length - n; i++) {
    const gram = items.slice(i, i + n).join('\u0001');
    counts.set(gram, (counts.get(gram) ?? 0) + 1);
  }
  return counts;
}

function getCharNgrams(text: string, n: number): Map<string, number> {
  const compact = text.replace(/\s+/g, ' ').trim();
  const counts = new Map<string, number>();
  if (compact.length < n) return counts;
  for (let i = 0; i <= compact.length - n; i++) {
    const gram = compact.slice(i, i + n);
    counts.set(gram, (counts.get(gram) ?? 0) + 1);
  }
  return counts;
}

/**
 * Corpus-level smoothed BLEU-4 (Chen & Cherry add-1 smoothing for n>=2)
 * on normalized whitespace tokens. Returns 0..100.
 */
export function computeCorpusBleu4(
  pairs: Array<{ reference: string; hypothesis: string }>
): number {
  if (pairs.length === 0) return 0;

  const clipped = [0, 0, 0, 0];
  const total = [0, 0, 0, 0];
  let refLen = 0;
  let hypLen = 0;

  for (const { reference, hypothesis } of pairs) {
    const refToks = tokenizeMlWords(reference);
    const hypToks = tokenizeMlWords(hypothesis);
    refLen += refToks.length;
    hypLen += hypToks.length;

    for (let n = 1; n <= 4; n++) {
      const refGrams = getNgrams(refToks, n);
      const hypGrams = getNgrams(hypToks, n);
      for (const [gram, count] of hypGrams.entries()) {
        total[n - 1] += count;
        clipped[n - 1] += Math.min(count, refGrams.get(gram) ?? 0);
      }
    }
  }

  if (hypLen === 0) return 0;

  let logPrecSum = 0;
  for (let n = 0; n < 4; n++) {
    const p =
      n === 0
        ? clipped[0] / Math.max(1, total[0])
        : (clipped[n] + 1) / (total[n] + 1);
    if (p <= 0) return 0;
    logPrecSum += 0.25 * Math.log(p);
  }

  const bp = hypLen > refLen ? 1 : Math.exp(1 - refLen / Math.max(1, hypLen));
  return Number((bp * Math.exp(logPrecSum) * 100).toFixed(2));
}

/**
 * Corpus-level chrF++ (Popovic 2017): character n-grams 1..6 + word n-grams 1..2, beta=2.
 * Preferred metric for morphologically rich languages like Lezgi. Returns 0..100.
 */
export function computeCorpusChrfPlusPlus(
  pairs: Array<{ reference: string; hypothesis: string }>,
  beta = 2
): number {
  if (pairs.length === 0) return 0;

  const betaSq = beta * beta;
  let precSum = 0;
  let recSum = 0;
  let orderCount = 0;

  // Character n-grams 1..6
  for (let n = 1; n <= 6; n++) {
    let matches = 0;
    let hypTotal = 0;
    let refTotal = 0;
    for (const { reference, hypothesis } of pairs) {
      const refC = getCharNgrams(normalizeMlText(reference), n);
      const hypC = getCharNgrams(normalizeMlText(hypothesis), n);
      for (const c of refC.values()) refTotal += c;
      for (const [g, c] of hypC.entries()) {
        hypTotal += c;
        matches += Math.min(c, refC.get(g) ?? 0);
      }
    }
    if (refTotal > 0 || hypTotal > 0) {
      precSum += hypTotal > 0 ? matches / hypTotal : 0;
      recSum += refTotal > 0 ? matches / refTotal : 0;
      orderCount++;
    }
  }

  // Word n-grams 1..2
  for (let n = 1; n <= 2; n++) {
    let matches = 0;
    let hypTotal = 0;
    let refTotal = 0;
    for (const { reference, hypothesis } of pairs) {
      const refW = getNgrams(tokenizeMlWords(reference), n);
      const hypW = getNgrams(tokenizeMlWords(hypothesis), n);
      for (const c of refW.values()) refTotal += c;
      for (const [g, c] of hypW.entries()) {
        hypTotal += c;
        matches += Math.min(c, refW.get(g) ?? 0);
      }
    }
    if (refTotal > 0 || hypTotal > 0) {
      precSum += hypTotal > 0 ? matches / hypTotal : 0;
      recSum += refTotal > 0 ? matches / refTotal : 0;
      orderCount++;
    }
  }

  if (orderCount === 0) return 0;
  const avgP = precSum / orderCount;
  const avgR = recSum / orderCount;
  if (avgP + avgR === 0) return 0;
  const score = ((1 + betaSq) * avgP * avgR) / (betaSq * avgP + avgR);
  return Number((score * 100).toFixed(2));
}

export function computeTokenF1(
  pairs: Array<{ reference: string; hypothesis: string }>
): number {
  if (pairs.length === 0) return 0;
  let f1Sum = 0;
  for (const { reference, hypothesis } of pairs) {
    const rToks = tokenizeMlWords(reference);
    const hToks = tokenizeMlWords(hypothesis);
    if (rToks.length === 0 && hToks.length === 0) {
      f1Sum += 1;
      continue;
    }
    if (rToks.length === 0 || hToks.length === 0) continue;
    const rCounts = new Map<string, number>();
    for (const t of rToks) rCounts.set(t, (rCounts.get(t) ?? 0) + 1);
    let overlap = 0;
    for (const t of hToks) {
      const rem = rCounts.get(t) ?? 0;
      if (rem > 0) {
        overlap++;
        rCounts.set(t, rem - 1);
      }
    }
    const p = overlap / hToks.length;
    const r = overlap / rToks.length;
    f1Sum += p + r > 0 ? (2 * p * r) / (p + r) : 0;
  }
  return Number(((f1Sum / pairs.length) * 100).toFixed(2));
}

export function evaluateDirectionSamples(
  direction: string,
  samples: TranslationEvalSample[],
  supportedByModel = true
): DirectionBenchmarkMetrics {
  if (samples.length === 0) {
    return {
      direction,
      sampleCount: 0,
      supportedByModel,
      bleu4: 0,
      chrfPlusPlus: 0,
      exactMatchPct: 0,
      tokenF1: 0,
      oovTokenRatePct: 0,
      meanConfidence: 0,
      meanConfidenceExact: null,
      meanConfidenceNonExact: null,
    };
  }

  let exactCount = 0;
  let totalSrcTokens = 0;
  let totalUnknownTokens = 0;
  let confSum = 0;
  let confExactSum = 0;
  let confExactN = 0;
  let confWrongSum = 0;
  let confWrongN = 0;

  for (const s of samples) {
    const isExact = normalizeMlText(s.reference) === normalizeMlText(s.hypothesis);
    if (isExact) exactCount++;
    totalSrcTokens += Math.max(1, tokenizeMlWords(s.source).length);
    totalUnknownTokens += s.unknownTokens?.length ?? 0;

    const c = s.confidence ?? 0;
    confSum += c;
    if (isExact) {
      confExactSum += c;
      confExactN++;
    } else {
      confWrongSum += c;
      confWrongN++;
    }
  }

  return {
    direction,
    sampleCount: samples.length,
    supportedByModel,
    bleu4: computeCorpusBleu4(samples),
    chrfPlusPlus: computeCorpusChrfPlusPlus(samples),
    exactMatchPct: Number(((exactCount / samples.length) * 100).toFixed(2)),
    tokenF1: computeTokenF1(samples),
    oovTokenRatePct: Number(
      ((totalUnknownTokens / Math.max(1, totalSrcTokens)) * 100).toFixed(2)
    ),
    meanConfidence: Number((confSum / samples.length).toFixed(1)),
    meanConfidenceExact:
      confExactN > 0 ? Number((confExactSum / confExactN).toFixed(1)) : null,
    meanConfidenceNonExact:
      confWrongN > 0 ? Number((confWrongSum / confWrongN).toFixed(1)) : null,
  };
}

function tokenJaccard(a: string, b: string): number {
  const sa = new Set(tokenizeMlWords(a));
  const sb = new Set(tokenizeMlWords(b));
  if (sa.size === 0 || sb.size === 0) return 0;
  let inter = 0;
  for (const t of sa) {
    if (sb.has(t)) inter++;
  }
  return inter / (sa.size + sb.size - inter);
}

/**
 * Checks for exact and near-duplicate leakage between a training corpus and an evaluation split.
 */
export function checkSplitLeakage(
  trainPairs: Array<{ ru: string; lez: string }>,
  evalPairs: Array<{ ru: string; lez: string }>,
  nearDupThreshold = 0.85
): SplitLeakageReport {
  const trainRuSet = new Set(trainPairs.map((p) => normalizeMlText(p.ru)));
  const trainLezSet = new Set(trainPairs.map((p) => normalizeMlText(p.lez)));
  const trainPairSet = new Set(
    trainPairs.map((p) => `${normalizeMlText(p.ru)}|||${normalizeMlText(p.lez)}`)
  );

  // Only compare multi-word train entries for near-duplicate Jaccard to keep check O(eval * multiWordTrain)
  const trainMultiRu = trainPairs
    .map((p) => normalizeMlText(p.ru))
    .filter((s) => s.includes(' '));

  let exactSourceMatches = 0;
  let exactTargetMatches = 0;
  let exactPairMatches = 0;
  const nearDuplicateSamples: SplitLeakageReport['nearDuplicateSamples'] = [];

  for (const ev of evalPairs) {
    const nr = normalizeMlText(ev.ru);
    const nl = normalizeMlText(ev.lez);
    if (trainRuSet.has(nr)) exactSourceMatches++;
    if (trainLezSet.has(nl)) exactTargetMatches++;
    if (trainPairSet.has(`${nr}|||${nl}`)) exactPairMatches++;

    if (nr.includes(' ')) {
      for (const tr of trainMultiRu) {
        if (tr === nr) continue;
        const j = tokenJaccard(nr, tr);
        if (j >= nearDupThreshold) {
          nearDuplicateSamples.push({
            testText: ev.ru,
            trainText: tr,
            jaccard: Number(j.toFixed(2)),
          });
          break;
        }
      }
    }
  }

  return {
    exactSourceMatches,
    exactTargetMatches,
    exactPairMatches,
    nearDuplicateCount: nearDuplicateSamples.length,
    nearDuplicateSamples: nearDuplicateSamples.slice(0, 10),
  };
}
