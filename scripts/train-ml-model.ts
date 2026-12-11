import fs from 'node:fs';
import path from 'node:path';
import {
  extractSubwordFeatures,
  isLightRussianPreposition,
  normalizeMlText,
  tokenizeMlWords,
} from '../features/ai/ml-text';
import type {
  CorpusParallelPair,
  EmCandidate,
  IndexedCorpusEntry,
  SerializedDirectionStats,
  SerializedEncoderSide,
  SerializedLezgiMlModel,
} from '../features/ai/ml-types';

const ROOT = process.cwd();
const OUT_PATH = path.join(ROOT, 'content', 'ml', 'lezgi-mt-model.json');

// Deterministic PRNG (Mulberry32) for reproducible training runs
function createRng(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function expandRussianAdjectiveForms(mascForm: string): string[] {
  const w = mascForm.trim().toLowerCase();
  if (w.includes(' ') || w.length < 4) return [];

  if (w.endsWith('ый')) {
    const stem = w.slice(0, -2);
    const velarOrHush = /[гкхжшщч]$/.test(stem);
    return [`${stem}ая`, `${stem}ую`, `${stem}ое`, `${stem}${velarOrHush ? 'ие' : 'ые'}`];
  }

  if (w.endsWith('ой')) {
    const stem = w.slice(0, -2);
    const velarOrHush = /[гкхжшщч]$/.test(stem);
    return [`${stem}ая`, `${stem}ую`, `${stem}ое`, `${stem}${velarOrHush ? 'ие' : 'ые'}`];
  }

  if (w.endsWith('ий')) {
    const stem = w.slice(0, -2);
    if (/[гкх]$/.test(stem)) {
      return [`${stem}ая`, `${stem}ую`, `${stem}ое`, `${stem}ие`];
    }
    if (/[жшщч]$/.test(stem)) {
      return [`${stem}ая`, `${stem}ую`, `${stem}ее`, `${stem}ие`];
    }
    if (stem.endsWith('н')) {
      return [`${stem}яя`, `${stem}юю`, `${stem}ее`, `${stem}ие`];
    }
  }

  return [];
}

function expandRussianNounAccusative(nomForm: string): string[] {
  const w = nomForm.trim().toLowerCase();
  if (w.includes(' ') || w.length < 3) return [];
  if (w.endsWith('а')) return [`${w.slice(0, -1)}у`];
  if (w.endsWith('я')) return [`${w.slice(0, -1)}ю`];
  return [];
}

function splitRuGlossVariants(rawRu: string): string[] {
  const stripped = rawRu.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
  const parts = stripped
    .split(/\s*(?:\/|;|,|—|–)\s*/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
  if (parts.length === 2 && /^\d+$/.test(parts[0]) && !/^\d+$/.test(parts[1])) {
    // Put spelled-out Russian numeral first so lez->ru shows "одиннадцать", while both "11" and "одиннадцать" work ru->lez
    return [parts[1], parts[0]];
  }
  return parts.length > 0 ? parts : [stripped || rawRu.trim()];
}

function loadStrictDatabaseCorpus(): {
  trainingPairs: CorpusParallelPair[];
  indexedCorpus: IndexedCorpusEntry[];
  dictionaryWordCount: number;
  sentencePairCount: number;
  lezTokenTranscriptions: Record<string, string>;
  lezTokenSurface: Record<string, string>;
  ruTokenSurface: Record<string, string>;
} {
  const trainingPairs: CorpusParallelPair[] = [];
  const indexedMap = new Map<string, IndexedCorpusEntry>();
  const seenTrain = new Set<string>();
  const lezTokenTranscriptions: Record<string, string> = {};
  const lezTokenSurface: Record<string, string> = {};
  const ruTokenSurface: Record<string, string> = {};

  let dictionaryWordCount = 0;
  let sentencePairCount = 0;

  function recordSurface(text: string, targetMap: Record<string, string>) {
    const rawTokens = text
      .trim()
      .replace(/[«»"“”„()[\]{}.,!?;:]+/g, ' ')
      .split(/\s+/)
      .filter(Boolean);
    for (const raw of rawTokens) {
      const norm = normalizeMlText(raw);
      if (norm && !targetMap[norm]) {
        targetMap[norm] = raw.toLowerCase().replace(/ӏ/g, 'Ӏ');
      }
    }
  }

  function addPair(pair: CorpusParallelPair, includeInIndex = true) {
    const normRu = normalizeMlText(pair.ru);
    const normLez = normalizeMlText(pair.lez);
    if (!normRu || !normLez) return;

    recordSurface(pair.lez, lezTokenSurface);
    recordSurface(pair.ru, ruTokenSurface);

    const key = `${normRu}|||${normLez}`;
    if (!seenTrain.has(key)) {
      seenTrain.add(key);
      trainingPairs.push(pair);
    }

    if (includeInIndex) {
      const idxKey = `${normRu}===${normLez}`;
      if (!indexedMap.has(idxKey)) {
        indexedMap.set(idxKey, {
          ru: pair.ru.trim(),
          lez: pair.lez.trim(),
          ...(pair.transcriptionRu ? { transcriptionRu: pair.transcriptionRu.trim() } : {}),
          source: pair.source,
        });
      }
    }
  }

  // 1. Dictionary words + verified examples
  const dictDir = path.join(ROOT, 'content', 'dictionary');
  const deferredInflectedPairs: CorpusParallelPair[] = [];
  for (const file of fs.readdirSync(dictDir).sort()) {
    if (!file.endsWith('.json')) continue;
    const words = JSON.parse(fs.readFileSync(path.join(dictDir, file), 'utf8'));
    for (const w of words) {
      if (w.status && w.status !== 'published') continue;
      dictionaryWordCount++;

      const normLemma = normalizeMlText(w.lemma_lez);
      if (normLemma && w.transcription_ru && !normLemma.includes(' ')) {
        lezTokenTranscriptions[normLemma] = w.transcription_ru;
      }

      // Individual synonym variants for cleaner alignment & neural lexical matching
      // For compound numerals 101..999 (non-hundreds), keep them in dictionaryCount but decode via lezgi-numerals.ts
      // so the quantized neural matrix stays compact (~1 MB) and sharp on general vocabulary.
      const numMatch = w.part_of_speech === 'numeral' ? w.translation_ru.match(/^(\d+)\s*—/) : null;
      const numVal = numMatch ? Number(numMatch[1]) : null;
      const isCompoundHundred = numVal !== null && numVal > 100 && numVal < 1000 && numVal % 100 !== 0;

      if (!isCompoundHundred) {
        const glossVariants = splitRuGlossVariants(w.translation_ru);
        for (let vIdx = 0; vIdx < glossVariants.length; vIdx++) {
          addPair(
            {
              ru: glossVariants[vIdx],
              lez: w.lemma_lez,
              transcriptionRu: w.transcription_ru,
              source: 'dictionary',
            },
            vIdx < 2
          );

          if (w.part_of_speech === 'adjective') {
            for (const inflected of expandRussianAdjectiveForms(glossVariants[vIdx])) {
              addPair(
                {
                  ru: inflected,
                  lez: w.lemma_lez,
                  transcriptionRu: w.transcription_ru,
                  source: 'dictionary',
                },
                false
              );
            }
          }

          if (w.part_of_speech === 'noun') {
            for (const accForm of expandRussianNounAccusative(glossVariants[vIdx])) {
              deferredInflectedPairs.push({
                ru: accForm,
                lez: w.lemma_lez,
                transcriptionRu: w.transcription_ru,
                source: 'dictionary',
              });
            }
          }
        }

        if (w.lemma_lez === 'яру') {
          for (const foxColor of ['рыжий', 'рыжая', 'рыжую', 'рыжее', 'рыжие']) {
            addPair(
              {
                ru: foxColor,
                lez: 'яру',
                transcriptionRu: w.transcription_ru,
                source: 'dictionary',
              },
              false
            );
          }
        }

        // Extract verified plural forms from grammar_notes_ru: "Мн. ч.: <lez_pl> (<ru_pl>)"
        if (typeof w.grammar_notes_ru === 'string') {
          const plMatch = w.grammar_notes_ru.match(
            /Мн\.\s*ч\.:\s*([а-яёӀ]+(?:\s+[а-яёӀ]+)?)\s*\(([^)—–-]+)/i
          );
          if (plMatch) {
            const lezPl = plMatch[1]!.trim();
            const ruPlCandidates = splitRuGlossVariants(plMatch[2]!.trim());
            for (const ruPl of ruPlCandidates) {
              if (ruPl && !ruPl.includes('суффикс') && !ruPl.includes('исключение')) {
                addPair(
                  {
                    ru: ruPl,
                    lez: lezPl,
                    source: 'dictionary',
                  },
                  true
                );
              }
            }
          }
        }
      }

      for (const ex of w.examples ?? []) {
        sentencePairCount++;
        addPair(
          {
            ru: ex.translation_ru,
            lez: ex.sentence_lez,
            source: 'example',
          },
          true
        );
      }
    }
  }

  // 2. Verified noun plurals, locative/directional chunks, verb person forms & phrasebook
  const VERIFIED_NOUN_PLURALS: Array<{ lez: string; tr: string; ruForms: string[] }> = [
    { lez: 'гъилер', tr: 'гъиле́р', ruForms: ['руки'] },
    { lez: 'вилер', tr: 'виле́р', ruForms: ['глаза'] },
    { lez: 'кӀвачер', tr: 'кӀваче́р', ruForms: ['ноги'] },
    { lez: 'рикӀер', tr: 'рикӀе́р', ruForms: ['сердца'] },
    { lez: 'стхаяр', tr: 'стхая́р', ruForms: ['братья'] },
    { lez: 'вахар', tr: 'ваха́р', ruForms: ['сёстры'] },
    { lez: 'рухваяр', tr: 'рухвая́р', ruForms: ['сыновья'] },
    { lez: 'рушар', tr: 'руша́р', ruForms: ['девушки', 'девочки'] },
    { lez: 'гадаяр', tr: 'гадая́р', ruForms: ['мальчики', 'парни'] },
    { lez: 'аялар', tr: 'аяла́р', ruForms: ['дети'] },
    { lez: 'дустар', tr: 'дуста́р', ruForms: ['друзья'] },
    { lez: 'мугьманар', tr: 'мугьмана́р', ruForms: ['гости'] },
    { lez: 'къуншияр', tr: 'къуншия́р', ruForms: ['соседи'] },
    { lez: 'инсанар', tr: 'инсана́р', ruForms: ['люди'] },
    { lez: 'хуьрер', tr: 'хуьре́р', ruForms: ['сёла'] },
    { lez: 'шегьерар', tr: 'шегьера́р', ruForms: ['города'] },
    { lez: 'дагълар', tr: 'дагъла́р', ruForms: ['горы'] },
    { lez: 'вацӀар', tr: 'вацӀа́р', ruForms: ['реки'] },
    { lez: 'тамар', tr: 'тама́р', ruForms: ['леса'] },
    { lez: 'йикъар', tr: 'йикъа́р', ruForms: ['дни', 'дней'] },
    { lez: 'йифер', tr: 'йифе́р', ruForms: ['ночи', 'ночей'] },
    { lez: 'йисар', tr: 'йиса́р', ruForms: ['годы', 'лет'] },
    { lez: 'сятер', tr: 'сяте́р', ruForms: ['часы', 'часов'] },
    { lez: 'ктабар', tr: 'ктаба́р', ruForms: ['книги'] },
    { lez: 'гафар', tr: 'гафа́р', ruForms: ['слова'] },
    { lez: 'тарсар', tr: 'тарса́р', ruForms: ['уроки'] },
    { lez: 'суалар', tr: 'суала́р', ruForms: ['вопросы'] },
    { lez: 'жавабар', tr: 'жаваба́р', ruForms: ['ответы'] },
    { lez: 'гъалатӀар', tr: 'гъалатӀа́р', ruForms: ['ошибки'] },
    { lez: 'мисалар', tr: 'мисала́р', ruForms: ['пословицы'] },
    { lez: 'махар', tr: 'маха́р', ruForms: ['сказки'] },
    { lez: 'кӀвалахар', tr: 'кӀвалаха́р', ruForms: ['дела'] },
    { lez: 'ичер', tr: 'иче́р', ruForms: ['яблоки'] },
    { lez: 'чуьхверар', tr: 'чуьхвера́р', ruForms: ['груши'] },
    { lez: 'хинкӀар', tr: 'хинкӀа́р', ruForms: ['хинкалы'] },
  ];
  for (const pl of VERIFIED_NOUN_PLURALS) {
    lezTokenTranscriptions[normalizeMlText(pl.lez)] ??= pl.tr;
    for (let i = 0; i < pl.ruForms.length; i++) {
      addPair(
        {
          ru: pl.ruForms[i],
          lez: pl.lez,
          transcriptionRu: pl.tr,
          source: 'dictionary',
        },
        true
      );
    }
  }

  const VERIFIED_LOCATIVE_CHUNKS: Array<{ ru: string; lez: string; tr: string }> = [
    { ru: 'во дворе', lez: 'гьаятда', tr: 'гьаятда́' },
    { ru: 'в доме', lez: 'кӀвале', tr: 'кӀвале́' },
    { ru: 'в селе', lez: 'хуьре', tr: 'хуьре́' },
    { ru: 'в городе', lez: 'шегьерда', tr: 'шегьерда́' },
    { ru: 'в школе', lez: 'мектебда', tr: 'мектебда́' },
    { ru: 'в магазине', lez: 'туьквенда', tr: 'туьквенда́' },
    { ru: 'на базаре', lez: 'базарда', tr: 'базарда́' },
    { ru: 'на рынке', lez: 'базарда', tr: 'базарда́' },
    { ru: 'в лесу', lez: 'тама', tr: 'тама́' },
    { ru: 'в реке', lez: 'вацӀа', tr: 'вацӀа́' },
    { ru: 'в горах', lez: 'дагълара', tr: 'дагълара́' },
    { ru: 'в небе', lez: 'цава', tr: 'цава́' },
    { ru: 'на пастбище', lez: 'яйлахда', tr: 'яйлахда́' },
    { ru: 'на горном пастбище', lez: 'яйлахда', tr: 'яйлахда́' },
    { ru: 'у неё', lez: 'адахъ', tr: 'ада́хъ' },
    // Directional ("куда?") dative forms
    { ru: 'домой', lez: 'кӀвализ', tr: 'кӀвали́з' },
    { ru: 'в школу', lez: 'мектебдиз', tr: 'мектебди́з' },
    { ru: 'в село', lez: 'хуьруьз', tr: 'хуьруь́з' },
    { ru: 'в город', lez: 'шегьердиз', tr: 'шегьерди́з' },
    { ru: 'в магазин', lez: 'туьквендиз', tr: 'туьквенди́з' },
    { ru: 'на базар', lez: 'базардиз', tr: 'базарди́з' },
    { ru: 'на рынок', lez: 'базардиз', tr: 'базарди́з' },
    { ru: 'на работу', lez: 'кӀвалахдиз', tr: 'кӀвалахди́з' },
    { ru: 'в горы', lez: 'дагълариз', tr: 'дагълари́з' },
    { ru: 'по-лезгински', lez: 'лезгидалди', tr: 'лезгидалди́' },
  ];
  for (const loc of VERIFIED_LOCATIVE_CHUNKS) {
    if (!loc.lez.includes(' ')) {
      lezTokenTranscriptions[normalizeMlText(loc.lez)] ??= loc.tr;
    }
    addPair(
      {
        ru: loc.ru,
        lez: loc.lez,
        transcriptionRu: loc.tr,
        source: 'dictionary',
      },
      true
    );
  }

  const VERIFIED_VERB_PARADIGMS: Array<{ lez: string; tr: string; ruForms: string[] }> = [
    {
      lez: 'кӀанзава',
      tr: 'кӀанза́ва',
      ruForms: ['хочу', 'хочешь', 'хочет', 'хотим', 'хотите', 'хотят', 'люблю', 'любишь', 'любит', 'любим', 'любите', 'любят'],
    },
    {
      lez: 'кӀанзавач',
      tr: 'кӀанза́вач',
      ruForms: ['не хочу', 'не хочешь', 'не хочет', 'не хотим', 'не хотите', 'не хотят', 'не люблю', 'не любишь', 'не любит', 'не любим', 'не любите', 'не любят'],
    },
    {
      lez: 'чида',
      tr: 'чида́',
      ruForms: ['знаю', 'знаешь', 'знает', 'знаем', 'знаете', 'знают'],
    },
    {
      lez: 'чидач',
      tr: 'чида́ч',
      ruForms: ['не знаю', 'не знаешь', 'не знает', 'не знаем', 'не знаете', 'не знают'],
    },
    {
      lez: 'аквазва',
      tr: 'аква́зва',
      ruForms: ['вижу', 'видишь', 'видит', 'видим', 'видите', 'видят'],
    },
    {
      lez: 'аквазвач',
      tr: 'аква́звач',
      ruForms: ['не вижу', 'не видишь', 'не видит', 'не видим', 'не видите', 'не видят'],
    },
    {
      lez: 'незва',
      tr: 'не́зва',
      ruForms: ['ем', 'ешь', 'ест', 'едим', 'едите', 'едят', 'кушаю', 'кушаешь', 'кушает', 'кушаем', 'кушаете', 'кушают'],
    },
    {
      lez: 'незвач',
      tr: 'не́звач',
      ruForms: ['не ем', 'не ешь', 'не ест', 'не едим', 'не едите', 'не едят'],
    },
    {
      lez: 'хъвазва',
      tr: 'хъва́зва',
      ruForms: ['пью', 'пьёшь', 'пьёт', 'пьём', 'пьёте', 'пьют'],
    },
    {
      lez: 'хъвазвач',
      tr: 'хъва́звач',
      ruForms: ['не пью', 'не пьёшь', 'не пьёт', 'не пьём', 'не пьёте', 'не пьют'],
    },
    {
      lez: 'физва',
      tr: 'фи́зва',
      ruForms: ['иду', 'идёшь', 'идёт', 'идём', 'идёте', 'идут', 'еду', 'едешь', 'едет', 'едем', 'едете', 'едут'],
    },
    {
      lez: 'физвач',
      tr: 'фи́звач',
      ruForms: ['не иду', 'не идёшь', 'не идёт', 'не идём', 'не идёте', 'не идут', 'не еду', 'не едешь', 'не едет', 'не едем', 'не едете', 'не едут'],
    },
    {
      lez: 'яшамиш жезва',
      tr: 'яшами́ш же́зва',
      ruForms: ['живу', 'живёшь', 'живёт', 'живём', 'живёте', 'живут'],
    },
    {
      lez: 'яшамиш жезвач',
      tr: 'яшами́ш же́звач',
      ruForms: ['не живу', 'не живёшь', 'не живёт', 'не живём', 'не живёте', 'не живут'],
    },
    {
      lez: 'ксузва',
      tr: 'ксу́зва',
      ruForms: ['сплю', 'спишь', 'спит', 'спим', 'спите', 'спят'],
    },
    {
      lez: 'ксузвач',
      tr: 'ксу́звач',
      ruForms: ['не сплю', 'не спишь', 'не спит', 'не спим', 'не спите', 'не спят'],
    },
    {
      lez: 'кӀелзава',
      tr: 'кӀелза́ва',
      ruForms: ['читаю', 'читаешь', 'читает', 'читаем', 'читаете', 'читают'],
    },
    {
      lez: 'кӀелзавач',
      tr: 'кӀелза́вач',
      ruForms: ['не читаю', 'не читаешь', 'не читает', 'не читаем', 'не читаете', 'не читают'],
    },
    {
      lez: 'кхьизва',
      tr: 'кхьи́зва',
      ruForms: ['пишу', 'пишешь', 'пишет', 'пишем', 'пишете', 'пишут'],
    },
    {
      lez: 'кхьизвач',
      tr: 'кхьи́звач',
      ruForms: ['не пишу', 'не пишешь', 'не пишет', 'не пишем', 'не пишете', 'не пишут'],
    },
    {
      lez: 'чирзава',
      tr: 'чирза́ва',
      ruForms: ['учу', 'учишь', 'учит', 'учим', 'учите', 'учат', 'изучаю', 'изучаешь', 'изучает', 'изучаем', 'изучаете', 'изучают'],
    },
    {
      lez: 'чирзавач',
      tr: 'чирза́вач',
      ruForms: ['не учу', 'не учишь', 'не учит', 'не учим', 'не учите', 'не учат'],
    },
    {
      lez: 'кӀвалах ийизва',
      tr: 'кӀвала́х ийи́зва',
      ruForms: ['работаю', 'работаешь', 'работает', 'работаем', 'работаете', 'работают'],
    },
    {
      lez: 'кӀвалах ийизвач',
      tr: 'кӀвала́х ийи́звач',
      ruForms: ['не работаю', 'не работаешь', 'не работает', 'не работаем', 'не работаете', 'не работают'],
    },
    {
      lez: 'ийизва',
      tr: 'ийи́зва',
      ruForms: ['делаю', 'делаешь', 'делает', 'делаем', 'делаете', 'делают'],
    },
    {
      lez: 'ийизвач',
      tr: 'ийи́звач',
      ruForms: ['не делаю', 'не делаешь', 'не делает', 'не делаем', 'не делаете', 'не делают'],
    },
    {
      lez: 'рахазва',
      tr: 'раха́зва',
      ruForms: ['говорю', 'говоришь', 'говорит', 'говорим', 'говорите', 'говорят', 'разговариваю', 'разговариваешь', 'разговаривает', 'разговариваем', 'разговариваете', 'разговаривают'],
    },
    {
      lez: 'рахазвач',
      tr: 'раха́звач',
      ruForms: ['не говорю', 'не говоришь', 'не говорит', 'не говорим', 'не говорите', 'не говорят'],
    },
    {
      lez: 'къачузва',
      tr: 'къачу́зва',
      ruForms: ['беру', 'берёшь', 'берёт', 'берём', 'берёте', 'берут', 'покупаю', 'покупаешь', 'покупает', 'покупаем', 'покупаете', 'покупают'],
    },
    {
      lez: 'гузва',
      tr: 'гу́зва',
      ruForms: ['даю', 'даёшь', 'даёт', 'даём', 'даёте', 'дают'],
    },
    {
      lez: 'гъавурда акьазва',
      tr: 'гъавурда́ акьа́зва',
      ruForms: ['понимаю', 'понимаешь', 'понимает', 'понимаем', 'понимаете', 'понимают'],
    },
    {
      lez: 'гъавурда акьазвач',
      tr: 'гъавурда́ акьа́звач',
      ruForms: ['не понимаю', 'не понимаешь', 'не понимает', 'не понимаем', 'не понимаете', 'не понимают'],
    },
  ];
  for (const vp of VERIFIED_VERB_PARADIGMS) {
    if (!vp.lez.includes(' ')) {
      lezTokenTranscriptions[normalizeMlText(vp.lez)] ??= vp.tr;
    }
    for (const rf of vp.ruForms) {
      // Index multi-word negative spans ("не хочу", "не ем") and primary person forms so span/token lookup resolves deterministically
      addPair(
        {
          ru: rf,
          lez: vp.lez,
          transcriptionRu: vp.tr,
          source: 'dictionary',
        },
        true
      );
    }
  }

  // Add deferred inflected adjective & accusative noun forms after canonical lemmas so they never overwrite primary glosses
  for (const infPair of deferredInflectedPairs) {
    addPair(infPair, true);
  }

  const pbPath = path.join(ROOT, 'content', 'phrasebook', 'core-phrases.json');
  const phrases = JSON.parse(fs.readFileSync(pbPath, 'utf8'));
  for (const p of phrases) {
    if (p.status && p.status !== 'published') continue;
    sentencePairCount++;
    addPair(
      {
        ru: p.source_ru,
        lez: p.target_lez,
        transcriptionRu: p.transcription_ru,
        source: 'phrasebook',
      },
      true
    );
  }

  // 3. Course units & lessons (teach_words, example sentences, word_input, matching)
  const coursesDir = path.join(ROOT, 'content', 'courses', 'ru-lez');
  for (const unitDir of fs.readdirSync(coursesDir).sort()) {
    const lessonsDir = path.join(coursesDir, unitDir, 'lessons');
    if (!fs.existsSync(lessonsDir)) continue;
    for (const lessonFile of fs.readdirSync(lessonsDir).sort()) {
      if (!lessonFile.endsWith('.json')) continue;
      const lesson = JSON.parse(fs.readFileSync(path.join(lessonsDir, lessonFile), 'utf8'));
      for (const ex of lesson.exercises ?? []) {
        const payload = ex.payload ?? {};

        for (const tw of payload.teach_words ?? []) {
          const normTwLez = normalizeMlText(tw.lez);
          if (normTwLez && tw.transcription_ru && !normTwLez.includes(' ')) {
            lezTokenTranscriptions[normTwLez] ??= tw.transcription_ru;
          }
          for (const variant of splitRuGlossVariants(tw.ru)) {
            addPair(
              {
                ru: variant,
                lez: tw.lez,
                transcriptionRu: tw.transcription_ru,
                source: 'lesson',
              },
              false
            );
          }
          if (tw.example_ru && tw.example_lez) {
            sentencePairCount++;
            addPair(
              {
                ru: tw.example_ru,
                lez: tw.example_lez,
                source: 'lesson',
              },
              true
            );
          }
        }

        if (ex.type === 'word_input' && payload.question_ru && Array.isArray(payload.accepted_answers) && payload.accepted_answers.length > 0) {
          // Pick answer with punctuation if available, otherwise first
          const bestLez =
            payload.accepted_answers.find((a: string) => /[?!.,]/.test(a)) ??
            payload.accepted_answers[0];
          sentencePairCount++;
          addPair(
            {
              ru: payload.question_ru,
              lez: bestLez,
              source: 'lesson',
            },
            true
          );
        }

        if (ex.type === 'matching' && Array.isArray(payload.pairs)) {
          for (const mp of payload.pairs) {
            for (const variant of splitRuGlossVariants(mp.right)) {
              addPair(
                {
                  ru: variant,
                  lez: mp.left,
                  source: 'lesson',
                },
                false
              );
            }
          }
        }
      }
    }
  }

  return {
    trainingPairs,
    indexedCorpus: Array.from(indexedMap.values()),
    dictionaryWordCount,
    sentencePairCount,
    lezTokenTranscriptions,
    lezTokenSurface,
    ruTokenSurface,
  };
}

/**
 * Trains IBM Model 1 via Expectation-Maximization + Bigram LM + Mean Relative Position Priors.
 */
function trainStatisticalDirection(
  pairs: CorpusParallelPair[],
  direction: 'ru_to_lez' | 'lez_to_ru',
  emIterations: number,
  targetSurface: Record<string, string>,
  targetTranscription: Record<string, string>
): SerializedDirectionStats {
  const tokenizedPairs: Array<{ src: string[]; tgt: string[]; weight: number }> = [];

  for (const p of pairs) {
    const rawSrc = tokenizeMlWords(direction === 'ru_to_lez' ? p.ru : p.lez);
    const rawTgt = tokenizeMlWords(direction === 'ru_to_lez' ? p.lez : p.ru);
    const src =
      direction === 'ru_to_lez' && rawSrc.length > 1
        ? rawSrc.filter((w) => !isLightRussianPreposition(w))
        : rawSrc;
    const tgt = rawTgt;
    if (src.length === 0 || tgt.length === 0) continue;

    // Direct dictionary/lesson lexical pairs get strong anchor weight so IBM EM converges cleanly on true glosses
    const isLexicalAnchor =
      p.source === 'dictionary' || (rawSrc.length === 1 && rawTgt.length <= 2);
    const weight = isLexicalAnchor ? 6.0 : 1.0;
    tokenizedPairs.push({
      src: ['<null>', ...src],
      tgt,
      weight,
    });

    // Also include phrase-to-single-token compound chunks when one side is a single token (e.g., "кӀан хьун" <-> "хотеть")
    if (rawSrc.length === 1 && rawTgt.length === 2) {
      tokenizedPairs.push({
        src: ['<null>', rawSrc[0]],
        tgt: [`${rawTgt[0]} ${rawTgt[1]}`],
        weight: 3.0,
      });
    }
  }

  // Initialize uniform translation probabilities over co-occurring (s, t) pairs
  const tProb = new Map<string, Map<string, number>>();
  const allTargets = new Set<string>();

  for (const { src, tgt } of tokenizedPairs) {
    for (const t of tgt) allTargets.add(t);
    for (const s of src) {
      let row = tProb.get(s);
      if (!row) {
        row = new Map();
        tProb.set(s, row);
      }
      for (const t of tgt) {
        row.set(t, 1);
      }
    }
  }

  const uniformInit = 1 / Math.max(1, allTargets.size);
  for (const row of tProb.values()) {
    for (const t of row.keys()) {
      row.set(t, uniformInit);
    }
  }

  // EM iterations for IBM Model 1
  for (let iter = 0; iter < emIterations; iter++) {
    const countST = new Map<string, Map<string, number>>();
    const totalS = new Map<string, number>();

    for (const { src, tgt, weight } of tokenizedPairs) {
      for (const t of tgt) {
        let z = 0;
        for (const s of src) {
          z += tProb.get(s)?.get(t) ?? 1e-9;
        }
        if (z <= 0) continue;
        for (const s of src) {
          const p = tProb.get(s)?.get(t) ?? 1e-9;
          const c = (weight * p) / z;
          let row = countST.get(s);
          if (!row) {
            row = new Map();
            countST.set(s, row);
          }
          row.set(t, (row.get(t) ?? 0) + c);
          totalS.set(s, (totalS.get(s) ?? 0) + c);
        }
      }
    }

    for (const [s, row] of countST.entries()) {
      const denom = totalS.get(s) ?? 1;
      const probRow = tProb.get(s)!;
      for (const [t, c] of row.entries()) {
        probRow.set(t, c / denom);
      }
    }
  }

  // Prune EM table to top-5 candidates per source token
  const emTable: Record<string, EmCandidate[]> = {};
  for (const [s, row] of tProb.entries()) {
    if (s === '<null>') continue;
    const sorted = Array.from(row.entries())
      .filter(([, p]) => p >= 0.04)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([target, prob]) => ({
        target,
        prob: Number(prob.toFixed(4)),
      }));
    if (sorted.length > 0) {
      emTable[s] = sorted;
    }
  }

  // Train target language Unigram + Bigram LM & relative sentence position expectations
  const unigramCounts = new Map<string, number>();
  const bigramCounts = new Map<string, number>();
  const prevCounts = new Map<string, number>();
  let totalTargetTokens = 0;

  const posSum = new Map<string, number>();
  const posCnt = new Map<string, number>();

  for (const p of pairs) {
    const tgt = tokenizeMlWords(direction === 'ru_to_lez' ? p.lez : p.ru);
    if (tgt.length === 0) continue;

    for (const w of tgt) {
      unigramCounts.set(w, (unigramCounts.get(w) ?? 0) + 1);
      totalTargetTokens++;
    }

    if (tgt.length >= 2) {
      const seq = ['<bos>', ...tgt, '<eos>'];
      for (let i = 1; i < seq.length; i++) {
        const prev = seq[i - 1];
        const cur = seq[i];
        const key = `${prev}|${cur}`;
        bigramCounts.set(key, (bigramCounts.get(key) ?? 0) + 1);
        prevCounts.set(prev, (prevCounts.get(prev) ?? 0) + 1);
      }

      for (let i = 0; i < tgt.length; i++) {
        const rel = i / (tgt.length - 1);
        posSum.set(tgt[i], (posSum.get(tgt[i]) ?? 0) + rel);
        posCnt.set(tgt[i], (posCnt.get(tgt[i]) ?? 0) + 1);
      }
    }
  }

  const vocabSize = Math.max(1, unigramCounts.size);
  const unigramLogProbs: Record<string, number> = {};
  for (const [w, c] of unigramCounts.entries()) {
    unigramLogProbs[w] = Number(Math.log((c + 0.5) / (totalTargetTokens + 0.5 * vocabSize)).toFixed(3));
  }

  const bigramLogProbs: Record<string, number> = {};
  for (const [key, c] of bigramCounts.entries()) {
    const prev = key.split('|')[0];
    const denom = prevCounts.get(prev) ?? 1;
    // Add-alpha smoothing
    const logP = Math.log((c + 0.15) / (denom + 0.15 * vocabSize));
    bigramLogProbs[key] = Number(logP.toFixed(3));
  }

  const meanRelPos: Record<string, number> = {};
  for (const [w, sum] of posSum.entries()) {
    const cnt = posCnt.get(w) ?? 1;
    if (cnt >= 2) {
      meanRelPos[w] = Number((sum / cnt).toFixed(3));
    }
  }

  return {
    emTable,
    bigramLogProbs,
    unigramLogProbs,
    meanRelPos,
    tokenSurface: targetSurface,
    tokenTranscription: targetTranscription,
  };
}

interface SparseVec {
  idx: Int32Array;
  val: Float32Array;
}

function buildSubwordVocab(texts: string[], minDf = 1, maxVocab = 4500): {
  vocab: string[];
  vocabIndex: Map<string, number>;
  idf: Float32Array;
} {
  const df = new Map<string, number>();
  for (const t of texts) {
    const feats = extractSubwordFeatures(t);
    for (const k of feats.keys()) {
      df.set(k, (df.get(k) ?? 0) + 1);
    }
  }

  const sorted = Array.from(df.entries())
    .filter(([k, c]) => (k.startsWith('w:') ? c >= 1 : k.startsWith('b:') ? c >= 2 : c >= minDf))
    .sort((a, b) => b[1] - a[1])
    .slice(0, maxVocab);

  const vocab = sorted.map(([k]) => k);
  const vocabIndex = new Map<string, number>();
  const idf = new Float32Array(vocab.length);
  const N = texts.length;

  for (let i = 0; i < vocab.length; i++) {
    vocabIndex.set(vocab[i], i);
    const docFreq = sorted[i][1];
    idf[i] = Math.log((N + 1) / (docFreq + 1)) + 1.0;
  }

  return { vocab, vocabIndex, idf };
}

function vectorizeSparse(
  text: string,
  vocabIndex: Map<string, number>,
  idf: Float32Array
): SparseVec {
  const feats = extractSubwordFeatures(text);
  const indices: number[] = [];
  const values: number[] = [];
  let normSq = 0;

  for (const [k, tf] of feats.entries()) {
    const i = vocabIndex.get(k);
    if (i === undefined) continue;
    const w = tf * idf[i];
    indices.push(i);
    values.push(w);
    normSq += w * w;
  }

  const invNorm = normSq > 0 ? 1 / Math.sqrt(normSq) : 1;
  const idxArr = new Int32Array(indices.length);
  const valArr = new Float32Array(values.length);
  for (let j = 0; j < indices.length; j++) {
    idxArr[j] = indices[j];
    valArr[j] = values[j] * invNorm;
  }
  return { idx: idxArr, val: valArr };
}

function quantizeMatrixInt8(weights: Float32Array): { scale: number; b64: string } {
  let maxAbs = 1e-6;
  for (let i = 0; i < weights.length; i++) {
    const a = Math.abs(weights[i]);
    if (a > maxAbs) maxAbs = a;
  }
  const scale = maxAbs / 127;
  const q = new Int8Array(weights.length);
  for (let i = 0; i < weights.length; i++) {
    q[i] = Math.max(-127, Math.min(127, Math.round(weights[i] / scale)));
  }
  const b64 = Buffer.from(q.buffer, q.byteOffset, q.byteLength).toString('base64');
  return { scale: Number(scale.toExponential(5)), b64 };
}

function encodeFloatEmbedding(vec: SparseVec, W: Float32Array, dim: number, out: Float32Array, offset = 0): number {
  for (let d = 0; d < dim; d++) out[offset + d] = 0;
  for (let k = 0; k < vec.idx.length; k++) {
    const rowOffset = vec.idx[k] * dim;
    const x = vec.val[k];
    for (let d = 0; d < dim; d++) {
      out[offset + d] += x * W[rowOffset + d];
    }
  }
  let sq = 0;
  for (let d = 0; d < dim; d++) sq += out[offset + d] * out[offset + d];
  const norm = Math.sqrt(sq) + 1e-8;
  for (let d = 0; d < dim; d++) out[offset + d] /= norm;
  return norm;
}

function main() {
  console.log('=== Lezgi Learn ML Trainer (Strict DB Corpus) ===');
  const rng = createRng(20261205);

  const {
    trainingPairs,
    indexedCorpus,
    dictionaryWordCount,
    sentencePairCount,
    lezTokenTranscriptions,
    lezTokenSurface,
    ruTokenSurface,
  } = loadStrictDatabaseCorpus();

  console.log(
    `Loaded ${trainingPairs.length} unique parallel pairs (${dictionaryWordCount} dictionary words, ${indexedCorpus.length} indexed entries).`
  );

  // 1. Train IBM Model 1 EM + Bigram LM in both directions
  const EM_ITERS = 20;
  console.log(`Training IBM Model 1 (${EM_ITERS} EM iterations) + Bigram LMs...`);
  const ruToLez = trainStatisticalDirection(
    trainingPairs,
    'ru_to_lez',
    EM_ITERS,
    lezTokenSurface,
    lezTokenTranscriptions
  );
  const lezToRu = trainStatisticalDirection(
    trainingPairs,
    'lez_to_ru',
    EM_ITERS,
    ruTokenSurface,
    {}
  );

  // 2. Train 56-dim Neural Subword Dual-Encoder with Symmetric InfoNCE + Adam
  const DIM = 56;
  const EPOCHS = 42;
  const BATCH_SIZE = 64;
  const LR = 0.016;
  const TAU = 0.075;
  const WEIGHT_DECAY = 2e-5;

  const ruVocabData = buildSubwordVocab(trainingPairs.map((p) => p.ru), 2, 2800);
  const lezVocabData = buildSubwordVocab(trainingPairs.map((p) => p.lez), 2, 2600);

  console.log(
    `Subword vocabularies: RU=${ruVocabData.vocab.length} features, LEZ=${lezVocabData.vocab.length} features, Dim=${DIM}`
  );

  const sparseRu = trainingPairs.map((p) =>
    vectorizeSparse(p.ru, ruVocabData.vocabIndex, ruVocabData.idf)
  );
  const sparseLez = trainingPairs.map((p) =>
    vectorizeSparse(p.lez, lezVocabData.vocabIndex, lezVocabData.idf)
  );

  const V_RU = ruVocabData.vocab.length;
  const V_LEZ = lezVocabData.vocab.length;

  const W_ru = new Float32Array(V_RU * DIM);
  const W_lez = new Float32Array(V_LEZ * DIM);
  const initScale = 1 / Math.sqrt(DIM);
  for (let i = 0; i < W_ru.length; i++) W_ru[i] = (rng() * 2 - 1) * initScale;
  for (let i = 0; i < W_lez.length; i++) W_lez[i] = (rng() * 2 - 1) * initScale;

  // Adam state
  const mRu = new Float32Array(W_ru.length);
  const vRu = new Float32Array(W_ru.length);
  const mLez = new Float32Array(W_lez.length);
  const vLez = new Float32Array(W_lez.length);
  let adamStep = 0;

  const N = trainingPairs.length;
  const order = Array.from({ length: N }, (_, i) => i);
  let finalLoss = 0;

  for (let epoch = 1; epoch <= EPOCHS; epoch++) {
    // Fisher-Yates shuffle
    for (let i = N - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = order[i];
      order[i] = order[j];
      order[j] = tmp;
    }

    const lrEpoch = LR * (1 - 0.65 * ((epoch - 1) / EPOCHS));
    let epochLoss = 0;
    let batches = 0;

    for (let start = 0; start < N; start += BATCH_SIZE) {
      const B = Math.min(BATCH_SIZE, N - start);
      if (B < 4) continue;
      batches++;
      adamStep++;

      const zRu = new Float32Array(B * DIM);
      const zLez = new Float32Array(B * DIM);
      const normRu = new Float32Array(B);
      const normLez = new Float32Array(B);

      for (let b = 0; b < B; b++) {
        const idx = order[start + b];
        normRu[b] = encodeFloatEmbedding(sparseRu[idx], W_ru, DIM, zRu, b * DIM);
        normLez[b] = encodeFloatEmbedding(sparseLez[idx], W_lez, DIM, zLez, b * DIM);
      }

      // Similarity matrix logits[i, j] = (zRu[i] . zLez[j]) / TAU
      const logits = new Float32Array(B * B);
      for (let i = 0; i < B; i++) {
        for (let j = 0; j < B; j++) {
          let dot = 0;
          for (let d = 0; d < DIM; d++) {
            dot += zRu[i * DIM + d] * zLez[j * DIM + d];
          }
          logits[i * B + j] = dot / TAU;
        }
      }

      // Row-wise (RU->LEZ) and Col-wise (LEZ->RU) softmax gradients dL/dLogits
      const dLogits = new Float32Array(B * B);
      let batchLoss = 0;

      // Row-wise softmax
      for (let i = 0; i < B; i++) {
        let maxL = -Infinity;
        for (let j = 0; j < B; j++) {
          if (logits[i * B + j] > maxL) maxL = logits[i * B + j];
        }
        let sumExp = 0;
        for (let j = 0; j < B; j++) {
          sumExp += Math.exp(logits[i * B + j] - maxL);
        }
        batchLoss += -(logits[i * B + i] - maxL - Math.log(sumExp));
        for (let j = 0; j < B; j++) {
          const p = Math.exp(logits[i * B + j] - maxL) / sumExp;
          dLogits[i * B + j] += (p - (i === j ? 1 : 0)) / (2 * B * TAU);
        }
      }

      // Column-wise softmax
      for (let j = 0; j < B; j++) {
        let maxL = -Infinity;
        for (let i = 0; i < B; i++) {
          if (logits[i * B + j] > maxL) maxL = logits[i * B + j];
        }
        let sumExp = 0;
        for (let i = 0; i < B; i++) {
          sumExp += Math.exp(logits[i * B + j] - maxL);
        }
        batchLoss += -(logits[j * B + j] - maxL - Math.log(sumExp));
        for (let i = 0; i < B; i++) {
          const p = Math.exp(logits[i * B + j] - maxL) / sumExp;
          dLogits[i * B + j] += (p - (i === j ? 1 : 0)) / (2 * B * TAU);
        }
      }

      epochLoss += batchLoss / (2 * B);

      // Backprop to zRu and zLez, then through L2-norm to sparse active rows of W_ru & W_lez
      const touchedRuRows = new Set<number>();
      const touchedLezRows = new Set<number>();
      const gradRu = new Map<number, Float32Array>();
      const gradLez = new Map<number, Float32Array>();

      for (let i = 0; i < B; i++) {
        const dzRu = new Float32Array(DIM);
        for (let j = 0; j < B; j++) {
          const g = dLogits[i * B + j];
          for (let d = 0; d < DIM; d++) {
            dzRu[d] += g * zLez[j * DIM + d];
          }
        }
        // Jacobian of L2 norm: dh = (dz - z * (z . dz)) / ||h||
        let zDotDz = 0;
        for (let d = 0; d < DIM; d++) zDotDz += zRu[i * DIM + d] * dzRu[d];
        const invN = 1 / normRu[i];
        const dh = new Float32Array(DIM);
        for (let d = 0; d < DIM; d++) {
          dh[d] = (dzRu[d] - zRu[i * DIM + d] * zDotDz) * invN;
        }

        const sp = sparseRu[order[start + i]];
        for (let k = 0; k < sp.idx.length; k++) {
          const r = sp.idx[k];
          const x = sp.val[k];
          touchedRuRows.add(r);
          let rowG = gradRu.get(r);
          if (!rowG) {
            rowG = new Float32Array(DIM);
            gradRu.set(r, rowG);
          }
          for (let d = 0; d < DIM; d++) rowG[d] += x * dh[d];
        }
      }

      for (let j = 0; j < B; j++) {
        const dzLez = new Float32Array(DIM);
        for (let i = 0; i < B; i++) {
          const g = dLogits[i * B + j];
          for (let d = 0; d < DIM; d++) {
            dzLez[d] += g * zRu[i * DIM + d];
          }
        }
        let zDotDz = 0;
        for (let d = 0; d < DIM; d++) zDotDz += zLez[j * DIM + d] * dzLez[d];
        const invN = 1 / normLez[j];
        const dh = new Float32Array(DIM);
        for (let d = 0; d < DIM; d++) {
          dh[d] = (dzLez[d] - zLez[j * DIM + d] * zDotDz) * invN;
        }

        const sp = sparseLez[order[start + j]];
        for (let k = 0; k < sp.idx.length; k++) {
          const r = sp.idx[k];
          const x = sp.val[k];
          touchedLezRows.add(r);
          let rowG = gradLez.get(r);
          if (!rowG) {
            rowG = new Float32Array(DIM);
            gradLez.set(r, rowG);
          }
          for (let d = 0; d < DIM; d++) rowG[d] += x * dh[d];
        }
      }

      // Sparse Adam update on touched rows
      const bc1 = 1 - Math.pow(0.9, adamStep);
      const bc2 = 1 - Math.pow(0.999, adamStep);

      for (const r of touchedRuRows) {
        const rowG = gradRu.get(r)!;
        const off = r * DIM;
        for (let d = 0; d < DIM; d++) {
          const g = rowG[d] + WEIGHT_DECAY * W_ru[off + d];
          const m = (mRu[off + d] = 0.9 * mRu[off + d] + 0.1 * g);
          const v = (vRu[off + d] = 0.999 * vRu[off + d] + 0.001 * g * g);
          const mHat = m / bc1;
          const vHat = v / bc2;
          W_ru[off + d] -= (lrEpoch * mHat) / (Math.sqrt(vHat) + 1e-8);
        }
      }

      for (const r of touchedLezRows) {
        const rowG = gradLez.get(r)!;
        const off = r * DIM;
        for (let d = 0; d < DIM; d++) {
          const g = rowG[d] + WEIGHT_DECAY * W_lez[off + d];
          const m = (mLez[off + d] = 0.9 * mLez[off + d] + 0.1 * g);
          const v = (vLez[off + d] = 0.999 * vLez[off + d] + 0.001 * g * g);
          const mHat = m / bc1;
          const vHat = v / bc2;
          W_lez[off + d] -= (lrEpoch * mHat) / (Math.sqrt(vHat) + 1e-8);
        }
      }
    }

    finalLoss = epochLoss / Math.max(1, batches);
    if (epoch === 1 || epoch % 10 === 0 || epoch === EPOCHS) {
      console.log(`  Epoch ${String(epoch).padStart(2, ' ')}/${EPOCHS} — InfoNCE loss: ${finalLoss.toFixed(4)}`);
    }
  }

  // 3. Precompute indexed corpus embeddings & evaluate retrieval Top-1 / Top-3 accuracy
  const M = indexedCorpus.length;
  const corpusRuEmb = new Float32Array(M * DIM);
  const corpusLezEmb = new Float32Array(M * DIM);

  for (let i = 0; i < M; i++) {
    const spR = vectorizeSparse(indexedCorpus[i].ru, ruVocabData.vocabIndex, ruVocabData.idf);
    const spL = vectorizeSparse(indexedCorpus[i].lez, lezVocabData.vocabIndex, lezVocabData.idf);
    encodeFloatEmbedding(spR, W_ru, DIM, corpusRuEmb, i * DIM);
    encodeFloatEmbedding(spL, W_lez, DIM, corpusLezEmb, i * DIM);
  }

  let top1 = 0;
  let top3 = 0;
  for (let i = 0; i < M; i++) {
    const targetNormLez = normalizeMlText(indexedCorpus[i].lez);
    const scores: Array<{ j: number; s: number }> = [];
    for (let j = 0; j < M; j++) {
      let dot = 0;
      for (let d = 0; d < DIM; d++) {
        dot += corpusRuEmb[i * DIM + d] * corpusLezEmb[j * DIM + d];
      }
      scores.push({ j, s: dot });
    }
    scores.sort((a, b) => b.s - a.s);
    const top3Lez = scores.slice(0, 3).map((x) => normalizeMlText(indexedCorpus[x.j].lez));
    if (top3Lez[0] === targetNormLez) top1++;
    if (top3Lez.includes(targetNormLez)) top3++;
  }

  const top1Accuracy = Number(((top1 / M) * 100).toFixed(1));
  const top3Accuracy = Number(((top3 / M) * 100).toFixed(1));
  console.log(
    `In-sample indexed retrieval (${M} items — memorization check only, run \`npm run ml:eval\` for zero-leakage held-out BLEU/chrF++): Top-1 = ${top1Accuracy}%, Top-3 = ${top3Accuracy}%`
  );

  // Quantize encoder matrices & corpus embeddings to Int8
  const qRu = quantizeMatrixInt8(W_ru);
  const qLez = quantizeMatrixInt8(W_lez);

  const qCorpusRu = new Int8Array(corpusRuEmb.length);
  const qCorpusLez = new Int8Array(corpusLezEmb.length);
  for (let i = 0; i < corpusRuEmb.length; i++) {
    qCorpusRu[i] = Math.max(-127, Math.min(127, Math.round(corpusRuEmb[i] * 127)));
    qCorpusLez[i] = Math.max(-127, Math.min(127, Math.round(corpusLezEmb[i] * 127)));
  }

  const ruEncoder: SerializedEncoderSide = {
    vocab: ruVocabData.vocab,
    idf: Array.from(ruVocabData.idf).map((v) => Number(v.toFixed(3))),
    dim: DIM,
    scale: qRu.scale,
    weightsB64: qRu.b64,
  };

  const lezEncoder: SerializedEncoderSide = {
    vocab: lezVocabData.vocab,
    idf: Array.from(lezVocabData.idf).map((v) => Number(v.toFixed(3))),
    dim: DIM,
    scale: qLez.scale,
    weightsB64: qLez.b64,
  };

  const artifact: SerializedLezgiMlModel = {
    version: 'lezgi-mt-db-1.0',
    trainedAt: new Date().toISOString().slice(0, 10),
    stats: {
      totalPairs: trainingPairs.length,
      dictionaryWords: dictionaryWordCount,
      sentencePairs: sentencePairCount,
      embeddingDim: DIM,
      epochs: EPOCHS,
      emIterations: EM_ITERS,
      finalLoss: Number(finalLoss.toFixed(4)),
      top1Accuracy,
      top3Accuracy,
      evaluationNote:
        'top1Accuracy/top3Accuracy are in-sample training index checks. Run `npm run ml:eval` for zero-leakage held-out Recall@1, BLEU-4, and chrF++.',
    },
    ruEncoder,
    lezEncoder,
    ruToLez,
    lezToRu,
    corpus: indexedCorpus,
    corpusRuEmbB64: Buffer.from(qCorpusRu.buffer).toString('base64'),
    corpusLezEmbB64: Buffer.from(qCorpusLez.buffer).toString('base64'),
  };

  fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
  fs.writeFileSync(OUT_PATH, JSON.stringify(artifact));
  const sizeKb = (fs.statSync(OUT_PATH).size / 1024).toFixed(1);
  console.log(`Saved trained model weights to ${OUT_PATH} (${sizeKb} KB)`);
}

main();
