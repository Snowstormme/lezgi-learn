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
        <CardHeader className="space-y-2 text-center">
          <CardTitle className="text-base font-bold text-foreground">
            Пока нет пройденных слов
          </CardTitle>
          <p className="mx-auto max-w-xs text-xs leading-relaxed text-muted-foreground">
            В повторение попадают слова из уроков, которые вы уже прошли.
            Завершите первый урок, чтобы открыть карточки.
          </p>
        </CardHeader>
        <CardContent>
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
        <CardHeader className="space-y-2 text-center">
          <CardTitle className="text-base font-bold text-foreground">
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

      {/* Interactive Flashcard — clean full-focus card */}
      <Card className="flex min-h-[420px] flex-col justify-between border border-border bg-card">
        <CardHeader className="flex flex-1 flex-col justify-between space-y-4 pb-4">
          <div className="flex items-center justify-end">
            <AudioPlayerButton
              textLez={currentCard.lemma_lez}
              transcriptionRu={currentCard.transcription_ru}
              audioPath={currentCard.audio_path}
              audioStatus={currentCard.audio_status}
            />
          </div>

          <div className="my-auto py-10 text-center">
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

        <CardContent className="space-y-4 pb-6">
          {!isRevealed ? (
            <button
              type="button"
              onClick={() => setIsRevealed(true)}
              className="flex h-12 w-full cursor-pointer items-center justify-center rounded-xl border border-border bg-secondary px-6 text-sm font-semibold text-foreground transition-colors hover:bg-secondary/80"
            >
              Показать перевод
            </button>
          ) : (
            <div className="animate-duo-popover space-y-4">
              {/* Revealed Answer Panel */}
              <div className="space-y-2.5 rounded-xl border border-border bg-secondary/40 p-4 text-center">
                {currentCard.image_path && (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img
                    src={currentCard.image_path}
                    alt={currentCard.translation_ru}
                    width={80}
                    height={80}
                    loading="lazy"
                    className="mx-auto h-20 w-20 rounded-2xl border border-border/80 bg-[#131D33] object-cover"
                  />
                )}
                <p className="text-xl font-bold text-primary">
                  {currentCard.translation_ru}
                </p>
                {currentCard.example_lez && (
                  <div className="border-t border-border/70 pt-2.5 text-sm">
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

              {/* Simple 2-button grading: Didn't remember / Remembered */}
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  disabled={isPending}
                  onClick={() => handleGrade(false)}
                  className="flex h-12 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-primary/40 bg-primary/10 px-3 text-sm font-semibold text-primary transition-colors hover:bg-primary/20 disabled:opacity-50"
                >
                  <X className="h-4 w-4 stroke-[2.5]" />
                  <span>Не помню</span>
                </button>

                <button
                  type="button"
                  disabled={isPending}
                  onClick={() => handleGrade(true)}
                  className="flex h-12 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
                >
                  <Check className="h-4 w-4 stroke-[2.5]" />
                  <span>Помню</span>
                </button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
