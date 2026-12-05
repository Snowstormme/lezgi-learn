import { normalizeMlText } from '@/features/ai/ml-text';

const RU_UNITS = ['', 'один', 'два', 'три', 'четыре', 'пять', 'шесть', 'семь', 'восемь', 'девять'];
const RU_TEENS = [
  'десять',
  'одиннадцать',
  'двенадцать',
  'тринадцать',
  'четырнадцать',
  'пятнадцать',
  'шестнадцать',
  'семнадцать',
  'восемнадцать',
  'девятнадцать',
];
const RU_TENS = ['', '', 'двадцать', 'тридцать', 'сорок', 'пятьдесят', 'шестьдесят', 'семьдесят', 'восемьдесят', 'девяносто'];
const RU_HUNDREDS = ['', 'сто', 'двести', 'триста', 'четыреста', 'пятьсот', 'шестьсот', 'семьсот', 'восемьсот', 'девятьсот'];

const LEZ_1_TO_19: Record<number, { lez: string; tr: string }> = {
  1: { lez: 'сад', tr: 'са́д' },
  2: { lez: 'кьвед', tr: 'кьве́д' },
  3: { lez: 'пуд', tr: 'пу́д' },
  4: { lez: 'кьуд', tr: 'кьу́д' },
  5: { lez: 'вад', tr: 'ва́д' },
  6: { lez: 'ругуд', tr: 'ругу́д' },
  7: { lez: 'ирид', tr: 'ири́д' },
  8: { lez: 'муьжуьд', tr: 'муьжуь́д' },
  9: { lez: 'кӀуьд', tr: 'кӀуь́д' },
  10: { lez: 'цӀуд', tr: 'цӀу́д' },
  11: { lez: 'цӀусад', tr: 'цӀуса́д' },
  12: { lez: 'цӀикьвед', tr: 'цӀикьве́д' },
  13: { lez: 'цӀипуд', tr: 'цӀипу́д' },
  14: { lez: 'цӀикьуд', tr: 'цӀикьу́д' },
  15: { lez: 'цӀувад', tr: 'цӀува́д' },
  16: { lez: 'цӀуругуд', tr: 'цӀуругу́д' },
  17: { lez: 'цӀерид', tr: 'цӀери́д' },
  18: { lez: 'цӀемуьжуьд', tr: 'цӀемуьжуь́д' },
  19: { lez: 'цӀекӀуьд', tr: 'цӀекӀуь́д' },
};

const LEZ_TWENTIES: Record<number, { base: string; baseTr: string; link: string; linkTr: string }> = {
  20: { base: 'къад', baseTr: 'къа́д', link: 'къанни', linkTr: 'къанни́' },
  40: { base: 'яхцӀур', baseTr: 'яхцӀу́р', link: 'яхцӀурни', linkTr: 'яхцӀурни́' },
  60: { base: 'пудкъад', baseTr: 'пудкъа́д', link: 'пудкъанни', linkTr: 'пудкъанни́' },
  80: { base: 'кьудкъад', baseTr: 'кьудкъа́д', link: 'кьудкъанни', linkTr: 'кьудкъанни́' },
};

const LEZ_HUNDRED_PREFIX: Record<number, { p: string; tr: string }> = {
  1: { p: '', tr: '' },
  2: { p: 'кьве ', tr: 'кьве ' },
  3: { p: 'пуд ', tr: 'пуд ' },
  4: { p: 'кьуд ', tr: 'кьуд ' },
  5: { p: 'вад ', tr: 'вад ' },
  6: { p: 'ругуд ', tr: 'ругуд ' },
  7: { p: 'ирид ', tr: 'ирид ' },
  8: { p: 'муьжуьд ', tr: 'муьжуьд ' },
  9: { p: 'кӀуьд ', tr: 'кӀуьд ' },
};

export interface NumeralEntry {
  value: number;
  ruWord: string;
  ruFull: string;
  lez: string;
  transcriptionRu: string;
}

export function formatRussianNumeral(n: number): string {
  if (n === 1000) return 'тысяча';
  const parts: string[] = [];
  const h = Math.floor(n / 100);
  const rem = n % 100;
  if (h > 0) parts.push(RU_HUNDREDS[h]);
  if (rem >= 20) {
    parts.push(RU_TENS[Math.floor(rem / 10)]);
    if (rem % 10 > 0) parts.push(RU_UNITS[rem % 10]);
  } else if (rem >= 10) {
    parts.push(RU_TEENS[rem - 10]);
  } else if (rem > 0) {
    parts.push(RU_UNITS[rem]);
  }
  return parts.join(' ');
}

function formatLezUnder100(n: number): { lez: string; tr: string } {
  if (n <= 19) return LEZ_1_TO_19[n];
  const base = Math.floor(n / 20) * 20;
  const rem = n - base;
  const b = LEZ_TWENTIES[base];
  if (rem === 0) return { lez: b.base, tr: b.baseTr };
  const r = LEZ_1_TO_19[rem];
  return { lez: `${b.link} ${r.lez}`, tr: `${b.linkTr} ${r.tr}` };
}

export function formatLezgiNumeral(n: number): { lez: string; tr: string } {
  if (n === 1000) return { lez: 'агъзур', tr: 'агъзу́р' };
  if (n < 100) return formatLezUnder100(n);
  const h = Math.floor(n / 100);
  const rem = n % 100;
  const pref = LEZ_HUNDRED_PREFIX[h];
  if (rem === 0) {
    return { lez: `${pref.p}виш`, tr: `${pref.tr}ви́ш` };
  }
  const tail = formatLezUnder100(rem);
  return {
    lez: `${pref.p}вишни ${tail.lez}`,
    tr: `${pref.tr}вишни́ ${tail.tr}`,
  };
}

let cachedRuLookup: Map<string, NumeralEntry> | null = null;
let cachedLezLookup: Map<string, NumeralEntry> | null = null;

function ensureNumeralMaps() {
  if (cachedRuLookup && cachedLezLookup) return;
  cachedRuLookup = new Map();
  cachedLezLookup = new Map();

  for (let n = 1; n <= 1000; n++) {
    const ruWord = formatRussianNumeral(n);
    const { lez, tr } = formatLezgiNumeral(n);
    const entry: NumeralEntry = {
      value: n,
      ruWord,
      ruFull: `${n} — ${ruWord}`,
      lez,
      transcriptionRu: tr,
    };
    cachedRuLookup.set(String(n), entry);
    cachedRuLookup.set(normalizeMlText(ruWord), entry);
    cachedLezLookup.set(normalizeMlText(lez), entry);
    if (n === 8) {
      cachedLezLookup.set(normalizeMlText('мужьуьд'), entry);
    }
    if (n === 100) {
      cachedLezLookup.set(normalizeMlText('са виш'), entry);
    }
  }
}

export function lookupNumeralByQuery(
  query: string,
  direction: 'ru_to_lez' | 'lez_to_ru'
): NumeralEntry | null {
  const norm = normalizeMlText(query);
  if (!norm) return null;
  ensureNumeralMaps();
  return direction === 'ru_to_lez'
    ? cachedRuLookup!.get(norm) ?? null
    : cachedLezLookup!.get(norm) ?? null;
}
