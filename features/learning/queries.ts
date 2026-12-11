import { cache } from 'react';
import { cookies } from 'next/headers';
import { isSupabaseConfigured } from '@/lib/env';
import {
  createSupabaseServerClient,
  getCurrentAuthUser,
} from '@/lib/supabase/server';
import { loadAndValidateContentBundle } from '@/content/loader';
import { type ExerciseSeed } from '@/content/schema';
import {
  applySequentialUnlockAcrossUnits,
  GUEST_COMPLETED_COOKIE,
  parseGuestProgressCookie,
  type GuestProgressMap,
} from './progression';

export interface LessonGuideWord {
  lez: string;
  ru: string;
  transcription_ru: string | null;
  image_path?: string | null;
}

export interface LessonSummary {
  id?: string;
  slug: string;
  order_index: number;
  title_ru: string;
  grammar_tip_ru: string | null;
  exercises_count: number;
  is_completed: boolean;
  is_unlocked: boolean;
  best_score: number | null;
  words?: LessonGuideWord[];
}

export interface LessonAccessStatus {
  exists: boolean;
  isUnlocked: boolean;
  activeLessonSlug: string | null;
  previousLessonTitle: string | null;
}

export interface UnitWithLessons {
  slug: string;
  order_index: number;
  title_ru: string;
  description_ru: string | null;
  lessons: LessonSummary[];
  completed_count: number;
  source: 'supabase' | 'local-seed-preview';
}

export interface LessonPracticeWord {
  id?: string;
  slug: string;
  lemma_lez: string;
  translation_ru: string;
  transcription_ru: string | null;
  image_path?: string | null;
}

export type LessonExerciseItem = ExerciseSeed & {
  id?: string;
};

export interface LessonDetail {
  id?: string;
  slug: string;
  unit_slug: string;
  unit_title_ru: string;
  order_index: number;
  title_ru: string;
  grammar_tip_ru: string | null;
  exercises: LessonExerciseItem[];
  practice_words: LessonPracticeWord[];
  next_lesson_slug: string | null;
  word_images?: Record<string, string>;
  word_transcriptions?: Record<string, string>;
}

async function readGuestProgressSafe(): Promise<GuestProgressMap> {
  try {
    const cookieStore = await cookies();
    return parseGuestProgressCookie(
      cookieStore.get(GUEST_COMPLETED_COOKIE)?.value
    );
  } catch {
    return {};
  }
}

export const getClaimedMilestoneKeys = cache(async (): Promise<string[]> => {
  const user = await getCurrentAuthUser();

  if (user && isSupabaseConfigured()) {
    try {
      const supabase = await createSupabaseServerClient();
      const { data, error } = await supabase
        .from('user_milestone_claims')
        .select('chest_key')
        .eq('user_id', user.id);

      if (!error && data) {
        return data.map((row) => row.chest_key);
      }
    } catch {
      // Fall back to empty list if migration 0005 has not been applied yet
    }
    return [];
  }

  const guestProgress = await readGuestProgressSafe();
  return Object.keys(guestProgress).filter((key) => key.startsWith('chest-'));
});

export const getPublishedUnitsWithLessons = cache(
  async (): Promise<UnitWithLessons[]> => {
    const bundle = loadAndValidateContentBundle();
    const user = await getCurrentAuthUser();

    const progressBySlug = new Map<
      string,
      { status: string; score: number | null }
    >();

    if (user && isSupabaseConfigured()) {
      try {
        const supabase = await createSupabaseServerClient();
        const [{ data: dbLessons }, { data: progressRows }] = await Promise.all(
          [
            supabase
              .from('lessons')
              .select('id, slug')
              .eq('status', 'published'),
            supabase
              .from('user_progress')
              .select('lesson_id, status, score')
              .eq('user_id', user.id),
          ]
        );

        const slugByLessonId = new Map(
          (dbLessons ?? []).map((l) => [l.id, l.slug])
        );

        for (const row of progressRows ?? []) {
          const lessonSlug = slugByLessonId.get(row.lesson_id);
          if (lessonSlug) {
            progressBySlug.set(lessonSlug, {
              status: row.status,
              score: row.score,
            });
          }
        }
      } catch {
        // Fallback to local progress
      }
    }

    const guestProgress = user ? {} : await readGuestProgressSafe();

    const publishedWordBySlug = new Map(
      bundle.words
        .filter((w) => w.status === 'published')
        .map((w) => [w.slug, w])
    );
    const publishedWordByLemma = new Map(
      bundle.words
        .filter((w) => w.status === 'published')
        .map((w) => [
          w.lemma_lez.toLowerCase().replace(/[!?.,]/g, '').trim(),
          w,
        ])
    );

    const publishedUnits = [...bundle.units]
      .filter((u) => u.status === 'published')
      .sort((a, b) => a.order_index - b.order_index);

    const units = publishedUnits.map((unit) => {
      const unitLessons = [...bundle.lessons]
        .filter((l) => l.unit_slug === unit.slug && l.status === 'published')
        .sort((a, b) => a.order_index - b.order_index)
        .map((l) => {
          const prog = progressBySlug.get(l.slug);
          const guestScore = user ? undefined : guestProgress[l.slug];
          const isCompleted =
            prog?.status === 'completed' || guestScore !== undefined;
          const publishedExercises = l.exercises.filter(
            (e) => e.status === 'published'
          );

          const words: LessonGuideWord[] = [];
          if (!l.slug.includes('exam')) {
            const seenWordKeys = new Set<string>();
            for (const ex of publishedExercises) {
              for (const tw of ex.payload.teach_words ?? []) {
                const normKey = tw.lez
                  .toLowerCase()
                  .replace(/[!?.,]/g, '')
                  .trim();
                if (!normKey || seenWordKeys.has(normKey)) continue;
                seenWordKeys.add(normKey);
                const fallbackDict = publishedWordByLemma.get(normKey);
                words.push({
                  lez: tw.lez,
                  ru: tw.ru,
                  transcription_ru:
                    tw.transcription_ru ??
                    fallbackDict?.transcription_ru ??
                    null,
                  image_path:
                    tw.image_path ?? fallbackDict?.image_path ?? null,
                });
              }
            }
            for (const ex of publishedExercises) {
              if (!ex.word_slug) continue;
              const dictWord = publishedWordBySlug.get(ex.word_slug);
              if (!dictWord) continue;
              const normKey = dictWord.lemma_lez
                .toLowerCase()
                .replace(/[!?.,]/g, '')
                .trim();
              if (!normKey || seenWordKeys.has(normKey)) continue;
              seenWordKeys.add(normKey);
              words.push({
                lez: dictWord.lemma_lez,
                ru: dictWord.translation_ru,
                transcription_ru: dictWord.transcription_ru ?? null,
                image_path: dictWord.image_path ?? null,
              });
            }
          }

          return {
            slug: l.slug,
            order_index: l.order_index,
            title_ru: l.title_ru,
            grammar_tip_ru: l.grammar_tip_ru ?? null,
            exercises_count: publishedExercises.length,
            is_completed: isCompleted,
            best_score: prog?.score ?? guestScore ?? null,
            words,
          };
        });

      return {
        slug: unit.slug,
        order_index: unit.order_index,
        title_ru: unit.title_ru,
        description_ru: unit.description_ru ?? null,
        source: user ? ('supabase' as const) : ('local-seed-preview' as const),
        lessons: unitLessons,
        completed_count: unitLessons.filter((l) => l.is_completed).length,
      };
    });

    return applySequentialUnlockAcrossUnits(units);
  }
);

export async function getLessonAccessStatus(
  slug: string
): Promise<LessonAccessStatus> {
  const units = await getPublishedUnitsWithLessons();
  const orderedLessons = units.flatMap((u) => u.lessons);
  const targetIdx = orderedLessons.findIndex((l) => l.slug === slug);

  if (targetIdx === -1) {
    return {
      exists: false,
      isUnlocked: false,
      activeLessonSlug: orderedLessons[0]?.slug ?? null,
      previousLessonTitle: null,
    };
  }

  const target = orderedLessons[targetIdx];
  const prev = targetIdx > 0 ? orderedLessons[targetIdx - 1] : null;
  const active =
    orderedLessons.find((l) => l.is_unlocked && !l.is_completed) ??
    orderedLessons[0] ??
    null;

  return {
    exists: true,
    isUnlocked: target.is_unlocked,
    activeLessonSlug: active?.slug ?? null,
    previousLessonTitle: prev?.title_ru ?? null,
  };
}

let cachedLessonDetailsBySlug: Map<string, LessonDetail> | null = null;

export async function getPublishedLessonDetail(
  slug: string
): Promise<LessonDetail | null> {
  if (!cachedLessonDetailsBySlug) {
    const bundle = loadAndValidateContentBundle();
    const publishedWords = bundle.words.filter((w) => w.status === 'published');
    const wordBySlug = new Map(publishedWords.map((w) => [w.slug, w]));
    const globalWordImages: Record<string, string> = {};
    const globalWordTranscriptions: Record<string, string> = {};
    for (const w of publishedWords) {
      const lezKey = w.lemma_lez.toLowerCase().trim();
      if (w.transcription_ru) {
        globalWordTranscriptions[lezKey] = w.transcription_ru;
      }
      if (w.image_path) {
        globalWordImages[lezKey] = w.image_path;
        globalWordImages[w.translation_ru.toLowerCase().trim()] = w.image_path;
        for (const part of w.translation_ru.split(/\s*(?:\/|;|,)\s*/)) {
          const cleanPart = part.toLowerCase().trim();
          if (cleanPart) globalWordImages[cleanPart] = w.image_path;
        }
      }
    }
    const unitBySlug = new Map(bundle.units.map((u) => [u.slug, u]));

    const map = new Map<string, LessonDetail>();
    const publishedLessons = [...bundle.lessons]
      .filter((l) => l.status === 'published')
      .sort(
        (a, b) =>
          (unitBySlug.get(a.unit_slug)?.order_index ?? 0) -
            (unitBySlug.get(b.unit_slug)?.order_index ?? 0) ||
          a.order_index - b.order_index
      );

    for (let idx = 0; idx < publishedLessons.length; idx++) {
      const lesson = publishedLessons[idx]!;
      const unit = unitBySlug.get(lesson.unit_slug);
      const nextLesson = publishedLessons[idx + 1] ?? null;

      const publishedExercises = lesson.exercises.filter(
        (ex) => ex.status === 'published'
      );

      const practiceWords: LessonPracticeWord[] = [];
      const seenSlugs = new Set<string>();
      for (const ex of publishedExercises) {
        if (ex.word_slug && !seenSlugs.has(ex.word_slug)) {
          const word = wordBySlug.get(ex.word_slug);
          if (word) {
            seenSlugs.add(word.slug);
            practiceWords.push({
              slug: word.slug,
              lemma_lez: word.lemma_lez,
              translation_ru: word.translation_ru,
              transcription_ru: word.transcription_ru ?? null,
              image_path: word.image_path ?? null,
            });
          }
        }
      }

      map.set(lesson.slug, {
        slug: lesson.slug,
        unit_slug: lesson.unit_slug,
        unit_title_ru: unit?.title_ru ?? 'Курс лезгинского языка',
        order_index: lesson.order_index,
        title_ru: lesson.title_ru,
        grammar_tip_ru: lesson.grammar_tip_ru ?? null,
        exercises: publishedExercises,
        practice_words: practiceWords,
        next_lesson_slug: nextLesson?.slug ?? null,
        word_images: globalWordImages,
        word_transcriptions: globalWordTranscriptions,
      });
    }

    cachedLessonDetailsBySlug = map;
  }

  return cachedLessonDetailsBySlug.get(slug) ?? null;
}
