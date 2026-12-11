import { loadAndValidateContentBundle } from '@/content/loader';
import {
  buildLezgiPhoneticBreakdown,
  inspectAndNormalizeLezgiText,
  type PhoneticBreakdown,
} from '@/lib/lezgi-orthography';
import { isLezgiAnswerCorrect } from '@/lib/lezgi-utils';
import { wordStartsWithAlphabetKey } from '@/features/dictionary/lezgi-alphabet';
import {
  analyzeLezgiSentence,
  type SentenceMorphologyReport,
} from '@/features/nlp/morphology-engine';
import { runDatabaseMlTranslation } from './ml-engine';
import { normalizeMlText } from './ml-text';
import type { MlDirection, MlTranslationOutput } from './ml-types';

export type CefrLevel = 'A1' | 'A2' | 'B1' | 'B2';

export interface UnifiedDictionaryHit {
  slug: string;
  lemmaLez: string;
  translationRu: string;
  translationAz: string | null;
  translationEn: string | null;
  transcriptionRu: string | null;
  partOfSpeech: string | null;
  grammarNotesRu: string | null;
  verified: boolean;
  examples: Array<{ sentenceLez: string; translationRu: string }>;
}

export interface UnifiedCorrectionResult {
  raw: string;
  canonical: string;
  isValid: boolean;
  correctedText: string;
  diagnostics: SentenceMorphologyReport['diagnostics'];
  morphology: SentenceMorphologyReport;
  phonetics: PhoneticBreakdown;
  translationRuHint: string | null;
}

export interface UnifiedGrammarExplanation {
  query: string;
  matchedTopics: Array<{
    lessonSlug: string;
    unitSlug: string;
    lessonTitleRu: string;
    grammarTipRu: string;
    verified: boolean;
  }>;
  morphologyAnalysis: SentenceMorphologyReport | null;
  verificationNotice: string;
}

export interface UnifiedGeneratedExercise {
  type: 'translate_to_lez' | 'translate_to_ru' | 'fill_case_or_form';
  level: CefrLevel;
  promptRu: string;
  expectedAnswer: string;
  transcriptionRu: string | null;
  hintRu: string | null;
  sourceWordSlug: string;
  verified: true;
}

export interface UnifiedAnswerEvaluation {
  isCorrect: boolean;
  score: number;
  expectedAnswer: string;
  submittedAnswer: string;
  normalizedSubmitted: string;
  diagnostics: SentenceMorphologyReport['diagnostics'];
  feedbackRu: string;
}

interface CachedDictEntry {
  word: ReturnType<typeof loadAndValidateContentBundle>['words'][number];
  lezNorm: string;
  ruNorm: string;
  notesNorm: string;
}

let cachedDictEntries: CachedDictEntry[] | null = null;

function getCachedPublishedDictEntries(): CachedDictEntry[] {
  if (cachedDictEntries) return cachedDictEntries;
  const bundle = loadAndValidateContentBundle();
  cachedDictEntries = bundle.words
    .filter((w) => w.status === 'published')
    .map((w) => ({
      word: w,
      lezNorm: inspectAndNormalizeLezgiText(w.lemma_lez).searchForm,
      ruNorm: normalizeMlText(w.translation_ru),
      notesNorm: normalizeMlText(w.grammar_notes_ru ?? ''),
    }));
  return cachedDictEntries;
}

/**
 * Unified Dictionary Search used by Web UI, AI Tutor, Public API /v1, and MCP Server.
 */
export function searchDictionaryUnified(params: {
  query?: string;
  partOfSpeech?: string;
  startsWithLetter?: string;
  limit?: number;
}): { total: number; items: UnifiedDictionaryHit[] } {
  const entries = getCachedPublishedDictEntries();
  const limit = Math.max(1, Math.min(100, params.limit ?? 20));
  const qNorm = params.query
    ? inspectAndNormalizeLezgiText(params.query).searchForm
    : '';

  const matched = entries.filter((entry) => {
    const w = entry.word;
    if (params.partOfSpeech && w.part_of_speech !== params.partOfSpeech) {
      return false;
    }
    if (
      params.startsWithLetter &&
      !wordStartsWithAlphabetKey(w.lemma_lez, params.startsWithLetter)
    ) {
      return false;
    }
    if (!qNorm) return true;
    return (
      entry.lezNorm.includes(qNorm) ||
      entry.ruNorm.includes(qNorm) ||
      entry.notesNorm.includes(qNorm)
    );
  });

  // Rank exact lemma / translation matches first
  if (qNorm) {
    matched.sort((a, b) => {
      const aExact = a.lezNorm === qNorm || a.ruNorm === qNorm ? 0 : 1;
      const bExact = b.lezNorm === qNorm || b.ruNorm === qNorm ? 0 : 1;
      return aExact - bExact;
    });
  }

  return {
    total: matched.length,
    items: matched.slice(0, limit).map(({ word: w }) => ({
      slug: w.slug,
      lemmaLez: w.lemma_lez,
      translationRu: w.translation_ru,
      translationAz: w.translation_az ?? null,
      translationEn: null,
      transcriptionRu: w.transcription_ru ?? null,
      partOfSpeech: w.part_of_speech ?? null,
      grammarNotesRu: w.grammar_notes_ru ?? null,
      verified: Boolean(w.verified),
      examples: (w.examples ?? []).map((ex) => ({
        sentenceLez: ex.sentence_lez,
        translationRu: ex.translation_ru,
      })),
    })),
  };
}

/**
 * Unified Translation Orchestrator (supports ru_to_lez & lez_to_ru directly;
 * explicitly reports unsupported status for az/en until verified corpora exist).
 */
export function translateUnified(params: {
  text: string;
  sourceLang: 'ru' | 'lez' | 'az' | 'en';
  targetLang: 'ru' | 'lez' | 'az' | 'en';
}): {
  supported: boolean;
  notice?: string;
  result?: MlTranslationOutput;
  orthography?: ReturnType<typeof inspectAndNormalizeLezgiText>;
} {
  const { text, sourceLang, targetLang } = params;
  if (sourceLang === targetLang) {
    return {
      supported: false,
      notice: 'Исходный и целевой языки совпадают.',
    };
  }

  let direction: MlDirection | null = null;
  if (sourceLang === 'ru' && targetLang === 'lez') direction = 'ru_to_lez';
  if (sourceLang === 'lez' && targetLang === 'ru') direction = 'lez_to_ru';

  if (!direction) {
    return {
      supported: false,
      notice: `Направление ${sourceLang.toUpperCase()} → ${targetLang.toUpperCase()} пока не поддерживается baseline-моделью (отсутствует проверенный параллельный корпус; синтетические переводы не подставляются).`,
    };
  }

  const orthography =
    sourceLang === 'lez' ? inspectAndNormalizeLezgiText(text) : undefined;
  const result = runDatabaseMlTranslation(
    orthography ? orthography.canonical : text,
    direction
  );

  return {
    supported: true,
    result,
    orthography,
  };
}

/**
 * Unified Morphological + Phonetic Analysis for Lezgi text.
 */
export function analyzeUnified(text: string): {
  morphology: SentenceMorphologyReport;
  phonetics: PhoneticBreakdown;
} {
  return {
    morphology: analyzeLezgiSentence(text),
    phonetics: buildLezgiPhoneticBreakdown(text),
  };
}

/**
 * Unified Lezgi Orthography & Grammar Correction Engine.
 */
export function correctUnified(text: string): UnifiedCorrectionResult {
  const morphology = analyzeLezgiSentence(text);
  const phonetics = buildLezgiPhoneticBreakdown(
    morphology.suggestedCorrection ?? morphology.canonical
  );
  const errorCount = morphology.diagnostics.filter(
    (d) => d.severity === 'error'
  ).length;
  const correctedText = morphology.suggestedCorrection ?? morphology.canonical;
  const mlHint = runDatabaseMlTranslation(correctedText, 'lez_to_ru');

  return {
    raw: morphology.raw,
    canonical: morphology.canonical,
    isValid: errorCount === 0 && morphology.unknownTokens.length === 0,
    correctedText,
    diagnostics: morphology.diagnostics,
    morphology,
    phonetics,
    translationRuHint:
      mlHint.translatedText && mlHint.unknownTokens.length === 0
        ? mlHint.translatedText
        : null,
  };
}

/**
 * Unified Grammar Explanation backed strictly by published course grammar tips & verified morphology.
 */
export function explainGrammarUnified(query: string): UnifiedGrammarExplanation {
  const bundle = loadAndValidateContentBundle();
  const qLower = query.toLowerCase();
  const qTokens = normalizeMlText(query)
    .split(' ')
    .filter((t) => t.length >= 3);

  const matchedTopics: UnifiedGrammarExplanation['matchedTopics'] = [];
  for (const lesson of bundle.lessons) {
    if (lesson.status !== 'published' || !lesson.grammar_tip_ru) continue;
    const hay = `${lesson.title_ru} ${lesson.grammar_tip_ru}`.toLowerCase();
    const score = qTokens.reduce(
      (acc, tok) => (hay.includes(tok) ? acc + 1 : acc),
      0
    );
    if (score > 0 || hay.includes(qLower)) {
      matchedTopics.push({
        lessonSlug: lesson.slug,
        unitSlug: lesson.unit_slug,
        lessonTitleRu: lesson.title_ru,
        grammarTipRu: lesson.grammar_tip_ru,
        verified: true,
      });
    }
    if (matchedTopics.length >= 5) break;
  }

  const hasLezgiChars = /[Ӏ1]|кӀ|пӀ|тӀ|цӀ|чӀ|гъ|къ|хъ|уь|гь|кь|зва|зава/i.test(
    query
  );
  const morphologyAnalysis = hasLezgiChars ? analyzeLezgiSentence(query) : null;

  return {
    query,
    matchedTopics,
    morphologyAnalysis,
    verificationNotice:
      matchedTopics.length > 0
        ? 'Правила извлечены из проверенных грамматических заметок курса Lezgi Learn (литературная норма).'
        : 'Прямых проверенных грамматических заметок по этому запросу в базе курса не найдено; неподтверждённые правила не генерируются.',
  };
}

/**
 * Generates verified exercises strictly from the published dictionary & course corpus.
 */
export function generateExercisesUnified(params: {
  topic?: string;
  level?: CefrLevel;
  count?: number;
  type?: UnifiedGeneratedExercise['type'];
}): UnifiedGeneratedExercise[] {
  const bundle = loadAndValidateContentBundle();
  const level = params.level ?? 'A1';
  const count = Math.max(1, Math.min(10, params.count ?? 3));
  const exType = params.type ?? 'translate_to_lez';

  const topicLower = (params.topic ?? '').toLowerCase();
  let pool = bundle.words.filter(
    (w) =>
      w.status === 'published' &&
      w.verified &&
      w.part_of_speech !== 'numeral'
  );

  if (topicLower) {
    const filtered = pool.filter(
      (w) =>
        w.translation_ru.toLowerCase().includes(topicLower) ||
        (w.grammar_notes_ru ?? '').toLowerCase().includes(topicLower) ||
        (w.part_of_speech ?? '').toLowerCase().includes(topicLower)
    );
    if (filtered.length > 0) pool = filtered;
  }

  // Prefer concise phrases/nouns for A1, full sentences for A2+
  const ordered =
    level === 'A1'
      ? pool.filter((w) => w.lemma_lez.split(' ').length <= 3)
      : pool.filter((w) => w.lemma_lez.split(' ').length >= 2);
  const candidates = ordered.length >= count ? ordered : pool;

  // Deterministic stride selection so results are reproducible and diverse
  const stride = Math.max(1, Math.floor(candidates.length / count));
  const out: UnifiedGeneratedExercise[] = [];
  for (let i = 0; i < candidates.length && out.length < count; i += stride) {
    const w = candidates[i]!;
    if (exType === 'translate_to_ru') {
      out.push({
        type: 'translate_to_ru',
        level,
        promptRu: `Переведите на русский: «${w.lemma_lez}»`,
        expectedAnswer: w.translation_ru,
        transcriptionRu: w.transcription_ru ?? null,
        hintRu: w.grammar_notes_ru ?? null,
        sourceWordSlug: w.slug,
        verified: true,
      });
    } else {
      out.push({
        type: exType,
        level,
        promptRu: `Переведите на лезгинский: «${w.translation_ru}»`,
        expectedAnswer: w.lemma_lez,
        transcriptionRu: w.transcription_ru ?? null,
        hintRu: w.grammar_notes_ru ?? null,
        sourceWordSlug: w.slug,
        verified: true,
      });
    }
  }
  return out;
}

/**
 * Evaluates a learner's Lezgi answer using Unicode orthography normalization AND
 * morphological/grammatical diagnostics (never pure keyword matching).
 */
export function evaluateAnswerUnified(params: {
  expectedAnswer: string;
  submittedAnswer: string;
  acceptedVariants?: string[];
}): UnifiedAnswerEvaluation {
  const accepted = [params.expectedAnswer, ...(params.acceptedVariants ?? [])];
  const exactMatch = isLezgiAnswerCorrect(params.submittedAnswer, accepted);
  const morph = analyzeLezgiSentence(params.submittedAnswer);

  if (exactMatch) {
    const hasPalochkaNote = morph.palochkaIssues.length > 0;
    return {
      isCorrect: true,
      score: hasPalochkaNote ? 95 : 100,
      expectedAnswer: params.expectedAnswer,
      submittedAnswer: params.submittedAnswer,
      normalizedSubmitted: morph.canonical,
      diagnostics: morph.diagnostics,
      feedbackRu: hasPalochkaNote
        ? `Верно! Обратите внимание на написание палочки «Ӏ»: ${morph.canonical}.`
        : 'Верно! Отличный ответ.',
    };
  }

  // Compute multiset token F1 (prevents token-repetition score inflation)
  const expToks = inspectAndNormalizeLezgiText(params.expectedAnswer)
    .searchForm.split(' ')
    .filter(Boolean);
  const subToks = inspectAndNormalizeLezgiText(params.submittedAnswer)
    .searchForm.split(' ')
    .filter(Boolean);
  const expCounts = new Map<string, number>();
  for (const t of expToks) {
    expCounts.set(t, (expCounts.get(t) ?? 0) + 1);
  }
  let overlap = 0;
  for (const t of subToks) {
    const rem = expCounts.get(t) ?? 0;
    if (rem > 0) {
      overlap++;
      expCounts.set(t, rem - 1);
    }
  }
  const precision = subToks.length > 0 ? overlap / subToks.length : 0;
  const recall = expToks.length > 0 ? overlap / expToks.length : 0;
  const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
  const partialScore = Math.min(80, Math.round(f1 * 80));

  const diagHints = morph.diagnostics.map((d) => d.messageRu).join(' ');
  const feedbackRu = diagHints
    ? `${diagHints} Ожидаемый вариант: «${params.expectedAnswer}».`
    : `Есть расхождение с эталоном. Правильный вариант: «${params.expectedAnswer}».`;

  return {
    isCorrect: false,
    score: partialScore,
    expectedAnswer: params.expectedAnswer,
    submittedAnswer: params.submittedAnswer,
    normalizedSubmitted: morph.canonical,
    diagnostics: morph.diagnostics,
    feedbackRu,
  };
}
