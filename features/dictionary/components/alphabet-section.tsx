'use client';

import { useMemo, useState } from 'react';
import type { DictionaryWordItem } from '@/features/dictionary/queries';
import {
  LEZGI_ALPHABET,
  normalizeLezgiLower,
  wordStartsWithAlphabetKey,
  type LezgiAlphabetLetter,
} from '@/features/dictionary/lezgi-alphabet';
import { AudioPlayerButton } from '@/features/shared/components/audio-player-button';
import { AlphabetTrainer } from '@/features/dictionary/components/alphabet-trainer';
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

function LetterTile({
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
        'flex flex-col items-center justify-center rounded-xl border px-1.5 py-2.5 transition-all active:scale-95',
        isSelected
          ? 'border-primary bg-primary text-[#F8FAFC] shadow-sm'
          : letter.isLezgiSpecial
            ? 'border-primary/25 bg-card text-foreground hover:border-primary/60 hover:bg-primary/5'
            : 'border-border/70 bg-card text-foreground hover:bg-secondary/70'
      )}
    >
      <span className="text-[15px] font-bold leading-none tracking-tight">
        {letter.upper}
      </span>
      <span
        className={cn(
          'mt-1 text-[10.5px] font-medium leading-none',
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
            'mt-1 max-w-full truncate text-[10px] leading-none',
            isSelected ? 'text-[#F8FAFC]/85' : 'text-muted-foreground'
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
  const [isTraining, setIsTraining] = useState(false);

  const visibleLetters = useMemo(() => {
    const q = normalizeLezgiLower(searchQuery.trim());
    return LEZGI_ALPHABET.filter((letter) => {
      if (subFilter === 'special' && !letter.isLezgiSpecial) return false;
      if (subFilter === 'vowel' && letter.category !== 'vowel') return false;
      if (subFilter === 'consonant' && letter.category !== 'consonant')
        return false;
      if (!q) return true;
      return (
        letter.key.includes(q) ||
        letter.ipa.toLowerCase().includes(q) ||
        letter.soundHintRu.toLowerCase().includes(q) ||
        (letter.exampleLez
          ? normalizeLezgiLower(letter.exampleLez).includes(q)
          : false) ||
        (letter.exampleRu
          ? letter.exampleRu.toLowerCase().includes(q)
          : false)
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

  if (isTraining) {
    return <AlphabetTrainer onExit={() => setIsTraining(false)} />;
  }

  return (
    <div className="space-y-5">
      {/* Sub-filter pills + Special Sounds Trainer trigger */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { key: 'all', label: 'Все буквы (45)' },
              { key: 'special', label: 'Особые (12)' },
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
                  'inline-flex h-7 items-center rounded-full px-3 text-xs font-medium transition-colors',
                  isSubActive
                    ? 'bg-primary/15 text-primary'
                    : 'bg-secondary/55 text-muted-foreground hover:text-foreground'
                )}
              >
                {sub.label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => setIsTraining(true)}
          className="inline-flex h-7 items-center rounded-full bg-primary px-3.5 text-xs font-semibold text-[#F8FAFC] transition-opacity hover:opacity-90"
        >
          Тренировать звуки
        </button>
      </div>

      {/* Selected letter editorial card on top for instant reading */}
      {activeLetter && (
        <div className="overflow-hidden rounded-2xl border border-border/70 bg-card shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 p-4">
            <div className="flex items-center gap-3.5">
              <div className="flex h-14 min-w-[3.5rem] items-center justify-center rounded-2xl bg-primary/12 px-3 text-2xl font-extrabold text-primary">
                {activeLetter.upper} {activeLetter.lower}
              </div>
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-semibold text-foreground">
                    {CATEGORY_LABEL[activeLetter.category]}
                  </span>
                  {activeLetter.isLezgiSpecial && (
                    <span className="rounded-full bg-primary/12 px-2 py-0.5 text-[11px] font-semibold text-primary">
                      Особый звук
                    </span>
                  )}
                  <span className="text-muted-foreground">{activeLetter.ipa}</span>
                </div>
                {activeLetter.exampleLez && activeLetter.exampleRu && (
                  <p className="text-xs text-muted-foreground">
                    <span className="font-semibold text-foreground">
                      {activeLetter.exampleLez}
                    </span>{' '}
                    — {activeLetter.exampleRu}
                  </p>
                )}
              </div>
            </div>

            {matchingWords.length > 0 && (
              <button
                type="button"
                onClick={() => onSelectLetterForDictionary(activeLetter.key)}
                className="inline-flex h-8 items-center gap-1 rounded-full bg-secondary px-3 text-xs font-semibold text-foreground transition-colors hover:bg-secondary/80"
              >
                <span>Слова ({matchingWords.length})</span>
              </button>
            )}
          </div>

          <div className="border-t border-border/60 px-4 py-3 text-xs leading-relaxed text-muted-foreground">
            {activeLetter.soundHintRu}
          </div>

          {matchingWords.length > 0 && (
            <div className="divide-y divide-border/50 border-t border-border/60">
              {matchingWords.slice(0, 5).map((w) => (
                <div
                  key={w.slug}
                  className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs"
                >
                  <div className="flex min-w-0 items-baseline gap-2">
                    <span className="font-bold text-foreground">
                      {w.lemma_lez}
                    </span>
                    <span className="truncate text-muted-foreground">
                      — {w.translation_ru}
                    </span>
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
          )}
        </div>
      )}

      {visibleLetters.length === 0 ? (
        <div className="rounded-2xl bg-card py-10 text-center text-sm text-muted-foreground">
          По этому запросу букв не найдено.
        </div>
      ) : (
        <div className="space-y-5">
          {specialLetters.length > 0 && (
            <div className="space-y-2.5">
              <h2 className="px-0.5 text-xs font-bold uppercase tracking-wider text-primary">
                Особые звуки лезгинского ({specialLetters.length})
              </h2>
              <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
                {specialLetters.map((letter) => (
                  <LetterTile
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

          {baseLetters.length > 0 && (
            <div className="space-y-2.5">
              <h2 className="px-0.5 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Базовый алфавит ({baseLetters.length})
              </h2>
              <div className="grid grid-cols-5 gap-1.5 sm:grid-cols-9">
                {baseLetters.map((letter) => (
                  <LetterTile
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
    </div>
  );
}
