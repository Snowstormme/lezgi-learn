'use client';

import { useCallback, useEffect, useState, useTransition } from 'react';
import { Check, Clock, RotateCcw, X } from 'lucide-react';
import { Link } from '@/lib/i18n/routing';
import type { SrsReviewCardItem } from '@/features/learning/srs-queries';
import type { SrsRatingGrade } from '@/features/learning/fsrs';
import { reviewWordCardAction } from '@/features/learning/srs-actions';
import { AudioPlayerButton } from '@/features/shared/components/audio-player-button';
import { ConfettiBurst } from '@/components/course/ConfettiBurst';
import { LessonProgressBar } from '@/components/ui/progress-bar';
import { cn } from '@/lib/utils';

interface SrsReviewDeckProps {
  initialCards: SrsReviewCardItem[];
  allLearnedCards: SrsReviewCardItem[];
  totalLearnedWords: number;
  completedLessonsCount: number;
  nextDueLabel: string | null;
  nextLessonSlug: string;
  isAuthenticated: boolean;
}

export function SrsReviewDeck({
  initialCards,
  allLearnedCards,
  totalLearnedWords,
  nextDueLabel,
  nextLessonSlug,
}: SrsReviewDeckProps) {
  const [queue, setQueue] = useState<SrsReviewCardItem[]>(initialCards);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isRevealed, setIsRevealed] = useState(false);
  const [exitDir, setExitDir] = useState<'left' | 'right' | null>(null);
  const [rememberedCount, setRememberedCount] = useState(0);
  const [missedCount, setMissedCount] = useState(0);
  const [hasCompletedSession, setHasCompletedSession] = useState(false);
  const [isPending, startTransition] = useTransition();

  const currentCard = queue[currentIndex];
  const remainingCount = Math.max(0, queue.length - currentIndex);

  const handleGrade = useCallback(
    (remembered: boolean) => {
      if (!currentCard || isPending || exitDir) return;
      const grade: SrsRatingGrade = remembered ? 3 : 1;
      setExitDir(remembered ? 'right' : 'left');

      // Fire persistence in parallel with smooth 220ms swipe-out animation
      const actionPromise = reviewWordCardAction({
        wordId: currentCard.wordId,
        slug: currentCard.slug,
        grade,
        currentState: currentCard.cardState,
      });

      window.setTimeout(() => {
        startTransition(async () => {
          const res = await actionPromise;
          const updatedState = res.ok ? res.data.nextState : currentCard.cardState;

          if (!remembered) {
            setQueue((prev) => [
              ...prev,
              { ...currentCard, cardState: updatedState },
            ]);
            setMissedCount((c) => c + 1);
          } else {
            setRememberedCount((c) => c + 1);
          }

          const nextIndex = currentIndex + 1;
          const nextQueueLen = remembered ? queue.length : queue.length + 1;
          if (nextIndex >= nextQueueLen) {
            setHasCompletedSession(true);
          }

          setIsRevealed(false);
          setExitDir(null);
          setCurrentIndex(nextIndex);
        });
      }, 210);
    },
    [currentCard, currentIndex, exitDir, isPending, queue.length]
  );

  // Silent keyboard support on desktop (Space/Enter to flip, 1/Left = Ещё раз, 2/Right = Помню)
  useEffect(() => {
    if (!currentCard) return;
    function onKeyDown(e: KeyboardEvent) {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }
      if (e.code === 'Space' || e.key === 'Enter') {
        e.preventDefault();
        setIsRevealed((v) => !v);
      } else if (isRevealed && (e.key === '1' || e.key === 'ArrowLeft')) {
        e.preventDefault();
        handleGrade(false);
      } else if (isRevealed && (e.key === '2' || e.key === 'ArrowRight')) {
        e.preventDefault();
        handleGrade(true);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [currentCard, isRevealed, handleGrade]);

  function handleStartEarlyPractice() {
    setQueue(allLearnedCards);
    setCurrentIndex(0);
    setRememberedCount(0);
    setMissedCount(0);
    setHasCompletedSession(false);
    setIsRevealed(false);
    setExitDir(null);
  }

  // 1. Clean open-canvas empty state (Duolingo-style, zero boxed clutter)
  if (totalLearnedWords === 0) {
    return (
      <div className="mx-auto flex min-h-[calc(100dvh-13rem)] w-full max-w-md flex-col items-center justify-center px-4 text-center">
        <div className="review-float-bob mb-6">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/images/ui/review-cards.webp"
            alt=""
            width={132}
            height={132}
            aria-hidden="true"
            className="h-[132px] w-[132px] object-contain drop-shadow-[0_18px_28px_rgba(0,0,0,0.22)]"
          />
        </div>

        <h1 className="text-2xl font-black tracking-tight text-foreground">
          Пока нет слов для повтора
        </h1>
        <p className="mt-2 max-w-xs text-sm font-medium leading-relaxed text-muted-foreground">
          Пройдите первый урок — изученные слова появятся здесь автоматически.
        </p>

        <Link
          href={`/lesson/${nextLessonSlug}`}
          className="mt-8 flex h-[52px] w-full max-w-xs items-center justify-center rounded-2xl border-2 border-b-[5px] border-[#B92B1C] bg-primary px-6 text-sm font-black uppercase tracking-wider text-[#F8FAFC] transition-all hover:brightness-105 active:translate-y-[3px] active:border-b-2"
        >
          Начать 1-й урок
        </Link>
      </div>
    );
  }

  // 2. Clean joyful celebration / all caught up state (open canvas, Duolingo energy)
  if (!currentCard) {
    const justFinished = hasCompletedSession && rememberedCount + missedCount > 0;

    return (
      <div className="relative mx-auto flex min-h-[calc(100dvh-13rem)] w-full max-w-md flex-col items-center justify-center px-4 text-center">
        {justFinished && <ConfettiBurst />}

        <div className="review-float-bob mb-6">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/images/ui/review-done-shield.webp"
            alt=""
            width={136}
            height={136}
            aria-hidden="true"
            className="animate-duo-pop h-[136px] w-[136px] object-contain drop-shadow-[0_18px_30px_rgba(16,185,129,0.28)]"
          />
        </div>

        <h1 className="text-2xl font-black tracking-tight text-foreground">
          {justFinished ? 'Отличная тренировка!' : 'На сегодня всё повторено'}
        </h1>

        {justFinished ? (
          <p className="mt-2 text-sm font-semibold text-muted-foreground">
            Вспомнили{' '}
            <span className="font-extrabold text-emerald-600 dark:text-emerald-400">
              {rememberedCount}
            </span>
            {missedCount > 0 && (
              <>
                {' '}· повторили ещё раз{' '}
                <span className="font-extrabold text-primary">{missedCount}</span>
              </>
            )}
          </p>
        ) : nextDueLabel ? (
          <p className="mt-2 inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground">
            <Clock className="h-4 w-4 text-primary" />
            <span>Следующий повтор {nextDueLabel}</span>
          </p>
        ) : null}

        <div className="mt-8 grid w-full max-w-sm grid-cols-2 gap-3">
          <button
            type="button"
            onClick={handleStartEarlyPractice}
            className="flex h-[52px] items-center justify-center gap-2 rounded-2xl border-2 border-b-[5px] border-border bg-card px-4 text-sm font-extrabold text-foreground transition-all hover:bg-secondary/60 active:translate-y-[3px] active:border-b-2"
          >
            <RotateCcw className="h-4 w-4 stroke-[2.4]" />
            <span>Ещё раз</span>
          </button>

          <Link
            href="/learn"
            className="flex h-[52px] items-center justify-center rounded-2xl border-2 border-b-[5px] border-[#B92B1C] bg-primary px-4 text-sm font-black uppercase tracking-wide text-[#F8FAFC] transition-all hover:brightness-105 active:translate-y-[3px] active:border-b-2"
          >
            К курсу
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-lg flex-col gap-6 pt-1 md:pt-3">
      {/* Minimal Duolingo-style Top Progress Bar */}
      <div className="flex items-center gap-3">
        <div className="flex-1">
          <LessonProgressBar current={currentIndex} total={queue.length} />
        </div>
        <span className="shrink-0 text-xs font-extrabold tabular-nums text-muted-foreground">
          {currentIndex + 1} / {queue.length}
        </span>
      </div>

      {/* Physical Stacked 3D Flashcard Stage */}
      <div className="relative pb-3">
        {/* Stacked cards underneath that rise into place */}
        {remainingCount > 2 && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-7 -bottom-0.5 top-5 rounded-[28px] border-2 border-border/50 bg-card/60"
          />
        )}
        {remainingCount > 1 && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-3.5 bottom-1.5 top-2.5 rounded-[28px] border-2 border-border/75 bg-card/85 transition-transform duration-300"
          />
        )}

        <div
          key={`${currentCard.slug}-${currentIndex}`}
          className={cn(
            'review-flip-scene relative z-10',
            exitDir === 'right'
              ? 'review-exit-right'
              : exitDir === 'left'
                ? 'review-exit-left'
                : 'review-card-enter'
          )}
        >
          <div
            className={cn('review-flip-card', isRevealed && 'is-flipped')}
          >
            {/* Front Face — Pure Sculptural Word Card */}
            <div
              role="button"
              tabIndex={0}
              onClick={() => {
                if (!isRevealed) setIsRevealed(true);
              }}
              onKeyDown={(e) => {
                if ((e.key === 'Enter' || e.key === ' ') && !isRevealed) {
                  e.preventDefault();
                  setIsRevealed(true);
                }
              }}
              className="review-flip-face flex min-h-[340px] cursor-pointer flex-col justify-between rounded-[28px] border-2 border-b-[6px] border-border bg-card p-6 transition-colors hover:border-primary/40 md:min-h-[370px] md:p-8"
            >
              <div
                className="flex items-center justify-end"
                onClick={(e) => e.stopPropagation()}
              >
                <AudioPlayerButton
                  textLez={currentCard.lemma_lez}
                  transcriptionRu={currentCard.transcription_ru}
                  audioPath={currentCard.audio_path}
                  audioStatus={currentCard.audio_status}
                />
              </div>

              <div className="my-auto py-6 text-center">
                <p className="text-4xl font-black tracking-tight text-foreground md:text-5xl">
                  {currentCard.lemma_lez}
                </p>
                {currentCard.transcription_ru && (
                  <p className="mt-3 text-base font-medium text-muted-foreground">
                    [{currentCard.transcription_ru}]
                  </p>
                )}
              </div>

              <div className="h-6" aria-hidden="true" />
            </div>

            {/* Back Face — Clean Translation & Context */}
            <div
              className={cn(
                'review-flip-face review-flip-back flex min-h-[340px] flex-col justify-between rounded-[28px] border-2 border-b-[6px] bg-card p-6 transition-colors md:min-h-[370px] md:p-8',
                exitDir === 'right'
                  ? 'border-emerald-500'
                  : exitDir === 'left'
                    ? 'border-primary'
                    : 'border-primary/45'
              )}
            >
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setIsRevealed(false)}
                  className="inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-bold text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Слово</span>
                </button>
                <AudioPlayerButton
                  textLez={currentCard.lemma_lez}
                  transcriptionRu={currentCard.transcription_ru}
                  audioPath={currentCard.audio_path}
                  audioStatus={currentCard.audio_status}
                />
              </div>

              <div className="my-auto space-y-5 py-3 text-center">
                {currentCard.image_path && (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img
                    src={currentCard.image_path}
                    alt={currentCard.translation_ru}
                    width={92}
                    height={92}
                    loading="lazy"
                    className="mx-auto h-[92px] w-[92px] rounded-2xl border-2 border-border bg-[#131D33] object-cover"
                  />
                )}

                <div>
                  <p className="text-sm font-semibold text-muted-foreground">
                    {currentCard.lemma_lez}
                  </p>
                  <p className="mt-1.5 text-3xl font-black tracking-tight text-primary md:text-4xl">
                    {currentCard.translation_ru}
                  </p>
                </div>

                {currentCard.example_lez && (
                  <div className="mx-auto max-w-sm border-l-2 border-primary/70 py-0.5 pl-3.5 text-left">
                    <p className="text-sm font-bold leading-snug text-foreground">
                      «{currentCard.example_lez}»
                    </p>
                    {currentCard.example_ru && (
                      <p className="mt-0.5 text-xs font-medium text-muted-foreground">
                        {currentCard.example_ru}
                      </p>
                    )}
                  </div>
                )}
              </div>

              <div className="h-2" aria-hidden="true" />
            </div>
          </div>
        </div>
      </div>

      {/* Tactile Duolingo 3D Action Dock (below the card, zero clutter) */}
      <div className="pt-1">
        {!isRevealed ? (
          <button
            type="button"
            onClick={() => setIsRevealed(true)}
            className="flex h-[54px] w-full cursor-pointer items-center justify-center rounded-2xl border-2 border-b-[5px] border-border bg-card px-6 text-sm font-black uppercase tracking-wider text-foreground transition-all hover:border-primary/50 hover:text-primary active:translate-y-[3px] active:border-b-2"
          >
            Показать ответ
          </button>
        ) : (
          <div className="grid grid-cols-2 gap-3.5">
            <button
              type="button"
              disabled={isPending || exitDir !== null}
              onClick={() => handleGrade(false)}
              className="flex h-[54px] cursor-pointer items-center justify-center gap-2 rounded-2xl border-2 border-b-[5px] border-[#B92B1C] bg-primary px-4 text-sm font-black uppercase tracking-wide text-[#F8FAFC] transition-all hover:brightness-105 active:translate-y-[3px] active:border-b-2 disabled:opacity-50"
            >
              <X className="h-4 w-4 stroke-[3]" />
              <span>Ещё раз</span>
            </button>

            <button
              type="button"
              disabled={isPending || exitDir !== null}
              onClick={() => handleGrade(true)}
              className="flex h-[54px] cursor-pointer items-center justify-center gap-2 rounded-2xl border-2 border-b-[5px] border-[#15803D] bg-[#22C55E] px-4 text-sm font-black uppercase tracking-wide text-white transition-all hover:brightness-105 active:translate-y-[3px] active:border-b-2 disabled:opacity-50"
            >
              <Check className="h-4 w-4 stroke-[3]" />
              <span>Помню</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
