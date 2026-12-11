import { loadAndValidateContentBundle } from '@/content/loader';
import {
  inspectAndNormalizeLezgiText,
  type MixedScriptIssue,
  type PalochkaVariantIssue,
} from '@/lib/lezgi-orthography';

export type LezgiCase =
  | 'absolutive'
  | 'ergative'
  | 'dative'
  | 'genitive'
  | 'inessive'
  | 'elative'
  | 'superessive'
  | 'postessive'
  | 'adessive'
  | 'instrumental_adverbial';

export type SubjectCaseRequirement = 'absolutive' | 'ergative' | 'dative';

export interface MorphologicalAffix {
  affix: string;
  category: string;
  glossRu: string;
  verificationStatus: 'verified_literary' | 'heuristic_unverified';
}

export interface TokenMorphologyAnalysis {
  surface: string;
  normalized: string;
  root: string | null;
  lemma: string | null;
  translationRu: string | null;
  partOfSpeech: string;
  number?: 'singular' | 'plural';
  grammaticalCase?: LezgiCase;
  person?: '1sg' | '2sg' | '3sg' | '1pl' | '2pl' | '3pl';
  tenseAspect?: string;
  polarity?: 'affirmative' | 'negative';
  interrogative?: boolean;
  governsSubjectCase?: SubjectCaseRequirement;
  affixes: MorphologicalAffix[];
  sourceStatus: 'verified_dictionary_lemma' | 'verified_paradigm' | 'analyzed_inflected_form' | 'unknown_token';
}

export interface GrammarDiagnostic {
  code:
    | 'PALOCHKA_SUBSTITUTION'
    | 'MIXED_SCRIPT_HOMOGLYPH'
    | 'ERGATIVE_SUBJECT_REQUIRED'
    | 'DATIVE_SUBJECT_REQUIRED'
    | 'NUMERAL_PLURAL_AGREEMENT'
    | 'WORD_ORDER_SOV_HINT';
  severity: 'error' | 'warning' | 'hint';
  token?: string;
  messageRu: string;
  suggestion?: string;
  sourceRef: string;
}

export interface SentenceMorphologyReport {
  raw: string;
  canonical: string;
  tokens: TokenMorphologyAnalysis[];
  palochkaIssues: PalochkaVariantIssue[];
  mixedScriptIssues: MixedScriptIssue[];
  diagnostics: GrammarDiagnostic[];
  suggestedCorrection: string | null;
  unknownTokens: string[];
}

interface PronounInfo {
  lemma: string;
  translationRu: string;
  person: '1sg' | '2sg' | '3sg' | '1pl' | '2pl' | '3pl';
  grammaticalCase: LezgiCase;
  number: 'singular' | 'plural';
}

const PRONOUN_PARADIGM: Record<string, PronounInfo> = {
  зун: { lemma: 'зун', translationRu: 'я', person: '1sg', grammaticalCase: 'absolutive', number: 'singular' },
  за: { lemma: 'зун', translationRu: 'я (эрг.)', person: '1sg', grammaticalCase: 'ergative', number: 'singular' },
  заз: { lemma: 'зун', translationRu: 'мне (дат.)', person: '1sg', grammaticalCase: 'dative', number: 'singular' },
  зи: { lemma: 'зун', translationRu: 'мой / моя (род.)', person: '1sg', grammaticalCase: 'genitive', number: 'singular' },
  захъ: { lemma: 'зун', translationRu: 'у меня (постэсс.)', person: '1sg', grammaticalCase: 'postessive', number: 'singular' },

  вун: { lemma: 'вун', translationRu: 'ты', person: '2sg', grammaticalCase: 'absolutive', number: 'singular' },
  на: { lemma: 'вун', translationRu: 'ты (эрг.)', person: '2sg', grammaticalCase: 'ergative', number: 'singular' },
  ваз: { lemma: 'вун', translationRu: 'тебе (дат.)', person: '2sg', grammaticalCase: 'dative', number: 'singular' },
  ви: { lemma: 'вун', translationRu: 'твой / твоя (род.)', person: '2sg', grammaticalCase: 'genitive', number: 'singular' },
  вахъ: { lemma: 'вун', translationRu: 'у тебя (постэсс.)', person: '2sg', grammaticalCase: 'postessive', number: 'singular' },

  ам: { lemma: 'ам', translationRu: 'он / она / оно', person: '3sg', grammaticalCase: 'absolutive', number: 'singular' },
  ада: { lemma: 'ам', translationRu: 'он / она (эрг.)', person: '3sg', grammaticalCase: 'ergative', number: 'singular' },
  адаз: { lemma: 'ам', translationRu: 'ему / ей (дат.)', person: '3sg', grammaticalCase: 'dative', number: 'singular' },
  адан: { lemma: 'ам', translationRu: 'его / её (род.)', person: '3sg', grammaticalCase: 'genitive', number: 'singular' },
  адахъ: { lemma: 'ам', translationRu: 'у него / у неё (постэсс.)', person: '3sg', grammaticalCase: 'postessive', number: 'singular' },

  чун: { lemma: 'чун', translationRu: 'мы', person: '1pl', grammaticalCase: 'absolutive', number: 'plural' },
  чна: { lemma: 'чун', translationRu: 'мы (эрг.)', person: '1pl', grammaticalCase: 'ergative', number: 'plural' },
  чаз: { lemma: 'чун', translationRu: 'нам (дат.)', person: '1pl', grammaticalCase: 'dative', number: 'plural' },
  чи: { lemma: 'чун', translationRu: 'наш / наша (род.)', person: '1pl', grammaticalCase: 'genitive', number: 'plural' },
  чахъ: { lemma: 'чун', translationRu: 'у нас (постэсс.)', person: '1pl', grammaticalCase: 'postessive', number: 'plural' },

  куьн: { lemma: 'куьн', translationRu: 'вы', person: '2pl', grammaticalCase: 'absolutive', number: 'plural' },
  куьне: { lemma: 'куьн', translationRu: 'вы (эрг.)', person: '2pl', grammaticalCase: 'ergative', number: 'plural' },
  квез: { lemma: 'куьн', translationRu: 'вам (дат.)', person: '2pl', grammaticalCase: 'dative', number: 'plural' },
  куь: { lemma: 'куьн', translationRu: 'ваш / ваша (род.)', person: '2pl', grammaticalCase: 'genitive', number: 'plural' },
  квехъ: { lemma: 'куьн', translationRu: 'у вас (постэсс.)', person: '2pl', grammaticalCase: 'postessive', number: 'plural' },

  абур: { lemma: 'абур', translationRu: 'они', person: '3pl', grammaticalCase: 'absolutive', number: 'plural' },
  абуру: { lemma: 'абур', translationRu: 'они (эрг.)', person: '3pl', grammaticalCase: 'ergative', number: 'plural' },
  абуруз: { lemma: 'абур', translationRu: 'им (дат.)', person: '3pl', grammaticalCase: 'dative', number: 'plural' },
  абурун: { lemma: 'абур', translationRu: 'их (род.)', person: '3pl', grammaticalCase: 'genitive', number: 'plural' },
  абурухъ: { lemma: 'абур', translationRu: 'у них (постэсс.)', person: '3pl', grammaticalCase: 'postessive', number: 'plural' },
};

const ABS_TO_ERG: Record<string, string> = {
  зун: 'за',
  вун: 'на',
  ам: 'ада',
  чун: 'чна',
  куьн: 'куьне',
  абур: 'абуру',
};

const ABS_TO_DAT: Record<string, string> = {
  зун: 'заз',
  вун: 'ваз',
  ам: 'адаз',
  чун: 'чаз',
  куьн: 'квез',
  абур: 'абуруз',
};

interface VerbStemRule {
  stem: string;
  masdar: string;
  translationRu: string;
  governsSubjectCase: SubjectCaseRequirement;
}

const VERIFIED_VERB_STEMS: readonly VerbStemRule[] = [
  { stem: 'кӀан', masdar: 'кӀан хьун', translationRu: 'хотеть / любить', governsSubjectCase: 'dative' },
  { stem: 'чи', masdar: 'чир хьун', translationRu: 'знать', governsSubjectCase: 'dative' },
  { stem: 'аква', masdar: 'акун', translationRu: 'видеть', governsSubjectCase: 'dative' },
  { stem: 'не', masdar: 'тӀуьн', translationRu: 'есть / кушать', governsSubjectCase: 'ergative' },
  { stem: 'хъва', masdar: 'хъун', translationRu: 'пить', governsSubjectCase: 'ergative' },
  { stem: 'кӀел', masdar: 'кӀелун', translationRu: 'читать / учиться', governsSubjectCase: 'ergative' },
  { stem: 'кхьи', masdar: 'кхьин', translationRu: 'писать', governsSubjectCase: 'ergative' },
  { stem: 'чир', masdar: 'чирун', translationRu: 'учить / изучать', governsSubjectCase: 'ergative' },
  { stem: 'гу', masdar: 'гун', translationRu: 'давать', governsSubjectCase: 'ergative' },
  { stem: 'къачу', masdar: 'къачун', translationRu: 'брать / покупать', governsSubjectCase: 'ergative' },
  { stem: 'лугьу', masdar: 'лугьун', translationRu: 'говорить / сказать', governsSubjectCase: 'ergative' },
  { stem: 'ийи', masdar: 'авун', translationRu: 'делать', governsSubjectCase: 'ergative' },
  { stem: 'фи', masdar: 'фин', translationRu: 'идти / ехать', governsSubjectCase: 'absolutive' },
  { stem: 'къве', masdar: 'атун', translationRu: 'приходить', governsSubjectCase: 'absolutive' },
  { stem: 'ата', masdar: 'атун', translationRu: 'прийти (прош.)', governsSubjectCase: 'absolutive' },
  { stem: 'же', masdar: 'хьун', translationRu: 'становиться / быть', governsSubjectCase: 'absolutive' },
  { stem: 'ксу', masdar: 'ксун', translationRu: 'спать', governsSubjectCase: 'absolutive' },
  { stem: 'раха', masdar: 'рахун', translationRu: 'разговаривать', governsSubjectCase: 'absolutive' },
  { stem: 'акьа', masdar: 'гъавурда акьун', translationRu: 'понимать', governsSubjectCase: 'absolutive' },
];

const IRREGULAR_PLURALS: Record<string, string> = {
  хпер: 'хеб',
  рухваяр: 'хва',
  йикъар: 'югъ',
  цеквер: 'цегв',
  дагълар: 'дагъ',
};

const SPECIAL_LOCATIVE_FORMS: Record<
  string,
  { lemma: string; grammaticalCase: LezgiCase; affix: string; glossRu: string }
> = {
  кӀвале: { lemma: 'кӀвал', grammaticalCase: 'inessive', affix: '-е', glossRu: 'местный падеж (в доме / дома)' },
  кӀвализ: { lemma: 'кӀвал', grammaticalCase: 'dative', affix: '-из', glossRu: 'дательный падеж направления (домой / в дом)' },
  хуьре: { lemma: 'хуьр', grammaticalCase: 'inessive', affix: '-е', glossRu: 'местный падеж (в селе)' },
  хуьруьз: { lemma: 'хуьр', grammaticalCase: 'dative', affix: '-уьз', glossRu: 'дательный падеж направления (в село)' },
  хуьряй: { lemma: 'хуьр', grammaticalCase: 'elative', affix: '-яй', glossRu: 'исходный падеж (из села)' },
  шегьерда: { lemma: 'шегьер', grammaticalCase: 'inessive', affix: '-да', glossRu: 'местный падеж (в городе)' },
  шегьердиз: { lemma: 'шегьер', grammaticalCase: 'dative', affix: '-диз', glossRu: 'дательный падеж направления (в город)' },
  мектебда: { lemma: 'мектеб', grammaticalCase: 'inessive', affix: '-да', glossRu: 'местный падеж (в школе)' },
  мектебдиз: { lemma: 'мектеб', grammaticalCase: 'dative', affix: '-диз', glossRu: 'дательный падеж направления (в школу)' },
  туьквенда: { lemma: 'туьквен', grammaticalCase: 'inessive', affix: '-да', glossRu: 'местный падеж (в магазине)' },
  туьквендиз: { lemma: 'туьквен', grammaticalCase: 'dative', affix: '-диз', glossRu: 'дательный падеж направления (в магазин)' },
  базарда: { lemma: 'базар', grammaticalCase: 'inessive', affix: '-да', glossRu: 'местный падеж (на базаре)' },
  базардиз: { lemma: 'базар', grammaticalCase: 'dative', affix: '-диз', glossRu: 'дательный падеж направления (на базар)' },
  кӀвалахдиз: { lemma: 'кӀвалах', grammaticalCase: 'dative', affix: '-диз', glossRu: 'дательный падеж направления (на работу)' },
  тама: { lemma: 'там', grammaticalCase: 'inessive', affix: '-а', glossRu: 'местный падеж (в лесу)' },
  вацӀа: { lemma: 'вацӀ', grammaticalCase: 'inessive', affix: '-а', glossRu: 'местный падеж (в реке)' },
  цава: { lemma: 'цав', grammaticalCase: 'inessive', affix: '-а', glossRu: 'местный падеж (в небе)' },
  гьаятда: { lemma: 'гьаят', grammaticalCase: 'inessive', affix: '-да', glossRu: 'местный падеж (во дворе)' },
  дагъда: { lemma: 'дагъ', grammaticalCase: 'inessive', affix: '-да', glossRu: 'местный падеж (в горе / на горе)' },
  дагълара: { lemma: 'дагъ', grammaticalCase: 'inessive', affix: '-лар + -а', glossRu: 'местный падеж мн. ч. (в горах)' },
  дагълариз: { lemma: 'дагъ', grammaticalCase: 'dative', affix: '-лар + -из', glossRu: 'дательный падеж мн. ч. (в горы)' },
  дагъларин: { lemma: 'дагъ', grammaticalCase: 'genitive', affix: '-лар + -ин', glossRu: 'родительный падеж мн. ч. (гор)' },
  яйлахда: { lemma: 'яйлах', grammaticalCase: 'inessive', affix: '-да', glossRu: 'местный падеж (на горном пастбище)' },
  лезгидалди: { lemma: 'лезги', grammaticalCase: 'instrumental_adverbial', affix: '-далди', glossRu: 'наречие языка (по-лезгински)' },
  урусдалди: { lemma: 'урус', grammaticalCase: 'instrumental_adverbial', affix: '-далди', glossRu: 'наречие языка (по-русски)' },
};

const CASE_SUFFIX_RULES: Array<{
  suffix: string;
  grammaticalCase: LezgiCase;
  glossRu: string;
}> = [
  { suffix: 'далди', grammaticalCase: 'instrumental_adverbial', glossRu: 'способ действия / язык (-далди)' },
  { suffix: 'диз', grammaticalCase: 'dative', glossRu: 'дательный падеж направления (-диз)' },
  { suffix: 'дин', grammaticalCase: 'genitive', glossRu: 'родительный падеж (-дин)' },
  { suffix: 'дай', grammaticalCase: 'elative', glossRu: 'исходный падеж (-дай)' },
  { suffix: 'дал', grammaticalCase: 'superessive', glossRu: 'находительность на поверхности (-дал)' },
  { suffix: 'див', grammaticalCase: 'adessive', glossRu: 'возле / при (-див)' },
  { suffix: 'да', grammaticalCase: 'inessive', glossRu: 'местный падеж (-да)' },
  { suffix: 'ди', grammaticalCase: 'ergative', glossRu: 'эргативный падеж (-ди)' },
  { suffix: 'хъ', grammaticalCase: 'postessive', glossRu: 'постэссив / обладание (-хъ)' },
  { suffix: 'из', grammaticalCase: 'dative', glossRu: 'дательный падеж (-из)' },
  { suffix: 'ин', grammaticalCase: 'genitive', glossRu: 'родительный падеж (-ин)' },
  { suffix: 'ун', grammaticalCase: 'genitive', glossRu: 'родительный падеж (-ун)' },
];

const VERB_ENDINGS: Array<{
  suffix: string;
  tenseAspect: string;
  polarity: 'affirmative' | 'negative';
  interrogative: boolean;
  glossRu: string;
}> = [
  { suffix: 'завани', tenseAspect: 'present_imperfective', polarity: 'affirmative', interrogative: true, glossRu: 'наст. время + вопрос (-зава-ни)' },
  { suffix: 'звани', tenseAspect: 'present_imperfective', polarity: 'affirmative', interrogative: true, glossRu: 'наст. время + вопрос (-зва-ни)' },
  { suffix: 'завач', tenseAspect: 'present_imperfective', polarity: 'negative', interrogative: false, glossRu: 'наст. время, отрицание (-зава-ч)' },
  { suffix: 'звач', tenseAspect: 'present_imperfective', polarity: 'negative', interrogative: false, glossRu: 'наст. время, отрицание (-зва-ч)' },
  { suffix: 'зава', tenseAspect: 'present_imperfective', polarity: 'affirmative', interrogative: false, glossRu: 'настоящее продолженное время (-зава)' },
  { suffix: 'зва', tenseAspect: 'present_imperfective', polarity: 'affirmative', interrogative: false, glossRu: 'настоящее продолженное время (-зва)' },
  { suffix: 'дани', tenseAspect: 'future_habitual', polarity: 'affirmative', interrogative: true, glossRu: 'будущее / постоянное + вопрос (-да-ни)' },
  { suffix: 'дач', tenseAspect: 'future_habitual', polarity: 'negative', interrogative: false, glossRu: 'будущее / постоянное, отрицание (-да-ч)' },
  { suffix: 'да', tenseAspect: 'future_habitual', polarity: 'affirmative', interrogative: false, glossRu: 'будущее / постоянное время (-да)' },
  { suffix: 'нач', tenseAspect: 'aorist_past', polarity: 'negative', interrogative: false, glossRu: 'прошедшее время, отрицание (-на-ч)' },
  { suffix: 'на', tenseAspect: 'aorist_past', polarity: 'affirmative', interrogative: false, glossRu: 'прошедшее время аорист (-на)' },
];

interface LexiconEntry {
  lemma: string;
  translationRu: string;
  partOfSpeech: string;
}

let cachedLexicon: Map<string, LexiconEntry> | null = null;

function getLexicon(): Map<string, LexiconEntry> {
  if (cachedLexicon) return cachedLexicon;
  const bundle = loadAndValidateContentBundle();
  const map = new Map<string, LexiconEntry>();
  for (const w of bundle.words) {
    if (w.status !== 'published') continue;
    const norm = inspectAndNormalizeLezgiText(w.lemma_lez).searchForm;
    if (!norm || norm.includes(' ')) continue;
    if (!map.has(norm)) {
      map.set(norm, {
        lemma: w.lemma_lez,
        translationRu: w.translation_ru,
        partOfSpeech: w.part_of_speech ?? 'unknown',
      });
    }
  }
  cachedLexicon = map;
  return map;
}

/**
 * Analyzes a single Lezgi word token for root, lemma, POS, case, number, verb TAM, and affixes.
 */
export function analyzeLezgiToken(surface: string): TokenMorphologyAnalysis {
  const norm = inspectAndNormalizeLezgiText(surface).searchForm;
  const lexicon = getLexicon();

  // 1. Personal pronoun paradigm (exact verified table)
  const pron = PRONOUN_PARADIGM[norm];
  if (pron) {
    return {
      surface,
      normalized: norm,
      root: pron.lemma,
      lemma: pron.lemma,
      translationRu: pron.translationRu,
      partOfSpeech: 'pronoun',
      person: pron.person,
      number: pron.number,
      grammaticalCase: pron.grammaticalCase,
      affixes:
        pron.grammaticalCase === 'absolutive'
          ? []
          : [
              {
                affix: pron.grammaticalCase,
                category: 'case',
                glossRu: `падежная форма местоимения «${pron.lemma}»`,
                verificationStatus: 'verified_literary',
              },
            ],
      sourceStatus: 'verified_paradigm',
    };
  }

  // 2. Copula / existential predicates
  if (norm === 'ава' || norm === 'авач' || norm === 'авани') {
    return {
      surface,
      normalized: norm,
      root: 'ава',
      lemma: 'ава',
      translationRu: norm === 'авач' ? 'нет / отсутствует' : 'есть / имеется',
      partOfSpeech: 'verb',
      tenseAspect: 'present_existential',
      polarity: norm === 'авач' ? 'negative' : 'affirmative',
      interrogative: norm === 'авани',
      affixes:
        norm === 'ава'
          ? []
          : [
              {
                affix: norm === 'авач' ? '-ч' : '-ни',
                category: norm === 'авач' ? 'negation' : 'interrogative',
                glossRu: norm === 'авач' ? 'отрицание (-ч)' : 'вопросительная частица (-ни)',
                verificationStatus: 'verified_literary',
              },
            ],
      sourceStatus: 'verified_paradigm',
    };
  }

  if (norm === 'я' || norm === 'туш' || norm === 'яни') {
    return {
      surface,
      normalized: norm,
      root: 'я',
      lemma: 'я',
      translationRu: norm === 'туш' ? 'не является (связка)' : 'является (связка)',
      partOfSpeech: 'copula',
      polarity: norm === 'туш' ? 'negative' : 'affirmative',
      interrogative: norm === 'яни',
      affixes: [],
      sourceStatus: 'verified_paradigm',
    };
  }

  // 3. Verified irregular/frequent locative & directional forms
  const specLoc = SPECIAL_LOCATIVE_FORMS[norm];
  if (specLoc) {
    const base = lexicon.get(specLoc.lemma);
    return {
      surface,
      normalized: norm,
      root: specLoc.lemma,
      lemma: base?.lemma ?? specLoc.lemma,
      translationRu: base?.translationRu ?? null,
      partOfSpeech: base?.partOfSpeech ?? 'noun',
      number: specLoc.affix.includes('-лар') ? 'plural' : 'singular',
      grammaticalCase: specLoc.grammaticalCase,
      affixes: [
        {
          affix: specLoc.affix,
          category: 'case',
          glossRu: specLoc.glossRu,
          verificationStatus: 'verified_literary',
        },
      ],
      sourceStatus: 'verified_paradigm',
    };
  }

  // 4. Finite verb forms (TAM + negation + interrogative + subject case governance)
  for (const ending of VERB_ENDINGS) {
    if (norm.length > ending.suffix.length && norm.endsWith(ending.suffix)) {
      const stem = norm.slice(0, -ending.suffix.length);
      const vRule = VERIFIED_VERB_STEMS.find((v) => v.stem === stem);
      if (vRule) {
        return {
          surface,
          normalized: norm,
          root: vRule.stem,
          lemma: vRule.masdar,
          translationRu: vRule.translationRu,
          partOfSpeech: 'verb',
          tenseAspect: ending.tenseAspect,
          polarity: ending.polarity,
          interrogative: ending.interrogative,
          governsSubjectCase: vRule.governsSubjectCase,
          affixes: [
            {
              affix: `-${ending.suffix}`,
              category: 'verb_tam',
              glossRu: ending.glossRu,
              verificationStatus: 'verified_literary',
            },
          ],
          sourceStatus: 'verified_paradigm',
        };
      }
    }
  }

  // 5. Direct dictionary lemma match
  const exact = lexicon.get(norm);
  if (exact) {
    return {
      surface,
      normalized: norm,
      root: norm,
      lemma: exact.lemma,
      translationRu: exact.translationRu,
      partOfSpeech: exact.partOfSpeech,
      number: exact.partOfSpeech === 'noun' || exact.partOfSpeech === 'animal' ? 'singular' : undefined,
      grammaticalCase: exact.partOfSpeech === 'noun' || exact.partOfSpeech === 'animal' ? 'absolutive' : undefined,
      affixes: [],
      sourceStatus: 'verified_dictionary_lemma',
    };
  }

  // 6. Irregular plurals
  const irregSing = IRREGULAR_PLURALS[norm];
  if (irregSing) {
    const base = lexicon.get(irregSing);
    return {
      surface,
      normalized: norm,
      root: irregSing,
      lemma: base?.lemma ?? irregSing,
      translationRu: base?.translationRu ?? null,
      partOfSpeech: base?.partOfSpeech ?? 'noun',
      number: 'plural',
      grammaticalCase: 'absolutive',
      affixes: [
        {
          affix: 'мн. ч. (чередование)',
          category: 'number',
          glossRu: `множественное число от «${irregSing}»`,
          verificationStatus: 'verified_literary',
        },
      ],
      sourceStatus: 'verified_paradigm',
    };
  }

  // 7. Regular plural noun (-яр / -ар / -ер / -лар) matched against dictionary stem
  for (const plSuf of ['лар', 'яр', 'ар', 'ер']) {
    if (norm.length > plSuf.length + 1 && norm.endsWith(plSuf)) {
      const stem = norm.slice(0, -plSuf.length);
      const base = lexicon.get(stem);
      if (base && (base.partOfSpeech === 'noun' || base.partOfSpeech === 'animal')) {
        return {
          surface,
          normalized: norm,
          root: stem,
          lemma: base.lemma,
          translationRu: base.translationRu,
          partOfSpeech: base.partOfSpeech,
          number: 'plural',
          grammaticalCase: 'absolutive',
          affixes: [
            {
              affix: `-${plSuf}`,
              category: 'number',
              glossRu: `суффикс множественного числа (-${plSuf})`,
              verificationStatus: 'verified_literary',
            },
          ],
          sourceStatus: 'analyzed_inflected_form',
        };
      }
    }
  }

  // 8. Productive noun case suffix matched against dictionary stem (or plural stem)
  for (const rule of CASE_SUFFIX_RULES) {
    if (norm.length > rule.suffix.length + 1 && norm.endsWith(rule.suffix)) {
      const stem = norm.slice(0, -rule.suffix.length);
      const base = lexicon.get(stem);
      if (base && (base.partOfSpeech === 'noun' || base.partOfSpeech === 'animal')) {
        return {
          surface,
          normalized: norm,
          root: stem,
          lemma: base.lemma,
          translationRu: base.translationRu,
          partOfSpeech: base.partOfSpeech,
          number: 'singular',
          grammaticalCase: rule.grammaticalCase,
          affixes: [
            {
              affix: `-${rule.suffix}`,
              category: 'case',
              glossRu: rule.glossRu,
              verificationStatus: 'verified_literary',
            },
          ],
          sourceStatus: 'analyzed_inflected_form',
        };
      }
    }
  }

  // 9. Unknown token — heuristic suffix hypothesis explicitly marked unverified
  const heuristicAffixes: MorphologicalAffix[] = [];
  for (const ending of VERB_ENDINGS) {
    if (norm.length > ending.suffix.length + 1 && norm.endsWith(ending.suffix)) {
      heuristicAffixes.push({
        affix: `-${ending.suffix}`,
        category: 'verb_tam_candidate',
        glossRu: `возможный глагольный показатель (${ending.glossRu}) — требует проверки`,
        verificationStatus: 'heuristic_unverified',
      });
      break;
    }
  }
  if (heuristicAffixes.length === 0) {
    for (const rule of CASE_SUFFIX_RULES) {
      if (norm.length > rule.suffix.length + 2 && norm.endsWith(rule.suffix)) {
        heuristicAffixes.push({
          affix: `-${rule.suffix}`,
          category: 'case_candidate',
          glossRu: `возможный падежный аффикс (${rule.glossRu}) — требует проверки`,
          verificationStatus: 'heuristic_unverified',
        });
        break;
      }
    }
  }

  return {
    surface,
    normalized: norm,
    root: null,
    lemma: null,
    translationRu: null,
    partOfSpeech: 'unknown',
    affixes: heuristicAffixes,
    sourceStatus: 'unknown_token',
  };
}

/**
 * Full morphological + grammatical analysis & correction diagnostics for a Lezgi sentence.
 */
export function analyzeLezgiSentence(input: string): SentenceMorphologyReport {
  const norm = inspectAndNormalizeLezgiText(input);
  const rawTokens = norm.canonical
    .split(/\s+/)
    .map((t) => t.replace(/^[«»"“”„()[\]{}.,!?;:]+|[«»"“”„()[\]{}.,!?;:]+$/g, ''))
    .filter(Boolean);

  const tokens = rawTokens.map((t) => analyzeLezgiToken(t));
  const diagnostics: GrammarDiagnostic[] = [];
  const correctedTokens = [...rawTokens];
  let madeCorrection = norm.hadPalochkaSubstitution;

  for (const pIssue of norm.palochkaIssues) {
    diagnostics.push({
      code: 'PALOCHKA_SUBSTITUTION',
      severity: 'error',
      token: pIssue.token,
      messageRu: `В слове «${pIssue.token}» использован символ «${pIssue.foundChar}» вместо лезгинской палочки «Ӏ» (U+04C0).`,
      suggestion: pIssue.suggestedToken,
      sourceRef: 'Литературная орфография лезгинского языка (1938)',
    });
  }

  for (const mIssue of norm.mixedScriptIssues) {
    diagnostics.push({
      code: 'MIXED_SCRIPT_HOMOGLYPH',
      severity: 'error',
      token: mIssue.token,
      messageRu: `В слове «${mIssue.token}» смешаны кириллица и латинские буквы (${mIssue.latinChars.join(', ')}).`,
      sourceRef: 'Unicode-аудит орфографии',
    });
  }

  // Check subject-verb case governance (Ergative & Dative)
  const governingVerbIdx = tokens.findIndex((t) => Boolean(t.governsSubjectCase));
  const governingVerb = governingVerbIdx >= 0 ? tokens[governingVerbIdx] : undefined;
  const subjectPronIdx = tokens.findIndex(
    (t) =>
      t.partOfSpeech === 'pronoun' &&
      (t.grammaticalCase === 'absolutive' ||
        t.grammaticalCase === 'ergative' ||
        t.grammaticalCase === 'dative')
  );
  const subjectPron = subjectPronIdx >= 0 ? tokens[subjectPronIdx] : undefined;

  if (governingVerb && subjectPron && subjectPron.grammaticalCase === 'absolutive') {
    if (governingVerb.governsSubjectCase === 'ergative' && ABS_TO_ERG[subjectPron.normalized]) {
      const expected = ABS_TO_ERG[subjectPron.normalized]!;
      const casedExpected =
        subjectPronIdx === 0
          ? expected.charAt(0).toUpperCase() + expected.slice(1)
          : expected;
      correctedTokens[subjectPronIdx] = casedExpected;
      madeCorrection = true;
      diagnostics.push({
        code: 'ERGATIVE_SUBJECT_REQUIRED',
        severity: 'error',
        token: subjectPron.surface,
        messageRu: `Переходный глагол «${governingVerb.surface}» (${governingVerb.translationRu}) требует подлежащее в эргативном падеже: «${expected}» вместо абсолютива «${subjectPron.normalized}».`,
        suggestion: casedExpected,
        sourceRef: 'Haspelmath, A Grammar of Lezgian (Ch. 15); Урок 9 (Эргативный строй)',
      });
    } else if (governingVerb.governsSubjectCase === 'dative' && ABS_TO_DAT[subjectPron.normalized]) {
      const expected = ABS_TO_DAT[subjectPron.normalized]!;
      const casedExpected =
        subjectPronIdx === 0
          ? expected.charAt(0).toUpperCase() + expected.slice(1)
          : expected;
      correctedTokens[subjectPronIdx] = casedExpected;
      madeCorrection = true;
      diagnostics.push({
        code: 'DATIVE_SUBJECT_REQUIRED',
        severity: 'error',
        token: subjectPron.surface,
        messageRu: `Глагол состояния/восприятия «${governingVerb.surface}» (${governingVerb.translationRu}) требует субъект в дательном падеже: «${expected}» вместо «${subjectPron.normalized}».`,
        suggestion: casedExpected,
        sourceRef: 'Haspelmath, A Grammar of Lezgian (Ch. 15); Урок 7 (Заз / Ваз)',
      });
    }
  }

  // Check numeral + plural noun rule (in Lezgi, nouns after numerals stay singular)
  for (let i = 0; i + 1 < tokens.length; i++) {
    const cur = tokens[i]!;
    const next = tokens[i + 1]!;
    if (
      cur.partOfSpeech === 'numeral' &&
      next.number === 'plural' &&
      next.lemma
    ) {
      correctedTokens[i + 1] = next.lemma;
      madeCorrection = true;
      diagnostics.push({
        code: 'NUMERAL_PLURAL_AGREEMENT',
        severity: 'error',
        token: next.surface,
        messageRu: `После числительного «${cur.surface}» существительное в лезгинском стоит в единственном числе: «${cur.surface} ${next.lemma}» вместо «${cur.surface} ${next.surface}».`,
        suggestion: `${cur.surface} ${next.lemma}`,
        sourceRef: 'Талибов и Гаджиев; Haspelmath (Ch. 13)',
      });
    }
  }

  // Check SOV order hint if finite verb appears before object/locative in a 3+ word single clause
  if (
    governingVerbIdx >= 0 &&
    governingVerbIdx < tokens.length - 1 &&
    tokens.length >= 3 &&
    !norm.canonical.includes(',')
  ) {
    diagnostics.push({
      code: 'WORD_ORDER_SOV_HINT',
      severity: 'hint',
      token: governingVerb?.surface,
      messageRu: `В нейтральном лезгинском предложении порядок слов SOV — глагол «${governingVerb?.surface}» обычно ставится в самом конце фразы.`,
      sourceRef: 'Haspelmath, A Grammar of Lezgian (Ch. 16)',
    });
  }

  const unknownTokens = tokens
    .filter((t) => t.sourceStatus === 'unknown_token')
    .map((t) => t.surface);

  return {
    raw: norm.raw,
    canonical: norm.canonical,
    tokens,
    palochkaIssues: norm.palochkaIssues,
    mixedScriptIssues: norm.mixedScriptIssues,
    diagnostics,
    suggestedCorrection: madeCorrection ? correctedTokens.join(' ') : null,
    unknownTokens,
  };
}
