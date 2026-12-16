'use client';

import { useMemo, useState } from 'react';
import { Check, RotateCcw, X } from 'lucide-react';
import {
  LEZGI_ALPHABET,
  normalizeLezgiLower,
  type LezgiAlphabetLetter,
} from '@/features/dictionary/lezgi-alphabet';
import { LessonProgressBar } from '@/components/ui/progress-bar';
import { cn } from '@/lib/utils';

type QuestionKind = 'sound_to_letter' | 'word_gap';

interface TrainerQuestion {
  id: string;
  kind: QuestionKind;
  target: LezgiAlphabetLetter;
  options: LezgiAlphabetLetter[];
  promptText: string;
  maskedWord?: string;
  translationRu?: string;
}

const SPECIAL_LETTERS: readonly LezgiAlphabetLetter[] = LEZGI_ALPHABET.filter(
  (l) => l.isLezgiSpecial
);

const ROUND_LENGTH = 8;

function shuffle<T>(items: readonly T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j]!, arr[i]!];
  }
  return arr;
}

function sanitizeHint(hint: string, key: string): string {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return hint.replace(new RegExp(`«${escaped}»`, 'gi'), '___');
}

function maskWord(word: string, key: string): string {
  const low = normalizeLezgiLower(word);
  const idx = low.indexOf(key);
  if (idx === -1) return word;
  return `${word.slice(0, idx)}___${word.slice(idx + key.length)}`;
}

function buildRound(): TrainerQuestion[] {
  const picked = shuffle(SPECIAL_LETTERS).slice(0, ROUND_LENGTH);

  return picked.map((target, idx) => {
    const distractors = shuffle(
      SPECIAL_LETTERS.filter((l) => l.key !== target.key)
    ).slice(0, 3);
    const options = shuffle([target, ...distractors]);

    const canWordGap =
      Boolean(target.exampleLez) &&
      Boolean(target.exampleRu) &&
      normalizeLezgiLower(target.exampleLez!).includes(target.key);

    const kind: QuestionKind =
      canWordGap && idx % 2 === 1 ? 'word_gap' : 'sound_to_letter';

    if (kind === 'word_gap' && target.exampleLez && target.exampleRu) {
      return {
        id: `${target.key}-${idx}`,
        kind,
        target,
        options,
        promptText: 'Вставьте пропущенную особую букву',
        maskedWord: maskWord(target.exampleLez, target.key),
        translationRu: target.exampleRu,
      };
    }

    return {
      id: `${target.key}-${idx}`,
      kind: 'sound_to_letter',
      target,
      options,
      promptText: sanitizeHint(target.soundHintRu, target.key),
    };
  });
}

interface AlphabetTrainerProps {
  onExit: () => void;
}

export function AlphabetTrainer({ onExit }: AlphabetTrainerProps) {
  const [roundKey, setRoundKey] = useState(0);
  const questions = useMemo(() => buildRound(), [roundKey]);
  const [cursor, setCursor] = useState(0);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [correctCount, setCorrectCount] = useState(0);
  const [missedLetters, setMissedLetters] = useState<LezgiAlphabetLetter[]>([]);

  const current = questions[cursor];
  const isFinished = cursor >= questions.length;

  function handleSelect(letter: LezgiAlphabetLetter) {
    if (!current || selectedKey !== null) return;
    setSelectedKey(letter.key);
    if (letter.key === current.target.key) {
      setCorrectCount((c) => c + 1);
    } else {
      setMissedLetters((prev) =>
        prev.some((l) => l.key === current.target.key)
          ? prev
          : [...prev, current.target]
      );
    }
  }

  function handleNext() {
    setSelectedKey(null);
    setCursor((i) => i + 1);
  }

  function handleRestart() {
    setRoundKey((k) => k + 1);
    setCursor(0);
    setSelectedKey(null);
    setCorrectCount(0);
    setMissedLetters([]);
  }

  if (isFinished) {
    const pct = Math.round((correctCount / questions.length) * 100);
    return (
      <div className="space-y-4 rounded-2xl border border-border/70 bg-card p-5 shadow-sm">
        <div className="space-y-1.5 text-center">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Тренировка завершена
          </p>
          <p className="text-3xl font-extrabold tracking-tight text-foreground tabular-nums">
            {correctCount} из {questions.length}
          </p>
          <p className="text-xs text-muted-foreground">
            Точность {pct}%
          </p>
        </div>

        {missedLetters.length > 0 && (
          <div className="space-y-2 border-t border-border/60 pt-4">
            <p className="text-xs font-semibold text-muted-foreground">
              Стоит повторить
            </p>
            <div className="divide-y divide-border/50">
              {missedLetters.map((l) => (
                <div
                  key={l.key}
                  className="flex items-start gap-3 py-2 text-xs"
                >
                  <span className="flex h-8 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/12 text-sm font-extrabold text-primary">
                    {l.upper}
                  </span>
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-foreground/90">{l.soundHintRu}</p>
                    {l.exampleLez && l.exampleRu && (
                      <p className="text-muted-foreground">
                        {l.exampleLez} — {l.exampleRu}
                      </p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 gap-2.5 pt-1">
          <button
            type="button"
            onClick={handleRestart}
            className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-semibold text-[#F8FAFC] transition-opacity hover:opacity-90"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Ещё раз</span>
          </button>
          <button
            type="button"
            onClick={onExit}
            className="inline-flex h-11 items-center justify-center rounded-xl bg-secondary px-4 text-xs font-semibold text-foreground transition-colors hover:bg-secondary/80"
          >
            К алфавиту
          </button>
        </div>
      </div>
    );
  }

  if (!current) return null;

  const isAnswered = selectedKey !== null;
  const isCorrect = selectedKey === current.target.key;

  return (
    <div className="space-y-5 rounded-2xl border border-border/70 bg-card p-5 shadow-sm">
      {/* Top progress row */}
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onExit}
          aria-label="Выйти из тренировки"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
        >
          <X className="h-4 w-4" />
        </button>
        <LessonProgressBar
          current={isAnswered ? cursor + 1 : cursor}
          total={questions.length}
          className="flex-1"
        />
        <span className="shrink-0 text-xs font-semibold tabular-nums text-muted-foreground">
          {cursor + 1}/{questions.length}
        </span>
      </div>

      {/* Question block */}
      <div className="space-y-2 py-1">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          {current.kind === 'word_gap'
            ? current.promptText
            : 'Какая особая буква даёт этот звук?'}
        </p>

        {current.kind === 'word_gap' ? (
          <div className="space-y-1 pt-1">
            <p className="text-3xl font-extrabold tracking-tight text-foreground">
              {isAnswered ? current.target.exampleLez : current.maskedWord}
            </p>
            {current.translationRu && (
              <p className="text-sm text-muted-foreground">
                {current.translationRu}
              </p>
            )}
          </div>
        ) : (
          <div className="space-y-1.5 pt-1">
            <p className="text-base font-semibold leading-relaxed text-foreground">
              {current.promptText}
            </p>
            <p className="text-xs font-medium text-muted-foreground">
              МФА: {current.target.ipa}
            </p>
          </div>
        )}
      </div>

      {/* 2x2 Options */}
      <div className="grid grid-cols-2 gap-2.5">
        {current.options.map((opt) => {
          const isPicked = selectedKey === opt.key;
          const isRightOption = opt.key === current.target.key;

          return (
            <button
              key={opt.key}
              type="button"
              disabled={isAnswered}
              onClick={() => handleSelect(opt)}
              className={cn(
                'flex h-16 flex-col items-center justify-center rounded-2xl border transition-all active:scale-[0.98]',
                !isAnswered &&
                  'border-transparent bg-secondary/65 text-foreground hover:bg-secondary',
                isAnswered &&
                  isRightOption &&
                  'border-emerald-500/60 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300',
                isAnswered &&
                  isPicked &&
                  !isRightOption &&
                  'border-primary bg-primary/12 text-primary',
                isAnswered &&
                  !isPicked &&
                  !isRightOption &&
                  'border-transparent bg-secondary/35 text-muted-foreground/50'
              )}
            >
              <span className="text-xl font-extrabold leading-none">
                {opt.upper}
              </span>
              <span className="mt-1 text-[11px] font-medium opacity-75">
                {opt.ipa}
              </span>
            </button>
          );
        })}
      </div>

      {/* Feedback & Next */}
      {isAnswered && (
        <div className="space-y-3 border-t border-border/60 pt-4">
          <div className="flex items-start gap-2.5 text-xs">
            <span
              className={cn(
                'mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-white',
                isCorrect ? 'bg-emerald-500' : 'bg-primary'
              )}
            >
              {isCorrect ? (
                <Check className="h-3 w-3 stroke-[3]" />
              ) : (
                <X className="h-3 w-3 stroke-[3]" />
              )}
            </span>
            <div className="space-y-0.5">
              <p
                className={cn(
                  'font-bold',
                  isCorrect
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-primary'
                )}
              >
                {isCorrect
                  ? 'Верно!'
                  : `Правильная буква — ${current.target.upper}`}
              </p>
              <p className="leading-relaxed text-muted-foreground">
                {current.target.soundHintRu}
                {current.target.exampleLez && current.target.exampleRu
                  ? ` Пример: ${current.target.exampleLez} (${current.target.exampleRu}).`
                  : ''}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleNext}
            className="flex h-11 w-full items-center justify-center rounded-xl bg-primary text-xs font-semibold text-[#F8FAFC] transition-opacity hover:opacity-90"
          >
            {cursor + 1 < questions.length ? 'Дальше' : 'Показать результат'}
          </button>
        </div>
      )}
    </div>
  );
}
