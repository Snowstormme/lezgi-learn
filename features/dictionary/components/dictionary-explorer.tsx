'use client';

import { useMemo, useState } from 'react';
import { BookOpen, Search, Sparkles, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { DictionaryWordItem } from '@/features/dictionary/queries';
import type { AiDictionaryEntry } from '@/content/ai-dictionary/schema';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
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
  phrase: 'Фраза',
  noun: 'Сущ.',
  pronoun: 'Мест.',
  adverb: 'Наречие',
  verb: 'Глагол',
  adjective: 'Прил.',
  particle: 'Частица',
  numeral: 'Числ.',
  animal: 'Животн.',
};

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
    const russianQuery = trimmedQuery ? normalizeRussianForLookup(trimmedQuery) : '';

    const list = words.filter((word) => {
      if (posFilter === 'alphabet') {
        return false;
      }

      if (posFilter !== 'all' && word.part_of_speech !== posFilter) {
        return false;
      }

      if (letterFilter && !wordStartsWithAlphabetKey(word.lemma_lez, letterFilter)) {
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

  return (
    <div className="space-y-4">
      {/* Top-level section switcher: Main Dictionary vs AI — Новые слова */}
      <div className="grid grid-cols-2 gap-2 rounded-xl border border-border bg-card/70 p-1">
        <button
          type="button"
          onClick={() => setActiveSection('main')}
          className={cn(
            'inline-flex h-10 items-center justify-center gap-2 rounded-lg px-3 text-xs font-bold transition-colors',
            activeSection === 'main'
              ? 'bg-foreground text-background shadow-sm'
              : 'text-muted-foreground hover:text-foreground'
          )}
        >
          <BookOpen className="h-3.5 w-3.5" />
          <span>Основной словарь ({words.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveSection('ai')}
          className={cn(
            'inline-flex h-10 items-center justify-center gap-2 rounded-lg px-3 text-xs font-bold transition-colors',
            activeSection === 'ai'
              ? 'bg-primary text-primary-foreground shadow-sm'
              : 'text-muted-foreground hover:text-foreground'
          )}
        >
          <Sparkles className="h-3.5 w-3.5" />
          <span>AI — Новые слова ({aiEntries.length})</span>
        </button>
      </div>

      {activeSection === 'ai' ? (
        <AiDictionarySection entries={aiEntries} />
      ) : (
        <>
          {/* Search bar */}
      <div className="relative">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('searchPlaceholder')}
          className="h-12 pl-10 pr-10 text-sm"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery('')}
            aria-label="Очистить поиск"
            className="absolute right-3.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Part of speech filter chips */}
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
                if (chip.key !== 'animal') {
                  setAnimalSubFilter('all');
                }
              }}
              className={cn(
                'inline-flex h-8 items-center rounded-lg border px-3 text-xs font-semibold transition-colors',
                isActive
                  ? 'border-foreground bg-foreground text-background'
                  : 'border-border bg-card text-muted-foreground hover:text-foreground'
              )}
            >
              <span>{chip.label}</span>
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
                onClick={() => setAnimalSubFilter(sub.key)}
                className={cn(
                  'inline-flex h-7 items-center rounded-md border px-2.5 text-xs font-medium transition-colors',
                  isSubActive
                    ? 'border-primary/60 bg-primary/15 text-primary'
                    : 'border-border/80 bg-secondary/40 text-muted-foreground hover:text-foreground'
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
          }}
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-muted-foreground">
            <span>{t('foundCount', { count: filteredWords.length })}</span>
            {letterFilter && (
              <button
                type="button"
                onClick={() => setLetterFilter(null)}
                className="inline-flex items-center gap-1 rounded-md border border-primary/40 bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary hover:bg-primary/15"
              >
                <span>На букву «{letterFilter.toUpperCase().replace(/ӏ/g, 'Ӏ')}»</span>
                <X className="h-3 w-3" />
              </button>
            )}
          </div>

          {/* Word cards */}
      {filteredWords.length === 0 ? (
        <Card>
          <CardContent className="py-8 text-center text-xs font-semibold text-muted-foreground">
            {t('emptyResults')}
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3.5">
          {filteredWords.map((word) => (
            <Card key={word.slug} className="overflow-hidden">
              <CardHeader className="pb-2.5">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3.5">
                    {word.image_path && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={word.image_path}
                        alt={word.translation_ru}
                        loading="lazy"
                        className="h-14 w-14 shrink-0 rounded-xl border border-border/80 bg-[#131D33] object-cover"
                      />
                    )}
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-baseline gap-2">
                        <CardTitle className="text-xl font-extrabold text-primary">
                          {word.lemma_lez}
                        </CardTitle>
                        {word.transcription_ru && (
                          <span className="text-xs font-medium text-muted-foreground">
                            [{word.transcription_ru}]
                          </span>
                        )}
                        {word.part_of_speech && (
                          <span className="text-xs font-medium text-muted-foreground">
                            · {POS_LABELS[word.part_of_speech] ?? word.part_of_speech}
                          </span>
                        )}
                      </div>
                      <p className="text-sm font-bold text-foreground">
                        {word.translation_ru}
                      </p>
                    </div>
                  </div>

                  <AudioPlayerButton
                    textLez={word.lemma_lez}
                    transcriptionRu={word.transcription_ru}
                    audioPath={word.audio_path}
                    audioStatus={word.audio_status}
                  />
                </div>
              </CardHeader>

              <CardContent className="space-y-3 text-xs text-muted-foreground">
                {word.grammar_notes_ru && (
                  <p className="leading-relaxed">{word.grammar_notes_ru}</p>
                )}

                {word.examples.length > 0 && (
                  <div className="space-y-1.5 rounded-lg border border-border/70 bg-background/60 p-3">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                      {t('examplesTitle')}
                    </p>
                    {word.examples.map((ex) => (
                      <div key={ex.slug} className="space-y-0.5">
                        <p className="font-semibold text-foreground">
                          «{ex.sentence_lez}»
                        </p>
                        <p>{ex.translation_ru}</p>
                      </div>
                    ))}
                  </div>
                )}

                <ReportMistakeTrigger entityType="word" entityId={word.id} />
              </CardContent>
            </Card>
          ))}
        </div>
      )}
        </>
      )}
        </>
      )}
    </div>
  );
}
