'use server';

import { z } from 'zod';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { isSupabaseConfigured } from '@/lib/env';
import { getSiteUrl } from '@/lib/seo';
import type { ActionResult } from '@/features/shared/types';
import { revalidatePath } from 'next/cache';

const signInSchema = z.object({
  email: z.string().trim().email('Введите корректный email'),
  password: z.string().min(8, 'Пароль должен содержать минимум 8 символов'),
});

const signUpSchema = signInSchema.extend({
  displayName: z
    .string()
    .trim()
    .min(2, 'Имя должно содержать минимум 2 символа')
    .max(50, 'Имя слишком длинное'),
});

export async function signInWithPasswordAction(
  formData: FormData
): Promise<ActionResult<{ email: string }>> {
  if (!isSupabaseConfigured()) {
    return {
      ok: false,
      error:
        'Supabase ещё не подключён. Заполните NEXT_PUBLIC_SUPABASE_URL и NEXT_PUBLIC_SUPABASE_ANON_KEY в .env.local.',
      code: 'SUPABASE_NOT_CONFIGURED',
    };
  }

  const parsed = signInSchema.safeParse({
    email: formData.get('email'),
    password: formData.get('password'),
  });

  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? 'Некорректные данные входа',
      code: 'VALIDATION_ERROR',
    };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.signInWithPassword({
    email: parsed.data.email,
    password: parsed.data.password,
  });

  if (error) {
    const rawMsg = (error.message || '').toLowerCase();
    const rawCode = (error.code || '').toLowerCase();
    let friendlyError = 'Неверный email или пароль';

    if (
      rawCode === 'email_not_confirmed' ||
      rawMsg.includes('email not confirmed')
    ) {
      friendlyError =
        'Email не подтверждён. Откройте письмо подтверждения на почте (проверьте «Спам») и перейдите по ссылке.';
    } else if (
      rawCode === 'over_request_rate_limit' ||
      rawMsg.includes('rate limit') ||
      error.status === 429
    ) {
      friendlyError =
        'Слишком много попыток входа. Подождите пару минут и попробуйте снова.';
    } else if (
      rawCode !== 'invalid_credentials' &&
      !rawMsg.includes('invalid login credentials') &&
      error.message
    ) {
      friendlyError = `Ошибка входа: ${error.message}`;
    }

    return {
      ok: false,
      error: friendlyError,
      code: 'AUTH_ERROR',
    };
  }

  revalidatePath('/', 'layout');
  return { ok: true, data: { email: parsed.data.email } };
}

export async function signUpWithPasswordAction(
  formData: FormData
): Promise<ActionResult<{ email: string }>> {
  if (!isSupabaseConfigured()) {
    return {
      ok: false,
      error:
        'Supabase ещё не подключён. Заполните NEXT_PUBLIC_SUPABASE_URL и NEXT_PUBLIC_SUPABASE_ANON_KEY в .env.local.',
      code: 'SUPABASE_NOT_CONFIGURED',
    };
  }

  const parsed = signUpSchema.safeParse({
    email: formData.get('email'),
    password: formData.get('password'),
    displayName: formData.get('displayName'),
  });

  if (!parsed.success) {
    return {
      ok: false,
      error:
        parsed.error.issues[0]?.message ?? 'Некорректные данные регистрации',
      code: 'VALIDATION_ERROR',
    };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: {
      data: {
        display_name: parsed.data.displayName,
      },
    },
  });

  if (error) {
    return {
      ok: false,
      error: error.message || 'Не удалось создать аккаунт',
      code: 'AUTH_ERROR',
    };
  }

  revalidatePath('/', 'layout');
  return { ok: true, data: { email: parsed.data.email } };
}

export async function signOutAction(): Promise<ActionResult> {
  if (!isSupabaseConfigured()) {
    return { ok: true, data: undefined };
  }

  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut();
  revalidatePath('/', 'layout');
  return { ok: true, data: undefined };
}

const resetEmailSchema = z.object({
  email: z.string().trim().email('Введите корректный email'),
});

export async function requestPasswordResetAction(
  formData: FormData
): Promise<ActionResult<{ email: string }>> {
  if (!isSupabaseConfigured()) {
    return {
      ok: false,
      error: 'Supabase не подключён.',
      code: 'SUPABASE_NOT_CONFIGURED',
    };
  }

  const parsed = resetEmailSchema.safeParse({
    email: formData.get('email'),
  });

  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? 'Введите корректный email',
      code: 'VALIDATION_ERROR',
    };
  }

  const supabase = await createSupabaseServerClient();
  const redirectTo = `${getSiteUrl()}/api/auth/callback?next=/reset-password`;
  const { error } = await supabase.auth.resetPasswordForEmail(
    parsed.data.email,
    { redirectTo }
  );

  if (error) {
    const rawMsg = (error.message || '').toLowerCase();
    if (rawMsg.includes('rate limit') || error.status === 429) {
      return {
        ok: false,
        error: 'Слишком много запросов. Подождите пару минут и попробуйте снова.',
        code: 'RATE_LIMIT',
      };
    }
    return {
      ok: false,
      error: error.message || 'Не удалось отправить письмо для сброса пароля',
      code: 'AUTH_ERROR',
    };
  }

  return { ok: true, data: { email: parsed.data.email } };
}

const updatePasswordSchema = z
  .object({
    password: z.string().min(8, 'Пароль должен содержать минимум 8 символов'),
    confirmPassword: z.string(),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Пароли не совпадают',
    path: ['confirmPassword'],
  });

export async function updatePasswordAction(
  formData: FormData
): Promise<ActionResult> {
  if (!isSupabaseConfigured()) {
    return {
      ok: false,
      error: 'Supabase не подключён.',
      code: 'SUPABASE_NOT_CONFIGURED',
    };
  }

  const parsed = updatePasswordSchema.safeParse({
    password: formData.get('password'),
    confirmPassword: formData.get('confirmPassword'),
  });

  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? 'Проверьте введённый пароль',
      code: 'VALIDATION_ERROR',
    };
  }

  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return {
      ok: false,
      error:
        'Ссылка для сброса устарела или недействительна. Запросите новое письмо на странице входа.',
      code: 'UNAUTHORIZED',
    };
  }

  const { error } = await supabase.auth.updateUser({
    password: parsed.data.password,
  });

  if (error) {
    return {
      ok: false,
      error: error.message || 'Не удалось обновить пароль',
      code: 'AUTH_ERROR',
    };
  }

  revalidatePath('/', 'layout');
  return { ok: true, data: undefined };
}
