const PALOCHKA = 'Ӏ';

/**
 * Normalizes text for ML tokenization:
 * - Applies Unicode NFC normalization (handles macOS/iOS NFD decomposed Cyrillic й/ё)
 * - Context-aware Lezgi palochka normalization ONLY after ejective bases [КкПпТтЦцЧч]
 * - Preserves digits ("10"), English ("Hello"), and Azerbaijani Latin letters
 * - Keeps canonical U+04C0 Palochka (Ӏ) after `.toLowerCase()`
 */
export function normalizeMlText(input: string): string {
  return input
    .normalize('NFC')
    .trim()
    .replace(/\u0301/g, '') // strip combining acute accent marks
    .replace(/\u04CF/g, PALOCHKA)
    .replace(/([КкПпТтЦцЧч])[1Iil|Іі]/g, `$1${PALOCHKA}`)
    .toLowerCase()
    .replace(/\u04CF/g, PALOCHKA) // keep canonical U+04C0 palochka after toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[«»"“”„()[\]{}.,!?;:—–-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Tokenizes normalized text into words.
 */
export function tokenizeMlWords(input: string): string[] {
  const norm = normalizeMlText(input);
  if (!norm) return [];
  return norm.split(' ').filter((t) => t.length > 0);
}

const RU_LIGHT_STOPWORDS = new Set([
  'и',
  'в',
  'во',
  'на',
  'к',
  'ко',
  'по',
  'из',
  'за',
  'о',
  'об',
  'обо',
  'от',
  'до',
  'же',
  'ли',
  'бы',
]);

export function isLightRussianPreposition(token: string): boolean {
  return RU_LIGHT_STOPWORDS.has(token);
}

/**
 * Extracts character n-grams (n = 2, 3, 4) + word token features for neural subword encoding.
 * Captures morphological stems across Russian cases/conjugations and Lezgi ergative/plural suffixes.
 */
export function extractSubwordFeatures(text: string): Map<string, number> {
  const counts = new Map<string, number>();
  const tokens = tokenizeMlWords(text);

  for (const tok of tokens) {
    const wordKey = `w:${tok}`;
    counts.set(wordKey, (counts.get(wordKey) ?? 0) + 1.35);

    const padded = `<${tok}>`;
    for (let n = 2; n <= 4; n++) {
      if (padded.length < n) continue;
      for (let i = 0; i <= padded.length - n; i++) {
        const gram = padded.slice(i, i + n);
        counts.set(gram, (counts.get(gram) ?? 0) + 1);
      }
    }
  }

  // Add token-pair bigrams so multi-word idioms carry structural signal
  for (let i = 0; i + 1 < tokens.length; i++) {
    const bg = `b:${tokens[i]}_${tokens[i + 1]}`;
    counts.set(bg, (counts.get(bg) ?? 0) + 1.15);
  }

  return counts;
}
