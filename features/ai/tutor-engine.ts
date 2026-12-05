import { loadAndValidateContentBundle } from '@/content/loader';
import { lookupNumeralByQuery } from '@/features/shared/lezgi-numerals';
import { runDatabaseMlTranslation } from './ml-engine';
import { normalizeMlText, tokenizeMlWords } from './ml-text';

export type TutorScenarioId = 'greetings' | 'hospitality' | 'family' | 'numbers';

export interface TutorDialogueStep {
  promptLez: string;
  promptTranscription: string;
  promptRu: string;
  sampleReplyLez: string;
  sampleReplyRu: string;
  acceptedKeywords: string[];
}

export interface TutorScenario {
  id: TutorScenarioId;
  titleRu: string;
  subtitleRu: string;
  steps: TutorDialogueStep[];
}

export const TUTOR_SCENARIOS: TutorScenario[] = [
  {
    id: 'greetings',
    titleRu: 'Знакомство',
    subtitleRu: 'Приветствие, имя и дела',
    steps: [
      {
        promptLez: 'Салам алейкум, дуст!',
        promptTranscription: 'сала́м але́йкум, дуст!',
        promptRu: 'Здравствуй, друг!',
        sampleReplyLez: 'Алейкум салам!',
        sampleReplyRu: 'И тебе мир!',
        acceptedKeywords: ['алейкум', 'салам', 'хийирар'],
      },
      {
        promptLez: 'Ви тӀвар вуж я?',
        promptTranscription: 'ви тӀвар вуж я?',
        promptRu: 'Как тебя зовут?',
        sampleReplyLez: 'Зи тӀвар Али я.',
        sampleReplyRu: 'Меня зовут Али.',
        acceptedKeywords: ['тӀвар', 'зун', 'зи', 'я'],
      },
      {
        promptLez: 'Ви кӀвалахар гьикӀ я?',
        promptTranscription: 'ви кӀвалаха́р гьикӀ я?',
        promptRu: 'Как твои дела?',
        sampleReplyLez: 'Чухсагъул, хъсан я.',
        sampleReplyRu: 'Спасибо, хорошо.',
        acceptedKeywords: ['хъсан', 'чухсагъул', 'сагърай', 'ава', 'вири'],
      },
    ],
  },
  {
    id: 'hospitality',
    titleRu: 'В гостях',
    subtitleRu: 'Чай, угощение и прощание',
    steps: [
      {
        promptLez: 'Хуш атанва! Ша, кӀвализ!',
        promptTranscription: 'хуш атанва́! ша, кӀвали́з!',
        promptRu: 'Добро пожаловать! Заходи в дом!',
        sampleReplyLez: 'Чухсагъул, сагърай!',
        sampleReplyRu: 'Спасибо, благодарю!',
        acceptedKeywords: ['чухсагъул', 'сагърай', 'салам', 'баркалла'],
      },
      {
        promptLez: 'Ваз чай кӀанзавани?',
        promptTranscription: 'ваз чай кӀанзавани́?',
        promptRu: 'Ты хочешь чай?',
        sampleReplyLez: 'Эхь, заз чай кӀанзава.',
        sampleReplyRu: 'Да, я хочу чай.',
        acceptedKeywords: ['эхь', 'ваъ', 'чай', 'кӀанзава', 'чухсагъул'],
      },
      {
        promptLez: 'Сагъ хьухь, ахпа гуьруьшмиш жеда!',
        promptTranscription: 'сагъ хьухь, ахпа́ гуьруьшми́ш жеда́!',
        promptRu: 'До свидания, потом увидимся!',
        sampleReplyLez: 'Сагъ хьухь! Чухсагъул!',
        sampleReplyRu: 'До свидания! Спасибо!',
        acceptedKeywords: ['сагъ', 'хьухь', 'чухсагъул', 'гуьруьшмиш', 'ахпа'],
      },
    ],
  },
  {
    id: 'family',
    titleRu: 'Семья',
    subtitleRu: 'Родные и где вы живёте',
    steps: [
      {
        promptLez: 'Ви хизан гьикӀ ава?',
        promptTranscription: 'ви хиза́н гьикӀ ава́?',
        promptRu: 'Как поживает твоя семья?',
        sampleReplyLez: 'Чухсагъул, вири хъсан ава.',
        sampleReplyRu: 'Спасибо, все хорошо.',
        acceptedKeywords: ['хъсан', 'ава', 'чухсагъул', 'вири', 'сагъ'],
      },
      {
        promptLez: 'Вахъ стха ва я вах авани?',
        promptTranscription: 'вахъ стха ва я вах авани́?',
        promptRu: 'У тебя есть брат или сестра?',
        sampleReplyLez: 'Эхь, захъ стха ава.',
        sampleReplyRu: 'Да, у меня есть брат.',
        acceptedKeywords: ['стха', 'вах', 'ава', 'авач', 'эхь', 'ваъ', 'захъ'],
      },
      {
        promptLez: 'Вун гьина яшамиш жезва — хуьрени шегьерда?',
        promptTranscription: 'вун гьина́ яшами́ш жезва́ — хуьрени́ шегьерда́?',
        promptRu: 'Где ты живёшь — в селе или в городе?',
        sampleReplyLez: 'Зун шегьерда яшамиш жезва.',
        sampleReplyRu: 'Я живу в городе.',
        acceptedKeywords: ['хуьр', 'хуьре', 'шегьер', 'шегьерда', 'кӀвале', 'дагъустан', 'зун'],
      },
    ],
  },
  {
    id: 'numbers',
    titleRu: 'Числа',
    subtitleRu: 'Счёт и двадцатеричная система',
    steps: [
      {
        promptLez: 'Гьафтеда шумуд югъ ава?',
        promptTranscription: 'гьафтеда́ шуму́д югъ ава́?',
        promptRu: 'Сколько дней в неделе?',
        sampleReplyLez: 'Ирид югъ.',
        sampleReplyRu: 'Семь дней.',
        acceptedKeywords: ['ирид', '7', 'семь'],
      },
      {
        promptLez: 'Къанни цӀуд — им гьи число я?',
        promptTranscription: 'къанни́ цӀу́д — им гьи число́ я?',
        promptRu: 'Къанни цӀуд — это какое число?',
        sampleReplyLez: '30 (тридцать)',
        sampleReplyRu: 'Тридцать (20 + 10)',
        acceptedKeywords: ['30', 'тридцать'],
      },
      {
        promptLez: 'А кьудкъад — шумуд я?',
        promptTranscription: 'а кьудкъа́д — шуму́д я?',
        promptRu: 'А «кьудкъад» — сколько это?',
        sampleReplyLez: '80 (восемьдесят)',
        sampleReplyRu: 'Восемьдесят (4 × 20)',
        acceptedKeywords: ['80', 'восемьдесят'],
      },
    ],
  },
];

export interface TutorCardItem {
  lez: string;
  ru: string;
  transcriptionRu?: string;
  noteRu?: string;
}

export interface TutorResponse {
  textRu: string;
  lezHighlight?: string;
  transcriptionRu?: string;
  cards?: TutorCardItem[];
  lessonLink?: { slug: string; titleRu: string };
  dialogue?: {
    scenarioId: TutorScenarioId;
    stepIndex: number;
    totalSteps: number;
    completed: boolean;
    nextPromptLez?: string;
    nextPromptTranscription?: string;
    nextPromptRu?: string;
    sampleReplyLez?: string;
  };
}

interface GrammarIndexItem {
  lessonSlug: string;
  titleRu: string;
  grammarTipRu: string;
  searchTokens: Set<string>;
  words: TutorCardItem[];
}

interface DictNoteEntry {
  lemmaLez: string;
  translationRu: string;
  transcriptionRu?: string;
  grammarNoteRu?: string;
  exampleLez?: string;
  exampleRu?: string;
}

let cachedGrammarIndex: GrammarIndexItem[] | null = null;
let cachedDictByLez: Map<string, DictNoteEntry> | null = null;
let cachedDictByRu: Map<string, DictNoteEntry> | null = null;
let cachedLezVocab: Set<string> | null = null;

function ensureTutorKnowledge() {
  if (cachedGrammarIndex && cachedDictByLez && cachedDictByRu && cachedLezVocab) {
    return;
  }

  const bundle = loadAndValidateContentBundle();
  cachedDictByLez = new Map();
  cachedDictByRu = new Map();
  cachedLezVocab = new Set();

  for (const w of bundle.words) {
    if (w.status !== 'published') continue;
    const normLez = normalizeMlText(w.lemma_lez);
    const entry: DictNoteEntry = {
      lemmaLez: w.lemma_lez,
      translationRu: w.translation_ru,
      transcriptionRu: w.transcription_ru ?? undefined,
      grammarNoteRu: w.grammar_notes_ru ?? undefined,
      exampleLez: w.examples?.[0]?.sentence_lez,
      exampleRu: w.examples?.[0]?.translation_ru,
    };

    if (normLez) {
      cachedDictByLez.set(normLez, entry);
      for (const t of tokenizeMlWords(w.lemma_lez)) {
        cachedLezVocab.add(t);
      }
    }

    const ruParts = w.translation_ru
      .replace(/\([^)]*\)/g, ' ')
      .split(/\s*(?:\/|;|,|—|–)\s*/)
      .map((p) => normalizeMlText(p))
      .filter(Boolean);
    for (const rp of ruParts) {
      if (!cachedDictByRu.has(rp)) cachedDictByRu.set(rp, entry);
    }
  }

  cachedGrammarIndex = [];
  for (const lesson of bundle.lessons) {
    if (!lesson.grammar_tip_ru) continue;
    const words: TutorCardItem[] = [];
    const seen = new Set<string>();
    for (const ex of lesson.exercises) {
      for (const tw of ex.payload.teach_words ?? []) {
        const key = normalizeMlText(tw.lez);
        if (seen.has(key)) continue;
        seen.add(key);
        words.push({
          lez: tw.lez,
          ru: tw.ru,
          transcriptionRu: tw.transcription_ru,
        });
      }
    }

    const searchText = `${lesson.title_ru} ${lesson.grammar_tip_ru} ${words
      .map((w) => `${w.lez} ${w.ru}`)
      .join(' ')}`;
    cachedGrammarIndex.push({
      lessonSlug: lesson.slug,
      titleRu: lesson.title_ru,
      grammarTipRu: lesson.grammar_tip_ru,
      searchTokens: new Set(tokenizeMlWords(searchText)),
      words: words.slice(0, 4),
    });
  }
}

function detectIsLezgiInput(text: string): boolean {
  if (/[Ӏӏ]/.test(text)) return true;
  if (/(кӀ|пӀ|тӀ|цӀ|чӀ|гъ|къ|хъ|уь)/i.test(text)) return true;

  ensureTutorKnowledge();
  const tokens = tokenizeMlWords(text);
  if (tokens.length === 0) return false;
  let lezHits = 0;
  for (const t of tokens) {
    if (cachedLezVocab!.has(t)) lezHits++;
  }
  return lezHits >= Math.ceil(tokens.length * 0.6);
}

function stripQuestionWrapper(raw: string): string {
  return raw
    .trim()
    .replace(
      /^(?:как\s+(?:сказать|перевести|будет|пишется)|переведи|разбери|что\s+(?:значит|означает)|объясни)\s*[:—–-]?\s*/i,
      ''
    )
    .replace(/^(?:по-лезгински|на\s+лезгинском|на\s+русском)\s*[:—–-]?\s*/i, '')
    .replace(/^["«']+|["»'?!.]+$/g, '')
    .trim();
}

function isGrammarQuestion(text: string): boolean {
  return /(объясни|правило|эргатив|падеж|дательн|глагол|суффикс|палочк|числа|двадцатерич|как\s+устроен|как\s+обращ|как\s+здоров|грамматик|разниц)/i.test(
    text
  );
}

export function startTutorDialogue(scenarioId: TutorScenarioId): TutorResponse {
  const scenario =
    TUTOR_SCENARIOS.find((s) => s.id === scenarioId) ?? TUTOR_SCENARIOS[0];
  const first = scenario.steps[0];
  return {
    textRu: `Начинаем диалог «${scenario.titleRu}» (${scenario.steps.length} шага). Ответьте по-лезгински (можно своими словами или нажмите «Подсказка»).`,
    lezHighlight: first.promptLez,
    transcriptionRu: first.promptTranscription,
    dialogue: {
      scenarioId: scenario.id,
      stepIndex: 0,
      totalSteps: scenario.steps.length,
      completed: false,
      nextPromptLez: first.promptLez,
      nextPromptTranscription: first.promptTranscription,
      nextPromptRu: first.promptRu,
      sampleReplyLez: first.sampleReplyLez,
    },
  };
}

export function respondAsAiTutor(input: {
  message: string;
  activeScenarioId?: TutorScenarioId | null;
  activeStepIndex?: number | null;
}): TutorResponse {
  ensureTutorKnowledge();
  const raw = input.message.trim();
  const norm = normalizeMlText(raw);

  if (!norm) {
    return {
      textRu:
        'Напишите слово, фразу для разбора или вопрос по грамматике лезгинского языка — либо выберите диалог выше.',
    };
  }

  // 1. Active dialogue evaluation mode
  if (
    input.activeScenarioId &&
    typeof input.activeStepIndex === 'number' &&
    input.activeStepIndex >= 0
  ) {
    const scenario = TUTOR_SCENARIOS.find((s) => s.id === input.activeScenarioId);
    const step = scenario?.steps[input.activeStepIndex];

    if (scenario && step) {
      if (/^(подсказк|не знаю|помоги|пример)/i.test(raw)) {
        return {
          textRu: `Подойдёт такой ответ (${step.sampleReplyRu}):`,
          lezHighlight: step.sampleReplyLez,
          dialogue: {
            scenarioId: scenario.id,
            stepIndex: input.activeStepIndex,
            totalSteps: scenario.steps.length,
            completed: false,
            nextPromptLez: step.promptLez,
            nextPromptTranscription: step.promptTranscription,
            nextPromptRu: step.promptRu,
            sampleReplyLez: step.sampleReplyLez,
          },
        };
      }

      const tokens = tokenizeMlWords(raw);
      const matched = step.acceptedKeywords.some(
        (kw) => tokens.includes(normalizeMlText(kw)) || norm.includes(normalizeMlText(kw))
      );

      const nextIdx = input.activeStepIndex + 1;
      const isDone = nextIdx >= scenario.steps.length;
      const nextStep = !isDone ? scenario.steps[nextIdx] : undefined;

      if (matched) {
        if (isDone) {
          return {
            textRu: `Хъсан я! Вы прошли диалог «${scenario.titleRu}». Можно выбрать другую тему или задать любой вопрос по языку.`,
            dialogue: {
              scenarioId: scenario.id,
              stepIndex: nextIdx,
              totalSteps: scenario.steps.length,
              completed: true,
            },
          };
        }

        return {
          textRu: `Верно! Продолжаем диалог (шаг ${nextIdx + 1} из ${scenario.steps.length}):`,
          lezHighlight: nextStep!.promptLez,
          transcriptionRu: nextStep!.promptTranscription,
          dialogue: {
            scenarioId: scenario.id,
            stepIndex: nextIdx,
            totalSteps: scenario.steps.length,
            completed: false,
            nextPromptLez: nextStep!.promptLez,
            nextPromptTranscription: nextStep!.promptTranscription,
            nextPromptRu: nextStep!.promptRu,
            sampleReplyLez: nextStep!.sampleReplyLez,
          },
        };
      }

      // If user answered in Russian during Lezgi dialogue, translate via ML model and show expected phrasing
      const isLez = detectIsLezgiInput(raw);
      const mlHint = !isLez
        ? runDatabaseMlTranslation(raw, 'ru_to_lez')
        : null;
      const suggestedLez =
        mlHint && mlHint.unknownTokens.length === 0 && mlHint.translatedText
          ? mlHint.translatedText
          : step.sampleReplyLez;

      return {
        textRu: isLez
          ? `Почти! В этой ситуации естественнее ответить так («${step.sampleReplyRu}»). Попробуйте написать ещё раз или двигаемся дальше:`
          : `По-лезгински это можно сказать как «${suggestedLez}». Естественный ответ на реплику — «${step.sampleReplyLez}» (${step.sampleReplyRu}). Попробуйте написать его по-лезгински:`,
        lezHighlight: step.sampleReplyLez,
        dialogue: {
          scenarioId: scenario.id,
          stepIndex: input.activeStepIndex,
          totalSteps: scenario.steps.length,
          completed: false,
          nextPromptLez: step.promptLez,
          nextPromptTranscription: step.promptTranscription,
          nextPromptRu: step.promptRu,
          sampleReplyLez: step.sampleReplyLez,
        },
      };
    }
  }

  // 2. Numeral explanation (1..1000)
  const cleanedSubject = stripQuestionWrapper(raw);
  const numHitRu = lookupNumeralByQuery(cleanedSubject, 'ru_to_lez');
  const numHitLez = !numHitRu
    ? lookupNumeralByQuery(cleanedSubject, 'lez_to_ru')
    : null;
  const numHit = numHitRu ?? numHitLez;

  if (numHit) {
    const n = numHit.value;
    let formula = '';
    if (n > 100 && n < 1000) {
      const h = Math.floor(n / 100) * 100;
      const r = n % 100;
      formula = r === 0 ? `${Math.floor(n / 100)} × 100` : `${h} + ${r}`;
    } else if (n > 20 && n < 100) {
      const b = Math.floor(n / 20) * 20;
      const r = n - b;
      formula = r === 0 ? `${b / 20} × 20` : `${b} + ${r}`;
    }

    return {
      textRu: formula
        ? `Число ${n} (${numHit.ruWord}) в двадцатеричной системе строится как ${formula}:`
        : `Число ${n} (${numHit.ruWord}) по-лезгински:`,
      lezHighlight: numHit.lez,
      transcriptionRu: numHit.transcriptionRu,
      lessonLink: {
        slug: 'u3-l3-tens-hundreds',
        titleRu: 'Урок: Десятки и двадцатеричный счёт',
      },
    };
  }

  // 3. Grammar / topic explanation from our 80 verified lessons
  if (isGrammarQuestion(raw)) {
    const qTokens = tokenizeMlWords(raw).filter((t) => t.length >= 3);
    let bestGrammar: GrammarIndexItem | null = null;
    let bestScore = 0;

    for (const item of cachedGrammarIndex!) {
      let score = 0;
      for (const qt of qTokens) {
        if (item.searchTokens.has(qt)) {
          score += 2;
        } else {
          const stem = qt.slice(0, Math.max(4, qt.length - 2));
          for (const st of item.searchTokens) {
            if (st.startsWith(stem)) {
              score += 1;
              break;
            }
          }
        }
      }
      if (score > bestScore) {
        bestScore = score;
        bestGrammar = item;
      }
    }

    if (bestGrammar && bestScore >= 2) {
      return {
        textRu: bestGrammar.grammarTipRu,
        cards: bestGrammar.words,
        lessonLink: {
          slug: bestGrammar.lessonSlug,
          titleRu: bestGrammar.titleRu,
        },
      };
    }
  }

  // 4. General word / phrase breakdown & translation via our ML model + dictionary notes
  const targetQuery = cleanedSubject || raw;
  const isLez = detectIsLezgiInput(targetQuery);
  const direction = isLez ? 'lez_to_ru' : 'ru_to_lez';
  const ml = runDatabaseMlTranslation(targetQuery, direction);

  const cards: TutorCardItem[] = [];
  const seenCard = new Set<string>();
  for (const align of ml.alignments) {
    if (!align.targetToken) continue;
    const lezWord = direction === 'ru_to_lez' ? align.targetToken : align.sourceToken;
    const ruWord = direction === 'ru_to_lez' ? align.sourceToken : align.targetToken;
    const normL = normalizeMlText(lezWord);
    if (seenCard.has(normL)) continue;
    seenCard.add(normL);
    const dictMeta = cachedDictByLez!.get(normL);
    cards.push({
      lez: dictMeta?.lemmaLez ?? lezWord,
      ru: dictMeta?.translationRu ?? ruWord,
      transcriptionRu: dictMeta?.transcriptionRu,
      noteRu: dictMeta?.grammarNoteRu,
    });
  }

  // Also check if single word has an exact dictionary note/example
  const exactDict = isLez
    ? cachedDictByLez!.get(normalizeMlText(targetQuery))
    : cachedDictByRu!.get(normalizeMlText(targetQuery));

  const unknownNotice =
    ml.unknownTokens.length > 0
      ? ` Слова вне базы курса: ${ml.unknownTokens.join(', ')}.`
      : '';

  const textRu =
    direction === 'ru_to_lez'
      ? `Перевод и разбор фразы «${targetQuery}» (уверенность модели ${ml.confidence}%):${unknownNotice}`
      : `Перевод с лезгинского: «${ml.translatedText}» (уверенность ${ml.confidence}%).${unknownNotice}`;

  const extraNote = exactDict?.grammarNoteRu ? `\n\nПримечание: ${exactDict.grammarNoteRu}` : '';

  return {
    textRu: `${textRu}${extraNote}`,
    lezHighlight: direction === 'ru_to_lez' ? ml.translatedText : targetQuery,
    transcriptionRu: ml.transcriptionRu ?? exactDict?.transcriptionRu,
    cards: cards.slice(0, 5),
  };
}
