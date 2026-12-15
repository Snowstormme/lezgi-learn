'use client';

import { useState, useTransition } from 'react';
import { Check, Clock, RotateCcw, X } from 'lucide-react';
import { Link } from '@/lib/i18n/routing';
import type { SrsReviewCardItem } from '@/features/learning/srs-queries';
import type { SrsRatingGrade } from '@/features/learning/fsrs';
import { reviewWordCardAction } from '@/features/learning/srs-actions';
import { AudioPlayerButton } from '@/features/shared/components/audio-player-button';
import { ConfettiBurst } from '@/components/course/ConfettiBurst';
import { LessonProgressBar } from '@/components/ui/progress-bar';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';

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
  isAuthenticated,
}: SrsReviewDeckProps) {
  const [queue, setQueue] = useState<SrsReviewCardItem[]>(initialCards);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isRevealed, setIsRevealed] = useState(false);
  const [rememberedCount, setRememberedCount] = useState(0);
  const [missedCount, setMissedCount] = useState(0);
  const [hasCompletedSession, setHasCompletedSession] = useState(false);
  const [isPending, startTransition] = useTransition();

  const currentCard = queue[currentIndex];

  function handleGrade(remembered: boolean) {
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
        // Re-queue missed card at the end of today's session so user practices it again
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
  }

  function handleStartEarlyPractice() {
    setQueue(allLearnedCards);
    setCurrentIndex(0);
    setRememberedCount(0);
    setMissedCount(0);
    setHasCompletedSession(false);
    setIsRevealed(false);
  }

  // 1. No completed lessons yet -> strict "only what you've learned" empty state
  if (totalLearnedWords === 0) {
    return (
      <Card className="border border-border bg-card">
        <CardHeader className="space-y-2.5 pt-8 text-center">
          <div className="relative mx-auto mb-1 flex h-24 w-24 items-center justify-center">
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-2 rounded-full bg-primary/15 blur-xl"
            />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/images/ui/review-cards.webp"
              alt=""
              width={92}
              height={92}
              aria-hidden="true"
              className="relative z-10 h-[92px] w-[92px] object-contain drop-shadow-[0_10px_18px_rgba(0,0,0,0.16)]"
            />
          </div>
          <CardTitle className="text-lg font-extrabold text-foreground">
            Пока нет пройденных слов
          </CardTitle>
          <p className="mx-auto max-w-xs text-xs leading-relaxed text-muted-foreground">
            В повторение попадают слова из уроков, которые вы уже прошли.
            Завершите первый урок, чтобы открыть карточки.
          </p>
        </CardHeader>
        <CardContent className="pb-6">
          <Link
            href={`/lesson/${nextLessonSlug}`}
            className="flex h-11 w-full items-center justify-center rounded-xl bg-primary px-5 text-sm font-semibold text-[#F8FAFC] transition-opacity hover:opacity-90"
          >
            Пройти 1-й урок
          </Link>
        </CardContent>
      </Card>
    );
  }

  // 2. Daily queue finished (either just completed or already caught up for today)
  if (!currentCard) {
    const justFinished = hasCompletedSession && rememberedCount + missedCount > 0;

    return (
      <Card className="relative overflow-visible border border-border bg-card">
        {justFinished && <ConfettiBurst />}
        <CardHeader className="space-y-2.5 pt-8 text-center">
          <div className="relative mx-auto mb-1 flex h-24 w-24 items-center justify-center">
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-1 rounded-full bg-emerald-500/25 blur-xl"
            />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/images/ui/review-done-shield.webp"
              alt=""
              width={92}
              height={92}
              aria-hidden="true"
              className="animate-duo-pop relative z-10 h-[92px] w-[92px] object-contain drop-shadow-[0_10px_18px_rgba(16,185,129,0.28)]"
            />
          </div>
          <CardTitle className="text-lg font-extrabold text-foreground">
            {justFinished
              ? 'Повторение на сегодня завершено'
              : 'На сегодня всё повторено'}
          </CardTitle>
          {nextDueLabel && !justFinished && (
            <div className="mx-auto inline-flex items-center gap-1.5 rounded-lg border border-border bg-secondary px-2.5 py-1 text-xs font-medium text-muted-foreground">
              <Clock className="h-3.5 w-3.5" />
              <span>Следующее повторение {nextDueLabel}</span>
            </div>
          )}
        </CardHeader>
        <CardContent className="space-y-3">
          {!isAuthenticated && (
            <p className="rounded-lg border border-border bg-secondary/50 p-3 text-xs text-muted-foreground">
              Прогресс сохранён на этом устройстве. Войдите в аккаунт для
              синхронизации между устройствами.
            </p>
          )}
          <div className="grid grid-cols-2 gap-2.5">
            <Button
              type="button"
              variant="secondary"
              size="default"
              className="w-full"
              onClick={handleStartEarlyPractice}
            >
              <RotateCcw className="h-4 w-4" />
              <span>Повторить ещё</span>
            </Button>
            <Link
              href="/learn"
              className="flex h-10 w-full items-center justify-center rounded-xl bg-primary px-4 text-xs font-semibold text-[#F8FAFC] transition-opacity hover:opacity-90"
            >
              К урокам
            </Link>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      {/* Daily queue progress & stats header */}
      <div className="flex items-center justify-between text-xs font-medium text-muted-foreground">
        <span>Пройдено слов: {totalLearnedWords}</span>
        <span className="tabular-nums font-semibold text-foreground">
          {currentIndex + 1} / {queue.length}
        </span>
      </div>

      <LessonProgressBar current={currentIndex} total={queue.length} />

      {/* Interactive 3D Flip Flashcard */}
      <div className="review-flip-scene">
        <div
          key={`${currentCard.slug}-${currentIndex}`}
          className={`review-flip-card ${isRevealed ? 'is-flipped' : ''}`}
        >
          {/* Front Face — Lezgi prompt */}
          <Card
            onClick={() => {
              if (!isRevealed) setIsRevealed(true);
            }}
            className="review-flip-face flex min-h-[420px] cursor-pointer flex-col justify-between rounded-3xl border-2 border-b-4 border-border bg-card shadow-sm transition-shadow hover:shadow-md"
          >
            <CardHeader className="flex flex-1 flex-col justify-between space-y-4 pb-4">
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

              <div className="my-auto py-8 text-center">
                <p className="text-4xl font-bold tracking-tight text-foreground">
                  {currentCard.lemma_lez}
                </p>
                {currentCard.transcription_ru && (
                  <p className="mt-2.5 text-sm text-muted-foreground">
                    [{currentCard.transcription_ru}]
                  </p>
                )}
              </div>
            </CardHeader>

            <CardContent className="pb-6">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setIsRevealed(true);
                }}
                className="duo-card-3d flex h-12 w-full cursor-pointer items-center justify-center rounded-2xl border-2 border-b-4 border-sky-500 border-b-sky-600 bg-sky-50 px-6 text-sm font-bold text-sky-700 transition-colors hover:bg-sky-100 dark:border-sky-400 dark:border-b-sky-500 dark:bg-sky-500/15 dark:text-sky-300"
              >
                Показать перевод
              </button>
            </CardContent>
          </Card>

          {/* Back Face — Revealed translation, example & grading */}
          <Card className="review-flip-face review-flip-back flex min-h-[420px] flex-col justify-between rounded-3xl border-2 border-b-4 border-sky-500/50 bg-card shadow-md">
            <CardHeader className="flex flex-1 flex-col justify-between space-y-3 pb-3">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setIsRevealed(false)}
                  className="rounded-lg px-2 py-1 text-xs font-semibold text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                >
                  ↺ Слово
                </button>
                <AudioPlayerButton
                  textLez={currentCard.lemma_lez}
                  transcriptionRu={currentCard.transcription_ru}
                  audioPath={currentCard.audio_path}
                  audioStatus={currentCard.audio_status}
                />
              </div>

              <div className="my-auto space-y-3 py-2 text-center">
                {currentCard.image_path && (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img
                    src={currentCard.image_path}
                    alt={currentCard.translation_ru}
                    width={84}
                    height={84}
                    loading="lazy"
                    className="mx-auto h-[84px] w-[84px] rounded-2xl border border-border/80 bg-[#131D33] object-cover shadow-sm"
                  />
                )}
                <div>
                  <p className="text-sm font-semibold text-muted-foreground">
                    {currentCard.lemma_lez}
                  </p>
                  <p className="mt-1 text-2xl font-extrabold tracking-tight text-primary">
                    {currentCard.translation_ru}
                  </p>
                </div>

                {currentCard.example_lez && (
                  <div className="mx-auto max-w-xs rounded-xl border border-border/70 bg-secondary/45 px-3.5 py-2.5 text-sm">
                    <p className="font-semibold text-foreground">
                      «{currentCard.example_lez}»
                    </p>
                    {currentCard.example_ru && (
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {currentCard.example_ru}
                      </p>
                    )}
                  </div>
                )}
              </div>
            </CardHeader>

            <CardContent className="pb-6">
              {/* Tactile Duolingo-style 2-button grading */}
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  disabled={isPending}
                  onClick={() => handleGrade(false)}
                  className="duo-card-3d flex h-12 cursor-pointer items-center justify-center gap-1.5 rounded-2xl border-2 border-b-4 border-primary/45 border-b-primary/70 bg-primary/10 px-3 text-sm font-bold text-primary transition-colors hover:bg-primary/15 disabled:opacity-50"
                >
                  <X className="h-4 w-4 stroke-[2.5]" />
                  <span>Не помню</span>
                </button>

                <button
                  type="button"
                  disabled={isPending}
                  onClick={() => handleGrade(true)}
                  className="duo-card-3d flex h-12 cursor-pointer items-center justify-center gap-1.5 rounded-2xl border-2 border-b-4 border-emerald-500 border-b-emerald-700 bg-emerald-500 px-3 text-sm font-bold text-white transition-all hover:brightness-105 disabled:opacity-50"
                >
                  <Check className="h-4 w-4 stroke-[2.5]" />
                  <span>Помню</span>
                </button>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
