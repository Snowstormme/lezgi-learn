import { cookies } from 'next/headers';
import { loadAndValidateContentBundle } from '@/content/loader';
import { isSupabaseConfigured } from '@/lib/env';
import {
  createSupabaseServerClient,
  getCurrentAuthUser,
} from '@/lib/supabase/server';
import {
  GUEST_COMPLETED_COOKIE,
  parseGuestProgressCookie,
} from '@/features/learning/progression';
import {
  GUEST_SRS_COOKIE,
  parseGuestSrsCookie,
} from '@/features/learning/srs-guest-cookie';
import type { CefrLevel } from './orchestrator';

export interface LearnerTutorContext {
  cefrLevel: CefrLevel;
  completedLessonsCount: number;
  totalLessonsCount: number;
  currentUnitTitleRu: string | null;
  currentLessonSlug: string | null;
  currentLessonTitleRu: string | null;
  weakFSRSWordLemmas: string[];
  dueReviewCount: number;
  explanationLanguage: 'ru' | 'az' | 'en';
}

function inferCefrLevel(completedLessons: number): CefrLevel {
  if (completedLessons >= 70) return 'B1';
  if (completedLessons >= 35) return 'A2';
  return 'A1';
}

/**
 * Loads the learner's real course progression & FSRS weak/due words on the server
 * so the AI Tutor adapts explanations, vocabulary, and follow-up practice to the learner.
 */
export async function loadLearnerTutorContext(): Promise<LearnerTutorContext> {
  const bundle = loadAndValidateContentBundle();
  const publishedLessons = bundle.lessons.filter((l) => l.status === 'published');
  const totalLessonsCount = publishedLessons.length;
  const unitBySlug = new Map(bundle.units.map((u) => [u.slug, u]));
  const wordBySlug = new Map(bundle.words.map((w) => [w.slug, w]));

  const completedSlugs = new Set<string>();
  const weakWordLemmas: string[] = [];
  let dueReviewCount = 0;
  let explanationLanguage: 'ru' | 'az' | 'en' = 'ru';

  try {
    const user = isSupabaseConfigured()
      ? await getCurrentAuthUser().catch(() => null)
      : null;

    if (user && isSupabaseConfigured()) {
      const supabase = await createSupabaseServerClient();
      const [
        { data: profile },
        { data: progressRows },
        { data: dueCards },
      ] = await Promise.all([
        supabase
          .from('profiles')
          .select('interface_locale')
          .eq('id', user.id)
          .maybeSingle(),
        supabase
          .from('user_progress')
          .select('lessons(slug)')
          .eq('user_id', user.id)
          .eq('status', 'completed'),
        supabase
          .from('user_word_cards')
          .select('lapses, due, words(lemma_lez, translation_ru)')
          .eq('user_id', user.id)
          .lte('due', new Date().toISOString())
          .order('lapses', { ascending: false })
          .limit(8),
      ]);

      if (profile?.interface_locale === 'az') {
        explanationLanguage = 'az';
      }

      for (const row of progressRows ?? []) {
        const lObj = row.lessons as unknown as { slug?: string } | null;
        if (lObj?.slug) completedSlugs.add(lObj.slug);
      }

      dueReviewCount = (dueCards ?? []).length;
      for (const card of dueCards ?? []) {
        const wObj = card.words as unknown as {
          lemma_lez?: string;
          translation_ru?: string;
        } | null;
        if (wObj?.lemma_lez) {
          weakWordLemmas.push(
            `${wObj.lemma_lez} (${wObj.translation_ru ?? ''})`.trim()
          );
        }
      }
    } else {
      const cookieStore = await cookies();
      const guestCompleted = parseGuestProgressCookie(
        cookieStore.get(GUEST_COMPLETED_COOKIE)?.value
      );
      for (const slug of Object.keys(guestCompleted)) {
        if (!slug.startsWith('chest-')) completedSlugs.add(slug);
      }

      const guestSrs = parseGuestSrsCookie(
        cookieStore.get(GUEST_SRS_COOKIE)?.value
      );
      const nowMs = Date.now();
      const dueEntries = Object.entries(guestSrs)
        .filter(([, state]) => new Date(state.due).getTime() <= nowMs)
        .sort((a, b) => b[1].lapses - a[1].lapses);
      dueReviewCount = dueEntries.length;
      for (const [slug] of dueEntries.slice(0, 6)) {
        const w = wordBySlug.get(slug);
        if (w) weakWordLemmas.push(`${w.lemma_lez} (${w.translation_ru})`);
      }
    }
  } catch {
    // Graceful fallback when called outside Next.js request context (e.g. tests)
  }

  const nextLesson =
    publishedLessons.find((l) => !completedSlugs.has(l.slug)) ??
    publishedLessons[publishedLessons.length - 1] ??
    null;
  const currentUnit = nextLesson
    ? (unitBySlug.get(nextLesson.unit_slug) ?? null)
    : null;

  return {
    cefrLevel: inferCefrLevel(completedSlugs.size),
    completedLessonsCount: completedSlugs.size,
    totalLessonsCount,
    currentUnitTitleRu: currentUnit?.title_ru ?? null,
    currentLessonSlug: nextLesson?.slug ?? null,
    currentLessonTitleRu: nextLesson?.title_ru ?? null,
    weakFSRSWordLemmas: weakWordLemmas,
    dueReviewCount,
    explanationLanguage,
  };
}
