import { notFound } from 'next/navigation';
import { RotateCcw } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import { getPublishedLessonDetail } from '@/features/learning/queries';
import { AnimatedResultStats } from '@/features/learning/components/animated-result-stats';
import { ConfettiBurst } from '@/components/course/ConfettiBurst';
import { Link } from '@/lib/i18n/routing';
import { AudioPlayerButton } from '@/features/shared/components/audio-player-button';
import { getCurrentAuthUser } from '@/lib/supabase/server';
import { buildPageMetadata } from '@/lib/seo';

export const metadata = buildPageMetadata({
  title: 'Результаты урока',
  description: 'Итоги прохождения урока лезгинского языка на Lezgica.',
  path: '/learn',
  noIndex: true,
});

export default async function LessonResultScreenPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{
    score?: string;
    correct?: string;
    total?: string;
    saved?: string;
  }>;
}) {
  const { slug } = await params;
  const sp = await searchParams;
  const tResult = await getTranslations('result');

  const [lesson, authUser] = await Promise.all([
    getPublishedLessonDetail(slug),
    getCurrentAuthUser(),
  ]);
  if (!lesson) {
    notFound();
  }

  const total = Math.max(1, Number(sp.total) || lesson.exercises.length);
  const correct = Math.min(total, Math.max(0, Number(sp.correct) || total));
  const score = Math.min(
    100,
    Math.max(0, Number(sp.score) ?? Math.round((correct / total) * 100))
  );
  const savedToAccount = sp.saved === '1' || Boolean(authUser);

  return (
    <div className="space-y-6 py-4">
      {/* 3D Golden Trophy Celebration (1A) */}
      <div className="space-y-3 text-center">
        <div className="relative mx-auto flex h-28 w-28 items-center justify-center">
          {score >= 70 && <ConfettiBurst />}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-1 rounded-full bg-gradient-to-tr from-primary/30 via-amber-400/35 to-amber-200/20 blur-xl"
          />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/images/ui/lesson-trophy.webp"
            alt="Урок пройден"
            width={108}
            height={108}
            className="animate-duo-pop relative z-10 h-[108px] w-[108px] object-contain drop-shadow-[0_12px_20px_rgba(240,78,55,0.28)]"
          />
        </div>

        <h1 className="text-3xl font-black tracking-tight text-foreground">
          {tResult('title')}
        </h1>
        <p className="text-sm font-bold text-muted-foreground">
          {tResult('subtitle', { lessonTitle: lesson.title_ru })}
        </p>
      </div>

      {/* Animated Stat Boxes */}
      <AnimatedResultStats
        score={score}
        correct={correct}
        total={total}
      />

      {/* Save prompt if guest */}
      {!savedToAccount && (
        <div className="flex items-center justify-between gap-3 rounded-2xl border-2 border-b-4 border-border bg-card p-4">
          <p className="text-xs font-bold text-muted-foreground">
            Создайте профиль, чтобы сохранить прогресс и серию занятий!
          </p>
          <Link
            href="/login"
            className="flex h-10 shrink-0 items-center rounded-xl border-2 border-b-4 border-[#CBD5E1] bg-[#F8FAFC] px-3.5 text-xs font-black uppercase text-[#0B132B] active:translate-y-[1px]"
          >
            Войти
          </Link>
        </div>
      )}

      {/* Words practiced in this lesson */}
      {lesson.practice_words.length > 0 && (
        <div className="space-y-2.5">
          <p className="text-xs font-black uppercase tracking-wider text-muted-foreground">
            {tResult('wordsLearnedTitle')}
          </p>
          <div className="space-y-2">
            {lesson.practice_words.map((word) => (
              <div
                key={word.slug}
                className="flex items-center justify-between gap-3 rounded-2xl border-2 border-b-4 border-border bg-card px-4 py-3"
              >
                <div className="flex min-w-0 items-center gap-3">
                  {word.image_path && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={word.image_path}
                      alt={word.translation_ru}
                      className="h-12 w-12 shrink-0 rounded-xl border border-border/80 bg-[#131D33] object-cover"
                    />
                  )}
                  <div className="min-w-0">
                    <p className="text-base font-black text-primary">
                      {word.lemma_lez}
                    </p>
                    <p className="text-xs font-bold text-foreground">
                      {word.translation_ru}
                    </p>
                  </div>
                </div>
                <AudioPlayerButton
                  textLez={word.lemma_lez}
                  transcriptionRu={word.transcription_ru}
                />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Full-height Action Buttons */}
      <div className="space-y-3 pt-2">
        <Link
          href={
            lesson.next_lesson_slug
              ? `/lesson/${lesson.next_lesson_slug}`
              : '/learn'
          }
          className="flex min-h-[56px] w-full items-center justify-center rounded-2xl border-2 border-b-4 border-[#B92B1C] bg-primary px-6 py-3.5 text-base font-bold text-[#F8FAFC] transition-all hover:brightness-105 active:translate-y-[2px] active:border-b-2"
        >
          Продолжить
        </Link>

        <div className="grid grid-cols-2 gap-3">
          <Link
            href="/learn"
            className="flex min-h-[48px] items-center justify-center rounded-2xl border-2 border-b-4 border-border bg-card px-4 py-2.5 text-center text-xs font-bold text-foreground transition-all hover:bg-secondary active:translate-y-[2px] active:border-b-2"
          >
            К курсу
          </Link>

          <Link
            href={`/lesson/${lesson.slug}`}
            className="flex min-h-[48px] items-center justify-center gap-1.5 rounded-2xl border-2 border-b-4 border-[#CBD5E1] bg-[#F8FAFC] px-4 py-2.5 text-center text-xs font-bold text-[#0B132B] transition-all hover:bg-white active:translate-y-[2px] active:border-b-2"
          >
            <RotateCcw className="h-4 w-4" />
            <span>Повторить</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
