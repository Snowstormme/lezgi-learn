'use server';

import { cookies, headers } from 'next/headers';
import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { loadAndValidateContentBundle } from '@/content/loader';
import { isSupabaseConfigured } from '@/lib/env';
import { checkRateLimit, extractClientIp } from '@/lib/rate-limit';
import {
  createSupabaseServerClient,
  getCurrentAuthUser,
} from '@/lib/supabase/server';
import type { ActionResult } from '@/features/shared/types';
import {
  createInitialSrsCardState,
  scheduleNextSrsCardState,
  type SrsRatingGrade,
  type StoredSrsCardState,
} from './fsrs';
import {
  releaseSrsReviewLock,
  tryAcquireSrsReviewLock,
} from './security-guards';
import {
  GUEST_SRS_COOKIE,
  parseGuestSrsCookie,
  serializeGuestSrsCookie,
} from './srs-guest-cookie';

const MIN_CARD_REVIEW_INTERVAL_MS = 3_000;

const reviewCardSchema = z.object({
  wordId: z.string().uuid().optional(),
  slug: z.string().min(1).max(120).optional(),
  grade: z.union([
    z.literal(1),
    z.literal(2),
    z.literal(3),
    z.literal(4),
  ]),
  // Accepted only for caller backward-compatibility; completely ignored on the server
  currentState: z
    .object({
      state: z.number(),
      due: z.string(),
      stability: z.number(),
      difficulty: z.number(),
      elapsed_days: z.number(),
      scheduled_days: z.number(),
      reps: z.number(),
      lapses: z.number(),
      last_review: z.string().nullable(),
    })
    .optional(),
});

export async function reviewWordCardAction(
  input: z.infer<typeof reviewCardSchema>
): Promise<
  ActionResult<{
    nextState: StoredSrsCardState;
    savedToDb: boolean;
  }>
> {
  const parsed = reviewCardSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: 'Некорректные данные карточки повторения',
      code: 'VALIDATION_ERROR',
    };
  }

  let clientIp = 'anonymous';
  try {
    clientIp = extractClientIp(await headers());
  } catch {
    // Outside request context
  }

  const rl = checkRateLimit(`srs:${clientIp}`, 60, 60_000);
  if (!rl.allowed) {
    return {
      ok: false,
      error: 'Слишком много повторений подряд. Подождите немного.',
      code: 'RATE_LIMITED',
    };
  }

  const user = isSupabaseConfigured()
    ? await getCurrentAuthUser().catch(() => null)
    : null;

  // Authoritatively compute FSRS state from server-stored card state and persist
  // exclusively through SECURITY DEFINER RPC `record_word_card_review_verified`.
  if (user && isSupabaseConfigured()) {
    if (!parsed.data.wordId) {
      return {
        ok: false,
        error: 'Для сохранения карточки требуется идентификатор слова',
        code: 'VALIDATION_ERROR',
      };
    }

    if (!tryAcquireSrsReviewLock(user.id, parsed.data.wordId)) {
      return {
        ok: false,
        error: 'Оценка карточки уже обрабатывается. Подождите секунду.',
        code: 'CONCURRENT_REQUEST',
      };
    }

    try {
    const supabase = await createSupabaseServerClient();
    const { data: existingRow, error: readError } = await supabase
      .from('user_word_cards')
      .select(
        'state, due, stability, difficulty, elapsed_days, scheduled_days, reps, lapses, last_review'
      )
      .eq('user_id', user.id)
      .eq('word_id', parsed.data.wordId)
      .maybeSingle();

    if (readError) {
      return {
        ok: false,
        error: 'Не удалось прочитать состояние карточки повторения',
        code: 'DB_ERROR',
      };
    }

    if (
      existingRow?.last_review &&
      Date.now() - new Date(existingRow.last_review).getTime() <
        MIN_CARD_REVIEW_INTERVAL_MS
    ) {
      return {
        ok: false,
        error: 'Карточка только что была оценена. Подождите пару секунд.',
        code: 'RATE_LIMITED',
      };
    }

    const authoritativeCurrent: StoredSrsCardState = existingRow
      ? {
          state: existingRow.state,
          due: existingRow.due,
          stability: existingRow.stability,
          difficulty: existingRow.difficulty,
          elapsed_days: existingRow.elapsed_days,
          scheduled_days: existingRow.scheduled_days,
          reps: existingRow.reps,
          lapses: existingRow.lapses,
          last_review: existingRow.last_review,
        }
      : createInitialSrsCardState();

    const computedNext = scheduleNextSrsCardState(
      authoritativeCurrent,
      parsed.data.grade as SrsRatingGrade
    );

    const { data: persistedRow, error: rpcError } = await supabase.rpc(
      'record_word_card_review_verified',
      {
        p_word_id: parsed.data.wordId,
        p_grade: parsed.data.grade,
        p_state: computedNext.state,
        p_due: computedNext.due,
        p_stability: computedNext.stability,
        p_difficulty: computedNext.difficulty,
        p_scheduled_days: computedNext.scheduled_days,
      }
    );

    if (rpcError || !persistedRow) {
      const msg = rpcError?.message ?? '';
      if (msg.includes('RATE_LIMITED')) {
        return {
          ok: false,
          error: 'Карточка только что была оценена. Подождите пару секунд.',
          code: 'RATE_LIMITED',
        };
      }
      if (msg.includes('NOT_FOUND')) {
        return {
          ok: false,
          error: 'Слово не найдено в опубликованном словаре',
          code: 'NOT_FOUND',
        };
      }
      if (msg.includes('VALIDATION_ERROR')) {
        return {
          ok: false,
          error: 'Некорректные параметры карточки FSRS',
          code: 'VALIDATION_ERROR',
        };
      }
      return {
        ok: false,
        error: 'Не удалось сохранить результат повторения',
        code: 'DB_ERROR',
      };
    }

    const authoritativeNext: StoredSrsCardState = {
      state: persistedRow.state,
      due: persistedRow.due,
      stability: persistedRow.stability,
      difficulty: persistedRow.difficulty,
      elapsed_days: persistedRow.elapsed_days,
      scheduled_days: persistedRow.scheduled_days,
      reps: persistedRow.reps,
      lapses: persistedRow.lapses,
      last_review: persistedRow.last_review,
    };

    try {
      revalidatePath('/review');
    } catch {
      // Ignore outside Next.js request context
    }

    return {
      ok: true,
      data: { nextState: authoritativeNext, savedToDb: true },
    };
    } finally {
      releaseSrsReviewLock(user.id, parsed.data.wordId);
    }
  }

  // Guest path: validate word slug against published bundle and use server-read httpOnly cookie
  if (!parsed.data.slug) {
    return {
      ok: false,
      error: 'Укажите слово для повторения',
      code: 'VALIDATION_ERROR',
    };
  }

  const bundle = loadAndValidateContentBundle();
  const publishedWord = bundle.words.find(
    (w) => w.slug === parsed.data.slug && w.status === 'published'
  );
  if (!publishedWord) {
    return {
      ok: false,
      error: 'Слово не найдено в опубликованном словаре',
      code: 'NOT_FOUND',
    };
  }

  const guestActor = `guest:${clientIp}`;
  if (!tryAcquireSrsReviewLock(guestActor, parsed.data.slug)) {
    return {
      ok: false,
      error: 'Оценка карточки уже обрабатывается. Подождите секунду.',
      code: 'CONCURRENT_REQUEST',
    };
  }

  try {
  const cookieStore = await cookies();
  const existing = parseGuestSrsCookie(
    cookieStore.get(GUEST_SRS_COOKIE)?.value
  );
  const guestCurrent = existing[parsed.data.slug] ?? createInitialSrsCardState();

  if (
    guestCurrent.last_review &&
    Date.now() - new Date(guestCurrent.last_review).getTime() <
      MIN_CARD_REVIEW_INTERVAL_MS
  ) {
    return {
      ok: false,
      error: 'Карточка только что была оценена. Подождите пару секунд.',
      code: 'RATE_LIMITED',
    };
  }

  const nextState = scheduleNextSrsCardState(
    guestCurrent,
    parsed.data.grade as SrsRatingGrade
  );
  existing[parsed.data.slug] = nextState;

  cookieStore.set(GUEST_SRS_COOKIE, serializeGuestSrsCookie(existing), {
    httpOnly: true,
    path: '/',
    maxAge: 60 * 60 * 24 * 180,
    sameSite: 'lax',
  });

  try {
    revalidatePath('/review');
  } catch {
    // Ignore outside Next.js request context
  }

  return {
    ok: true,
    data: { nextState, savedToDb: false },
  };
  } finally {
    releaseSrsReviewLock(guestActor, parsed.data.slug);
  }
}
