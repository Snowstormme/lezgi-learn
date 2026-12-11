'use server';

import { cookies, headers } from 'next/headers';
import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { loadAndValidateContentBundle } from '@/content/loader';
import { isSupabaseConfigured } from '@/lib/env';
import { checkRateLimit, extractClientIp } from '@/lib/rate-limit';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import type { ActionResult } from '@/features/shared/types';
import {
  createInitialSrsCardState,
  scheduleNextSrsCardState,
} from './fsrs';
import {
  computeVerifiedLessonXp,
  gradeLessonSubmissionOnServer,
} from './grading';
import {
  GUEST_SRS_COOKIE,
  parseGuestSrsCookie,
  serializeGuestSrsCookie,
} from './srs-guest-cookie';
import {
  GUEST_COMPLETED_COOKIE,
  mergeGuestProgress,
  parseGuestProgressCookie,
} from './progression';
import {
  ACTIVITY_LOG_COOKIE,
  computeNextStreak,
  getLocalDateString,
  parseActivityLogCookie,
  parseTzOffsetCookie,
  recordActivityXp,
  TZ_OFFSET_COOKIE,
} from '@/lib/daily-activity';

async function getRequestLocalDateString(): Promise<string> {
  try {
    const cookieStore = await cookies();
    const tzOffset = parseTzOffsetCookie(
      cookieStore.get(TZ_OFFSET_COOKIE)?.value
    );
    return getLocalDateString(new Date(), tzOffset);
  } catch {
    return getLocalDateString();
  }
}

async function recordDailyActivityCookie(
  todayStr: string,
  xpDelta: number
): Promise<void> {
  try {
    const cookieStore = await cookies();
    const current = parseActivityLogCookie(
      cookieStore.get(ACTIVITY_LOG_COOKIE)?.value
    );
    const updated = recordActivityXp(current, todayStr, xpDelta);
    cookieStore.set(ACTIVITY_LOG_COOKIE, JSON.stringify(updated), {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      maxAge: 60 * 60 * 24 * 30,
    });
  } catch {
    // Ignore cookie write failure outside request context
  }
}

async function saveGuestLessonCompletion(
  lessonSlug: string,
  score: number,
  xpEarned: number,
  todayStr: string
): Promise<number> {
  const cookieStore = await cookies();
  const current = parseGuestProgressCookie(
    cookieStore.get(GUEST_COMPLETED_COOKIE)?.value
  );
  const updated = mergeGuestProgress(current, lessonSlug, score);

  cookieStore.set(GUEST_COMPLETED_COOKIE, JSON.stringify(updated), {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 60 * 60 * 24 * 30,
  });

  await recordDailyActivityCookie(todayStr, xpEarned);

  revalidatePath('/', 'layout');
  revalidatePath('/learn');
  revalidatePath('/[locale]/(main)/learn', 'page');

  return updated[lessonSlug] ?? score;
}

const exerciseSubmissionSchema = z.object({
  exerciseSlug: z.string().min(1).max(120),
  selectedIndex: z.number().int().min(0).max(20).optional(),
  textAnswer: z.string().max(400).optional(),
  matchedPairs: z
    .array(
      z.object({
        left: z.string().max(200),
        right: z.string().max(200),
      })
    )
    .max(20)
    .optional(),
  hadMistake: z.boolean().optional(),
});

const completeLessonSchema = z.object({
  lessonSlug: z.string().min(2).max(80),
  score: z.number().int().min(0).max(100),
  submissions: z.array(exerciseSubmissionSchema).max(40).optional(),
});

export interface CompleteLessonPayload {
  savedToAccount: boolean;
  xpEarned: number;
  bestScore: number;
  verifiedByServer?: boolean;
  mistakeWordSlugs?: string[];
}

const LESSON_XP_COOLDOWN_MS = 60_000;
const recentLessonAwards = new Map<string, number>();

function isWithinLessonCooldown(actorKey: string, lessonSlug: string): boolean {
  const key = `${actorKey}:${lessonSlug}`;
  const last = recentLessonAwards.get(key);
  const now = Date.now();
  if (last && now - last < LESSON_XP_COOLDOWN_MS) {
    return true;
  }
  recentLessonAwards.set(key, now);
  return false;
}

async function scheduleGuestMistakesToFsrs(
  mistakeWordSlugs: string[]
): Promise<void> {
  if (mistakeWordSlugs.length === 0) return;
  try {
    const cookieStore = await cookies();
    const existing = parseGuestSrsCookie(
      cookieStore.get(GUEST_SRS_COOKIE)?.value
    );
    const now = new Date();
    for (const slug of mistakeWordSlugs) {
      const prev = existing[slug] ?? createInitialSrsCardState(now);
      existing[slug] = scheduleNextSrsCardState(prev, 1, now);
    }
    cookieStore.set(GUEST_SRS_COOKIE, serializeGuestSrsCookie(existing), {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      maxAge: 60 * 60 * 24 * 180,
    });
  } catch {
    // Ignore cookie errors outside request context
  }
}

export async function completeLessonAction(
  input: z.infer<typeof completeLessonSchema>
): Promise<ActionResult<CompleteLessonPayload>> {
  const parsed = completeLessonSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: 'Некорректные данные завершения урока',
      code: 'VALIDATION_ERROR',
    };
  }

  let clientIp = 'anonymous';
  try {
    clientIp = extractClientIp(await headers());
  } catch {
    // Outside request context
  }

  const rl = checkRateLimit(`lesson:${clientIp}`, 30, 60_000);
  if (!rl.allowed) {
    return {
      ok: false,
      error: 'Слишком много запросов. Повторите через минуту.',
      code: 'RATE_LIMITED',
    };
  }

  // Server-side verification against authoritative published content bundle
  const bundle = loadAndValidateContentBundle();
  const publishedLesson = bundle.lessons.find(
    (l) => l.slug === parsed.data.lessonSlug && l.status === 'published'
  );
  if (!publishedLesson) {
    return {
      ok: false,
      error: 'Урок не найден в опубликованном курсе',
      code: 'NOT_FOUND',
    };
  }

  let authoritativeScore = parsed.data.score;
  let verifiedByServer = false;
  let mistakeWordSlugs: string[] = [];

  if (parsed.data.submissions && parsed.data.submissions.length > 0) {
    const graded = gradeLessonSubmissionOnServer(
      parsed.data.lessonSlug,
      parsed.data.submissions
    );
    if (graded.found) {
      authoritativeScore = graded.score;
      verifiedByServer = true;
      mistakeWordSlugs = graded.mistakeWordSlugs;
    }
  }

  const todayStr = await getRequestLocalDateString();

  if (!isSupabaseConfigured()) {
    const cookieStore = await cookies();
    const currentGuest = parseGuestProgressCookie(
      cookieStore.get(GUEST_COMPLETED_COOKIE)?.value
    );
    const isFirstCompletion = currentGuest[parsed.data.lessonSlug] === undefined;
    const withinCooldown = isWithinLessonCooldown(clientIp, parsed.data.lessonSlug);
    const xpEarned = computeVerifiedLessonXp({
      score: authoritativeScore,
      isFirstCompletion,
      withinCooldown,
    });

    const bestScore = await saveGuestLessonCompletion(
      parsed.data.lessonSlug,
      authoritativeScore,
      xpEarned,
      todayStr
    );
    await scheduleGuestMistakesToFsrs(mistakeWordSlugs);
    return {
      ok: true,
      data: {
        savedToAccount: false,
        xpEarned,
        bestScore,
        verifiedByServer,
        mistakeWordSlugs,
      },
    };
  }

  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    const cookieStore = await cookies();
    const currentGuest = parseGuestProgressCookie(
      cookieStore.get(GUEST_COMPLETED_COOKIE)?.value
    );
    const isFirstCompletion = currentGuest[parsed.data.lessonSlug] === undefined;
    const withinCooldown = isWithinLessonCooldown(clientIp, parsed.data.lessonSlug);
    const xpEarned = computeVerifiedLessonXp({
      score: authoritativeScore,
      isFirstCompletion,
      withinCooldown,
    });

    const bestScore = await saveGuestLessonCompletion(
      parsed.data.lessonSlug,
      authoritativeScore,
      xpEarned,
      todayStr
    );
    await scheduleGuestMistakesToFsrs(mistakeWordSlugs);
    return {
      ok: true,
      data: {
        savedToAccount: false,
        xpEarned,
        bestScore,
        verifiedByServer,
        mistakeWordSlugs,
      },
    };
  }

  const { data: lesson } = await supabase
    .from('lessons')
    .select('id')
    .eq('slug', parsed.data.lessonSlug)
    .eq('status', 'published')
    .single();

  if (!lesson) {
    return {
      ok: false,
      error: 'Урок не найден в базе данных',
      code: 'NOT_FOUND',
    };
  }

  const lessonId = lesson.id;

  const [
    { data: existingProgress },
    { data: profile },
    { data: lessonExercises },
  ] = await Promise.all([
    supabase
      .from('user_progress')
      .select('id, score, attempts_count, updated_at')
      .eq('user_id', user.id)
      .eq('lesson_id', lessonId)
      .maybeSingle(),
    supabase
      .from('profiles')
      .select('xp, streak_days, last_active_date')
      .eq('id', user.id)
      .single(),
    supabase
      .from('exercises')
      .select('word_id')
      .eq('lesson_id', lessonId)
      .not('word_id', 'is', null),
  ]);

  const isFirstCompletion = !existingProgress;
  const lastUpdatedMs = existingProgress?.updated_at
    ? new Date(existingProgress.updated_at).getTime()
    : 0;
  const withinDbCooldown =
    !isFirstCompletion &&
    lastUpdatedMs > 0 &&
    Date.now() - lastUpdatedMs < LESSON_XP_COOLDOWN_MS;
  const withinCooldown =
    withinDbCooldown || isWithinLessonCooldown(user.id, parsed.data.lessonSlug);

  const xpEarned = computeVerifiedLessonXp({
    score: authoritativeScore,
    isFirstCompletion,
    withinCooldown,
  });

  const uniqueWordIds = [
    ...new Set(
      (lessonExercises ?? [])
        .map((ex) => ex.word_id)
        .filter((wid): wid is string => Boolean(wid))
    ),
  ];

  const bestScore = Math.max(
    authoritativeScore,
    existingProgress?.score ?? 0
  );
  const attemptsCount = (existingProgress?.attempts_count ?? 0) + 1;

  const progressUpsertPromise = supabase.from('user_progress').upsert(
    {
      user_id: user.id,
      lesson_id: lessonId,
      status: 'completed',
      score: bestScore,
      attempts_count: attemptsCount,
      completed_at: new Date().toISOString(),
    },
    { onConflict: 'user_id,lesson_id' }
  );

  // Link lesson words to FSRS, scheduling any missed words with Rating.Again (immediate review priority)
  const cardsUpsertPromise =
    uniqueWordIds.length > 0
      ? (async () => {
          const initialCard = createInitialSrsCardState();
          const cardRows = uniqueWordIds.map((wordId) => ({
            user_id: user.id,
            word_id: wordId,
            ...initialCard,
          }));
          await supabase.from('user_word_cards').upsert(cardRows, {
            onConflict: 'user_id,word_id',
            ignoreDuplicates: true,
          });

          if (mistakeWordSlugs.length > 0) {
            const { data: mistakeWords } = await supabase
              .from('words')
              .select('id, slug')
              .in('slug', mistakeWordSlugs);
            const mistakeIds = (mistakeWords ?? []).map((w) => w.id);
            if (mistakeIds.length > 0) {
              const { data: existingCards } = await supabase
                .from('user_word_cards')
                .select(
                  'word_id, state, due, stability, difficulty, elapsed_days, scheduled_days, reps, lapses, last_review'
                )
                .eq('user_id', user.id)
                .in('word_id', mistakeIds);
              const existingMap = new Map(
                (existingCards ?? []).map((c) => [c.word_id, c])
              );
              const now = new Date();
              const lapsedRows = mistakeIds.map((wordId) => {
                const prev = existingMap.get(wordId) ?? createInitialSrsCardState(now);
                const next = scheduleNextSrsCardState(prev, 1, now);
                return {
                  user_id: user.id,
                  word_id: wordId,
                  ...next,
                };
              });
              await supabase
                .from('user_word_cards')
                .upsert(lapsedRows, { onConflict: 'user_id,word_id' });
            }
          }
          return { error: null };
        })()
      : Promise.resolve({ error: null });

  const profileUpdatePromise =
    profile && xpEarned > 0
      ? (() => {
          const nextStreak = computeNextStreak(
            profile.streak_days,
            profile.last_active_date,
            todayStr
          );
          return supabase
            .from('profiles')
            .update({
              xp: profile.xp + xpEarned,
              streak_days: nextStreak,
              last_active_date: todayStr,
            })
            .eq('id', user.id);
        })()
      : Promise.resolve({ error: null });

  const [progressResult] = await Promise.all([
    progressUpsertPromise,
    cardsUpsertPromise,
    profileUpdatePromise,
    xpEarned > 0 ? recordDailyActivityCookie(todayStr, xpEarned) : Promise.resolve(),
  ]);

  if (progressResult.error) {
    return {
      ok: false,
      error: 'Не удалось сохранить прогресс урока',
      code: 'DB_ERROR',
    };
  }

  revalidatePath('/', 'layout');
  revalidatePath('/learn');
  revalidatePath('/[locale]/(main)/learn', 'page');
  revalidatePath('/profile');
  revalidatePath('/review');

  return {
    ok: true,
    data: {
      savedToAccount: true,
      xpEarned,
      bestScore,
      verifiedByServer,
      mistakeWordSlugs,
    },
  };
}

const claimChestSchema = z.object({
  chestKey: z.string().regex(/^chest-(?:u\d+-)?after-\d+$/),
});

const claimedChestsByUserMemory = new Set<string>();

export async function claimMilestoneChestAction(
  input: z.infer<typeof claimChestSchema>
): Promise<ActionResult<{ xpAwarded: number; alreadyClaimed: boolean }>> {
  const parsed = claimChestSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: 'Некорректный ключ сундука',
      code: 'VALIDATION_ERROR',
    };
  }

  const requiredMatch = parsed.data.chestKey.match(/after-(\d+)$/);
  const requiredCompleted = Math.max(
    1,
    Number.parseInt(requiredMatch?.[1] ?? '5', 10) || 5
  );

  const todayStr = await getRequestLocalDateString();
  const cookieStore = await cookies();
  const currentGuest = parseGuestProgressCookie(
    cookieStore.get(GUEST_COMPLETED_COOKIE)?.value
  );
  const alreadyInCookie = currentGuest[parsed.data.chestKey] !== undefined;

  if (isSupabaseConfigured()) {
    try {
      const supabase = await createSupabaseServerClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (user) {
        const memKey = `${user.id}:${parsed.data.chestKey}`;
        if (alreadyInCookie || claimedChestsByUserMemory.has(memKey)) {
          return {
            ok: true,
            data: { xpAwarded: 0, alreadyClaimed: true },
          };
        }

        // Verify server-side that the user actually completed enough lessons
        const { count: completedCount } = await supabase
          .from('user_progress')
          .select('id', { count: 'exact', head: true })
          .eq('user_id', user.id)
          .eq('status', 'completed');

        if ((completedCount ?? 0) < requiredCompleted) {
          return {
            ok: false,
            error: `Сначала пройдите минимум ${requiredCompleted} уроков`,
            code: 'PREREQUISITE_NOT_MET',
          };
        }

        // Check persistent DB claim table if migration 0005 is applied
        const claimInsert = await supabase
          .from('user_milestone_claims')
          .insert({
            user_id: user.id,
            chest_key: parsed.data.chestKey,
            xp_awarded: 25,
          });
        if (claimInsert.error && claimInsert.error.code === '23505') {
          claimedChestsByUserMemory.add(memKey);
          return {
            ok: true,
            data: { xpAwarded: 0, alreadyClaimed: true },
          };
        }

        claimedChestsByUserMemory.add(memKey);

        const { data: profile } = await supabase
          .from('profiles')
          .select('xp, streak_days, last_active_date')
          .eq('id', user.id)
          .single();

        if (profile) {
          const nextStreak = computeNextStreak(
            profile.streak_days,
            profile.last_active_date,
            todayStr
          );
          await supabase
            .from('profiles')
            .update({
              xp: profile.xp + 25,
              streak_days: nextStreak,
              last_active_date: todayStr,
            })
            .eq('id', user.id);
        }

        const updated = mergeGuestProgress(
          currentGuest,
          parsed.data.chestKey,
          100
        );
        cookieStore.set(GUEST_COMPLETED_COOKIE, JSON.stringify(updated), {
          httpOnly: true,
          sameSite: 'lax',
          path: '/',
          maxAge: 60 * 60 * 24 * 30,
        });
        await recordDailyActivityCookie(todayStr, 25);

        revalidatePath('/', 'layout');
        revalidatePath('/learn');
        revalidatePath('/[locale]/(main)/learn', 'page');

        return {
          ok: true,
          data: { xpAwarded: 25, alreadyClaimed: false },
        };
      }
    } catch {
      // Fall through to verified guest check
    }
  }

  // Guest path: verify guest cookie actually has >= requiredCompleted non-chest lessons
  const guestLessonCount = Object.keys(currentGuest).filter(
    (k) => !k.startsWith('chest-')
  ).length;
  if (!alreadyInCookie && guestLessonCount < requiredCompleted) {
    return {
      ok: false,
      error: `Сначала пройдите минимум ${requiredCompleted} уроков`,
      code: 'PREREQUISITE_NOT_MET',
    };
  }

  if (!alreadyInCookie) {
    const updated = mergeGuestProgress(
      currentGuest,
      parsed.data.chestKey,
      100
    );
    cookieStore.set(GUEST_COMPLETED_COOKIE, JSON.stringify(updated), {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      maxAge: 60 * 60 * 24 * 30,
    });
    await recordDailyActivityCookie(todayStr, 25);
  }

  revalidatePath('/', 'layout');
  revalidatePath('/learn');
  revalidatePath('/[locale]/(main)/learn', 'page');

  return {
    ok: true,
    data: {
      xpAwarded: alreadyInCookie ? 0 : 25,
      alreadyClaimed: alreadyInCookie,
    },
  };
}

const reportSchema = z.object({
  entityType: z.enum(['word', 'word_example', 'exercise', 'lesson']),
  entityId: z.string().uuid('Для отправки репорта нужен UUID записи в БД'),
  comment: z
    .string()
    .trim()
    .min(3, 'Комментарий должен содержать минимум 3 символа')
    .max(1000, 'Комментарий слишком длинный'),
});

export async function submitContentReportAction(
  input: z.infer<typeof reportSchema>
): Promise<ActionResult<{ reportId: string }>> {
  const parsed = reportSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? 'Некорректные данные репорта',
      code: 'VALIDATION_ERROR',
    };
  }

  if (!isSupabaseConfigured()) {
    return {
      ok: false,
      error: 'База данных не подключена',
      code: 'SUPABASE_NOT_CONFIGURED',
    };
  }

  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return {
      ok: false,
      error: 'Войдите в аккаунт, чтобы отправить сообщение об ошибке',
      code: 'AUTH_REQUIRED',
    };
  }

  const { data, error } = await supabase
    .from('content_reports')
    .insert({
      reporter_id: user.id,
      entity_type: parsed.data.entityType,
      entity_id: parsed.data.entityId,
      comment: parsed.data.comment,
    })
    .select('id')
    .single();

  if (error || !data) {
    return {
      ok: false,
      error: 'Не удалось отправить сообщение об ошибке',
      code: 'DB_ERROR',
    };
  }

  return { ok: true, data: { reportId: data.id } };
}
