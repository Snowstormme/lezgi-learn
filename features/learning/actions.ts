'use server';

import { cookies, headers } from 'next/headers';
import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { loadAndValidateContentBundle } from '@/content/loader';
import { isSupabaseConfigured } from '@/lib/env';
import { checkRateLimit, extractClientIp } from '@/lib/rate-limit';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import type { Json } from '@/lib/supabase/database.types';
import type { ActionResult } from '@/features/shared/types';
import {
  createInitialSrsCardState,
  scheduleNextSrsCardState,
} from './fsrs';
import {
  computeVerifiedLessonXp,
  getTrustedServerDateString,
  gradeLessonSubmissionOnServer,
  isLessonUnlockedForCompletedSet,
} from './grading';
import {
  getAuthoritativeMilestoneByKey,
  hasCompletedMilestonePrerequisites,
} from './milestones';
import {
  checkAndMarkLessonCooldown,
  getActorDailyPracticeXp,
  hasGuestClaimedMilestone,
  markGuestClaimedMilestone,
  recordActorDailyPracticeXp,
  releaseLessonLock,
  releaseMilestoneLock,
  tryAcquireLessonLock,
  tryAcquireMilestoneLock,
} from './security-guards';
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
  parseActivityLogCookie,
  recordActivityXp,
} from '@/lib/daily-activity';

async function recordDailyActivityCookie(
  todayUtcStr: string,
  xpDelta: number
): Promise<void> {
  if (xpDelta <= 0) return;
  try {
    const cookieStore = await cookies();
    const current = parseActivityLogCookie(
      cookieStore.get(ACTIVITY_LOG_COOKIE)?.value
    );
    const updated = recordActivityXp(current, todayUtcStr, xpDelta);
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
  todayUtcStr: string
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

  await recordDailyActivityCookie(todayUtcStr, xpEarned);

  try {
    revalidatePath('/', 'layout');
    revalidatePath('/learn');
    revalidatePath('/[locale]/(main)/learn', 'page');
  } catch {
    // Ignore outside Next.js request context
  }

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

// Verified submissions are mandatory; client-supplied score is accepted only for
// backward-compatible call shape and is NEVER used as an authoritative score.
const completeLessonSchema = z.object({
  lessonSlug: z.string().min(2).max(80),
  score: z.number().int().min(0).max(100).optional(),
  submissions: z
    .array(exerciseSubmissionSchema)
    .min(1, 'Требуются ответы упражнений для серверной проверки')
    .max(40),
});

export interface CompleteLessonPayload {
  savedToAccount: boolean;
  xpEarned: number;
  bestScore: number;
  verifiedScore: number;
  verifiedByServer: true;
  mistakeWordSlugs: string[];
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

function mapRpcErrorToActionFailure<T>(
  message: string | undefined,
  fallbackError: string
): ActionResult<T> {
  const msg = message ?? '';
  if (msg.includes('LESSON_LOCKED')) {
    return {
      ok: false,
      error: 'Урок пока закрыт. Сначала завершите предыдущий урок.',
      code: 'LESSON_LOCKED',
    };
  }
  if (msg.includes('PREREQUISITE_NOT_MET')) {
    return {
      ok: false,
      error: 'Сначала пройдите требуемые уроки этого модуля.',
      code: 'PREREQUISITE_NOT_MET',
    };
  }
  if (msg.includes('VALIDATION_ERROR')) {
    return {
      ok: false,
      error: 'Некорректные входные данные.',
      code: 'VALIDATION_ERROR',
    };
  }
  if (msg.includes('NOT_FOUND')) {
    return {
      ok: false,
      error: 'Запрошенный ресурс не найден.',
      code: 'NOT_FOUND',
    };
  }
  if (msg.includes('AUTH_REQUIRED')) {
    return {
      ok: false,
      error: 'Требуется авторизация.',
      code: 'AUTH_REQUIRED',
    };
  }
  if (msg.includes('RATE_LIMITED')) {
    return {
      ok: false,
      error: 'Слишком много запросов. Повторите чуть позже.',
      code: 'RATE_LIMITED',
    };
  }
  return {
    ok: false,
    error: fallbackError,
    code: 'DB_ERROR',
  };
}

export async function completeLessonAction(
  input: z.infer<typeof completeLessonSchema>
): Promise<ActionResult<CompleteLessonPayload>> {
  const parsed = completeLessonSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error:
        parsed.error.issues[0]?.message ?? 'Некорректные данные завершения урока',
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

  // Authoritatively verify lesson existence & grade submissions on the server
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

  const graded = gradeLessonSubmissionOnServer(
    parsed.data.lessonSlug,
    parsed.data.submissions
  );
  if (!graded.found) {
    return {
      ok: false,
      error: 'Урок не найден в опубликованном курсе',
      code: 'NOT_FOUND',
    };
  }

  const authoritativeScore = graded.score;
  const mistakeWordSlugs = graded.mistakeWordSlugs;
  // Always use trusted server UTC date for streak & daily practice XP enforcement
  const todayUtcStr = getTrustedServerDateString();

  if (isSupabaseConfigured()) {
    const supabase = await createSupabaseServerClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError) {
      return {
        ok: false,
        error: 'Не удалось проверить авторизацию',
        code: 'AUTH_ERROR',
      };
    }

    if (user) {
      if (!tryAcquireLessonLock(user.id, parsed.data.lessonSlug)) {
        return {
          ok: false,
          error: 'Запрос уже обрабатывается. Подождите секунду.',
          code: 'CONCURRENT_REQUEST',
        };
      }

      try {
        const { data: rpcData, error: rpcError } = await supabase.rpc(
          'complete_lesson_verified',
          {
            p_lesson_slug: parsed.data.lessonSlug,
            p_submissions: parsed.data.submissions as unknown as Json,
          }
        );

        if (rpcError) {
          return mapRpcErrorToActionFailure(
            rpcError.message,
            'Не удалось сохранить прогресс урока'
          );
        }

        const row = Array.isArray(rpcData) ? rpcData[0] : rpcData;
        if (!row) {
          return {
            ok: false,
            error: 'Не удалось получить подтверждение сохранения урока',
            code: 'DB_ERROR',
          };
        }

        const xpEarned = Math.max(0, Number(row.xp_awarded ?? 0));
        const bestScore = Math.max(0, Math.min(100, Number(row.best_score ?? authoritativeScore)));
        const verifiedScore = Math.max(
          0,
          Math.min(100, Number(row.verified_score ?? authoritativeScore))
        );

        if (xpEarned > 0) {
          await recordDailyActivityCookie(todayUtcStr, xpEarned);
        }

        try {
          revalidatePath('/', 'layout');
          revalidatePath('/learn');
          revalidatePath('/[locale]/(main)/learn', 'page');
          revalidatePath('/profile');
          revalidatePath('/review');
        } catch {
          // Ignore outside Next.js request context
        }

        return {
          ok: true,
          data: {
            savedToAccount: true,
            xpEarned,
            bestScore,
            verifiedScore,
            verifiedByServer: true,
            mistakeWordSlugs,
          },
        };
      } finally {
        releaseLessonLock(user.id, parsed.data.lessonSlug);
      }
    }
  }

  // Guest path: enforce sequential unlock, concurrency lock, cooldown, and daily practice XP cap
  if (!tryAcquireLessonLock(`guest:${clientIp}`, parsed.data.lessonSlug)) {
    return {
      ok: false,
      error: 'Запрос уже обрабатывается. Подождите секунду.',
      code: 'CONCURRENT_REQUEST',
    };
  }

  try {
    const cookieStore = await cookies();
    const currentGuest = parseGuestProgressCookie(
      cookieStore.get(GUEST_COMPLETED_COOKIE)?.value
    );
    const completedLessonSlugs = new Set(
      Object.keys(currentGuest).filter((k) => !k.startsWith('chest-'))
    );

    const unlockCheck = isLessonUnlockedForCompletedSet(
      parsed.data.lessonSlug,
      completedLessonSlugs
    );
    if (!unlockCheck.exists) {
      return {
        ok: false,
        error: 'Урок не найден в опубликованном курсе',
        code: 'NOT_FOUND',
      };
    }
    if (!unlockCheck.isUnlocked) {
      return {
        ok: false,
        error: 'Урок пока закрыт. Сначала завершите предыдущий урок.',
        code: 'LESSON_LOCKED',
      };
    }

    const isFirstCompletion = currentGuest[parsed.data.lessonSlug] === undefined;
    const withinCooldown = checkAndMarkLessonCooldown(
      `guest:${clientIp}`,
      parsed.data.lessonSlug
    );
    const dailyPracticeXpUsed = getActorDailyPracticeXp(
      `guest:${clientIp}`,
      todayUtcStr
    );

    const xpEarned = computeVerifiedLessonXp({
      score: authoritativeScore,
      isFirstCompletion,
      withinCooldown,
      dailyPracticeXpUsed,
    });

    if (!isFirstCompletion && xpEarned > 0) {
      recordActorDailyPracticeXp(`guest:${clientIp}`, todayUtcStr, xpEarned);
    }

    const bestScore = await saveGuestLessonCompletion(
      parsed.data.lessonSlug,
      authoritativeScore,
      xpEarned,
      todayUtcStr
    );
    await scheduleGuestMistakesToFsrs(mistakeWordSlugs);

    return {
      ok: true,
      data: {
        savedToAccount: false,
        xpEarned,
        bestScore,
        verifiedScore: authoritativeScore,
        verifiedByServer: true,
        mistakeWordSlugs,
      },
    };
  } finally {
    releaseLessonLock(`guest:${clientIp}`, parsed.data.lessonSlug);
  }
}

const claimChestSchema = z.object({
  chestKey: z.string().trim().min(1).max(64),
});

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

  let clientIp = 'anonymous';
  try {
    clientIp = extractClientIp(await headers());
  } catch {
    // Outside request context
  }

  const rl = checkRateLimit(`chest:${clientIp}`, 20, 60_000);
  if (!rl.allowed) {
    return {
      ok: false,
      error: 'Слишком много запросов. Повторите через минуту.',
      code: 'RATE_LIMITED',
    };
  }

  // Strictly validate against the server-side authoritative milestone allowlist
  const milestone = getAuthoritativeMilestoneByKey(parsed.data.chestKey);
  if (!milestone) {
    return {
      ok: false,
      error: 'Некорректный ключ сундука этапа',
      code: 'VALIDATION_ERROR',
    };
  }

  const todayUtcStr = getTrustedServerDateString();

  if (isSupabaseConfigured()) {
    const supabase = await createSupabaseServerClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError) {
      return {
        ok: false,
        error: 'Не удалось проверить авторизацию',
        code: 'AUTH_ERROR',
      };
    }

    if (user) {
      if (!tryAcquireMilestoneLock(user.id, milestone.chestKey)) {
        return {
          ok: false,
          error: 'Запрос на открытие сундука уже обрабатывается.',
          code: 'CONCURRENT_REQUEST',
        };
      }

      try {
        // Atomic DB verification of unit prerequisites, insert-once claim, and XP award
        const { data: rpcData, error: rpcError } = await supabase.rpc(
          'claim_milestone_chest_verified',
          { p_chest_key: milestone.chestKey }
        );

        if (rpcError) {
          return mapRpcErrorToActionFailure(
            rpcError.message,
            'Не удалось открыть сундук. Попробуйте позже.'
          );
        }

        const row = Array.isArray(rpcData) ? rpcData[0] : rpcData;
        if (!row) {
          return {
            ok: false,
            error: 'Не удалось получить подтверждение открытия сундука',
            code: 'DB_ERROR',
          };
        }

        const xpAwarded = Math.max(0, Number(row.xp_awarded ?? 0));
        const alreadyClaimed = Boolean(row.already_claimed);

        if (!alreadyClaimed && xpAwarded > 0) {
          await recordDailyActivityCookie(todayUtcStr, xpAwarded);
        }

        try {
          revalidatePath('/', 'layout');
          revalidatePath('/learn');
          revalidatePath('/[locale]/(main)/learn', 'page');
          revalidatePath('/profile');
        } catch {
          // Ignore outside Next.js request context
        }

        return {
          ok: true,
          data: { xpAwarded, alreadyClaimed },
        };
      } finally {
        releaseMilestoneLock(user.id, milestone.chestKey);
      }
    }
  }

  // Guest path: verify exact unit prerequisite lessons, prevent repeat & concurrent claims
  const guestActor = `guest:${clientIp}`;
  if (!tryAcquireMilestoneLock(guestActor, milestone.chestKey)) {
    return {
      ok: false,
      error: 'Запрос на открытие сундука уже обрабатывается.',
      code: 'CONCURRENT_REQUEST',
    };
  }

  try {
    const cookieStore = await cookies();
    const currentGuest = parseGuestProgressCookie(
      cookieStore.get(GUEST_COMPLETED_COOKIE)?.value
    );
    const alreadyInCookie = currentGuest[milestone.chestKey] !== undefined;
    if (alreadyInCookie || hasGuestClaimedMilestone(guestActor, milestone.chestKey)) {
      return {
        ok: true,
        data: { xpAwarded: 0, alreadyClaimed: true },
      };
    }

    const completedLessonSlugs = new Set(
      Object.keys(currentGuest).filter((k) => !k.startsWith('chest-'))
    );
    if (!hasCompletedMilestonePrerequisites(milestone, completedLessonSlugs)) {
      return {
        ok: false,
        error: `Сначала пройдите первые ${milestone.requiredCount} уроков этого модуля`,
        code: 'PREREQUISITE_NOT_MET',
      };
    }

    markGuestClaimedMilestone(guestActor, milestone.chestKey);

    const updated = mergeGuestProgress(currentGuest, milestone.chestKey, 100);
    cookieStore.set(GUEST_COMPLETED_COOKIE, JSON.stringify(updated), {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      maxAge: 60 * 60 * 24 * 30,
    });
    await recordDailyActivityCookie(todayUtcStr, milestone.xpReward);

    try {
      revalidatePath('/', 'layout');
      revalidatePath('/learn');
      revalidatePath('/[locale]/(main)/learn', 'page');
    } catch {
      // Ignore outside Next.js request context
    }

    return {
      ok: true,
      data: {
        xpAwarded: milestone.xpReward,
        alreadyClaimed: false,
      },
    };
  } finally {
    releaseMilestoneLock(guestActor, milestone.chestKey);
  }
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
