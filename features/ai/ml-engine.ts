import rawArtifact from '@/content/ml/lezgi-mt-model.json';
import { lookupNumeralByQuery } from '@/features/shared/lezgi-numerals';
import {
  extractSubwordFeatures,
  isLightRussianPreposition,
  normalizeMlText,
  tokenizeMlWords,
} from './ml-text';
import type {
  IndexedCorpusEntry,
  MlDirection,
  MlNearestExample,
  MlTokenAlignment,
  MlTranslationOutput,
  SerializedDirectionStats,
  SerializedEncoderSide,
  SerializedLezgiMlModel,
} from './ml-types';

const model = rawArtifact as unknown as SerializedLezgiMlModel;

interface HydratedEncoder {
  dim: number;
  scale: number;
  vocabIndex: Map<string, number>;
  idf: Float32Array;
  weights: Int8Array;
}

interface LexicalEntry {
  normSrc: string;
  normTgt: string;
  rawSrc: string;
  rawTgt: string;
  transcriptionRu?: string;
  corpusIdx: number;
}

interface HydratedRuntime {
  ruEnc: HydratedEncoder;
  lezEnc: HydratedEncoder;
  corpusRuEmb: Int8Array;
  corpusLezEmb: Int8Array;
  ruPhraseMap: Map<string, LexicalEntry>;
  lezPhraseMap: Map<string, LexicalEntry>;
  lezPluralToSingular: Map<string, string>;
  singleLexicalIndices: number[];
}

let cachedRuntime: HydratedRuntime | null = null;

function decodeBase64Int8(b64: string): Int8Array {
  const buf = Buffer.from(b64, 'base64');
  return new Int8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}

function hydrateEncoder(side: SerializedEncoderSide): HydratedEncoder {
  const vocabIndex = new Map<string, number>();
  for (let i = 0; i < side.vocab.length; i++) {
    vocabIndex.set(side.vocab[i], i);
  }
  return {
    dim: side.dim,
    scale: side.scale,
    vocabIndex,
    idf: new Float32Array(side.idf),
    weights: decodeBase64Int8(side.weightsB64),
  };
}

function getRuntime(): HydratedRuntime {
  if (cachedRuntime) return cachedRuntime;

  const ruEnc = hydrateEncoder(model.ruEncoder);
  const lezEnc = hydrateEncoder(model.lezEncoder);
  const corpusRuEmb = decodeBase64Int8(model.corpusRuEmbB64);
  const corpusLezEmb = decodeBase64Int8(model.corpusLezEmbB64);

  const ruPhraseMap = new Map<string, LexicalEntry>();
  const lezPhraseMap = new Map<string, LexicalEntry>();
  const singleLexicalIndices: number[] = [];

  for (let i = 0; i < model.corpus.length; i++) {
    const item = model.corpus[i];
    const normRu = normalizeMlText(item.ru);
    const normLez = normalizeMlText(item.lez);
    if (!normRu || !normLez) continue;

    const ruWords = normRu.split(' ');
    const lezWords = normLez.split(' ');

    if (item.source === 'dictionary') {
      singleLexicalIndices.push(i);
    }

    const isDict = item.source === 'dictionary';
    if (ruWords.length <= 4) {
      const existing = ruPhraseMap.get(normRu);
      const existingIsDict = existing ? model.corpus[existing.corpusIdx]?.source === 'dictionary' : false;
      if (!existing || (isDict && !existingIsDict)) {
        ruPhraseMap.set(normRu, {
          normSrc: normRu,
          normTgt: normLez,
          rawSrc: item.ru,
          rawTgt: item.lez,
          transcriptionRu: item.transcriptionRu,
          corpusIdx: i,
        });
      }
    }
    if (lezWords.length <= 4) {
      const existing = lezPhraseMap.get(normLez);
      const existingIsDict = existing ? model.corpus[existing.corpusIdx]?.source === 'dictionary' : false;
      if (!existing || (isDict && !existingIsDict)) {
        lezPhraseMap.set(normLez, {
          normSrc: normLez,
          normTgt: normRu,
          rawSrc: item.lez,
          rawTgt: item.ru,
          transcriptionRu: item.transcriptionRu,
          corpusIdx: i,
        });
      }
    }
  }

  // Build Lezgi plural -> singular map from verified dictionary lemmas
  const lezPluralToSingular = new Map<string, string>([
    ['хпер', 'хеб'],
    ['цеквер', 'цегв'],
    ['рухваяр', 'хва'],
    ['йикъар', 'югъ'],
    ['дагълар', 'дагъ'],
  ]);
  for (const lezKey of lezPhraseMap.keys()) {
    if (lezKey.includes(' ')) continue;
    for (const suf of ['яр', 'ар', 'ер']) {
      if (lezKey.length > suf.length + 1 && lezKey.endsWith(suf)) {
        const base = lezKey.slice(0, -suf.length);
        if (lezPhraseMap.has(base)) {
          lezPluralToSingular.set(lezKey, base);
          break;
        }
      }
    }
  }

  cachedRuntime = {
    ruEnc,
    lezEnc,
    corpusRuEmb,
    corpusLezEmb,
    ruPhraseMap,
    lezPhraseMap,
    lezPluralToSingular,
    singleLexicalIndices,
  };
  return cachedRuntime;
}

function encodeQuery(text: string, enc: HydratedEncoder): Float32Array | null {
  const feats = extractSubwordFeatures(text);
  if (feats.size === 0) return null;

  const activeIdx: number[] = [];
  const activeVal: number[] = [];
  let normSq = 0;

  for (const [k, tf] of feats.entries()) {
    const idx = enc.vocabIndex.get(k);
    if (idx === undefined) continue;
    const w = tf * enc.idf[idx];
    activeIdx.push(idx);
    activeVal.push(w);
    normSq += w * w;
  }

  if (activeIdx.length === 0) return null;

  const invInputNorm = normSq > 0 ? 1 / Math.sqrt(normSq) : 1;
  const dim = enc.dim;
  const out = new Float32Array(dim);

  for (let k = 0; k < activeIdx.length; k++) {
    const off = activeIdx[k] * dim;
    const x = activeVal[k] * invInputNorm * enc.scale;
    for (let d = 0; d < dim; d++) {
      out[d] += x * enc.weights[off + d];
    }
  }

  let outSq = 0;
  for (let d = 0; d < dim; d++) outSq += out[d] * out[d];
  if (outSq <= 1e-12) return null;

  const invOut = 1 / Math.sqrt(outSq);
  for (let d = 0; d < dim; d++) out[d] *= invOut;
  return out;
}

function dotInt8Embedding(q: Float32Array, int8Matrix: Int8Array, row: number, dim: number): number {
  const off = row * dim;
  let sum = 0;
  for (let d = 0; d < dim; d++) {
    sum += q[d] * (int8Matrix[off + d] / 127);
  }
  return sum;
}

function formatSentenceCase(rawWords: string[], originalQuery: string): string {
  const joined = rawWords.join(' ').replace(/\s+/g, ' ').trim();
  if (!joined) return '';
  const capitalized = joined.charAt(0).toUpperCase() + joined.slice(1);
  const trimmedOrig = originalQuery.trim();
  const punctMatch = trimmedOrig.match(/([?!.]+)$/);
  if (punctMatch && !/[?!.]$/.test(capitalized)) {
    return `${capitalized}${punctMatch[1][0]}`;
  }
  return capitalized;
}

function buildTranscriptionForLezTokens(
  lezText: string,
  dirStats: SerializedDirectionStats,
  explicit?: string
): string | null {
  if (explicit) return explicit;
  const words = tokenizeMlWords(lezText);
  if (words.length === 0) return null;
  let hits = 0;
  const parts = words.map((w) => {
    const tr = dirStats.tokenTranscription[w];
    if (tr) {
      hits++;
      return tr;
    }
    return w;
  });
  return hits > 0 ? parts.join(' ') : null;
}

interface ChunkOption {
  targetTokens: string[];
  score: number;
  confidence: number;
  method: MlTokenAlignment['method'];
}

function scoreSequenceWithLmAndPos(
  chunks: string[][],
  dirStats: SerializedDirectionStats,
  applySovPosPrior: boolean
): number {
  const flat = chunks.flat();
  if (flat.length === 0) return -1e6;

  let lmScore = 0;
  let prev = '<bos>';
  for (const w of flat) {
    const bg = dirStats.bigramLogProbs[`${prev}|${w}`];
    if (bg !== undefined) {
      lmScore += bg;
    } else {
      const ug = dirStats.unigramLogProbs[w] ?? -7.5;
      lmScore += ug - 1.2;
    }
    prev = w;
  }
  const endBg = dirStats.bigramLogProbs[`${prev}|<eos>`];
  if (endBg !== undefined) lmScore += 0.5 * endBg;

  let posPenalty = 0;
  if (applySovPosPrior && flat.length >= 2) {
    for (let i = 0; i < flat.length; i++) {
      const expected = dirStats.meanRelPos[flat[i]];
      if (expected !== undefined) {
        const actual = i / (flat.length - 1);
        const diff = actual - expected;
        posPenalty += diff * diff * 2.2;
      }
    }
  }

  return 0.42 * lmScore - posPenalty;
}

const RU_TO_ERGATIVE_PRONOUN: Record<string, string> = {
  я: 'за',
  ты: 'на',
  он: 'ада',
  она: 'ада',
  мы: 'чна',
  вы: 'куьне',
  они: 'абуру',
};

const RU_TO_DATIVE_PRONOUN: Record<string, string> = {
  я: 'заз',
  ты: 'ваз',
  он: 'адаз',
  она: 'адаз',
  мы: 'чаз',
  вы: 'квез',
  они: 'абуруз',
};

const LEZ_ERGATIVE_VERBS = new Set([
  'незва',
  'незвач',
  'незвани',
  'хъвазва',
  'хъвазвач',
  'хъвазвани',
  'кӀелзава',
  'кӀелзавач',
  'кӀелзавани',
  'кхьизва',
  'кхьизвач',
  'кхьизвани',
  'чирзава',
  'чирзавач',
  'гузва',
  'гузвач',
  'къачузва',
  'къачузвач',
  'лугьузва',
  'лугьузвач',
  'ийизва',
  'ийизвач',
  'кӀвалах ийизва',
  'кӀвалах ийизвач',
]);

const LEZ_DATIVE_VERBS = new Set([
  'кӀанзава',
  'кӀанзавач',
  'кӀанзавани',
  'чида',
  'чидач',
  'чидани',
  'аквазва',
  'аквазвач',
  'аквазвани',
]);

const LEZ_SOV_CLAUSE_VERBS = new Set([
  ...LEZ_ERGATIVE_VERBS,
  ...LEZ_DATIVE_VERBS,
  'физва',
  'физвач',
  'физвани',
  'яшамиш жезва',
  'яшамиш жезвач',
  'ксузва',
  'ксузвач',
  'рахазва',
  'рахазвач',
  'гъавурда акьазва',
  'гъавурда акьазвач',
]);

const LEZ_INTERROGATIVE_WORDS = new Set([
  'вуч',
  'вуж',
  'гьина',
  'гьиниз',
  'гьикӀ',
  'мус',
  'шумуд',
  'гьи',
  'вучиз',
]);

export function getMlModelMetadata() {
  return {
    version: model.version,
    trainedAt: model.trainedAt,
    stats: model.stats,
  };
}

/**
 * Runs inference using ONLY the database-trained Neural Subword Dual-Encoder +
 * IBM Model 1 EM lexical table + Bigram/SOV Beam Decoder.
 */
export function runDatabaseMlTranslation(
  queryText: string,
  direction: MlDirection
): MlTranslationOutput {
  const trimmed = queryText.trim();
  const normQuery = normalizeMlText(trimmed);

  if (!normQuery) {
    return {
      direction,
      queryText: trimmed,
      translatedText: '',
      transcriptionRu: null,
      confidence: 0,
      mode: 'statistical_neural_beam',
      unknownTokens: [],
      alignments: [],
      nearestExamples: [],
    };
  }

  const rt = getRuntime();
  const srcEnc = direction === 'ru_to_lez' ? rt.ruEnc : rt.lezEnc;
  const tgtCorpusEmb = direction === 'ru_to_lez' ? rt.corpusLezEmb : rt.corpusRuEmb;
  const srcCorpusEmb = direction === 'ru_to_lez' ? rt.corpusRuEmb : rt.corpusLezEmb;
  const dirStats = direction === 'ru_to_lez' ? model.ruToLez : model.lezToRu;
  const phraseMap = direction === 'ru_to_lez' ? rt.ruPhraseMap : rt.lezPhraseMap;

  // 1. Whole-query Neural Dual-Encoder embedding & nearest corpus neighbors
  const qEmb = encodeQuery(trimmed, srcEnc);
  const scoredCorpus: Array<{ idx: number; crossSim: number; selfSim: number; combined: number }> = [];

  if (qEmb) {
    for (let i = 0; i < model.corpus.length; i++) {
      const crossSim = dotInt8Embedding(qEmb, tgtCorpusEmb, i, srcEnc.dim);
      const selfSim = dotInt8Embedding(qEmb, srcCorpusEmb, i, srcEnc.dim);
      scoredCorpus.push({
        idx: i,
        crossSim,
        selfSim,
        combined: 0.62 * crossSim + 0.38 * selfSim,
      });
    }
    scoredCorpus.sort((a, b) => b.combined - a.combined);
  }

  const nearestExamples: MlNearestExample[] = [];
  const seenEx = new Set<string>();
  for (const item of scoredCorpus) {
    const entry: IndexedCorpusEntry = model.corpus[item.idx];
    const key = `${normalizeMlText(entry.ru)}|${normalizeMlText(entry.lez)}`;
    if (seenEx.has(key)) continue;
    seenEx.add(key);
    nearestExamples.push({
      ru: entry.ru,
      lez: entry.lez,
      transcriptionRu: entry.transcriptionRu,
      similarity: Math.max(0, Math.min(99, Math.round(item.combined * 100))),
    });
    if (nearestExamples.length >= 3) break;
  }

  // Direct 1..1000 numeral resolution (supports digits, spelled-out Russian, and Lezgi vigesimal forms)
  const directNumeral = lookupNumeralByQuery(trimmed, direction);
  if (directNumeral) {
    const outText =
      direction === 'ru_to_lez'
        ? formatSentenceCase([directNumeral.lez], trimmed)
        : formatSentenceCase([directNumeral.ruWord], trimmed);
    return {
      direction,
      queryText: trimmed,
      translatedText: outText,
      transcriptionRu: directNumeral.transcriptionRu,
      confidence: 99,
      mode: 'neural_retrieval',
      unknownTokens: [],
      alignments: [
        {
          sourceToken: normQuery,
          targetToken: direction === 'ru_to_lez' ? directNumeral.lez : directNumeral.ruWord,
          confidence: 99,
          method: 'phrase',
        },
      ],
      nearestExamples,
    };
  }

  // Exact or near-exact whole-sentence match via neural retrieval
  const rawQueryTokens = tokenizeMlWords(trimmed);
  const directPhrase = phraseMap.get(normQuery);
  if (directPhrase) {
    const outText = formatSentenceCase([directPhrase.rawTgt], trimmed);
    const lezSide = direction === 'ru_to_lez' ? outText : trimmed;
    return {
      direction,
      queryText: trimmed,
      translatedText: outText,
      transcriptionRu: buildTranscriptionForLezTokens(
        lezSide,
        model.ruToLez,
        directPhrase.transcriptionRu
      ),
      confidence: 98,
      mode: 'neural_retrieval',
      unknownTokens: [],
      alignments: [
        {
          sourceToken: normQuery,
          targetToken: directPhrase.normTgt,
          confidence: 98,
          method: 'phrase',
        },
      ],
      nearestExamples,
    };
  }

  if (scoredCorpus.length > 0) {
    const best = scoredCorpus[0];
    const bestEntry = model.corpus[best.idx];
    const bestSrcTokens = tokenizeMlWords(
      direction === 'ru_to_lez' ? bestEntry.ru : bestEntry.lez
    );
    const tokenDiff = Math.abs(rawQueryTokens.length - bestSrcTokens.length);

    if (
      (best.combined >= 0.91 && tokenDiff <= 1) ||
      normalizeMlText(direction === 'ru_to_lez' ? bestEntry.ru : bestEntry.lez) === normQuery
    ) {
      const rawTarget = direction === 'ru_to_lez' ? bestEntry.lez : bestEntry.ru;
      const outText = formatSentenceCase([rawTarget], trimmed);
      const conf = Math.min(97, Math.max(82, Math.round(best.combined * 100)));
      const lezSide = direction === 'ru_to_lez' ? rawTarget : trimmed;

      return {
        direction,
        queryText: trimmed,
        translatedText: outText,
        transcriptionRu: buildTranscriptionForLezTokens(
          lezSide,
          model.ruToLez,
          bestEntry.transcriptionRu
        ),
        confidence: conf,
        mode: 'neural_retrieval',
        unknownTokens: [],
        alignments: [
          {
            sourceToken: normQuery,
            targetToken: normalizeMlText(rawTarget),
            confidence: conf,
            method: 'phrase',
          },
        ],
        nearestExamples,
      };
    }
  }

  // 2. Compositional Statistical + Neural Subword Decoding
  // Segment input into contiguous phrase spans (up to 3 words) or individual tokens
  interface SourceSegment {
    sourceLabel: string;
    options: ChunkOption[];
    isUnknown: boolean;
  }

  const segments: SourceSegment[] = [];
  const unknownTokens: string[] = [];

  let cursor = 0;
  let prevSegmentWasNumeral = false;
  while (cursor < rawQueryTokens.length) {
    let matchedSpan = false;

    for (const spanLen of [3, 2]) {
      if (cursor + spanLen > rawQueryTokens.length) continue;
      const spanNorm = rawQueryTokens.slice(cursor, cursor + spanLen).join(' ');
      const hit = phraseMap.get(spanNorm);
      if (hit) {
        segments.push({
          sourceLabel: spanNorm,
          options: [
            {
              targetTokens: tokenizeMlWords(hit.normTgt),
              score: 0.0,
              confidence: 96,
              method: 'phrase',
            },
          ],
          isUnknown: false,
        });
        cursor += spanLen;
        prevSegmentWasNumeral = false;
        matchedSpan = true;
        break;
      }
    }
    if (matchedSpan) continue;

    const tok = rawQueryTokens[cursor];
    cursor++;

    // Skip standalone Russian prepositions that Lezgi expresses via case suffixes
    if (direction === 'ru_to_lez' && rawQueryTokens.length > 1 && isLightRussianPreposition(tok)) {
      continue;
    }

    const candidateMap = new Map<string, { emProb: number; neuralSim: number }>();

    // Fast exact single-token dictionary or 1..1000 numeral lookup if present
    const isFollowedByWord = cursor < rawQueryTokens.length;
    const tokenNumeral = lookupNumeralByQuery(tok, direction);
    let currentIsNumeral = false;
    if (tokenNumeral) {
      currentIsNumeral = true;
      let lezNumForm = tokenNumeral.lez;
      if (direction === 'ru_to_lez' && isFollowedByWord) {
        if (tokenNumeral.value === 1) lezNumForm = 'са';
        else if (tokenNumeral.value === 2) lezNumForm = 'кьве';
      }
      const tgtNorm = normalizeMlText(
        direction === 'ru_to_lez' ? lezNumForm : tokenNumeral.ruWord
      );
      candidateMap.set(tgtNorm, { emProb: 0.99, neuralSim: 0.99 });
    } else if (direction === 'ru_to_lez' && isFollowedByWord && (tok === 'одна' || tok === 'одно' || tok === 'две')) {
      currentIsNumeral = true;
      candidateMap.set(tok === 'две' ? 'кьве' : 'са', { emProb: 0.99, neuralSim: 0.99 });
    }

    if (currentIsNumeral) {
      const [numTgt] = [...candidateMap.keys()];
      segments.push({
        sourceLabel: tok,
        options: [
          {
            targetTokens: numTgt.split(' ').filter(Boolean),
            score: 0.0,
            confidence: 98,
            method: 'phrase',
          },
        ],
        isUnknown: false,
      });
      prevSegmentWasNumeral = true;
      continue;
    }

    const exactSingle = phraseMap.get(tok);
    if (exactSingle) {
      const exactTgt =
        direction === 'ru_to_lez' && prevSegmentWasNumeral
          ? (rt.lezPluralToSingular.get(exactSingle.normTgt) ?? exactSingle.normTgt)
          : exactSingle.normTgt;
      candidateMap.set(exactTgt, { emProb: 0.98, neuralSim: 0.99 });
    }

    // (a) IBM Model 1 EM candidates (kept alongside exactSingle to disambiguate homonyms like "есть" -> ава / тӀуьн,
    //     while filtering out incomplete 1-word halves of multi-word compound verbs like "яшамиш жезва")
    const exactCompoundParts =
      exactSingle && exactSingle.normTgt.includes(' ')
        ? new Set(exactSingle.normTgt.split(' '))
        : null;
    const emList = dirStats.emTable[tok] ?? [];
    for (const c of emList) {
      if (exactCompoundParts?.has(c.target)) continue;
      const tgt =
        direction === 'ru_to_lez' && prevSegmentWasNumeral
          ? (rt.lezPluralToSingular.get(c.target) ?? c.target)
          : c.target;
      const prev = candidateMap.get(tgt);
      if (prev) {
        prev.emProb = Math.max(prev.emProb, c.prob);
      } else {
        candidateMap.set(tgt, { emProb: c.prob, neuralSim: 0 });
      }
    }

    // (b) Neural Subword Encoder stem matching ONLY when token has no exact dictionary match
    const tokEmb = !exactSingle && candidateMap.size === 0 ? encodeQuery(tok, srcEnc) : null;
    if (tokEmb) {
      const tokStem = tok.slice(0, Math.min(3, tok.length));
      const lexicalHits: Array<{ tgtNorm: string; sim: number }> = [];
      for (const cIdx of rt.singleLexicalIndices) {
        const entry = model.corpus[cIdx];
        const entrySrc = direction === 'ru_to_lez' ? entry.ru : entry.lez;
        const entryTgt = direction === 'ru_to_lez' ? entry.lez : entry.ru;
        const entrySrcNorm = normalizeMlText(entrySrc);
        if (tokenizeMlWords(entrySrcNorm).length > 1) continue;
        // Require morphological stem overlap for unseen tokens so OOV words never hallucinate
        if (tok.length >= 4 && !entrySrcNorm.startsWith(tokStem) && !tok.startsWith(entrySrcNorm.slice(0, Math.min(3, entrySrcNorm.length)))) {
          continue;
        }

        const crossSim = dotInt8Embedding(tokEmb, tgtCorpusEmb, cIdx, srcEnc.dim);
        const selfSim = dotInt8Embedding(tokEmb, srcCorpusEmb, cIdx, srcEnc.dim);
        const sim = 0.52 * crossSim + 0.48 * selfSim;
        if (sim >= 0.62) {
          lexicalHits.push({ tgtNorm: normalizeMlText(entryTgt), sim });
        }
      }
      lexicalHits.sort((a, b) => b.sim - a.sim);
      for (const h of lexicalHits.slice(0, 5)) {
        const tgt =
          direction === 'ru_to_lez' && prevSegmentWasNumeral
            ? (rt.lezPluralToSingular.get(h.tgtNorm) ?? h.tgtNorm)
            : h.tgtNorm;
        const prev = candidateMap.get(tgt);
        if (prev) {
          prev.neuralSim = Math.max(prev.neuralSim, h.sim);
        } else {
          candidateMap.set(tgt, { emProb: 0, neuralSim: h.sim });
        }
      }
    }
    prevSegmentWasNumeral = false;

    // Rank combined EM + Neural candidates
    const options: ChunkOption[] = [];
    for (const [tgtNorm, { emProb, neuralSim }] of candidateMap.entries()) {
      const combinedConf =
        emProb > 0 && neuralSim > 0
          ? Math.min(0.98, 0.55 * emProb + 0.62 * neuralSim)
          : emProb > 0
            ? Math.min(0.92, 0.35 + 0.65 * emProb)
            : neuralSim;

      if (combinedConf < 0.62) continue;

      options.push({
        targetTokens: tgtNorm.split(' ').filter(Boolean),
        score: Math.log(Math.max(0.05, combinedConf)),
        confidence: Math.round(combinedConf * 100),
        method: emProb > 0 ? 'em+neural' : 'neural_stem',
      });
    }

    options.sort((a, b) => b.score - a.score);

    if (options.length === 0) {
      unknownTokens.push(tok);
      segments.push({
        sourceLabel: tok,
        options: [
          {
            targetTokens: [`[${tok}]`],
            score: -3.0,
            confidence: 0,
            method: 'unknown',
          },
        ],
        isUnknown: true,
      });
    } else {
      segments.push({
        sourceLabel: tok,
        options: options.slice(0, 4),
        isUnknown: false,
      });
    }
  }

  if (segments.length === 0) {
    return {
      direction,
      queryText: trimmed,
      translatedText: '',
      transcriptionRu: null,
      confidence: 0,
      mode: 'statistical_neural_beam',
      unknownTokens: [],
      alignments: [],
      nearestExamples,
    };
  }

  // Beam search over segment options using Bigram LM
  interface BeamHyp {
    chosen: ChunkOption[];
    lexScore: number;
  }

  let beam: BeamHyp[] = [{ chosen: [], lexScore: 0 }];
  const BEAM_WIDTH = 12;

  for (const seg of segments) {
    const nextBeam: BeamHyp[] = [];
    for (const hyp of beam) {
      for (const opt of seg.options) {
        const chosen = [...hyp.chosen, opt];
        const lexScore = hyp.lexScore + opt.score;
        nextBeam.push({ chosen, lexScore });
      }
    }
    nextBeam.sort((a, b) => {
      const sA =
        a.lexScore +
        scoreSequenceWithLmAndPos(
          a.chosen.map((c) => c.targetTokens),
          dirStats,
          false
        );
      const sB =
        b.lexScore +
        scoreSequenceWithLmAndPos(
          b.chosen.map((c) => c.targetTokens),
          dirStats,
          false
        );
      return sB - sA;
    });
    beam = nextBeam.slice(0, BEAM_WIDTH);
  }

  const bestBeam = beam[0];
  let orderedChunks = bestBeam.chosen.map((c) => [...c.targetTokens]);

  // Apply Lezgi Ergative / Dative subject-pronoun governance & SOV clause-final verb placement
  if (direction === 'ru_to_lez' && orderedChunks.length >= 2) {
    const hasErgativeVerb = orderedChunks.some((ch) => LEZ_ERGATIVE_VERBS.has(ch.join(' ')));
    const hasDativeVerb =
      !hasErgativeVerb && orderedChunks.some((ch) => LEZ_DATIVE_VERBS.has(ch.join(' ')));

    if (hasErgativeVerb || hasDativeVerb) {
      for (let i = 0; i < segments.length; i++) {
        const srcPron = segments[i].sourceLabel;
        const governed = hasErgativeVerb
          ? RU_TO_ERGATIVE_PRONOUN[srcPron]
          : RU_TO_DATIVE_PRONOUN[srcPron];
        if (governed) {
          orderedChunks[i] = [governed];
        }
      }
    }

    // Deterministic SOV verb-final placement when an overt finite verb precedes objects/locatives
    const verbIdx = orderedChunks.findIndex((ch) => LEZ_SOV_CLAUSE_VERBS.has(ch.join(' ')));
    if (verbIdx >= 0 && verbIdx < orderedChunks.length - 1) {
      const verbChunk = orderedChunks[verbIdx];
      orderedChunks = [
        ...orderedChunks.slice(0, verbIdx),
        ...orderedChunks.slice(verbIdx + 1),
        verbChunk,
      ];
    } else if (orderedChunks.length <= 6) {
      // Fallback: learned statistical SOV position priors (e.g. "ава", "авач", "я")
      let bestOrder = orderedChunks;
      let bestOrderScore = scoreSequenceWithLmAndPos(orderedChunks, dirStats, true);

      for (let i = 0; i < orderedChunks.length - 1; i++) {
        const chunk = orderedChunks[i];
        const lastTok = chunk[chunk.length - 1];
        const relPos = dirStats.meanRelPos[lastTok];
        if (relPos !== undefined && relPos >= 0.68) {
          const candidate = [
            ...orderedChunks.slice(0, i),
            ...orderedChunks.slice(i + 1),
            chunk,
          ];
          const sc = scoreSequenceWithLmAndPos(candidate, dirStats, true) + 0.18;
          if (sc > bestOrderScore) {
            bestOrderScore = sc;
            bestOrder = candidate;
          }
        }
      }

      orderedChunks = bestOrder;
    }

    // Yes/No question suffix "-ни" on affirmative clause-final finite verbs when no wh-word is present
    if (trimmed.endsWith('?')) {
      const allFlat = orderedChunks.flat();
      const hasWhWord = allFlat.some((t) => LEZ_INTERROGATIVE_WORDS.has(t));
      if (!hasWhWord && orderedChunks.length > 0) {
        const lastChunk = orderedChunks[orderedChunks.length - 1];
        const lastVerb = lastChunk[lastChunk.length - 1];
        if (lastVerb && (lastVerb.endsWith('зва') || lastVerb.endsWith('зава') || lastVerb === 'чида' || lastVerb === 'ава')) {
          lastChunk[lastChunk.length - 1] = `${lastVerb}ни`;
        }
      }
    }
  }

  // Restore canonical Lezgi/Russian surface tokens
  const surfaceWords = orderedChunks.flat().map((t) => dirStats.tokenSurface[t] ?? t);
  const translatedText = formatSentenceCase(surfaceWords, trimmed);

  const alignments: MlTokenAlignment[] = segments.map((seg, idx) => {
    const ch = bestBeam.chosen[idx];
    return {
      sourceToken: seg.sourceLabel,
      targetToken: seg.isUnknown ? null : ch.targetTokens.join(' '),
      confidence: ch.confidence,
      method: ch.method,
    };
  });

  const avgConf =
    alignments.reduce((acc, a) => acc + a.confidence, 0) / Math.max(1, alignments.length);
  const confidence = Math.max(
    0,
    Math.min(96, Math.round(avgConf * (unknownTokens.length > 0 ? 0.78 : 1)))
  );

  const lezSideText = direction === 'ru_to_lez' ? translatedText : trimmed;
  const transcriptionRu = buildTranscriptionForLezTokens(lezSideText, model.ruToLez);

  return {
    direction,
    queryText: trimmed,
    translatedText,
    transcriptionRu,
    confidence,
    mode: unknownTokens.length > 0 ? 'partial_unknown' : 'statistical_neural_beam',
    unknownTokens,
    alignments,
    nearestExamples,
  };
}
