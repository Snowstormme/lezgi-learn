import {
  LEZGI_ALPHABET,
  LEZGI_DIGRAPH_KEYS,
  type LezgiAlphabetLetter,
} from '@/features/dictionary/lezgi-alphabet';
import { CANONICAL_PALOCHKA } from '@/lib/lezgi-utils';

export interface PalochkaVariantIssue {
  token: string;
  foundChar: string;
  suggestedToken: string;
}

export interface MixedScriptIssue {
  token: string;
  latinChars: string[];
  cyrillicChars: string[];
}

export interface NormalizedLezgiText {
  /** Exact untouched original input (preserves dialectal & orthographic variants) */
  raw: string;
  /** NFC-normalized form with canonical Palochka U+04C0 (Ӏ) */
  canonical: string;
  /** Lowercased search form preserving canonical Palochka U+04C0 (Ӏ) */
  searchForm: string;
  /** True if any non-canonical palochka substitution was normalized */
  hadPalochkaSubstitution: boolean;
  palochkaIssues: PalochkaVariantIssue[];
  /** Tokens mixing Latin and Cyrillic letters (excluding palochka lookalikes I/l after ejectives) */
  mixedScriptIssues: MixedScriptIssue[];
  /** Unique Lezgi digraphs found in the text */
  digraphs: string[];
}

export interface PhoneticUnit {
  grapheme: string;
  ipa: string;
  isLezgiSpecial: boolean;
  soundHintRu: string;
}

export interface PhoneticBreakdown {
  raw: string;
  canonical: string;
  ipaApprox: string;
  units: PhoneticUnit[];
  specialSoundsUsed: string[];
}

const PALOCHKA_SUBSTITUTION_RE = /([КкПпТтЦцЧч])([1Iil|Іі\u04CF])/g;
const CYRILLIC_RE = /[А-Яа-яЁёӀӏ]/;
const LATIN_RE = /[A-Za-z]/;

const ALPHABET_BY_KEY = new Map<string, LezgiAlphabetLetter>(
  LEZGI_ALPHABET.map((entry) => [entry.key, entry])
);

/**
 * Safe Unicode normalizer for Lezgi text:
 * - Preserves original raw string
 * - Normalizes NFC + canonical Palochka U+04C0 (Ӏ) after ejective bases
 * - Builds search form without destroying Lezgi digraphs or dialectal spellings
 * - Detects non-canonical palochka variants & Cyrillic/Latin homoglyph mixing
 */
export function inspectAndNormalizeLezgiText(input: string): NormalizedLezgiText {
  const raw = input;
  const nfc = input.normalize('NFC');
  const palochkaIssues: PalochkaVariantIssue[] = [];
  const mixedScriptIssues: MixedScriptIssue[] = [];

  const tokens = nfc
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(Boolean);

  for (const tok of tokens) {
    PALOCHKA_SUBSTITUTION_RE.lastIndex = 0;
    const suggestedToken = tok.replace(
      PALOCHKA_SUBSTITUTION_RE,
      `$1${CANONICAL_PALOCHKA}`
    );
    PALOCHKA_SUBSTITUTION_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = PALOCHKA_SUBSTITUTION_RE.exec(tok)) !== null) {
      palochkaIssues.push({
        token: tok,
        foundChar: m[2] ?? '',
        suggestedToken,
      });
    }

    const cleanedAfterPalochka = tok.replace(
      PALOCHKA_SUBSTITUTION_RE,
      `$1${CANONICAL_PALOCHKA}`
    );
    if (CYRILLIC_RE.test(cleanedAfterPalochka) && LATIN_RE.test(cleanedAfterPalochka)) {
      const lat = Array.from(
        new Set(cleanedAfterPalochka.match(/[A-Za-z]/g) ?? [])
      );
      const cyr = Array.from(
        new Set(cleanedAfterPalochka.match(/[А-Яа-яЁёӀ]/g) ?? [])
      );
      mixedScriptIssues.push({
        token: tok,
        latinChars: lat,
        cyrillicChars: cyr,
      });
    }
  }

  const canonical = nfc
    .replace(/\u04CF/g, CANONICAL_PALOCHKA)
    .replace(PALOCHKA_SUBSTITUTION_RE, `$1${CANONICAL_PALOCHKA}`)
    .replace(/\s+/g, ' ')
    .trim();

  const searchForm = canonical
    .replace(/\u0301/g, '')
    .toLowerCase()
    .replace(/\u04CF/g, CANONICAL_PALOCHKA)
    .replace(/ё/g, 'е')
    .replace(/[«»"“”„()[\]{}.,!?;:—–-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const digraphSet = new Set<string>();
  for (const d of LEZGI_DIGRAPH_KEYS) {
    if (searchForm.includes(d)) {
      digraphSet.add(d);
    }
  }

  return {
    raw,
    canonical,
    searchForm,
    hadPalochkaSubstitution: palochkaIssues.length > 0 || nfc.includes('\u04CF'),
    palochkaIssues,
    mixedScriptIssues,
    digraphs: Array.from(digraphSet),
  };
}

/**
 * Segments a Lezgi word or phrase into official 45-letter graphemes (prioritizing 12 digraphs)
 * and builds an approximate IPA + phonetic pronunciation guide.
 */
export function buildLezgiPhoneticBreakdown(input: string): PhoneticBreakdown {
  const norm = inspectAndNormalizeLezgiText(input);
  const low = norm.canonical
    .replace(/\u0301/g, '')
    .toLowerCase()
    .replace(/\u04CF/g, CANONICAL_PALOCHKA);

  const units: PhoneticUnit[] = [];
  const ipaParts: string[] = [];
  const specialSet = new Set<string>();

  let i = 0;
  while (i < low.length) {
    const ch = low[i]!;
    if (/\s/.test(ch)) {
      ipaParts.push(' ');
      i++;
      continue;
    }

    const two = low.slice(i, i + 2);
    const digraphEntry = two.length === 2 ? ALPHABET_BY_KEY.get(two) : undefined;
    if (digraphEntry && digraphEntry.isLezgiSpecial) {
      units.push({
        grapheme: digraphEntry.lower,
        ipa: digraphEntry.ipa,
        isLezgiSpecial: true,
        soundHintRu: digraphEntry.soundHintRu,
      });
      specialSet.add(digraphEntry.upper);
      const primaryIpa = digraphEntry.ipa.split('~')[0]?.replace(/\//g, '').trim() ?? digraphEntry.lower;
      ipaParts.push(primaryIpa);
      i += 2;
      continue;
    }

    const singleEntry = ALPHABET_BY_KEY.get(ch);
    if (singleEntry) {
      units.push({
        grapheme: singleEntry.lower,
        ipa: singleEntry.ipa,
        isLezgiSpecial: false,
        soundHintRu: singleEntry.soundHintRu,
      });
      const primaryIpa = singleEntry.ipa.split('~')[0]?.replace(/\//g, '').trim() ?? '';
      if (primaryIpa && primaryIpa !== '—') {
        ipaParts.push(primaryIpa);
      }
    }
    i++;
  }

  return {
    raw: norm.raw,
    canonical: norm.canonical,
    ipaApprox: `/${ipaParts.join('').replace(/\s+/g, ' ').trim()}/`,
    units,
    specialSoundsUsed: Array.from(specialSet),
  };
}
