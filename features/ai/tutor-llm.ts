import { getCloudflareContext } from '@opennextjs/cloudflare';
import { loadAndValidateContentBundle } from '@/content/loader';
import { lookupNumeralByQuery } from '@/features/shared/lezgi-numerals';
import { analyzeLezgiSentence } from '@/features/nlp/morphology-engine';
import type { LearnerTutorContext } from './learner-context';
import { generateExercisesUnified } from './orchestrator';
import { runDatabaseMlTranslation } from './ml-engine';
import { normalizeMlText, tokenizeMlWords } from './ml-text';
import {
  respondAsAiTutor,
  type TutorResponse,
} from './tutor-engine';

export interface TutorLessonLink {
  slug: string;
  titleRu: string;
}

export type TutorMode = 'tutor' | 'dialogue' | 'check' | 'practice' | 'assessment';

export interface TutorChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface HybridTutorReply {
  replyText: string;
  source: 'workers-ai' | 'local-ml';
  modelId?: string;
  lezHighlight?: string;
  transcription?: string;
  translationRu?: string;
  lessonLink?: TutorLessonLink;
}

interface WorkersAiBinding {
  run: (
    model: string,
    inputs: {
      messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
      temperature?: number;
      max_tokens?: number;
    }
  ) => Promise<{ response?: string } | string>;
}

const PRIMARY_OPEN_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
const FALLBACK_OPEN_MODEL = '@cf/meta/llama-3.1-8b-instruct-fast';
const MAX_HISTORY_TURNS = 6;
const MAX_HISTORY_CHARS = 2400;

const LEZGI_SPECIFIC_RE = /[Ӏ1]|кӀ|пӀ|тӀ|цӀ|чӀ|гъ|къ|хъ|уь|гь|кь/i;

const GRAMMAR_KEYWORDS: Array<{ keywords: string[]; lessonSlug: string }> = [
  { keywords: ['эргатив', 'за ', 'на ', 'ада ', 'эргативн'], lessonSlug: 'u9-l1-ergative-eat-drink' },
  { keywords: ['ава', 'авач', 'наличи', 'есть и нет'], lessonSlug: 'u6-l2-ava-avach' },
  { keywords: ['палочк', 'Ӏ', 'алфавит', 'абруптив', 'произнош'], lessonSlug: 'u1-l1-hello' },
  { keywords: ['числ', 'цифр', 'двадцат', 'счёт', 'счет'], lessonSlug: 'u3-l3-tens-hundreds' },
  { keywords: ['животн', 'звер', 'птиц', 'множествен', 'мн. ч', 'хпер'], lessonSlug: 'u11-l1-pets-yard' },
  { keywords: ['семья', 'родител', 'брат', 'сестр', 'хизан'], lessonSlug: 'u2-l4-parents-children' },
  { keywords: ['гост', 'чай', 'еда', 'кухн', 'мугьман'], lessonSlug: 'u6-l1-welcome-guest' },
  { keywords: ['движен', 'идти', 'физва', 'глагол'], lessonSlug: 'u8-l1-go-come' },
  { keywords: ['хочу', 'кӀанзава', 'заз', 'ваз', 'датив'], lessonSlug: 'u7-l1-zaz-vaz-want' },
  { keywords: ['падеж', 'местн', 'где', 'кӀвале', 'дагъда', 'тама'], lessonSlug: 'u11-l7-animals-sentences' },
];

const STOP_WORDS_RU = new Set([
  'как', 'что', 'это', 'такое', 'значит', 'переведи', 'перевести', 'перевод',
  'скажи', 'сказать', 'будет', 'по', 'на', 'в', 'во', 'и', 'а', 'но', 'или',
  'с', 'со', 'к', 'от', 'до', 'для', 'про', 'об', 'о', 'у', 'из', 'за',
  'лезгински', 'лезгинский', 'лезгинском', 'лезгинского', 'русски', 'русский',
  'объясни', 'расскажи', 'разбери', 'проверь', 'правильно', 'ли', 'мне', 'меня',
  'пожалуйста', 'привет', 'давай', 'можно', 'написать', 'пишется', 'читается',
  'фраза', 'фразу', 'слово', 'слова', 'предложение',
]);

export interface GroundingContextResult {
  contextBlock: string;
  suggestedHighlight?: {
    lez: string;
    transcription?: string;
    ru?: string;
  };
  lessonLink?: TutorLessonLink;
}

/**
 * Extracts verified Lezgi facts from our ML model, 1,430-word dictionary,
 * 1–1000 numeral converter, and 11-unit course grammar tips so the LLM
 * never hallucinates vocabulary or orthography.
 */
export function buildTutorGroundingContext(userMessage: string): GroundingContextResult {
  const bundle = loadAndValidateContentBundle();
  const publishedWords = bundle.words.filter((w) => w.status === 'published');
  const lines: string[] = [];

  const lowerMsg = userMessage.toLowerCase();
  const hasLezgiMarkers = LEZGI_SPECIFIC_RE.test(userMessage);

  // 1. Check numerals 1–1000 (digits or spelled-out)
  const digitMatches = userMessage.match(/\b\d{1,4}\b/g) ?? [];
  const numeralNotes: string[] = [];
  for (const d of digitMatches.slice(0, 3)) {
    const num = lookupNumeralByQuery(d, 'ru_to_lez');
    if (num) {
      numeralNotes.push(
        `${num.value} (${num.ruWord}) = ${num.lez} [${num.transcriptionRu}]`
      );
    }
  }
  const directNum =
    lookupNumeralByQuery(userMessage, 'ru_to_lez') ??
    lookupNumeralByQuery(userMessage, 'lez_to_ru');
  if (directNum && numeralNotes.length === 0) {
    numeralNotes.push(
      `${directNum.value} (${directNum.ruWord}) = ${directNum.lez} [${directNum.transcriptionRu}]`
    );
  }
  if (numeralNotes.length > 0) {
    lines.push(`Числительные (1–1000): ${numeralNotes.join('; ')}`);
  }

  // 2. Run our database-trained ML translator (both directions if relevant)
  const cleanedPhrase = userMessage
    .replace(
      /^(?:переведи(?:\s+на\s+\S+)?|как\s+(?:сказать|будет)(?:\s+по-лезгински)?|что\s+(?:значит|означает)|разбери(?:\s+фразу)?|проверь(?:\s+фразу)?)\s*[:—–-]?\s*/i,
      ''
    )
    .replace(/[«»"']/g, '')
    .trim();

  let suggestedHighlight: GroundingContextResult['suggestedHighlight'];

  if (cleanedPhrase.length >= 2 && cleanedPhrase.length <= 160) {
    const primaryDir = hasLezgiMarkers ? 'lez_to_ru' : 'ru_to_lez';
    const mlRes = runDatabaseMlTranslation(cleanedPhrase, primaryDir);
    if (mlRes.translatedText && mlRes.confidence >= 45) {
      lines.push(
        `ML-переводчик (${primaryDir === 'ru_to_lez' ? 'RU→LEZ' : 'LEZ→RU'}, уверенность ${mlRes.confidence}%): "${cleanedPhrase}" → "${mlRes.translatedText}"` +
          (mlRes.transcriptionRu ? ` [${mlRes.transcriptionRu}]` : '') +
          (mlRes.unknownTokens.length > 0
            ? ` (неизвестные слова вне базы: ${mlRes.unknownTokens.join(', ')})`
            : '')
      );
      if (mlRes.confidence >= 78 && mlRes.unknownTokens.length === 0) {
        if (primaryDir === 'ru_to_lez') {
          suggestedHighlight = {
            lez: mlRes.translatedText,
            transcription: mlRes.transcriptionRu || undefined,
            ru: cleanedPhrase,
          };
        } else {
          suggestedHighlight = {
            lez: cleanedPhrase,
            transcription: mlRes.transcriptionRu || undefined,
            ru: mlRes.translatedText,
          };
        }
      }
    }
    if (mlRes.nearestExamples.length > 0) {
      const exStr = mlRes.nearestExamples
        .slice(0, 3)
        .map((ex) => `«${ex.lez}» — «${ex.ru}»`)
        .join('; ');
      lines.push(`Похожие примеры из курса: ${exStr}`);
    }
  }

  // 3. Dictionary lookup for individual content tokens (lemmas, plurals, notes)
  const tokens = tokenizeMlWords(normalizeMlText(userMessage)).filter(
    (t) => t.length >= 2 && !STOP_WORDS_RU.has(t)
  );
  const matchedWords: string[] = [];
  const seenSlugs = new Set<string>();

  for (const tok of tokens) {
    if (matchedWords.length >= 10) break;
    const stem = tok.length >= 5 ? tok.slice(0, -1) : tok;
    for (const w of publishedWords) {
      if (seenSlugs.has(w.slug) || matchedWords.length >= 10) continue;
      const lezNorm = normalizeMlText(w.lemma_lez);
      const ruNorm = normalizeMlText(w.translation_ru);
      const notesNorm = normalizeMlText(w.grammar_notes_ru ?? '');

      const exactOrStem =
        lezNorm === tok ||
        ruNorm === tok ||
        ruNorm.split(/\s*(?:\/|;|,)\s*/).some((p) => p === tok || (stem.length >= 4 && p.startsWith(stem))) ||
        (tok.length >= 3 && notesNorm.includes(tok));

      if (exactOrStem) {
        seenSlugs.add(w.slug);
        const entry =
          `${w.lemma_lez}` +
          (w.transcription_ru ? ` [${w.transcription_ru}]` : '') +
          ` = ${w.translation_ru}` +
          (w.grammar_notes_ru ? ` (${w.grammar_notes_ru})` : '');
        matchedWords.push(entry);
      }
    }
  }

  if (matchedWords.length > 0) {
    lines.push(`Словарь курса:\n- ${matchedWords.join('\n- ')}`);
  }

  // 4. Morphological & grammatical diagnostics when message contains Lezgi text
  if (hasLezgiMarkers || cleanedPhrase.length >= 2) {
    const morph = analyzeLezgiSentence(cleanedPhrase || userMessage);
    if (morph.diagnostics.length > 0) {
      const diagLines = morph.diagnostics.map(
        (d) => `- [${d.code}] ${d.messageRu}`
      );
      lines.push(
        `Морфологическая проверка:\n${diagLines.join('\n')}` +
          (morph.suggestedCorrection
            ? `\nИсправленный вариант: «${morph.suggestedCorrection}»`
            : '')
      );
    }
    const analyzedVerified = morph.tokens.filter(
      (t) => t.sourceStatus !== 'unknown_token'
    );
    if (hasLezgiMarkers && analyzedVerified.length > 0) {
      const glossStr = analyzedVerified
        .slice(0, 8)
        .map(
          (t) =>
            `${t.surface} (${t.partOfSpeech}${t.grammaticalCase ? `, ${t.grammaticalCase}` : ''}${t.tenseAspect ? `, ${t.tenseAspect}` : ''}: ${t.translationRu ?? t.lemma})`
        )
        .join('; ');
      lines.push(`Морфологический разбор: ${glossStr}`);
    }
  }

  // 5. Grammar tip & lesson link from the 11-unit course
  let lessonLink: TutorLessonLink | undefined;
  for (const rule of GRAMMAR_KEYWORDS) {
    if (rule.keywords.some((kw) => lowerMsg.includes(kw))) {
      const lesson = bundle.lessons.find((l) => l.slug === rule.lessonSlug);
      if (lesson) {
        lessonLink = { slug: lesson.slug, titleRu: lesson.title_ru };
        if (lesson.grammar_tip_ru) {
          lines.push(
            `Правило из урока «${lesson.title_ru}»: ${lesson.grammar_tip_ru}`
          );
        }
        break;
      }
    }
  }

  return {
    contextBlock:
      lines.length > 0
        ? lines.join('\n')
        : 'Прямых совпадений в словаре курса для этого сообщения не найдено.',
    suggestedHighlight,
    lessonLink,
  };
}

function trimHistory(history: TutorChatTurn[]): TutorChatTurn[] {
  const recent = history.slice(-MAX_HISTORY_TURNS);
  const kept: TutorChatTurn[] = [];
  let charBudget = MAX_HISTORY_CHARS;

  for (let i = recent.length - 1; i >= 0; i--) {
    const turn = recent[i]!;
    const clean = turn.content.trim().slice(0, 1400);
    if (!clean) continue;
    if (charBudget - clean.length < 0 && kept.length >= 4) break;
    kept.unshift({ role: turn.role, content: clean });
    charBudget -= clean.length;
  }

  return kept;
}

const MODE_INSTRUCTIONS: Record<TutorMode, string> = {
  tutor:
    'Режим «Учитель» (Teaching & Correction): если ученик спрашивает правило, слово или перевод — объясняй понятно, коротко и строго с опорой на проверенную базу. Если ученик прислал свою фразу на лезгинском — проверь орфографию (включая палочку Ӏ и диграфы), эргатив/датив, согласование и порядок слов SOV, покажи естественный правильный вариант с транскрипцией и кратко объясни каждую правку.',
  dialogue:
    'Режим «Диалог» (Dialogue): веди живую беседу преимущественно на лезгинском языке (1–2 короткие естественные реплики уровня ученика) в бытовой ситуации (знакомство, семья, в гостях, дорога, покупки). Всегда заканчивай встречным вопросом на лезгинском, чтобы разговор продолжался. Если ученик допустил ошибку — поправь мягко в одной короткой фразе.',
  check:
    'Режим «Проверка» (Correction): сосредоточься на разборе фразы ученика с опорой на морфологическую проверку — оцени палочку Ӏ, эргатив/датив, согласование с числительным и порядок слов SOV, покажи идеальный вариант с транскрипцией и кратко объясни каждую правку.',
  practice:
    'Режим «Тренажёр» (Practice): бери инициативу на себя и давай ровно ОДНО короткое практическое задание за раз строго на проверенной лексике (приоритет — слабые слова и текущая тема из контекста ученика: перевести фразу, подставить верный падеж/форму или ответить на вопрос). Когда ученик отвечает — кратко проверь ответ, разбери ошибку при наличии и сразу дай следующее задание.',
  assessment:
    'Режим «Оценка уровня» (Assessment): задавай по одному проверочному вопросу возрастающей сложности (A1 → A2 → B1) на лексику, эргатив, датив и падежи, фиксируй сильные и слабые стороны и рекомендуй конкретный модуль курса.',
};

function formatLearnerContextBlock(ctx?: LearnerTutorContext): string {
  if (!ctx) return '';
  const parts: string[] = [
    `Уровень ученика: ${ctx.cefrLevel} (пройдено уроков: ${ctx.completedLessonsCount}/${ctx.totalLessonsCount})`,
  ];
  if (ctx.currentUnitTitleRu && ctx.currentLessonTitleRu) {
    parts.push(
      `Текущая точка в курсе: ${ctx.currentUnitTitleRu} — «${ctx.currentLessonTitleRu}»`
    );
  }
  if (ctx.weakFSRSWordLemmas.length > 0) {
    parts.push(
      `Слова к повторению (FSRS, к повторению сейчас ${ctx.dueReviewCount}): ${ctx.weakFSRSWordLemmas.join(', ')}`
    );
  }
  return `\n=== КОНТЕКСТ УЧЕНИКА ===\n${parts.join('\n')}`;
}

function buildSystemPrompt(
  groundingContext: string,
  mode: TutorMode,
  publishedWordCount: number,
  learnerContext?: LearnerTutorContext
): string {
  return [
    'Ты — профессиональный, внимательный преподаватель лезгинского языка (литературная норма, словари Б. Б. Талибова и М. М. Гаджиева, грамматика М. Хаспельмата) на платформе Lezgica.',
    MODE_INSTRUCTIONS[mode],
    '',
    'Стиль общения:',
    '- Отвечай естественно и по-человечески на русском языке, как живой репетитор на индивидуальном занятии. Никакой шаблонной «воды» (не пиши «Отличный вопрос!», «Рад помочь!»), без эмодзи.',
    '- Ученик может писать тебе на любую тему: задавать вопросы о языке и культуре, просить перевести, тренировать диалог, получать упражнения или присылать свои фразы на проверку.',
    '- Всегда помни контекст предыдущих сообщений беседы и учитывай уровень и слабые слова ученика.',
    '',
    'Строгие правила точности по лезгинскому языку:',
    `- Используй проверенную базу ниже (из нашей ML-модели, морфологического анализатора, словаря на ${publishedWordCount} записей и 11 модулей курса) как главный источник лексики, орфографии (особенно палочки «Ӏ» и диграфов кӀ, пӀ, тӀ, цӀ, чӀ, гъ, къ, хъ, уь), форм множественного числа и транскрипции.`,
    '- НИКОГДА не выдумывай несуществующие лезгинские слова и не выдавай неподтверждённые грамматические правила за достоверные. Если слова или правила нет в проверенной базе и ты не уверен на 100%, честно скажи: «Этого слова/правила пока нет в проверенной базе курса — требуется проверка носителем языка» — и предложи близкий проверенный вариант.',
    '- Когда приводишь лезгинскую фразу, выделяй её **жирным** и рядом давай транскрипцию в [квадратных скобках] и перевод.',
    '- Если морфологическая проверка ниже выявила ошибку (палочка Ӏ, эргатив за/на/ада, датив заз/ваз, числительное + ед. ч., порядок слов SOV), обязательно разбери её и покажи исправленный вариант.',
    '- Пиши компактно и структурированно: 1–3 коротких абзаца, без громоздких заголовков.',
    formatLearnerContextBlock(learnerContext),
    '',
    '=== ПРОВЕРЕННАЯ БАЗА ДЛЯ ТЕКУЩЕГО СООБЩЕНИЯ ===',
    groundingContext,
  ].join('\n');
}

async function getWorkersAiBinding(): Promise<WorkersAiBinding | null> {
  try {
    const ctx = await getCloudflareContext({ async: true });
    const envRecord = ctx?.env as Record<string, unknown> | undefined;
    const ai = envRecord?.AI as WorkersAiBinding | undefined;
    if (ai && typeof ai.run === 'function') {
      return ai;
    }
    return null;
  } catch {
    return null;
  }
}

function extractAiText(raw: { response?: string } | string): string {
  if (typeof raw === 'string') return raw.trim();
  if (raw && typeof raw.response === 'string') return raw.response.trim();
  return '';
}

function formatFallbackReply(localResp: TutorResponse): HybridTutorReply {
  return {
    replyText: localResp.textRu,
    source: 'local-ml',
    lezHighlight: localResp.lezHighlight,
    transcription: localResp.transcriptionRu,
    lessonLink: localResp.lessonLink,
  };
}

/**
 * Generates a natural, grounded AI Tutor response using Cloudflare Workers AI
 * (open-source Llama 3.3 70B) augmented with our ML model + 1,430-word dictionary,
 * with automatic fallback to the local deterministic tutor if Workers AI is unavailable.
 */
export async function generateHybridTutorReply(params: {
  message: string;
  history?: TutorChatTurn[];
  mode?: TutorMode;
  learnerContext?: LearnerTutorContext;
}): Promise<HybridTutorReply> {
  const { message, history = [], mode = 'tutor', learnerContext } = params;
  const bundle = loadAndValidateContentBundle();
  const publishedWordCount = bundle.words.filter((w) => w.status === 'published').length;
  const grounding = buildTutorGroundingContext(message);
  const ai = await getWorkersAiBinding();

  if (ai) {
    const messages: Array<{
      role: 'system' | 'user' | 'assistant';
      content: string;
    }> = [
      {
        role: 'system',
        content: buildSystemPrompt(
          grounding.contextBlock,
          mode,
          publishedWordCount,
          learnerContext
        ),
      },
      ...trimHistory(history),
      { role: 'user', content: message.trim() },
    ];

    for (const modelId of [PRIMARY_OPEN_MODEL, FALLBACK_OPEN_MODEL]) {
      try {
        const raw = await ai.run(modelId, {
          messages,
          temperature: 0.35,
          max_tokens: 700,
        });
        const text = extractAiText(raw);
        if (text.length > 0) {
          return {
            replyText: text,
            source: 'workers-ai',
            modelId,
            lezHighlight: grounding.suggestedHighlight?.lez,
            transcription: grounding.suggestedHighlight?.transcription,
            translationRu: grounding.suggestedHighlight?.ru,
            lessonLink:
              grounding.lessonLink ??
              (learnerContext?.currentLessonSlug && learnerContext.currentLessonTitleRu
                ? {
                    slug: learnerContext.currentLessonSlug,
                    titleRu: learnerContext.currentLessonTitleRu,
                  }
                : undefined),
          };
        }
      } catch {
        // Try secondary model, then fall back to deterministic local tutor
      }
    }
  }

  // Mode-aware deterministic fallback (uses morphology & verified course generator — never pure keyword matching)
  if (mode === 'check') {
    const morph = analyzeLezgiSentence(message);
    if (morph.diagnostics.length > 0) {
      const notes = morph.diagnostics.map((d) => `- ${d.messageRu}`).join('\n');
      return {
        replyText: `Проверка фразы:\n${notes}${morph.suggestedCorrection ? `\n\nИсправленный вариант: **${morph.suggestedCorrection}**` : ''}`,
        source: 'local-ml',
        lezHighlight: morph.suggestedCorrection ?? morph.canonical,
        lessonLink: grounding.lessonLink,
      };
    }
  }

  if (mode === 'practice' || mode === 'assessment') {
    const exercises = generateExercisesUnified({
      topic: message,
      level: learnerContext?.cefrLevel ?? 'A1',
      count: 1,
    });
    const ex = exercises[0];
    if (ex) {
      return {
        replyText:
          `${mode === 'assessment' ? `Проверочное задание (уровень ${ex.level})` : 'Практическое задание'}: ${ex.promptRu}` +
          (ex.hintRu ? `\n\nПодсказка: ${ex.hintRu}` : ''),
        source: 'local-ml',
        lessonLink:
          learnerContext?.currentLessonSlug && learnerContext.currentLessonTitleRu
            ? {
                slug: learnerContext.currentLessonSlug,
                titleRu: learnerContext.currentLessonTitleRu,
              }
            : grounding.lessonLink,
      };
    }
  }

  const localResp = respondAsAiTutor({ message });
  return formatFallbackReply(localResp);
}
