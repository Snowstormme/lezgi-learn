'use client';

import { useState, useTransition } from 'react';
import {
  requestPasswordResetAction,
  signInWithPasswordAction,
  signUpWithPasswordAction,
} from '@/features/auth/actions';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

export function AuthForm({ resetError = false }: { resetError?: boolean }) {
  const [mode, setMode] = useState<'signin' | 'signup' | 'forgot'>('signin');
  const [error, setError] = useState<string | null>(
    resetError
      ? 'Ссылка для сброса пароля устарела или недействительна. Запросите новое письмо.'
      : null
  );
  const [message, setMessage] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setMessage(null);

    const formData = new FormData(event.currentTarget);

    startTransition(async () => {
      if (mode === 'forgot') {
        const result = await requestPasswordResetAction(formData);
        if (!result.ok) {
          setError(result.error);
          return;
        }
        setMessage(
          `Ссылка для сброса пароля отправлена на ${result.data.email}. Проверьте почту (включая «Спам»).`
        );
        return;
      }

      const result =
        mode === 'signin'
          ? await signInWithPasswordAction(formData)
          : await signUpWithPasswordAction(formData);

      if (!result.ok) {
        setError(result.error);
        return;
      }

      if (mode === 'signup') {
        setMessage('Аккаунт создан! Перенаправляем к курсу...');
      }
      window.location.assign('/learn');
    });
  }

  return (
    <Card className="w-full max-w-md border-border/80 bg-card/90">
      <CardHeader className="space-y-1">
        {mode !== 'forgot' && (
          <div className="grid grid-cols-2 gap-2.5 pb-2">
            <Button
              type="button"
              variant={mode === 'signin' ? 'cloud' : 'secondary'}
              size="sm"
              className="w-full"
              onClick={() => {
                setMode('signin');
                setError(null);
                setMessage(null);
              }}
            >
              Вход
            </Button>
            <Button
              type="button"
              variant={mode === 'signup' ? 'cloud' : 'secondary'}
              size="sm"
              className="w-full"
              onClick={() => {
                setMode('signup');
                setError(null);
                setMessage(null);
              }}
            >
              Регистрация
            </Button>
          </div>
        )}
        <CardTitle className="text-lg">
          {mode === 'signin'
            ? 'Вход по Email и паролю'
            : mode === 'signup'
              ? 'Создание аккаунта'
              : 'Восстановление пароля'}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === 'signup' && (
            <div className="space-y-1.5">
              <label
                htmlFor="displayName"
                className="text-xs font-medium text-muted-foreground"
              >
                Ваше имя
              </label>
              <Input
                id="displayName"
                name="displayName"
                type="text"
                placeholder="Али"
                required
                minLength={2}
              />
            </div>
          )}

          <div className="space-y-1.5">
            <label
              htmlFor="email"
              className="text-xs font-medium text-muted-foreground"
            >
              Email
            </label>
            <Input
              id="email"
              name="email"
              type="email"
              placeholder="student@example.com"
              required
              autoComplete="email"
            />
          </div>

          {mode !== 'forgot' && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="password"
                  className="text-xs font-medium text-muted-foreground"
                >
                  Пароль (от 8 символов)
                </label>
                {mode === 'signin' && (
                  <button
                    type="button"
                    onClick={() => {
                      setMode('forgot');
                      setError(null);
                      setMessage(null);
                    }}
                    className="text-xs font-semibold text-primary hover:underline"
                  >
                    Забыли пароль?
                  </button>
                )}
              </div>
              <Input
                id="password"
                name="password"
                type="password"
                placeholder="••••••••"
                required
                minLength={8}
                autoComplete={
                  mode === 'signin' ? 'current-password' : 'new-password'
                }
              />
            </div>
          )}

          {error && (
            <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {error}
            </div>
          )}

          {message && (
            <div className="rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
              {message}
            </div>
          )}

          <Button
            type="submit"
            size="lg"
            className="w-full"
            disabled={isPending}
          >
            {isPending
              ? 'Подождите...'
              : mode === 'signin'
                ? 'Войти'
                : mode === 'signup'
                  ? 'Зарегистрироваться'
                  : 'Отправить ссылку для сброса'}
          </Button>

          {mode === 'forgot' && (
            <button
              type="button"
              onClick={() => {
                setMode('signin');
                setError(null);
                setMessage(null);
              }}
              className="block w-full text-center text-xs font-semibold text-muted-foreground hover:text-foreground"
            >
              Вернуться ко входу
            </button>
          )}
        </form>
      </CardContent>
    </Card>
  );
}
