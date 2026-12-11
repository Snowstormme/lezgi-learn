'use server';

import crypto from 'node:crypto';
import { cookies, headers } from 'next/headers';
import { z } from 'zod';
import { extractClientIp } from '@/lib/rate-limit';
import {
  completeStrictAiQuota,
  consumeStrictAiQuota,
  refundStrictAiQuota,
} from '@/lib/strict-ai-quota';
import { isSupabaseConfigured } from '@/lib/env';
import { getCurrentAuthUser } from '@/lib/supabase/server';
import type { ActionResult } from '@/features/shared/types';
import { loadLearnerTutorContext } from './learner-context';
import { runDatabaseMlTranslation } from './ml-engine';
import type { MlTranslationOutput } from './ml-types';
import {
  respondAsAiTutor,
  startTutorDialogue,
  type TutorResponse,
  type TutorScenarioId,
} from './tutor-engine';
import {
  generateHybridTutorReply,
  type HybridTutorReply,
} from './tutor-llm';

const mlQuerySchema = z.object({
  queryText: z.string().trim().max(400, 'Максимум 400 символов'),
  direction: z.enum(['ru_to_lez', 'lez_to_ru']),
});

export async function translateWithMlAction(
  input: z.infer<typeof mlQuerySchema>
): Promise<ActionResult<MlTranslationOutput>> {
  const parsed = mlQuerySchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? 'Некорректный запрос',
      code: 'VALIDATION_ERROR',
    };
  }

  const output = runDatabaseMlTranslation(parsed.data.queryText, parsed.data.direction);
  return { ok: true, data: output };
}

const chatTurnSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string().trim().min(1).max(2000),
});

const DAILY_AI_MESSAGE_LIMIT = 5;
const AI_QUOTA_COOKIE = 'lezgi_ai_daily_quota';

const hybridTutorSchema = z.object({
  message: z
    .string()
    .trim()
    .min(1, 'Введите сообщение')
    .max(800, 'Максимум 800 символов'),
  history: z.array(chatTurnSchema).max(10).optional(),
  mode: z.enum(['tutor', 'dialogue', 'check', 'practice', 'assessment']).optional(),
  requestId: z.string().trim().min(8).max(128).optional(),
});

export async function chatWithAiTutorAction(
  input: z.infer<typeof hybridTutorSchema>
): Promise<ActionResult<HybridTutorReply>> {
  const parsed = hybridTutorSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? 'Некорректный запрос',
      code: 'VALIDATION_ERROR',
    };
  }

  let clientIp = 'anonymous';
  try {
    clientIp = extractClientIp(await headers());
  } catch {
    // Outside request context
  }

  // Identity resolution: verified Supabase user.id for authenticated users;
  // server-derived client IP (CF-Connecting-IP in production) for guests.
  let quotaSubject = `guest-ip:${clientIp}`;
  if (isSupabaseConfigured()) {
    try {
      const authUser = await getCurrentAuthUser();
      if (authUser?.id) {
        quotaSubject = `user:${authUser.id}`;
      }
    } catch {
      // Fall back to guest IP subject for unauthenticated / non-request contexts
    }
  }

  // Reserve 1 slot atomically BEFORE calling the LLM so parallel requests cannot bypass the limit.
  // Retries carrying the same requestId are deduplicated (no double-counting).
  const requestId = parsed.data.requestId ?? crypto.randomUUID();
  const quota = await consumeStrictAiQuota({
    subjectKey: quotaSubject,
    limit: DAILY_AI_MESSAGE_LIMIT,
    requestId,
  });

  if (!quota.allowed) {
    if (quota.failClosed) {
      return {
        ok: false,
        error: 'Сервис учёта лимитов временно недоступен. Попробуйте позже.',
        code: 'RATE_LIMITED',
      };
    }
    return {
      ok: false,
      error: `Дневной лимит исчерпан (${DAILY_AI_MESSAGE_LIMIT} сообщений в день). Попробуйте завтра.`,
      code: 'RATE_LIMITED',
    };
  }

  const learnerContext = await loadLearnerTutorContext();

  let reply: HybridTutorReply;
  try {
    reply = await generateHybridTutorReply({
      message: parsed.data.message,
      history: (parsed.data.history ?? []).slice(-6),
      mode: parsed.data.mode ?? 'tutor',
      learnerContext,
    });
  } catch (err) {
    // Release reserved slot against the exact dayKey reserved if upstream LLM failed
    if (!quota.deduplicated) {
      await refundStrictAiQuota({
        subjectKey: quotaSubject,
        dayKey: quota.dayKey,
        requestId,
      });
    }
    throw err;
  }

  // Finalize reservation (reserved -> completed) against the exact reserved dayKey
  await completeStrictAiQuota({
    subjectKey: quotaSubject,
    dayKey: quota.dayKey,
    requestId,
  });

  // Best-effort UI hint cookie only (never trusted as authoritative quota enforcement)
  try {
    const cookieStore = await cookies();
    cookieStore.set(AI_QUOTA_COOKIE, `${quota.dayKey}:${quota.used}`, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: 60 * 60 * 24,
    });
  } catch {
    // Ignore cookie write errors outside request context
  }

  return { ok: true, data: reply };
}

const tutorMessageSchema = z.object({
  message: z.string().trim().min(1, 'Введите сообщение').max(400, 'Максимум 400 символов'),
  activeScenarioId: z
    .enum(['greetings', 'hospitality', 'family', 'numbers'])
    .nullable()
    .optional(),
  activeStepIndex: z.number().int().min(0).max(10).nullable().optional(),
});

export async function askAiTutorAction(
  input: z.infer<typeof tutorMessageSchema>
): Promise<ActionResult<TutorResponse>> {
  const parsed = tutorMessageSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? 'Некорректный запрос',
      code: 'VALIDATION_ERROR',
    };
  }

  const response = respondAsAiTutor({
    message: parsed.data.message,
    activeScenarioId: parsed.data.activeScenarioId ?? null,
    activeStepIndex: parsed.data.activeStepIndex ?? null,
  });
  return { ok: true, data: response };
}

const startScenarioSchema = z.object({
  scenarioId: z.enum(['greetings', 'hospitality', 'family', 'numbers']),
});

export async function startTutorScenarioAction(
  input: { scenarioId: TutorScenarioId }
): Promise<ActionResult<TutorResponse>> {
  const parsed = startScenarioSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: 'Неизвестный сценарий', code: 'VALIDATION_ERROR' };
  }
  return { ok: true, data: startTutorDialogue(parsed.data.scenarioId) };
}
