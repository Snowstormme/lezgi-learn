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
  completedLessonsCount,
  nextDueLabel,
  nextLessonSlug,
}: SrsReviewDeckProps) {
  const [queue, setQueue] = useState<SrsReviewCardItem[]>(initialCards);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isRevealed, setIsRevealed] = useState(false);
  const [rememberedCount, setRememberedCount] = useState(0);
  const [missedCount, setMissedCount] = useState(0);
  const [hasCompletedSession, setHasCompletedSession] = useState(false);
  const [isPending, startTransition] = useTransition();

  const currentCard = queue[currentIndex];
  const remainingCount = Math.max(0, queue.length - currentIndex);

  const handleGrade = useCallback(
    (remembered: boolean) => {
      if (!currentCard || isPending) return;
      const grade: SrsRatingGrade = remembered ? 3 : 1;

      startTransition(async () => {
        const res = await reviewWordCardAction({
          wordId: currentCard.wordId,
          slug: currentCard.slug,
          grade,
          currentState: currentCard.cardState,
        });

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
        setCurrentIndex(nextIndex);
      });
    },
    [currentCard, currentIndex, isPending, queue.length]
  );

  // Desktop keyboard shortcuts: Space/Enter to flip, 1/Left = Не помню, 2/Right = Помню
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
  }

  // 1. No completed lessons yet -> atmospheric hero empty state
  if (totalLearnedWords === 0) {
    return (
      <div className="mx-auto w-full max-w-xl">
        <div className="overflow-hidden rounded-[28px] border border-border/80 bg-card shadow-[0_14px_38px_-16px_rgba(15,23,42,0.2)] dark:shadow-[0_18px_42px_-16px_rgba(0,0,0,0.6)]">
          {/* Subtle Shalbuzdag atmospheric header band */}
          <div className="relative flex h-44 flex-col items-center justify-center overflow-hidden bg-[#0B132B]">
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-cover bg-center opacity-55"
              style={{ backgroundImage: "url('/images/brand/lezgica-hero.jpg')" }}
            />
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-gradient-to-b from-[#080E22]/35 via-[#080E22]/45 to-card"
            />
            <div className="relative z-10 flex h-28 w-28 items-center justify-center">
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-2 rounded-full bg-primary/30 blur-2xl"
              />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/images/ui/review-cards.webp"
                alt=""
                width={108}
                height={108}
                aria-hidden="true"
                className="relative z-10 h-[108px] w-[108px] object-contain drop-shadow-[0_14px_24px_rgba(0,0,0,0.38)]"
              />
            </div>
          </div>

          <div className="space-y-5 px-6 pb-7 pt-2 text-center md:px-8">
            <div className="space-y-1.5">
              <h1 className="text-xl font-extrabold tracking-tight text-foreground md:text-2xl">
                Пока нет пройденных слов
              </h1>
              <p className="mx-auto max-w-sm text-sm leading-relaxed text-muted-foreground">
                Пройдите первый урок курса — все изученные слова автоматически появятся здесь для повторения.
              </p>
            </div>

            <Link
              href={`/lesson/${nextLessonSlug}`}
              className="mx-auto flex h-12 w-full max-w-xs items-center justify-center rounded-2xl border-2 border-b-4 border-[#B92B1C] bg-primary px-6 text-sm font-extrabold uppercase tracking-wider text-[#F8FAFC] shadow-[0_8px_20px_-6px_rgba(240,78,55,0.45)] transition-all hover:brightness-105 active:translate-y-[2px] active:border-b-2"
            >
              Пройти 1-й урок
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // 2. Daily queue finished (celebration or all caught up)
  if (!currentCard) {
    const justFinished = hasCompletedSession && rememberedCount + missedCount > 0;

    return (
      <div className="mx-auto w-full max-w-xl">
        <div className="relative overflow-hidden rounded-[28px] border border-border/80 bg-card shadow-[0_14px_38px_-16px_rgba(15,23,42,0.2)] dark:shadow-[0_18px_42px_-16px_rgba(0,0,0,0.6)]">
          {justFinished && <ConfettiBurst />}

          {/* Atmospheric celebration header */}
          <div className="relative flex h-44 flex-col items-center justify-center overflow-hidden bg-[#0B132B]">
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-cover bg-center opacity-50"
              style={{ backgroundImage: "url('/images/brand/lezgica-hero.jpg')" }}
            />
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-gradient-to-b from-emerald-950/35 via-[#080E22]/50 to-card"
            />
            <div className="relative z-10 flex h-28 w-28 items-center justify-center">
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-1 rounded-full bg-emerald-500/35 blur-2xl"
              />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/images/ui/review-done-shield.webp"
                alt=""
                width={108}
                height={108}
                aria-hidden="true"
                className="animate-duo-pop relative z-10 h-[108px] w-[108px] object-contain drop-shadow-[0_14px_24px_rgba(16,185,129,0.35)]"
              />
            </div>
          </div>

          <div className="space-y-5 px-6 pb-7 pt-2 text-center md:px-8">
            <div className="space-y-2">
              <h1 className="text-xl font-extrabold tracking-tight text-foreground md:text-2xl">
                {justFinished
                  ? 'Повторение на сегодня завершено'
                  : 'На сегодня всё повторено'}
              </h1>

              {nextDueLabel && !justFinished && (
                <div className="mx-auto inline-flex items-center gap-1.5 rounded-full border border-border/80 bg-secondary/70 px-3 py-1 text-xs font-semibold text-muted-foreground">
                  <Clock className="h-3.5 w-3.5 text-primary" />
                  <span>Следующее повторение {nextDueLabel}</span>
                </div>
              )}
            </div>

            {/* Clean 3-column summary stats */}
            <div className="grid grid-cols-3 gap-2.5">
              <div className="rounded-2xl border border-border/70 bg-secondary/35 px-3 py-3">
                <p className="text-lg font-extrabold tabular-nums text-foreground">
                  {totalLearnedWords}
                </p>
                <p className="text-[11px] font-medium text-muted-foreground">
                  слов в базе
                </p>
              </div>
              <div className="rounded-2xl border border-border/70 bg-secondary/35 px-3 py-3">
                <p className="text-lg font-extrabold tabular-nums text-emerald-600 dark:text-emerald-400">
                  {justFinished ? rememberedCount : completedLessonsCount}
                </p>
                <p className="text-[11px] font-medium text-muted-foreground">
                  {justFinished ? 'вспомнили' : 'уроков пройдено'}
                </p>
              </div>
              <div className="rounded-2xl border border-border/70 bg-secondary/35 px-3 py-3">
                <p className="text-lg font-extrabold tabular-nums text-primary">
                  {justFinished ? missedCount : allLearnedCards.length}
                </p>
                <p className="text-[11px] font-medium text-muted-foreground">
                  {justFinished ? 'на повтор' : 'доступно сейчас'}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 pt-1">
              <button
                type="button"
                onClick={handleStartEarlyPractice}
                className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl border border-border bg-secondary/70 px-4 text-sm font-bold text-foreground transition-colors hover:bg-secondary active:scale-[0.98]"
              >
                <RotateCcw className="h-4 w-4" />
                <span>Повторить ещё</span>
              </button>
              <Link
                href="/learn"
                className="flex h-12 w-full items-center justify-center rounded-2xl border-2 border-b-4 border-[#B92B1C] bg-primary px-4 text-sm font-extrabold text-[#F8FAFC] shadow-[0_8px_18px_-6px_rgba(240,78,55,0.45)] transition-all hover:brightness-105 active:translate-y-[2px] active:border-b-2"
              >
                К урокам
              </Link>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-xl space-y-5">
      {/* Clean Studio Top Stats Bar */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border/80 bg-card px-3 py-1 text-xs font-bold tabular-nums text-foreground shadow-xs">
              <span>{currentIndex + 1}</span>
              <span className="text-muted-foreground/60">/</span>
              <span className="text-muted-foreground">{queue.length}</span>
            </span>
            <span className="text-xs font-medium text-muted-foreground">
              В базе: {totalLearnedWords}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            {rememberedCount > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/14 px-2.5 py-1 text-[11px] font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                <Check className="h-3 w-3 stroke-[2.8]" />
                {rememberedCount}
              </span>
            )}
            {missedCount > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-primary/14 px-2.5 py-1 text-[11px] font-bold tabular-nums text-primary">
                <RotateCcw className="h-3 w-3 stroke-[2.5]" />
                {missedCount}
              </span>
            )}
          </div>
        </div>

        <LessonProgressBar current={currentIndex} total={queue.length} />
      </div>

      {/* Physical Stacked 3D Flip Deck */}
      <div className="relative pb-4">
        {/* Background stacked cards for depth */}
        {remainingCount > 2 && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-7 bottom-0 top-5 rounded-[28px] border border-border/50 bg-card/55 shadow-sm"
          />
        )}
        {remainingCount > 1 && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-3.5 bottom-2 top-2.5 rounded-[28px] border border-border/70 bg-card/80 shadow-sm"
          />
        )}

        {/* Active 3D Flip Flashcard */}
        <div className="review-flip-scene relative z-10">
          <div
            key={`${currentCard.slug}-${currentIndex}`}
            className={`review-flip-card ${isRevealed ? 'is-flipped' : ''}`}
          >
            {/* Front Face — Lezgi prompt */}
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
              className="review-flip-face flex min-h-[400px] cursor-pointer flex-col justify-between overflow-hidden rounded-[28px] border border-border/80 bg-gradient-to-b from-card via-card to-secondary/20 shadow-[0_14px_38px_-16px_rgba(15,23,42,0.22)] transition-shadow hover:shadow-[0_18px_44px_-14px_rgba(15,23,42,0.28)] dark:shadow-[0_18px_44px_-14px_rgba(0,0,0,0.65)] md:min-h-[420px]"
            >
              {/* Top Card Bar */}
              <div className="flex items-center justify-between px-5 pt-5">
                <span className="rounded-full bg-secondary/75 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                  Лезгинский
                </span>
                <div onClick={(e) => e.stopPropagation()}>
                  <AudioPlayerButton
                    textLez={currentCard.lemma_lez}
                    transcriptionRu={currentCard.transcription_ru}
                    audioPath={currentCard.audio_path}
                    audioStatus={currentCard.audio_status}
                  />
                </div>
              </div>

              {/* Sculptural Center Word */}
              <div className="my-auto px-6 py-8 text-center">
                <p className="text-4xl font-extrabold tracking-tight text-foreground md:text-5xl">
                  {currentCard.lemma_lez}
                </p>
                {currentCard.transcription_ru && (
                  <p className="mt-3.5 inline-block rounded-full bg-secondary/70 px-3.5 py-1 text-sm font-medium text-muted-foreground">
                    [{currentCard.transcription_ru}]
                  </p>
                )}
              </div>

              {/* Flip Action Footer */}
              <div className="px-5 pb-5">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsRevealed(true);
                  }}
                  className="flex h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-2xl bg-secondary/85 px-6 text-sm font-bold text-foreground transition-all hover:bg-secondary active:scale-[0.99]"
                >
                  <span>Показать перевод</span>
                  <kbd className="hidden rounded-md border border-border/80 bg-card px-1.5 py-0.5 font-sans text-[10px] font-semibold text-muted-foreground md:inline-block">
                    Space
                  </kbd>
                </button>
              </div>
            </div>

            {/* Back Face — Revealed translation, example & grading */}
            <div className="review-flip-face review-flip-back flex min-h-[400px] flex-col justify-between overflow-hidden rounded-[28px] border border-primary/35 bg-gradient-to-b from-card via-card to-primary/[0.04] shadow-[0_16px_42px_-14px_rgba(240,78,55,0.22)] dark:shadow-[0_18px_44px_-14px_rgba(0,0,0,0.7)] md:min-h-[420px]">
              {/* Top Crimson Accent Line */}
              <div className="h-1 w-full bg-gradient-to-r from-primary/60 via-primary to-amber-400/70" />

              <div className="flex items-center justify-between gap-2 px-5 pt-4">
                <button
                  type="button"
                  onClick={() => setIsRevealed(false)}
                  className="inline-flex items-center gap-1 rounded-full bg-secondary/75 px-3 py-1 text-xs font-bold text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>К слову</span>
                </button>
                <AudioPlayerButton
                  textLez={currentCard.lemma_lez}
                  transcriptionRu={currentCard.transcription_ru}
                  audioPath={currentCard.audio_path}
                  audioStatus={currentCard.audio_status}
                />
              </div>

              <div className="my-auto space-y-4 px-6 py-4 text-center">
                {currentCard.image_path && (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img
                    src={currentCard.image_path}
                    alt={currentCard.translation_ru}
                    width={88}
                    height={88}
                    loading="lazy"
                    className="mx-auto h-[88px] w-[88px] rounded-2xl border border-border/80 bg-[#131D33] object-cover shadow-md"
                  />
                )}

                <div>
                  <p className="text-sm font-semibold text-muted-foreground">
                    {currentCard.lemma_lez}
                    {currentCard.transcription_ru
                      ? ` · [${currentCard.transcription_ru}]`
                      : ''}
                  </p>
                  <p className="mt-1.5 text-2xl font-extrabold tracking-tight text-primary md:text-3xl">
                    {currentCard.translation_ru}
                  </p>
                </div>

                {currentCard.example_lez && (
                  <div className="mx-auto max-w-sm border-l-2 border-primary/70 py-0.5 pl-3.5 text-left">
                    <p className="text-sm font-semibold leading-snug text-foreground">
                      «{currentCard.example_lez}»
                    </p>
                    {currentCard.example_ru && (
                      <p className="mt-1 text-xs text-muted-foreground">
                        {currentCard.example_ru}
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* Tactile 2-Button Grading */}
              <div className="grid grid-cols-2 gap-3 px-5 pb-5">
                <button
                  type="button"
                  disabled={isPending}
                  onClick={() => handleGrade(false)}
                  className="flex h-12 cursor-pointer items-center justify-center gap-2 rounded-2xl border border-primary/25 bg-primary/10 px-3 text-sm font-bold text-primary transition-all hover:bg-primary/18 active:scale-[0.98] disabled:opacity-50"
                >
                  <X className="h-4 w-4 stroke-[2.6]" />
                  <span>Не помню</span>
                  <kbd className="hidden rounded-md bg-primary/15 px-1.5 py-0.5 font-sans text-[10px] font-semibold text-primary md:inline-block">
                    1
                  </kbd>
                </button>

                <button
                  type="button"
                  disabled={isPending}
                  onClick={() => handleGrade(true)}
                  className="flex h-12 cursor-pointer items-center justify-center gap-2 rounded-2xl border-2 border-b-4 border-emerald-700 bg-emerald-600 px-3 text-sm font-bold text-white shadow-[0_8px_18px_-6px_rgba(16,185,129,0.45)] transition-all hover:brightness-105 active:translate-y-[2px] active:border-b-2 disabled:opacity-50"
                >
                  <Check className="h-4 w-4 stroke-[2.8]" />
                  <span>Помню</span>
                  <kbd className="hidden rounded-md bg-white/20 px-1.5 py-0.5 font-sans text-[10px] font-semibold text-white md:inline-block">
                    2
                  </kbd>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
