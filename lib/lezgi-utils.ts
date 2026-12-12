/**
 * Lezgi orthography utilities.
 *
 * In standard Cyrillic Lezgi orthography, the ejectives and aspiration contrasts
 * use the Cyrillic letter Palochka:
 * - Uppercase: Ӏ (U+04C0)
 * - Lowercase: ӏ (U+04CF)
 *
 * In everyday typing (and non-specialized keyboards), speakers and learners
 * frequently substitute:
 * - Latin capital 'I' (U+0049)
 * - Latin small 'l' (U+006C)
 * - Digit '1' (U+0031)
 * - Vertical bar '|' (U+007C)
 * - Ukrainian/Belarusian 'І' (U+0406) or 'і' (U+0456)
 */

export const CANONICAL_PALOCHKA = 'Ӏ'; // U+04C0 (Standard uppercase/caseless Cyrillic Palochka used in Lezgi print)

/**
 * Normalizes canonical Lezgi text for storage in the database / seed pipeline.
 * Replaces lowercase palochka (U+04CF), Ukrainian І/і, vertical bar |, digit 1, or Latin I/l
 * immediately following a Cyrillic consonant with canonical U+04C0 `Ӏ`.
 */
export function normalizeLezgiOrthography(input: string): string {
  return input
    .normalize('NFC')
    .replace(/\u04CF/g, CANONICAL_PALOCHKA)
    .replace(/([КкПпТтЦцЧч])[1Iil|Іі]/g, `$1${CANONICAL_PALOCHKA}`)
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Builds a canonical lowercased lookup/search form for Lezgi text:
 * - NFC-normalized
 * - Context-aware palochka normalization ONLY after ejective bases [КкПпТтЦцЧч]
 * - Preserves digits (e.g. "10"), English Latin ("Hello"), and Azerbaijani Latin
 * - Preserves canonical U+04C0 Palochka `Ӏ` after `.toLowerCase()` (prevents U+04CF drift)
 * - Does not mutate the caller's original string
 */
export function toCanonicalLezgiSearchForm(input: string): string {
  return normalizeLezgiOrthography(input)
    .replace(/\u0301/g, '')
    .toLowerCase()
    .replace(/\u04CF/g, CANONICAL_PALOCHKA);
}

/**
 * Builds a punctuation-stripped, whitespace-collapsed lookup form for Lezgi dictionary
 * search & cross-layer matching (FINDING-01).
 * Matches `inspectAndNormalizeLezgiText(input).searchForm`, `normalizeMlText(input)`,
 * and SQL `public.normalize_lezgi_answer(input)` on punctuation and whitespace.
 */
export function normalizeLezgiForSearch(input: string): string {
  return toCanonicalLezgiSearchForm(input)
    .replace(/[.,!?;:"'«»()[\]—–-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Normalizes a learner's answer in `word_input` exercises so they aren't penalized
 * for typing `1`, `I`, `l`, or `|` after ejective consonants instead of `Ӏ`,
 * or for casing/NFC-NFD/punctuation differences — while preserving digits and non-Lezgi Latin.
 */
export function normalizeLezgiInputForComparison(input: string): string {
  return toCanonicalLezgiSearchForm(input)
    .replace(/[.,!?;:"'«»()[\]]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Checks whether a user's input matches any of the accepted Lezgi answers.
 */
export function isLezgiAnswerCorrect(
  userInput: string,
  acceptedAnswers: string[]
): boolean {
  const candidate = normalizeLezgiInputForComparison(userInput);
  if (!candidate) return false;

  return acceptedAnswers.some(
    (answer) => normalizeLezgiInputForComparison(answer) === candidate
  );
}

/**
 * Normalizes a Russian phrase or word for fast lookup in `verified_phrases` and `words`.
 */
export function normalizeRussianForLookup(input: string): string {
  return input
    .normalize('NFC')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[.,!?;:"'«»()[\]—–-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Locale-aware Azerbaijani lookup normalizer (FINDING-03).
 *
 * Scoped EXCLUSIVELY to Azerbaijani text — NEVER apply globally to Lezgi, Russian, or English:
 * - Applies Unicode NFC first
 * - Maps dotted capital `İ` (U+0130) -> `i` (U+0069) WITHOUT leaking U+0307 combining dot above
 * - Maps dotless capital `I` (U+0049) -> dotless lowercase `ı` (U+0131)
 * - Preserves `i`, `ı`, `ə`, `ş`, `ç`, `ğ`, `ö`, `ü` and never mutates the caller's original string
 */
export function normalizeAzerbaijaniForLookup(input: string): string {
  const nfc = input.normalize('NFC');
  // Explicit Turkic/Azerbaijani dotted/dotless I mapping before locale lowercasing
  // guarantees deterministic behavior even in runtimes with minimal ICU data.
  const azCaseFolded = nfc
    .replace(/\u0130/g, 'i')
    .replace(/I/g, '\u0131')
    .toLocaleLowerCase('az')
    .replace(/i\u0307/g, 'i');

  return azCaseFolded
    .replace(/[.,!?;:"'«»()[\]—–-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

