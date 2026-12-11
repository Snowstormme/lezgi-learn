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
  sourceStatus:
    | 'verified_dictionary_lemma'
    | 'verified_paradigm'
    | 'heuristic_inflected_candidate'
    | 'unknown_token';
}

export interface GrammarDiagnostic {
  code:
    | 'PALOCHKA_SUBSTITUTION'
    | 'MIXED_SCRIPT_HOMOGLYPH'
    | 'ERGATIVE_SUBJECT_REQUIRED'
    | 'DATIVE_SUBJECT_REQUIRED'
    | 'ABSOLUTIVE_SUBJECT_REQUIRED'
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

const PRONOUN_BY_LEMMA_AND_CASE: Record<
  string,
  Record<SubjectCaseRequirement, string>
> = {
  зун: { absolutive: 'зун', ergative: 'за', dative: 'заз' },
  вун: { absolutive: 'вун', ergative: 'на', dative: 'ваз' },
  ам: { absolutive: 'ам', ergative: 'ада', dative: 'адаз' },
  чун: { absolutive: 'чун', ergative: 'чна', dative: 'чаз' },
  куьн: { absolutive: 'куьн', ergative: 'куьне', dative: 'квез' },
  абур: { absolutive: 'абур', ergative: 'абуру', dative: 'абуруз' },
};

interface AttestedVerbForm {
  root: string;
  masdar: string;
  translationRu: string;
  governsSubjectCase: SubjectCaseRequirement;
  tenseAspect: string;
  polarity: 'affirmative' | 'negative';
  interrogative: boolean;
  affix: string;
  glossRu: string;
}

function buildAttestedVerbParadigm(): Record<string, AttestedVerbForm> {
  const table: Record<string, AttestedVerbForm> = {};

  function addImperfective(
    stem: string,
    suffixBase: 'зава' | 'зва',
    masdar: string,
    translationRu: string,
    governsSubjectCase: SubjectCaseRequirement
  ) {
    table[`${stem}${suffixBase}`] = {
      root: stem,
      masdar,
      translationRu,
      governsSubjectCase,
      tenseAspect: 'present_imperfective',
      polarity: 'affirmative',
      interrogative: false,
      affix: `-${suffixBase}`,
      glossRu: `настоящее продолженное время (-${suffixBase})`,
    };
    table[`${stem}${suffixBase}ч`] = {
      root: stem,
      masdar,
      translationRu,
      governsSubjectCase,
      tenseAspect: 'present_imperfective',
      polarity: 'negative',
      interrogative: false,
      affix: `-${suffixBase}ч`,
      glossRu: `настоящее время, отрицание (-${suffixBase}-ч)`,
    };
    table[`${stem}${suffixBase}ни`] = {
      root: stem,
      masdar,
      translationRu,
      governsSubjectCase,
      tenseAspect: 'present_imperfective',
      polarity: 'affirmative',
      interrogative: true,
      affix: `-${suffixBase}ни`,
      glossRu: `настоящее время + вопрос (-${suffixBase}-ни)`,
    };
  }

  function addAorist(
    form: string,
    root: string,
    masdar: string,
    translationRu: string,
    governsSubjectCase: SubjectCaseRequirement
  ) {
    table[form] = {
      root,
      masdar,
      translationRu,
      governsSubjectCase,
      tenseAspect: 'aorist_past',
      polarity: 'affirmative',
      interrogative: false,
      affix: '-на',
      glossRu: 'прошедшее время аорист',
    };
    table[`${form}ч`] = {
      root,
      masdar,
      translationRu,
      governsSubjectCase,
      tenseAspect: 'aorist_past',
      polarity: 'negative',
      interrogative: false,
      affix: '-нач',
      glossRu: 'прошедшее время аорист, отрицание',
    };
  }

  // Attested present imperfective forms (stem-specific -зава vs -зва; never cartesian cross-product)
  addImperfective('кӀан', 'зава', 'кӀан хьун', 'хотеть / любить', 'dative');
  addImperfective('аква', 'зва', 'акун', 'видеть', 'dative');
  addImperfective('не', 'зва', 'тӀуьн', 'есть / кушать', 'ergative');
  addImperfective('хъва', 'зва', 'хъун', 'пить', 'ergative');
  addImperfective('кӀел', 'зава', 'кӀелун', 'читать / учиться', 'ergative');
  addImperfective('кхьи', 'зва', 'кхьин', 'писать', 'ergative');
  addImperfective('чир', 'зава', 'чирун', 'учить / изучать', 'ergative');
  addImperfective('гу', 'зва', 'гун', 'давать', 'ergative');
  addImperfective('къачу', 'зва', 'къачун', 'брать / покупать', 'ergative');
  addImperfective('лугьу', 'зва', 'лугьун', 'говорить / сказать', 'ergative');
  addImperfective('ийи', 'зва', 'авун', 'делать', 'ergative');
  addImperfective('фи', 'зва', 'фин', 'идти / ехать', 'absolutive');
  addImperfective('къве', 'зва', 'атун', 'приходить', 'absolutive');
  addImperfective('же', 'зва', 'хьун', 'становиться / быть', 'absolutive');
  addImperfective('ксу', 'зва', 'ксун', 'спать', 'absolutive');
  addImperfective('раха', 'зва', 'рахун', 'разговаривать', 'absolutive');
  addImperfective('акьа', 'зва', 'гъавурда акьун', 'понимать', 'absolutive');

  // Attested stative/habitual forms of "чир хьун" (знать) — never *чизва
  table['чида'] = {
    root: 'чи',
    masdar: 'чир хьун',
    translationRu: 'знать',
    governsSubjectCase: 'dative',
    tenseAspect: 'present_stative',
    polarity: 'affirmative',
    interrogative: false,
    affix: '-да',
    glossRu: 'постоянное / стативное настоящее (-да)',
  };
  table['чидач'] = {
    root: 'чи',
    masdar: 'чир хьун',
    translationRu: 'знать',
    governsSubjectCase: 'dative',
    tenseAspect: 'present_stative',
    polarity: 'negative',
    interrogative: false,
    affix: '-дач',
    glossRu: 'стативное настоящее, отрицание (-да-ч)',
  };
  table['чидани'] = {
    root: 'чи',
    masdar: 'чир хьун',
    translationRu: 'знать',
    governsSubjectCase: 'dative',
    tenseAspect: 'present_stative',
    polarity: 'affirmative',
    interrogative: true,
    affix: '-дани',
    glossRu: 'стативное настоящее + вопрос (-да-ни)',
  };

  // Attested literary aorist past forms (handling suppletive/irregular past stems explicitly)
  addAorist('фена', 'фе', 'фин', 'пойти / уйти (прош.)', 'absolutive');
  addAorist('атана', 'ата', 'атун', 'прийти (прош.)', 'absolutive');
  addAorist('хьана', 'хьа', 'хьун', 'стать / произойти (прош.)', 'absolutive');
  addAorist('тӀуьна', 'тӀуь', 'тӀуьн', 'съесть (прош.)', 'ergative');
  addAorist('хъвана', 'хъва', 'хъун', 'выпить (прош.)', 'ergative');
  addAorist('авуна', 'аву', 'авун', 'сделать (прош.)', 'ergative');
  addAorist('акуна', 'аку', 'акун', 'увидеть (прош.)', 'dative');
  addAorist('лагьана', 'лагьа', 'лугьун', 'сказать (прош.)', 'ergative');
  addAorist('кӀелна', 'кӀел', 'кӀелун', 'прочитать (прош.)', 'ergative');
  addAorist('кхьена', 'кхье', 'кхьин', 'написать (прош.)', 'ergative');
  addAorist('гана', 'га', 'гун', 'дать (прош.)', 'ergative');
  addAorist('къачуна', 'къачу', 'къачун', 'взять / купить (прош.)', 'ergative');
  addAorist('чирна', 'чир', 'чирун', 'выучить (прош.)', 'ergative');
  addAorist('ксуна', 'ксу', 'ксун', 'поспать (прош.)', 'absolutive');
  addAorist('рахана', 'раха', 'рахун', 'поговорить (прош.)', 'absolutive');

  return table;
}

const ATTESTED_VERB_FORMS = buildAttestedVerbParadigm();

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

// Heuristic-only suffix candidates (never stamped as `verified_literary` without oblique-stem attestation)
const HEURISTIC_CASE_SUFFIX_RULES: Array<{
  suffix: string;
  grammaticalCase: LezgiCase;
  glossRu: string;
}> = [
  { suffix: 'далди', grammaticalCase: 'instrumental_adverbial', glossRu: 'возможный способ действия / язык (-далди) — эвристика' },
  { suffix: 'диз', grammaticalCase: 'dative', glossRu: 'возможный дательный падеж (-диз) — эвристика' },
  { suffix: 'дин', grammaticalCase: 'genitive', glossRu: 'возможный родительный падеж (-дин) — эвристика' },
  { suffix: 'дай', grammaticalCase: 'elative', glossRu: 'возможный исходный падеж (-дай) — эвристика' },
  { suffix: 'дал', grammaticalCase: 'superessive', glossRu: 'возможный суперэссив (-дал) — эвристика' },
  { suffix: 'див', grammaticalCase: 'adessive', glossRu: 'возможный адэссив (-див) — эвристика' },
  { suffix: 'да', grammaticalCase: 'inessive', glossRu: 'возможный местный падеж (-да) — эвристика' },
  { suffix: 'ди', grammaticalCase: 'ergative', glossRu: 'возможный эргативный падеж (-ди) — эвристика' },
  { suffix: 'хъ', grammaticalCase: 'postessive', glossRu: 'возможный постэссив (-хъ) — эвристика' },
  { suffix: 'из', grammaticalCase: 'dative', glossRu: 'возможный дательный падеж (-из) — эвристика' },
  { suffix: 'ин', grammaticalCase: 'genitive', glossRu: 'возможный родительный падеж (-ин) — эвристика' },
];

const HEURISTIC_VERB_ENDINGS: Array<{
  suffix: string;
  glossRu: string;
}> = [
  { suffix: 'завани', glossRu: 'наст. время + вопрос (-зава-ни)' },
  { suffix: 'звани', glossRu: 'наст. время + вопрос (-зва-ни)' },
  { suffix: 'завач', glossRu: 'наст. время, отрицание (-зава-ч)' },
  { suffix: 'звач', glossRu: 'наст. время, отрицание (-зва-ч)' },
  { suffix: 'зава', glossRu: 'настоящее продолженное (-зава)' },
  { suffix: 'зва', glossRu: 'настоящее продолженное (-зва)' },
  { suffix: 'дани', glossRu: 'будущее / постоянное + вопрос (-да-ни)' },
  { suffix: 'дач', glossRu: 'будущее / постоянное, отрицание (-да-ч)' },
  { suffix: 'да', glossRu: 'будущее / постоянное (-да)' },
  { suffix: 'нач', glossRu: 'прошедшее аорист, отрицание (-на-ч)' },
  { suffix: 'на', glossRu: 'прошедшее аорист (-на)' },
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
 * Strictly distinguishes attested literary paradigms from unverified heuristic suffix hypotheses.
 */
export function analyzeLezgiToken(surface: string): TokenMorphologyAnalysis {
  const norm = inspectAndNormalizeLezgiText(surface).searchForm;
  const lexicon = getLexicon();

  // 1. Personal pronoun paradigm (exact attested literary table)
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

  // 2. Copula / existential predicates (attested)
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

  // 3. Attested irregular/frequent locative & directional forms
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

  // 4. Strictly attested finite verb forms (no unverified stem × suffix cross-product)
  const attestedVerb = ATTESTED_VERB_FORMS[norm];
  if (attestedVerb) {
    return {
      surface,
      normalized: norm,
      root: attestedVerb.root,
      lemma: attestedVerb.masdar,
      translationRu: attestedVerb.translationRu,
      partOfSpeech: 'verb',
      tenseAspect: attestedVerb.tenseAspect,
      polarity: attestedVerb.polarity,
      interrogative: attestedVerb.interrogative,
      governsSubjectCase: attestedVerb.governsSubjectCase,
      affixes: [
        {
          affix: attestedVerb.affix,
          category: 'verb_tam',
          glossRu: attestedVerb.glossRu,
          verificationStatus: 'verified_literary',
        },
      ],
      sourceStatus: 'verified_paradigm',
    };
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

  // 6. Attested irregular plurals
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

  // 7. Heuristic plural noun suffix candidate (-лар / -яр / -ар / -ер) matched against dictionary stem.
  // Explicitly marked `heuristic_unverified` because Lezgi plural allomorphs are lexically conditioned.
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
              category: 'number_candidate',
              glossRu: `возможный суффикс множественного числа (-${plSuf}) — эвристика, требует проверки`,
              verificationStatus: 'heuristic_unverified',
            },
          ],
          sourceStatus: 'heuristic_inflected_candidate',
        };
      }
    }
  }

  // 8. Heuristic bare-stem case suffix candidate matched against dictionary stem.
  // Explicitly marked `heuristic_unverified` because Lezgi oblique stems vary lexically.
  for (const rule of HEURISTIC_CASE_SUFFIX_RULES) {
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
              category: 'case_candidate',
              glossRu: rule.glossRu,
              verificationStatus: 'heuristic_unverified',
            },
          ],
          sourceStatus: 'heuristic_inflected_candidate',
        };
      }
    }
  }

  // 9. Unknown token — heuristic suffix hypothesis explicitly marked unverified
  const heuristicAffixes: MorphologicalAffix[] = [];
  for (const ending of HEURISTIC_VERB_ENDINGS) {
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
    for (const rule of HEURISTIC_CASE_SUFFIX_RULES) {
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

interface ParsedSurfaceToken {
  leadingPunct: string;
  core: string;
  trailingPunct: string;
  endsClause: boolean;
}

function parseSurfaceTokensPreservingPunctuation(canonical: string): ParsedSurfaceToken[] {
  const parts = canonical.split(/\s+/).filter(Boolean);
  const out: ParsedSurfaceToken[] = [];
  for (const part of parts) {
    const m = part.match(
      /^([«»"“”„()[\]{}.,!?;:]*)([^«»"“”„()[\]{}.,!?;:]*(?:[^«»"“”„()[\]{}.,!?;:\s])?)([«»"“”„()[\]{}.,!?;:]*)$/
    );
    const leadingPunct = m?.[1] ?? '';
    const core = m?.[2] ?? part;
    const trailingPunct = m?.[3] ?? '';
    if (!core) continue;
    out.push({
      leadingPunct,
      core,
      trailingPunct,
      endsClause: /[,;.!?]/.test(trailingPunct),
    });
  }
  return out;
}

function preserveInitialCase(original: string, replacement: string, isClauseStart: boolean): string {
  const startsUpper =
    original.length > 0 &&
    original[0] === original[0]!.toUpperCase() &&
    original[0] !== original[0]!.toLowerCase();
  if (startsUpper || isClauseStart) {
    return replacement.charAt(0).toUpperCase() + replacement.slice(1);
  }
  return replacement;
}

/**
 * Full morphological + grammatical analysis & correction diagnostics for a Lezgi sentence.
 * - Splits multi-clause inputs so clauses never corrupt each other.
 * - Preserves valid OSV sentences (e.g., "Вун заз кӀанзава") when the required subject pronoun is present.
 * - Preserves punctuation and Unicode characters in `suggestedCorrection`.
 * - Never rewrites unknown tokens.
 */
export function analyzeLezgiSentence(input: string): SentenceMorphologyReport {
  const norm = inspectAndNormalizeLezgiText(input);
  const parsedTokens = parseSurfaceTokensPreservingPunctuation(norm.canonical);

  const tokens = parsedTokens.map((pt) => analyzeLezgiToken(pt.core));
  const diagnostics: GrammarDiagnostic[] = [];
  const correctedCores = parsedTokens.map((pt) => pt.core);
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

  // Partition token indices into clauses bounded by clause punctuation (`, ; . ! ?`)
  const clauses: number[][] = [];
  let currentClause: number[] = [];
  for (let i = 0; i < parsedTokens.length; i++) {
    currentClause.push(i);
    if (parsedTokens[i]!.endsClause) {
      clauses.push(currentClause);
      currentClause = [];
    }
  }
  if (currentClause.length > 0) {
    clauses.push(currentClause);
  }

  // Evaluate subject-verb case governance & numeral agreement independently per clause
  for (const clauseIndices of clauses) {
    const governingVerbIndices = clauseIndices.filter((idx) =>
      Boolean(tokens[idx]?.governsSubjectCase)
    );

    if (governingVerbIndices.length === 1) {
      const verbIdx = governingVerbIndices[0]!;
      const governingVerb = tokens[verbIdx]!;
      const requiredCase = governingVerb.governsSubjectCase!;

      const clausePronIndices = clauseIndices.filter(
        (idx) =>
          tokens[idx]?.partOfSpeech === 'pronoun' &&
          (tokens[idx]?.grammaticalCase === 'absolutive' ||
            tokens[idx]?.grammaticalCase === 'ergative' ||
            tokens[idx]?.grammaticalCase === 'dative')
      );

      // If the clause ALREADY contains a pronoun in the verb's required subject case
      // (e.g. OSV "Вун заз кӀанзава" or "Ам за кӀелзава"), any absolutive pronoun is
      // the grammatical object — never corrupt it!
      const hasRequiredSubjectPronoun = clausePronIndices.some(
        (idx) => tokens[idx]?.grammaticalCase === requiredCase
      );

      if (!hasRequiredSubjectPronoun && clausePronIndices.length === 1) {
        const subjIdx = clausePronIndices[0]!;
        const subjTok = tokens[subjIdx]!;
        const paradigm = subjTok.lemma
          ? PRONOUN_BY_LEMMA_AND_CASE[subjTok.lemma]
          : undefined;
        const expected = paradigm?.[requiredCase];

        if (expected && subjTok.grammaticalCase !== requiredCase) {
          const casedExpected = preserveInitialCase(
            subjTok.surface,
            expected,
            subjIdx === clauseIndices[0] && clauseIndices[0] === 0
          );
          correctedCores[subjIdx] = casedExpected;
          madeCorrection = true;

          if (requiredCase === 'ergative') {
            diagnostics.push({
              code: 'ERGATIVE_SUBJECT_REQUIRED',
              severity: 'error',
              token: subjTok.surface,
              messageRu: `Переходный глагол «${governingVerb.surface}» (${governingVerb.translationRu}) требует подлежащее в эргативном падеже: «${expected}» вместо «${subjTok.normalized}».`,
              suggestion: casedExpected,
              sourceRef: 'Haspelmath, A Grammar of Lezgian (Ch. 15); Урок 9 (Эргативный строй)',
            });
          } else if (requiredCase === 'dative') {
            diagnostics.push({
              code: 'DATIVE_SUBJECT_REQUIRED',
              severity: 'error',
              token: subjTok.surface,
              messageRu: `Глагол состояния/восприятия «${governingVerb.surface}» (${governingVerb.translationRu}) требует субъект в дательном падеже: «${expected}» вместо «${subjTok.normalized}».`,
              suggestion: casedExpected,
              sourceRef: 'Haspelmath, A Grammar of Lezgian (Ch. 15); Урок 7 (Заз / Ваз)',
            });
          } else if (requiredCase === 'absolutive') {
            diagnostics.push({
              code: 'ABSOLUTIVE_SUBJECT_REQUIRED',
              severity: 'error',
              token: subjTok.surface,
              messageRu: `Непереходный глагол «${governingVerb.surface}» (${governingVerb.translationRu}) требует подлежащее в абсолютном падеже: «${expected}» вместо «${subjTok.normalized}».`,
              suggestion: casedExpected,
              sourceRef: 'Haspelmath, A Grammar of Lezgian (Ch. 15); Урок 8 (Глаголы движения)',
            });
          }
        }
      }

      // SOV order hint only within a 3+ word single clause where the verb is not clause-final
      const lastClauseIdx = clauseIndices[clauseIndices.length - 1]!;
      if (clauseIndices.length >= 3 && verbIdx < lastClauseIdx) {
        diagnostics.push({
          code: 'WORD_ORDER_SOV_HINT',
          severity: 'hint',
          token: governingVerb.surface,
          messageRu: `В нейтральном лезгинском предложении порядок слов SOV — глагол «${governingVerb.surface}» обычно ставится в самом конце фразы.`,
          sourceRef: 'Haspelmath, A Grammar of Lezgian (Ch. 16)',
        });
      }
    }

    // Numeral + plural noun agreement within the clause (nouns after numerals stay singular)
    for (let pos = 0; pos + 1 < clauseIndices.length; pos++) {
      const i = clauseIndices[pos]!;
      const nextIdx = clauseIndices[pos + 1]!;
      const cur = tokens[i]!;
      const next = tokens[nextIdx]!;
      if (cur.partOfSpeech === 'numeral' && next.number === 'plural' && next.lemma) {
        correctedCores[nextIdx] = next.lemma;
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
  }

  const unknownTokens = tokens
    .filter((t) => t.sourceStatus === 'unknown_token')
    .map((t) => t.surface);

  const rebuiltSentence = parsedTokens
    .map(
      (pt, idx) =>
        `${pt.leadingPunct}${correctedCores[idx] ?? pt.core}${pt.trailingPunct}`
    )
    .join(' ');

  return {
    raw: norm.raw,
    canonical: norm.canonical,
    tokens,
    palochkaIssues: norm.palochkaIssues,
    mixedScriptIssues: norm.mixedScriptIssues,
    diagnostics,
    suggestedCorrection: madeCorrection ? rebuiltSentence : null,
    unknownTokens,
  };
}
