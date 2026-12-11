export type MlDirection = 'ru_to_lez' | 'lez_to_ru';

export interface CorpusParallelPair {
  ru: string;
  lez: string;
  transcriptionRu?: string;
  source: 'dictionary' | 'example' | 'phrasebook' | 'lesson';
}

export interface SerializedEncoderSide {
  /** Feature key -> feature index */
  vocab: string[];
  /** IDF weight per feature index (rounded to 3 decimals) */
  idf: number[];
  /** Embedding dimension */
  dim: number;
  /** Global quantization scale: floatWeight = int8Weight * scale */
  scale: number;
  /** Base64-encoded Int8Array of shape [vocab.length * dim] */
  weightsB64: string;
}

export interface EmCandidate {
  target: string;
  prob: number;
}

export interface SerializedDirectionStats {
  /** IBM Model 1 EM top lexical translation candidates: sourceToken -> candidates */
  emTable: Record<string, EmCandidate[]>;
  /** Target language bigram log-probabilities: "prev|next" -> logProb */
  bigramLogProbs: Record<string, number>;
  /** Target language unigram log-probabilities: token -> logProb */
  unigramLogProbs: Record<string, number>;
  /** Mean relative sentence position [0..1] learned from multi-word corpus sentences */
  meanRelPos: Record<string, number>;
  /** Canonical surface casing & transcription lookup for target tokens */
  tokenSurface: Record<string, string>;
  tokenTranscription: Record<string, string>;
}

export interface IndexedCorpusEntry {
  ru: string;
  lez: string;
  transcriptionRu?: string;
  source: CorpusParallelPair['source'];
}

export interface SerializedLezgiMlModel {
  version: string;
  trainedAt: string;
  stats: {
    totalPairs: number;
    dictionaryWords: number;
    sentencePairs: number;
    embeddingDim: number;
    epochs: number;
    emIterations: number;
    finalLoss: number;
    /** In-sample retrieval memorization on indexed corpus (kept for backwards compatibility) */
    top1Accuracy: number;
    top3Accuracy: number;
    /** Honest held-out retrieval accuracy computed on unseen document-grouped validation/test splits */
    heldOutValRecallAt1?: number;
    heldOutTestRecallAt1?: number;
    evaluationNote?: string;
  };
  ruEncoder: SerializedEncoderSide;
  lezEncoder: SerializedEncoderSide;
  ruToLez: SerializedDirectionStats;
  lezToRu: SerializedDirectionStats;
  corpus: IndexedCorpusEntry[];
  /** Precomputed L2-normalized Int8 embeddings (scale 1/127) for corpus entries */
  corpusRuEmbB64: string;
  corpusLezEmbB64: string;
}

export interface MlTokenAlignment {
  sourceToken: string;
  targetToken: string | null;
  confidence: number;
  method: 'phrase' | 'em+neural' | 'neural_stem' | 'unknown';
}

export interface MlNearestExample {
  ru: string;
  lez: string;
  transcriptionRu?: string;
  similarity: number;
}

export interface MlTranslationOutput {
  direction: MlDirection;
  queryText: string;
  translatedText: string;
  transcriptionRu: string | null;
  confidence: number;
  /** Distinguishes verified corpus/numeral lookups from heuristic compositional beam decoding */
  confidenceCalibration?: 'verified_exact_corpus' | 'compositional_heuristic' | 'low_coverage_oov';
  mode: 'neural_retrieval' | 'statistical_neural_beam' | 'partial_unknown';
  unknownTokens: string[];
  alignments: MlTokenAlignment[];
  nearestExamples: MlNearestExample[];
}
