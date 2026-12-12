/**
 * Polite, reproducible extractor for Russian Wiktionary (CC BY-SA 4.0) Lezgi lemmas.
 * Uses only the official MediaWiki Action API (https://ru.wiktionary.org/w/api.php).
 * Deduplicates strictly against the existing main dictionary (1,737 entries) using
 * canonical Lezgi normalization (NFC + U+04C0 palochka + punctuation stripping).
 *
 * Run: npx tsx scripts/extract-ruwikt-ai-dictionary.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import { loadAndValidateContentBundle } from '../content/loader';
import {
  aiDictionaryBatchFileSchema,
  validateAiDictionaryIntegrity,
  type AiDictionaryEntry,
  type AiDictionaryPartOfSpeech,
  type AiDictionaryTheme,
} from '../content/ai-dictionary/schema';
import {
  normalizeLezgiForSearch,
  normalizeLezgiOrthography,
  toCanonicalLezgiSearchForm,
} from '../lib/lezgi-utils';

const API_URL = 'https://ru.wiktionary.org/w/api.php';
const HEADERS = {
  'User-Agent':
    'LezgiLearnResearchBot/1.0 (https://github.com/Snowstormme/lezgi-learn; CC-BY-SA-4.0)',
};

const TARGET_BATCH_SIZE = 450;

const POS_CATEGORIES: Array<{
  title: string;
  pos: AiDictionaryPartOfSpeech;
  priority: number;
}> = [
  { title: 'Категория:Лезгинские глаголы', pos: 'verb', priority: 1 },
  { title: 'Категория:Лезгинские местоимения', pos: 'pronoun', priority: 1 },
  { title: 'Категория:Лезгинские наречия', pos: 'adverb', priority: 1 },
  { title: 'Категория:Лезгинские прилагательные', pos: 'adjective', priority: 2 },
  { title: 'Категория:Лезгинские союзы', pos: 'conjunction', priority: 2 },
  { title: 'Категория:Лезгинские числительные', pos: 'numeral', priority: 2 },
  { title: 'Категория:Устойчивые сочетания/lez', pos: 'phrase', priority: 3 },
  { title: 'Категория:Лезгинские существительные', pos: 'noun', priority: 3 },
];

async function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchCategoryMembers(
  cmtitle: string,
  cmtype: 'page' | 'subcat' = 'page'
): Promise<string[]> {
  const results: string[] = [];
  let cmcontinue: string | undefined;

  while (true) {
    const params = new URLSearchParams({
      action: 'query',
      list: 'categorymembers',
      cmtitle,
      cmtype,
      cmlimit: '500',
      format: 'json',
    });
    if (cmtype === 'page') params.set('cmnamespace', '0');
    if (cmcontinue) params.set('cmcontinue', cmcontinue);

    const res = await fetch(`${API_URL}?${params.toString()}`, {
      headers: HEADERS,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} fetching category ${cmtitle}`);
    }
    const data = (await res.json()) as {
      query?: { categorymembers?: Array<{ title: string }> };
      continue?: { cmcontinue?: string };
    };
    for (const m of data.query?.categorymembers ?? []) {
      results.push(m.title);
    }
    cmcontinue = data.continue?.cmcontinue;
    if (!cmcontinue) break;
    await sleep(150);
  }
  return results;
}

async function fetchPageContents(
  titles: string[]
): Promise<Map<string, string>> {
  const contentMap = new Map<string, string>();
  const batchSize = 50;

  for (let i = 0; i < titles.length; i += batchSize) {
    const chunk = titles.slice(i, i + batchSize);
    const params = new URLSearchParams({
      action: 'query',
      prop: 'revisions',
      rvprop: 'content',
      rvslots: 'main',
      titles: chunk.join('|'),
      format: 'json',
    });
    const res = await fetch(`${API_URL}?${params.toString()}`, {
      headers: HEADERS,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} fetching revisions batch ${i}`);
    }
    const data = (await res.json()) as {
      query?: {
        pages?: Record<
          string,
          {
            title?: string;
            revisions?: Array<{ slots?: { main?: { '*'?: string } } }>;
          }
        >;
      };
    };
    for (const page of Object.values(data.query?.pages ?? {})) {
      const title = page.title;
      const text = page.revisions?.[0]?.slots?.main?.['*'];
      if (title && text) {
        contentMap.set(title, text);
      }
    }
    await sleep(180);
  }
  return contentMap;
}

function extractLezgiSection(wikitext: string): string | null {
  const startMatch = wikitext.match(/=\s*\{\{-lez-\}\}\s*=/);
  if (!startMatch || startMatch.index === undefined) return null;
  const start = startMatch.index;
  const rest = wikitext.slice(start + startMatch[0].length);
  const nextLangMatch = rest.match(/\n=\s*\{\{-[a-z0-9-]+-\}\}\s*=/i);
  return nextLangMatch && nextLangMatch.index !== undefined
    ? rest.slice(0, nextLangMatch.index)
    : rest;
}

function cleanWikiMarkup(raw: string): string {
  let text = raw;
  // Remove HTML comments
  text = text.replace(/<!--[\s\S]*?-->/g, '');
  // Remove example templates (parsed separately)
  text = text.replace(/\{\{пример\|[\s\S]*?\}\}/gi, '');
  // Remove empty/metadata templates
  text = text.replace(/\{\{помета\.?\|[^}]*\}\}/gi, '');
  text = text.replace(/\{\{(?:семантика|илл|improve|длина слова|Категория)[^}]*\}\}/gi, '');
  // Convert {{выдел|...}} or {{итд}} or simple label templates
  text = text.replace(/\{\{выдел\|([^}|]+)[^}]*\}\}/gi, '$1');
  // Replace [[target|label]] -> label, [[target#anchor|label]] -> label, [[word]] -> word
  text = text.replace(/\[\[(?:[^\]|]+\|)?([^\]]+)\]\]/g, '$1');
  // Remove remaining templates like {{перен.|lez}}, {{устар.|lez}}, {{разг.|lez}}
  text = text.replace(/\{\{[^}]+\}\}/g, '');
  // Strip bold/italic wiki quotes
  text = text.replace(/'{2,5}/g, '');
  // Remove HTML tags
  text = text.replace(/<[^>]+>/g, '');
  // Collapse whitespace and trim stray punctuation
  text = text.replace(/\s+/g, ' ').trim();
  text = text.replace(/^[,;:\-—–\s]+|[,;:\s]+$/g, '').trim();
  return text;
}

function extractExamples(
  lezSection: string
): Array<{ sentence_lez: string; translation_ru: string | null }> {
  const examples: Array<{ sentence_lez: string; translation_ru: string | null }> = [];
  const regex = /\{\{пример\|([^}]*)\}\}/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(lezSection)) !== null) {
    const inner = match[1];
    const parts = inner.split('|');
    const rawSentence = parts[0] ?? '';
    const sentence = cleanWikiMarkup(rawSentence);
    if (!sentence || sentence.length < 3) continue;

    let translationRu: string | null = null;
    for (const part of parts.slice(1)) {
      const m = part.match(/^\s*перевод\s*=\s*(.+)$/i);
      if (m) {
        const cleaned = cleanWikiMarkup(m[1]);
        if (cleaned) translationRu = cleaned;
      }
    }
    examples.push({
      sentence_lez: normalizeLezgiOrthography(sentence).normalize('NFC'),
      translation_ru: translationRu,
    });
    if (examples.length >= 2) break;
  }
  return examples;
}

function extractSynonyms(lezSection: string): string[] {
  const synMatch = lezSection.match(
    /={3,4}\s*Синонимы\s*={3,4}([\s\S]*?)(?:\n={2,4}\s|$)/i
  );
  if (!synMatch) return [];
  const block = synMatch[1];
  const syns: string[] = [];
  const linkRegex = /\[\[(?:[^\]|#]+#[^\]|]+\|)?([^\]|#]+)\]\]/g;
  let m: RegExpExecArray | null;
  while ((m = linkRegex.exec(block)) !== null) {
    const candidate = m[1].trim();
    if (
      candidate &&
      candidate.length >= 2 &&
      !/^[?—–-]+$/.test(candidate) &&
      !syns.includes(candidate)
    ) {
      syns.push(normalizeLezgiOrthography(candidate).normalize('NFC'));
    }
    if (syns.length >= 5) break;
  }
  return syns;
}

function extractDialect(lezSection: string): string | null {
  const lower = lezSection.toLowerCase();
  if (lower.includes('кюринск')) return 'кюринский';
  if (lower.includes('самурск')) return 'самурский';
  if (lower.includes('кубинск')) return 'кубинский';
  if (lower.includes('ахтынск')) return 'ахтынский';
  if (lower.includes('яркинск')) return 'яркинский';
  if (lower.includes('микрахск')) return 'микрахский';
  return null;
}

function classifyTheme(
  pos: AiDictionaryPartOfSpeech,
  translationRu: string,
  allGlosses: string,
  categoriesText: string
): AiDictionaryTheme {
  const cleanedCats = categoriesText
    .replace(/\{\{Категория\|/gi, ' ')
    .replace(/язык\s*=\s*lez/gi, ' ')
    .replace(/[|}]/g, ' ');
  const blob = `${translationRu} ${allGlosses} ${cleanedCats}`.toLowerCase();

  if (pos === 'pronoun' || pos === 'conjunction' || pos === 'particle' || pos === 'adverb') {
    return 'grammar_function';
  }
  if (pos === 'verb') {
    return 'actions_verbs';
  }
  if (pos === 'adjective') {
    return 'qualities_adjectives';
  }
  if (
    /(?:^|[^а-яё])(родств|семья|семейн|мать|отец|брат|сестр|сын|дочь|муж|жен|дяд|тёт|дед|бабуш|невест|зять|человек|люди|ребён|девоч|мальч|друг|сосед|професс|учител|врач|мастер|садовник|портн|пастух|воин|гость|хозяин|царь|король)/.test(
      blob
    )
  ) {
    return 'family_people';
  }
  if (
    /(?:^|[^а-яё])(еда|пища|напит|фрукт|овощ|мяс|хлеб|молок|сыр|масл|суп|каш|ягод|орех|мёд|мед\b|соль|сахар|мука|яйц|чай|вино|рыб|блюд|кулинар|виноград|яблок|груш|лук|чеснок|перец|капуст|картоф|арбуз|дын|гранат|инжир|слив|вишн|абрикос|персик|тыкв|огурц|помидор)/.test(
      blob
    )
  ) {
    return 'food_drink';
  }
  if (
    /(?:^|[^а-яё])(природ|животн|птиц|насеком|растен|дерев|цвет[окаиу]|гор[аыуе]|рек[аиуе]|лес|вод[аыуе]|земл|неб[оа]|солнц|лун[аы]|звезд|ветер|дожд|снег|погод|море|озер|камен|почв|трав|лист|ветк|корень|плод|звер|зме|волк|лис|медвед|орёл|сокол|конь|лошад|овц|коз|коров|собак|кошк|свинь|бык|верблюд|осёл|заяц|мыш|фиалк|лагун|туман|облак|молн|гром)/.test(
      blob
    )
  ) {
    return 'nature_animals';
  }
  if (
    /(?:^|[^а-яё])(дом|комнат|двор|крыш|стен|окн|двер|пол[ау]?|потолок|стол|стул|кроват|посуд|одежд|обув|инструмент|вещ|быт|хозяйств|ковёр|подушк|одеял|нож|ложк|чашк|котёл|печь|очаг|огонь|ключ|замок|мешок|верёвк|игл|нитк|мыл|зеркал|весы|циркуль|молот|топор|пила|лопат|ведро|кувшин|тарелк|шапк|рубашк|плать|сапог|ботинк)/.test(
      blob
    )
  ) {
    return 'household_everyday';
  }
  if (
    /(?:^|[^а-яё])(техник|наук|компьютер|интернет|телефон|машин|транспорт|электрич|медицин|экономик|финанс|банк|государств|политик|абонент|газет|радио|фильм|театр|школ|университет|математик|физик|хими|астроном|географ|истор|бизнес|информац|алфавит|грамматик|диалект|словарь|книг|письм|журнал|поезд|самолёт|корабл|завод|фабрик)/.test(
      blob
    )
  ) {
    return 'modern_tech';
  }
  if (
    /(?:^|[^а-яё])(чувств|эмоц|мысл|ум|разум|душа|время|полноч|вечер|утро|день|ночь|жизнь|смерт|правд|ложь|добр|зло|сил|слаб|мир|войн|закон|прав|свобод|честь|совест|любов|дружб|страх|радост|печал|гнев|труд|работ|цель|смысл|понят|обществ|культур|язык|слово|речь|религ|традиц|судьб|велик|красот|мудрост|счасть|горе|боль|здоров|болезн|судорог|вселенн|свет)/.test(
      blob
    )
  ) {
    return 'abstract_society';
  }
  return 'general';
}

function parseEntryFromWikitext(
  title: string,
  wikitext: string,
  pos: AiDictionaryPartOfSpeech,
  retrievedAt: string
): Omit<AiDictionaryEntry, 'id'> | null {
  // Skip titles that look like affixes, punctuation-only, or non-Cyrillic
  if (/^[-–—]|[-–—]$/.test(title)) return null;
  if (!/[А-Яа-яЁёӀӏ]/.test(title)) return null;
  // Skip multi-word entries unless pos === 'phrase'
  if (pos !== 'phrase' && title.split(/\s+/).length > 2) return null;

  const lezSection = extractLezgiSection(wikitext);
  if (!lezSection) return null;

  // Exclude explicit inflected wordforms / affixes even if miscategorized
  if (
    /\{\{словоформа/i.test(lezSection) ||
    /\{\{morph\|/i.test(lezSection) ||
    /Категория:Словоформы\/lez/i.test(lezSection)
  ) {
    return null;
  }

  // Parse ==== Значение ====
  const meaningMatch = lezSection.match(
    /={3,4}\s*Значение\s*={3,4}([\s\S]*?)(?:\n={2,4}\s|$)/i
  );
  if (!meaningMatch) return null;

  const rawLines = meaningMatch[1]
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.startsWith('#') && !l.startsWith('#*') && !l.startsWith('#:'));

  const cleanedMeanings: string[] = [];
  for (const line of rawLines) {
    const body = line.replace(/^#+\s*/, '');
    if (!body) continue;

    // Handle explicit {{as ru}} (meaning identical to Russian headword)
    if (/\{\{as ru\}\}/i.test(body)) {
      cleanedMeanings.push(title);
      continue;
    }

    const cleaned = cleanWikiMarkup(body);
    // Reject empty, placeholder-only, or non-Russian glosses
    if (
      !cleaned ||
      cleaned.length < 2 ||
      /^[?—–\-.]+$/.test(cleaned) ||
      !/[А-Яа-яЁё]/.test(cleaned)
    ) {
      continue;
    }
    if (!cleanedMeanings.includes(cleaned)) {
      cleanedMeanings.push(cleaned);
    }
  }

  if (cleanedMeanings.length === 0) return null;

  // Primary Russian translation: keep concise; if first meaning has comma/semicolon-separated glosses, split cleanly
  const firstMeaning = cleanedMeanings[0];
  let primaryRu = firstMeaning;
  let definitionRu: string | null = null;
  const altTranslations: string[] = [];

  if (firstMeaning.length > 60) {
    definitionRu = firstMeaning;
    const shortPart = firstMeaning.split(/[;—–(]/)[0]?.trim();
    if (shortPart && shortPart.length >= 2 && shortPart.length <= 60) {
      primaryRu = shortPart;
    }
  }

  for (const extra of cleanedMeanings.slice(1, 5)) {
    if (extra.length <= 80) {
      altTranslations.push(extra);
    } else if (!definitionRu) {
      definitionRu = extra;
    }
  }

  const examples = extractExamples(lezSection);
  const synonyms = extractSynonyms(lezSection);
  const dialect = extractDialect(lezSection);

  const catMatches = lezSection.match(/\{\{Категория\|[^}]+\}\}/gi) ?? [];
  const categoriesText = catMatches.join(' ');
  const theme = classifyTheme(
    pos,
    primaryRu,
    cleanedMeanings.join(' '),
    categoriesText
  );

  const lemmaNormalized = normalizeLezgiOrthography(title).normalize('NFC').trim();
  const wikiUrl = `https://ru.wiktionary.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`;

  return {
    lemma_lez: lemmaNormalized,
    translation_ru: primaryRu,
    alternative_translations_ru: altTranslations,
    part_of_speech: pos,
    theme,
    definition_ru: definitionRu,
    examples,
    synonyms,
    dialect,
    original_spelling: title,
    source: {
      name: 'Russian Wiktionary (ru.wiktionary.org)',
      id: `ruwikt:${title}`,
      url: wikiUrl,
      license: 'CC BY-SA 4.0',
      retrieved_at: retrievedAt,
      notes: 'Extracted via official MediaWiki Action API from {{-lez-}} section; awaiting manual native-speaker review.',
    },
    review_status: 'awaiting_review',
  };
}

async function main() {
  const retrievedAt = new Date().toISOString().slice(0, 10);

  // 1. Build deduplication set from existing 1,737 main dictionary entries
  const bundle = loadAndValidateContentBundle();
  const mainNormSet = new Set<string>();
  for (const w of bundle.words) {
    mainNormSet.add(normalizeLezgiForSearch(w.lemma_lez));
    mainNormSet.add(toCanonicalLezgiSearchForm(w.lemma_lez));
  }
  console.log(`Loaded ${bundle.words.length} main dictionary words (${mainNormSet.size} normalized keys).`);

  // 2. Fetch exclusion sets (wordforms & affixes)
  const excludedTitles = new Set<string>();
  for (const exCat of [
    'Категория:Словоформы/lez',
    'Категория:Части лезгинских слов',
    'Категория:Лезгинские аффиксы',
  ]) {
    const members = await fetchCategoryMembers(exCat, 'page');
    for (const t of members) excludedTitles.add(t);
  }
  console.log(`Loaded ${excludedTitles.size} excluded wordform/affix titles.`);

  // 3. Collect candidate titles per POS (also traversing subcategories of verbs)
  const titleToMeta = new Map<
    string,
    { pos: AiDictionaryPartOfSpeech; priority: number }
  >();

  for (const cat of POS_CATEGORIES) {
    const pages = await fetchCategoryMembers(cat.title, 'page');
    for (const p of pages) {
      if (excludedTitles.has(p)) continue;
      if (!titleToMeta.has(p)) {
        titleToMeta.set(p, { pos: cat.pos, priority: cat.priority });
      }
    }
    if (cat.pos === 'verb') {
      const subcats = await fetchCategoryMembers(cat.title, 'subcat');
      for (const sc of subcats) {
        const subPages = await fetchCategoryMembers(sc, 'page');
        for (const p of subPages) {
          if (excludedTitles.has(p)) continue;
          if (!titleToMeta.has(p)) {
            titleToMeta.set(p, { pos: 'verb', priority: 1 });
          }
        }
      }
    }
  }
  console.log(`Collected ${titleToMeta.size} raw category titles from ru.wiktionary.org.`);

  // Pre-filter against main dictionary before fetching revisions
  let excludedAsMainDuplicate = 0;
  let excludedAsBatchDuplicate = 0;
  const seenBatchNorm = new Set<string>();
  const titlesToFetch: string[] = [];

  for (const title of titleToMeta.keys()) {
    const norm = normalizeLezgiForSearch(title);
    const canonical = toCanonicalLezgiSearchForm(title);
    if (!norm) continue;
    if (mainNormSet.has(norm) || mainNormSet.has(canonical)) {
      excludedAsMainDuplicate++;
      continue;
    }
    if (seenBatchNorm.has(norm)) {
      excludedAsBatchDuplicate++;
      continue;
    }
    seenBatchNorm.add(norm);
    titlesToFetch.push(title);
  }

  console.log(
    `Pre-filtered: ${titlesToFetch.length} unique new titles to fetch (${excludedAsMainDuplicate} already in main dictionary, ${excludedAsBatchDuplicate} internal orthographic duplicates).`
  );

  // 4. Fetch wikitext via MediaWiki API
  const contents = await fetchPageContents(titlesToFetch);
  console.log(`Fetched wikitext for ${contents.size} pages.`);

  // 5. Parse all valid candidates
  const parsed: Array<{
    entry: Omit<AiDictionaryEntry, 'id'>;
    priority: number;
    score: number;
  }> = [];
  let skippedInvalidOrStub = 0;

  for (const title of titlesToFetch) {
    const wikitext = contents.get(title);
    const meta = titleToMeta.get(title);
    if (!wikitext || !meta) {
      skippedInvalidOrStub++;
      continue;
    }
    const entry = parseEntryFromWikitext(title, wikitext, meta.pos, retrievedAt);
    if (!entry) {
      skippedInvalidOrStub++;
      continue;
    }
    // Re-check normalized lemma after orthography normalization
    const normLemma = normalizeLezgiForSearch(entry.lemma_lez);
    if (mainNormSet.has(normLemma)) {
      excludedAsMainDuplicate++;
      continue;
    }

    // Score candidate richness for Batch 1 prioritization (prefer non-trivial, well-glossed entries)
    let score = 10 - meta.priority * 2;
    if (entry.examples.length > 0) score += 5;
    if (entry.synonyms.length > 0) score += 2;
    if (entry.alternative_translations_ru.length > 0) score += 2;
    if (entry.theme !== 'general') score += 3;
    // Prefer native Lezgi lemmas over identical Russian loanwords when prioritizing Batch 1
    if (
      normalizeLezgiForSearch(entry.lemma_lez) ===
      normalizeLezgiForSearch(entry.translation_ru)
    ) {
      score -= 4;
    }

    parsed.push({ entry, priority: meta.priority, score });
  }

  // Sort by richness score desc, then alphabetically by lemma_lez
  parsed.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.entry.lemma_lez.localeCompare(b.entry.lemma_lez, 'ru');
  });

  // Deduplicate final selected list strictly by normalizeLezgiForSearch
  const finalSeen = new Set<string>();
  const selectedEntries: AiDictionaryEntry[] = [];
  for (const item of parsed) {
    const norm = normalizeLezgiForSearch(item.entry.lemma_lez);
    if (finalSeen.has(norm)) {
      excludedAsBatchDuplicate++;
      continue;
    }
    finalSeen.add(norm);
    const seq = String(selectedEntries.length + 1).padStart(4, '0');
    selectedEntries.push({
      id: `ai-ruwikt-${seq}`,
      ...item.entry,
    });
    if (selectedEntries.length >= TARGET_BATCH_SIZE) break;
  }

  // Sort final batch alphabetically by Lezgi lemma for clean diff & browsing
  selectedEntries.sort((a, b) => a.lemma_lez.localeCompare(b.lemma_lez, 'ru'));
  // Re-assign stable sequential IDs after alphabetical sort
  const numberedEntries: AiDictionaryEntry[] = selectedEntries.map((e, idx) => ({
    ...e,
    id: `ai-ruwikt-${String(idx + 1).padStart(4, '0')}`,
  }));

  const batchPayload = aiDictionaryBatchFileSchema.parse({
    schema_version: '1.0',
    batch_id: 'batch-01-ruwiktionary',
    description:
      'First curated batch of unique Lezgi–Russian lexical candidates extracted via official MediaWiki API from Russian Wiktionary (CC BY-SA 4.0), deduplicated against the 1,737-word main dictionary. Awaiting owner and native-speaker review.',
    generated_at: retrievedAt,
    entries: numberedEntries,
  });

  const integrity = validateAiDictionaryIntegrity(
    batchPayload.entries,
    mainNormSet
  );
  if (
    integrity.duplicateIds.length > 0 ||
    integrity.duplicateNormalizedLemmas.length > 0 ||
    integrity.overlappingMainDictionary.length > 0
  ) {
    throw new Error(
      `Integrity check failed: ${JSON.stringify(integrity, null, 2)}`
    );
  }

  const outPath = path.join(
    process.cwd(),
    'content/ai-dictionary/batch-01-ruwiktionary.json'
  );
  fs.writeFileSync(outPath, JSON.stringify(batchPayload, null, 2) + '\n', 'utf-8');

  // Print summary stats
  const byPos: Record<string, number> = {};
  const byTheme: Record<string, number> = {};
  let withExamples = 0;
  let withDefinition = 0;
  let withDialect = 0;
  let withSynonyms = 0;
  for (const e of batchPayload.entries) {
    byPos[e.part_of_speech] = (byPos[e.part_of_speech] ?? 0) + 1;
    byTheme[e.theme] = (byTheme[e.theme] ?? 0) + 1;
    if (e.examples.length > 0) withExamples++;
    if (e.definition_ru) withDefinition++;
    if (e.dialect) withDialect++;
    if (e.synonyms.length > 0) withSynonyms++;
  }

  console.log('\n=== EXTRACTION SUMMARY ===');
  console.log(`Total parsed valid candidates available: ${parsed.length}`);
  console.log(`Selected for Batch 1: ${batchPayload.entries.length}`);
  console.log(`Excluded (already in main dictionary): ${excludedAsMainDuplicate}`);
  console.log(`Excluded (internal duplicates): ${excludedAsBatchDuplicate}`);
  console.log(`Skipped (stubs/empty/non-Russian/affixes): ${skippedInvalidOrStub}`);
  console.log('By POS:', byPos);
  console.log('By Theme:', byTheme);
  console.log(
    `Coverage: examples=${withExamples}, definitions=${withDefinition}, synonyms=${withSynonyms}, dialect=${withDialect}`
  );
  console.log(`Saved to: ${outPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
