'use client';

import { useMemo, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import type { DictionaryWordItem } from '@/features/dictionary/queries';
import {
  LEZGI_ALPHABET,
  normalizeLezgiLower,
  wordStartsWithAlphabetKey,
  type LezgiAlphabetLetter,
} from '@/features/dictionary/lezgi-alphabet';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { AudioPlayerButton } from '@/features/shared/components/audio-player-button';
import { cn } from '@/lib/utils';

type AlphabetSubFilter = 'all' | 'special' | 'vowel' | 'consonant';

interface AlphabetSectionProps {
  words: DictionaryWordItem[];
  searchQuery: string;
  onSelectLetterForDictionary: (letterKey: string) => void;
}

const CATEGORY_LABEL: Record<LezgiAlphabetLetter['category'], string> = {
  vowel: 'Гласная',
  consonant: 'Согласная',
  sign: 'Знак',
};

function shortIpa(ipa: string): string {
  return ipa.split('~')[0]?.replace(/\//g, '').trim() ?? ipa;
}

function LetterTile3D({
  letter,
  isSelected,
  showExample,
  onSelect,
}: {
  letter: LezgiAlphabetLetter;
  isSelected: boolean;
  showExample?: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={isSelected}
      className={cn(
        'duo-card-3d relative flex flex-col items-center justify-center rounded-xl border-2 border-b-[4px] px-1.5 py-2 font-mono transition-all active:translate-y-[2px] active:border-b-2',
        isSelected
          ? 'border-[#B92B1C] bg-primary text-[#F8FAFC]'
          : letter.isLezgiSpecial
            ? 'border-primary/40 bg-card text-foreground hover:border-primary/70 hover:bg-primary/5'
            : 'border-border bg-card text-foreground hover:bg-secondary/60'
      )}
    >
      <span className="text-base font-extrabold leading-none tracking-tight">
        {letter.upper}
      </span>
      <span
        className={cn(
          'mt-1 text-[11px] font-semibold leading-none',
          isSelected
            ? 'text-[#F8FAFC]/85'
            : letter.isLezgiSpecial
              ? 'text-primary'
              : 'text-muted-foreground'
        )}
      >
        {shortIpa(letter.ipa)}
      </span>
      {showExample && letter.exampleLez && (
        <span
          className={cn(
            'mt-1 max-w-full truncate text-[10px] font-medium leading-none',
            isSelected ? 'text-[#F8FAFC]/90' : 'text-muted-foreground'
          )}
        >
          {letter.exampleLez}
        </span>
      )}
    </button>
  );
}

export function AlphabetSection({
  words,
  searchQuery,
  onSelectLetterForDictionary,
}: AlphabetSectionProps) {
  const [subFilter, setSubFilter] = useState<AlphabetSubFilter>('all');
  const [selectedKey, setSelectedKey] = useState<string>('кӀ');

  const visibleLetters = useMemo(() => {
    const q = normalizeLezgiLower(searchQuery.trim());
    return LEZGI_ALPHABET.filter((letter) => {
      if (subFilter === 'special' && !letter.isLezgiSpecial) return false;
      if (subFilter === 'vowel' && letter.category !== 'vowel') return false;
      if (subFilter === 'consonant' && letter.category !== 'consonant') return false;
      if (!q) return true;
      return (
        letter.key.includes(q) ||
        letter.ipa.toLowerCase().includes(q) ||
        letter.soundHintRu.toLowerCase().includes(q) ||
        (letter.exampleLez ? normalizeLezgiLower(letter.exampleLez).includes(q) : false) ||
        (letter.exampleRu ? letter.exampleRu.toLowerCase().includes(q) : false)
      );
    });
  }, [subFilter, searchQuery]);

  const specialLetters = useMemo(
    () => visibleLetters.filter((l) => l.isLezgiSpecial),
    [visibleLetters]
  );

  const baseLetters = useMemo(
    () => visibleLetters.filter((l) => !l.isLezgiSpecial),
    [visibleLetters]
  );

  const activeLetter = useMemo(() => {
    return (
      visibleLetters.find((l) => l.key === selectedKey) ??
      visibleLetters[0] ??
      LEZGI_ALPHABET[0]
    );
  }, [visibleLetters, selectedKey]);

  const matchingWords = useMemo(() => {
    if (!activeLetter) return [];
    return words.filter(
      (w) =>
        w.part_of_speech !== 'phrase' &&
        wordStartsWithAlphabetKey(w.lemma_lez, activeLetter.key)
    );
  }, [words, activeLetter]);

  return (
    <div className="space-y-4">
      {/* Sub-filter pills */}
      <div className="flex flex-wrap items-center gap-1.5">
        {(
          [
            { key: 'all', label: 'Все буквы (45)' },
            { key: 'special', label: 'Особые звуки (12)' },
            { key: 'vowel', label: 'Гласные (10)' },
            { key: 'consonant', label: 'Согласные (33)' },
          ] as const
        ).map((sub) => {
          const isSubActive = subFilter === sub.key;
          return (
            <button
              key={sub.key}
              type="button"
              onClick={() => setSubFilter(sub.key)}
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

      {visibleLetters.length === 0 ? (
        <Card>
          <CardContent className="py-8 text-center text-xs font-semibold text-muted-foreground">
            По этому запросу букв не найдено.
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {/* Group 1: 12 Special Lezgi Digraphs */}
          {specialLetters.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between px-0.5">
                <h2 className="text-xs font-extrabold uppercase tracking-wider text-primary">
                  Особые звуки лезгинского ({specialLetters.length})
                </h2>
                <span className="text-[11px] font-medium text-muted-foreground">
                  Нажмите на букву для разбора
                </span>
              </div>
              <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
                {specialLetters.map((letter) => (
                  <LetterTile3D
                    key={letter.key}
                    letter={letter}
                    isSelected={activeLetter?.key === letter.key}
                    showExample
                    onSelect={() => setSelectedKey(letter.key)}
                  />
                ))}
              </div>
            </div>
          )}

          {/* Group 2: Remaining 33 Base Cyrillic Letters */}
          {baseLetters.length > 0 && (
            <div className="space-y-2">
              <h2 className="px-0.5 text-xs font-extrabold uppercase tracking-wider text-muted-foreground">
                Базовый алфавит ({baseLetters.length})
              </h2>
              <div className="grid grid-cols-5 gap-1.5 sm:grid-cols-9">
                {baseLetters.map((letter) => (
                  <LetterTile3D
                    key={letter.key}
                    letter={letter}
                    isSelected={activeLetter?.key === letter.key}
                    onSelect={() => setSelectedKey(letter.key)}
                  />
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Selected letter detail card */}
      {activeLetter && (
        <Card>
          <CardHeader className="pb-2.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="flex h-14 min-w-[3.5rem] items-center justify-center rounded-xl border-2 border-b-4 border-[#B92B1C] bg-primary px-2.5 font-mono text-2xl font-black text-[#F8FAFC]">
                  {activeLetter.upper} {activeLetter.lower}
                </div>
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-md border border-border bg-secondary/60 px-2 py-0.5 text-[11px] font-semibold text-foreground">
                      {CATEGORY_LABEL[activeLetter.category]}
                    </span>
                    {activeLetter.isLezgiSpecial && (
                      <span className="rounded-md border border-primary/35 bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary">
                        Особая буква
                      </span>
                    )}
                    <span className="font-mono text-xs font-semibold text-muted-foreground">
                      {activeLetter.ipa}
                    </span>
                  </div>
                  {activeLetter.exampleLez && activeLetter.exampleRu && (
                    <p className="text-xs font-semibold text-foreground">
                      Пример:{' '}
                      <span className="text-primary">{activeLetter.exampleLez}</span>{' '}
                      <span className="text-muted-foreground">
                        — {activeLetter.exampleRu}
                      </span>
                    </p>
                  )}
                </div>
              </div>

              {matchingWords.length > 0 && (
                <button
                  type="button"
                  onClick={() => onSelectLetterForDictionary(activeLetter.key)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-secondary/60 px-3 text-xs font-semibold text-foreground transition-colors hover:bg-secondary"
                >
                  <span>Слова на «{activeLetter.upper}» ({matchingWords.length})</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </CardHeader>

          <CardContent className="space-y-3 text-xs text-muted-foreground">
            <p className="leading-relaxed text-foreground/90">
              {activeLetter.soundHintRu}
            </p>

            {matchingWords.length > 0 && (
              <div className="space-y-2 border-t border-border/70 pt-3">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Слова из словаря на «{activeLetter.upper}»
                </p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {matchingWords.slice(0, 6).map((w) => (
                    <div
                      key={w.slug}
                      className="flex items-center justify-between gap-2 rounded-lg border border-border/70 bg-background/60 px-3 py-2"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-bold text-primary">
                          {w.lemma_lez}
                        </p>
                        <p className="truncate text-[11px] text-foreground">
                          {w.translation_ru}
                        </p>
                      </div>
                      <AudioPlayerButton
                        textLez={w.lemma_lez}
                        transcriptionRu={w.transcription_ru}
                        audioPath={w.audio_path}
                        audioStatus={w.audio_status}
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
