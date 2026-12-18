'use client';

import { useMemo, useState } from 'react';
import { ChevronDown, Search, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { DictionaryWordItem } from '@/features/dictionary/queries';
import type { AiDictionaryEntry } from '@/content/ai-dictionary/schema';
import { ReportMistakeTrigger } from '@/features/shared/components/report-mistake-trigger';
import { AudioPlayerButton } from '@/features/shared/components/audio-player-button';
import { AlphabetSection } from '@/features/dictionary/components/alphabet-section';
import { AiDictionarySection } from '@/features/dictionary/components/ai-dictionary-section';
import { wordStartsWithAlphabetKey } from '@/features/dictionary/lezgi-alphabet';
import {
  normalizeLezgiForSearch,
  normalizeRussianForLookup,
} from '@/lib/lezgi-utils';
import { cn } from '@/lib/utils';

const POS_LABELS: Record<string, string> = {
  phrase: 'фраза',
  noun: 'сущ.',
  pronoun: 'мест.',
  adverb: 'нареч.',
  verb: 'глагол',
  adjective: 'прил.',
  particle: 'частица',
  numeral: 'числ.',
  animal: 'животн.',
};

const POS_FULL_LABELS: Record<string, string> = {
  phrase: 'Фраза',
  noun: 'Существительное',
  pronoun: 'Местоимение',
  adverb: 'Наречие',
  verb: 'Глагол',
  adjective: 'Прилагательное',
  particle: 'Частица',
  numeral: 'Числительное',
  animal: 'Существительное (животное)',
};

const BARE_POS_STUB_RE =
  /^(?:Существительное|Глагол|Прилагательное|Местоимение|Наречие|Частица|Фраза|Числительное|Животное|Союз|Предлог|Междометие)\.?\s*/i;

interface ParsedWordDetails {
  plural: string | null;
  synonyms: string[];
  description: string | null;
}

function parseWordDetails(
  lemmaLez: string,
  grammarNotesRu: string | null | undefined,
  autoSynonyms: string[]
): ParsedWordDetails {
  let text = (grammarNotesRu ?? '').trim();
  let plural: string | null = null;
  const synonymSet = new Set<string>();
  const normalizedSelf = normalizeLezgiForSearch(lemmaLez);

  const addSynonym = (raw: string) => {
    const cleaned = raw
      .replace(/[«»"'()[\]]/g, '')
      .replace(/\.$/, '')
      .trim();
    if (!cleaned) return;
    if (normalizeLezgiForSearch(cleaned) === normalizedSelf) return;
    synonymSet.add(cleaned);
  };

  if (text) {
    // Strip leading bare POS stub if present (e.g. "Существительное. ...")
    text = text.replace(BARE_POS_STUB_RE, '').trim();

    // Extract "Мн. ч.: ..."
    text = text
      .replace(/Мн\.\s*ч\.:\s*([^.;]+?)(?:[.;]|$)/gi, (_m, val: string) => {
        if (!plural) plural = val.trim();
        return ' ';
      })
      .trim();

    // Extract "Употребляется во мн. ч."
    if (!plural && /Употребляется\s+во\s+мн\.\s*ч\.?/i.test(text)) {
      plural = 'только во мн. ч.';
      text = text.replace(/Употребляется\s+во\s+мн\.\s*ч\.?/gi, ' ').trim();
    }

    // Extract "(синоним: ...)" or "Синоним(ы): ..."
    text = text
      .replace(
        /\(синоним(?:ы)?:\s*([^)]+)\)/gi,
        (_m, list: string) => {
          list.split(/[,;/]+/).forEach(addSynonym);
          return '';
        }
      )
      .replace(
        /Синоним(?:ы)?:\s*([^.;]+?)(?:[.;]|$)/gi,
        (_m, list: string) => {
          list.split(/[,;/]+/).forEach(addSynonym);
          return ' ';
        }
      )
      .trim();

    text = text
      .replace(/\s+/g, ' ')
      .replace(/^[.,;:\s]+/, '')
      .trim();
  }

  for (const s of autoSynonyms) {
    addSynonym(s);
  }

  return {
    plural,
    synonyms: Array.from(synonymSet).slice(0, 6),
    description: text.length > 0 ? text : null,
  };
}

const PAGE_SIZE = 60;

type AnimalSubFilter = 'all' | 'domestic' | 'wild' | 'birds_nature';

function getAnimalSubGroup(word: DictionaryWordItem): AnimalSubFilter {
  const notes = (word.grammar_notes_ru ?? '').toLowerCase();
  if (notes.includes('домашн')) return 'domestic';
  if (notes.includes('дикое') || notes.includes('грызун')) return 'wild';
  return 'birds_nature';
}

interface DictionaryExplorerProps {
  words: DictionaryWordItem[];
  aiEntries?: AiDictionaryEntry[];
}

export function DictionaryExplorer({
  words,
  aiEntries = [],
}: DictionaryExplorerProps) {
  const t = useTranslations('dictionary');
  const [activeSection, setActiveSection] = useState<'main' | 'ai'>('main');
  const [query, setQuery] = useState('');
  const [posFilter, setPosFilter] = useState<string>('all');
  const [letterFilter, setLetterFilter] = useState<string | null>(null);
  const [animalSubFilter, setAnimalSubFilter] =
    useState<AnimalSubFilter>('all');
  const [expandedSlug, setExpandedSlug] = useState<string | null>(null);
  const [visibleCount, setVisibleCount] = useState<number>(PAGE_SIZE);

  // Build verified Lezgi synonym map from overlapping primary Russian senses within same POS
  const autoSynonymsBySlug = useMemo(() => {
    const senseIndex = new Map<string, Array<{ slug: string; lemma: string }>>();
    for (const w of words) {
      if (w.part_of_speech === 'phrase' || w.part_of_speech === 'numeral') {
        continue;
      }
      const senses = w.translation_ru
        .replace(/\([^)]*\)/g, '')
        .split(/[,;/]+/)
        .map((s) => s.trim().toLowerCase())
        .filter((s) => s.length >= 2);
      for (const s of senses) {
        const key = `${w.part_of_speech ?? ''}|${s}`;
        const bucket = senseIndex.get(key);
        if (bucket) {
          bucket.push({ slug: w.slug, lemma: w.lemma_lez });
        } else {
          senseIndex.set(key, [{ slug: w.slug, lemma: w.lemma_lez }]);
        }
      }
    }

    const result = new Map<string, string[]>();
    for (const bucket of senseIndex.values()) {
      if (bucket.length < 2) continue;
      for (const item of bucket) {
        const existing = result.get(item.slug) ?? [];
        for (const other of bucket) {
          if (
            other.slug !== item.slug &&
            !existing.includes(other.lemma)
          ) {
            existing.push(other.lemma);
          }
        }
        if (existing.length > 0) {
          result.set(item.slug, existing);
        }
      }
    }
    return result;
  }, [words]);

  const filterChips = [
    { key: 'all', label: t('allFilter') },
    { key: 'alphabet', label: t('alphabetFilter') },
    { key: 'phrase', label: t('phraseFilter') },
    { key: 'noun', label: t('nounFilter') },
    { key: 'verb', label: t('verbFilter') },
    { key: 'adjective', label: t('adjectiveFilter') },
    { key: 'pronoun', label: t('pronounFilter') },
    { key: 'adverb', label: t('adverbFilter') },
    { key: 'particle', label: t('particleFilter') },
    { key: 'numeral', label: t('numeralFilter') },
    { key: 'animal', label: t('animalFilter') },
  ];

  const filteredWords = useMemo(() => {
    const trimmedQuery = query.trim();
    const lezgiQuery = trimmedQuery ? normalizeLezgiForSearch(trimmedQuery) : '';
    const russianQuery = trimmedQuery
      ? normalizeRussianForLookup(trimmedQuery)
      : '';

    const list = words.filter((word) => {
      if (posFilter === 'alphabet') {
        return false;
      }

      if (posFilter !== 'all' && word.part_of_speech !== posFilter) {
        return false;
      }

      if (
        letterFilter &&
        !wordStartsWithAlphabetKey(word.lemma_lez, letterFilter)
      ) {
        return false;
      }

      if (
        posFilter === 'animal' &&
        animalSubFilter !== 'all' &&
        getAnimalSubGroup(word) !== animalSubFilter
      ) {
        return false;
      }

      if (!trimmedQuery) return true;

      const matchesLezgi =
        lezgiQuery.length > 0 &&
        normalizeLezgiForSearch(word.lemma_lez).includes(lezgiQuery);
      const matchesRussian =
        russianQuery.length > 0 &&
        normalizeRussianForLookup(word.translation_ru).includes(russianQuery);
      const matchesExamples = word.examples.some(
        (ex) =>
          (lezgiQuery.length > 0 &&
            normalizeLezgiForSearch(ex.sentence_lez).includes(lezgiQuery)) ||
          (russianQuery.length > 0 &&
            normalizeRussianForLookup(ex.translation_ru).includes(russianQuery))
      );

      return matchesLezgi || matchesRussian || matchesExamples;
    });

    if (posFilter === 'numeral') {
      return [...list].sort((a, b) => {
        const na = Number.parseInt(a.translation_ru, 10);
        const nb = Number.parseInt(b.translation_ru, 10);
        if (!Number.isNaN(na) && !Number.isNaN(nb)) return na - nb;
        return a.lemma_lez.localeCompare(b.lemma_lez, 'ru');
      });
    }

    return list;
  }, [words, query, posFilter, letterFilter, animalSubFilter]);

  const visibleWords = useMemo(
    () => filteredWords.slice(0, visibleCount),
    [filteredWords, visibleCount]
  );

  return (
    <div className="mx-auto w-full max-w-4xl space-y-4">
      {/* Clean Editorial Underline Tabs (Apple / Reverso style) */}
      <div className="flex items-center gap-6 border-b border-border/80 px-1">
        <button
          type="button"
          onClick={() => setActiveSection('main')}
          className={cn(
            'relative pb-2.5 text-sm font-semibold transition-colors',
            activeSection === 'main'
              ? 'text-foreground'
              : 'text-muted-foreground hover:text-foreground'
          )}
        >
          <span>Основной словарь</span>
          <span className="ml-1.5 text-xs font-medium tabular-nums text-muted-foreground">
            {words.length}
          </span>
          {activeSection === 'main' && (
            <span className="absolute inset-x-0 -bottom-[1px] h-[2px] rounded-full bg-primary" />
          )}
        </button>

        <button
          type="button"
          onClick={() => setActiveSection('ai')}
          className={cn(
            'relative pb-2.5 text-sm font-semibold transition-colors',
            activeSection === 'ai'
              ? 'text-foreground'
              : 'text-muted-foreground hover:text-foreground'
          )}
        >
          <span>Новые слова</span>
          <span className="ml-1.5 text-xs font-medium tabular-nums text-muted-foreground">
            {aiEntries.length}
          </span>
          {activeSection === 'ai' && (
            <span className="absolute inset-x-0 -bottom-[1px] h-[2px] rounded-full bg-primary" />
          )}
        </button>
      </div>

      {activeSection === 'ai' ? (
        <AiDictionarySection entries={aiEntries} />
      ) : (
        <>
          {/* Smooth Capsule Search Bar */}
          <div className="relative">
            <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setVisibleCount(PAGE_SIZE);
              }}
              placeholder={t('searchPlaceholder')}
              className="h-11 w-full rounded-full border border-border/70 bg-secondary/65 pl-10 pr-10 text-sm font-medium text-foreground transition-colors placeholder:font-normal placeholder:text-muted-foreground focus:border-primary focus:bg-card focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setVisibleCount(PAGE_SIZE);
                }}
                aria-label="Очистить поиск"
                className="absolute right-3.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* Clean wrapped filter pills (all categories immediately visible) */}
          <div className="flex flex-wrap items-center gap-1.5">
            {filterChips.map((chip) => {
              const isActive = posFilter === chip.key;
              return (
                <button
                  key={chip.key}
                  type="button"
                  onClick={() => {
                    setPosFilter(chip.key);
                    setLetterFilter(null);
                    setVisibleCount(PAGE_SIZE);
                    if (chip.key !== 'animal') {
                      setAnimalSubFilter('all');
                    }
                  }}
                  className={cn(
                    'inline-flex h-7 items-center rounded-full px-3 text-xs font-semibold transition-colors',
                    isActive
                      ? 'bg-foreground text-background'
                      : 'bg-secondary/65 text-muted-foreground hover:bg-secondary hover:text-foreground'
                  )}
                >
                  {chip.label}
                </button>
              );
            })}
          </div>

          {/* Sub-filter inside Animals */}
          {posFilter === 'animal' && (
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { key: 'all', label: 'Все животные' },
                  { key: 'domestic', label: 'Домашние' },
                  { key: 'wild', label: 'Дикие' },
                  { key: 'birds_nature', label: 'Птицы и природа' },
                ] as const
              ).map((sub) => {
                const isSubActive = animalSubFilter === sub.key;
                return (
                  <button
                    key={sub.key}
                    type="button"
                    onClick={() => {
                      setAnimalSubFilter(sub.key);
                      setVisibleCount(PAGE_SIZE);
                    }}
                    className={cn(
                      'inline-flex h-7 items-center rounded-full px-3 text-xs font-medium transition-colors',
                      isSubActive
                        ? 'bg-primary/15 text-primary'
                        : 'bg-secondary/50 text-muted-foreground hover:text-foreground'
                    )}
                  >
                    {sub.label}
                  </button>
                );
              })}
            </div>
          )}

          {posFilter === 'alphabet' ? (
            <AlphabetSection
              words={words}
              searchQuery={query}
              onSelectLetterForDictionary={(key) => {
                setLetterFilter(key);
                setPosFilter('all');
                setQuery('');
                setVisibleCount(PAGE_SIZE);
              }}
            />
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs font-medium text-muted-foreground">
                <span>{t('foundCount', { count: filteredWords.length })}</span>
                {letterFilter && (
                  <button
                    type="button"
                    onClick={() => setLetterFilter(null)}
                    className="inline-flex items-center gap-1 rounded-full bg-primary/12 px-2.5 py-0.5 text-xs font-semibold text-primary hover:bg-primary/20"
                  >
                    <span>
                      На букву «{letterFilter.toUpperCase().replace(/ӏ/g, 'Ӏ')}»
                    </span>
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>

              {/* Clean Editorial Dictionary List (zero thick boxes) */}
              {filteredWords.length === 0 ? (
                <div className="rounded-2xl bg-card py-12 text-center text-sm text-muted-foreground">
                  {t('emptyResults')}
                </div>
              ) : (
                <div className="overflow-hidden rounded-2xl border border-border/70 bg-card shadow-sm">
                  <div className="divide-y divide-border/60">
                    {visibleWords.map((word) => {
                      const isExpanded = expandedSlug === word.slug;
                      const hasDetails =
                        Boolean(word.grammar_notes_ru) ||
                        word.examples.length > 0 ||
                        Boolean(word.id);

                      return (
                        <div
                          key={word.slug}
                          className={cn(
                            'transition-colors',
                            isExpanded ? 'bg-secondary/25' : 'hover:bg-secondary/20'
                          )}
                        >
                          <div
                            role="button"
                            tabIndex={0}
                            aria-expanded={isExpanded}
                            onClick={() =>
                              setExpandedSlug(isExpanded ? null : word.slug)
                            }
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                setExpandedSlug(isExpanded ? null : word.slug);
                              }
                            }}
                            className="flex cursor-pointer items-center justify-between gap-3 px-4 py-3.5"
                          >
                            <div className="flex min-w-0 items-center gap-3">
                              {word.image_path && (
                                /* eslint-disable-next-line @next/next/no-img-element */
                                <img
                                  src={word.image_path}
                                  alt={word.translation_ru}
                                  loading="lazy"
                                  className="h-11 w-11 shrink-0 rounded-xl bg-[#131D33] object-cover"
                                />
                              )}
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                                  <span className="text-[16px] font-bold tracking-tight text-foreground">
                                    {word.lemma_lez}
                                  </span>
                                  {word.transcription_ru && (
                                    <span className="text-xs text-muted-foreground">
                                      [{word.transcription_ru}]
                                    </span>
                                  )}
                                  {word.part_of_speech && (
                                    <span className="text-[11px] italic text-primary/90">
                                      {POS_LABELS[word.part_of_speech] ??
                                        word.part_of_speech}
                                    </span>
                                  )}
                                </div>
                                <p className="mt-0.5 text-[13.5px] font-medium text-foreground/80">
                                  {word.translation_ru}
                                </p>
                              </div>
                            </div>

                            <div
                              className="flex shrink-0 items-center gap-1.5"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <AudioPlayerButton
                                textLez={word.lemma_lez}
                                transcriptionRu={word.transcription_ru}
                                audioPath={word.audio_path}
                                audioStatus={word.audio_status}
                              />
                              {hasDetails && (
                                <button
                                  type="button"
                                  aria-label={
                                    isExpanded ? 'Свернуть' : 'Подробнее'
                                  }
                                  onClick={() =>
                                    setExpandedSlug(isExpanded ? null : word.slug)
                                  }
                                  className="flex h-7 w-7 items-center justify-center rounded-full text-muted-foreground/70 transition-colors hover:bg-secondary hover:text-foreground"
                                >
                                  <ChevronDown
                                    className={cn(
                                      'h-4 w-4 transition-transform duration-200',
                                      isExpanded && 'rotate-180'
                                    )}
                                  />
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Expanded Editorial Details (structured: POS, plural, synonyms, description, examples) */}
                          {isExpanded && (() => {
                            const details = parseWordDetails(
                              word.lemma_lez,
                              word.grammar_notes_ru,
                              autoSynonymsBySlug.get(word.slug) ?? []
                            );
                            const fullPos = word.part_of_speech
                              ? (POS_FULL_LABELS[word.part_of_speech] ??
                                word.part_of_speech)
                              : null;

                            return (
                              <div className="space-y-2.5 px-4 pb-4 pt-1 text-xs">
                                <dl className="grid grid-cols-[auto_1fr] items-baseline gap-x-3 gap-y-1.5 border-t border-border/50 pt-2.5">
                                  {fullPos && (
                                    <>
                                      <dt className="text-[11px] font-medium text-muted-foreground">
                                        Часть речи
                                      </dt>
                                      <dd className="font-semibold text-foreground/90">
                                        {fullPos}
                                      </dd>
                                    </>
                                  )}

                                  {details.plural && (
                                    <>
                                      <dt className="text-[11px] font-medium text-muted-foreground">
                                        Мн. ч.
                                      </dt>
                                      <dd className="font-semibold text-foreground">
                                        {details.plural}
                                      </dd>
                                    </>
                                  )}

                                  {details.synonyms.length > 0 && (
                                    <>
                                      <dt className="text-[11px] font-medium text-muted-foreground">
                                        Синонимы
                                      </dt>
                                      <dd className="flex flex-wrap gap-1.5">
                                        {details.synonyms.map((syn) => (
                                          <button
                                            key={syn}
                                            type="button"
                                            onClick={() => {
                                              setPosFilter('all');
                                              setLetterFilter(null);
                                              setQuery(syn);
                                              setVisibleCount(PAGE_SIZE);
                                            }}
                                            className="rounded-md bg-secondary px-2 py-0.5 text-[11.5px] font-semibold text-foreground transition-colors hover:bg-primary/15 hover:text-primary"
                                          >
                                            {syn}
                                          </button>
                                        ))}
                                      </dd>
                                    </>
                                  )}

                                  {details.description && (
                                    <>
                                      <dt className="text-[11px] font-medium text-muted-foreground">
                                        Описание
                                      </dt>
                                      <dd className="leading-relaxed text-foreground/85">
                                        {details.description}
                                      </dd>
                                    </>
                                  )}
                                </dl>

                                {word.examples.length > 0 && (
                                  <div className="space-y-2 border-l-2 border-primary/70 pl-3 pt-0.5">
                                    {word.examples.map((ex) => (
                                      <div key={ex.slug} className="space-y-0.5">
                                        <p className="font-semibold text-foreground">
                                          «{ex.sentence_lez}»
                                        </p>
                                        <p className="text-muted-foreground">
                                          {ex.translation_ru}
                                        </p>
                                      </div>
                                    ))}
                                  </div>
                                )}

                                <ReportMistakeTrigger
                                  entityType="word"
                                  entityId={word.id}
                                />
                              </div>
                            );
                          })()}
                        </div>
                      );
                    })}
                  </div>

                  {filteredWords.length > visibleCount && (
                    <div className="border-t border-border/60 p-3 text-center">
                      <button
                        type="button"
                        onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
                        className="inline-flex h-9 items-center justify-center rounded-full bg-secondary px-5 text-xs font-semibold text-foreground transition-colors hover:bg-secondary/80"
                      >
                        Показать ещё ({filteredWords.length - visibleCount})
                      </button>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
