import { Link } from '@/lib/i18n/routing';
import { ResetPasswordForm } from '@/features/auth/components/reset-password-form';
import { LezgiBrandIcon } from '@/components/ui/lezgi-brand-icon';
import { buildPageMetadata } from '@/lib/seo';

export const metadata = buildPageMetadata({
  title: 'Сброс пароля',
  description: 'Установите новый пароль для аккаунта Lezgi Learn.',
  path: '/reset-password',
  noIndex: true,
});

export default function ResetPasswordPage() {
  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col justify-center border-x-2 border-border bg-background px-5 py-10">
      <div className="mb-6 space-y-2 text-center">
        <LezgiBrandIcon size="md" className="mx-auto mb-3" />
        <h1 className="text-2xl font-black tracking-tight text-foreground">
          Сброс пароля
        </h1>
        <p className="text-sm font-bold text-muted-foreground">
          Придумайте новый пароль для входа в аккаунт
        </p>
      </div>

      <ResetPasswordForm />

      <div className="mt-5">
        <Link
          href="/login"
          className="flex min-h-[48px] w-full items-center justify-center rounded-2xl border-2 border-b-4 border-border bg-card px-4 py-2.5 text-center text-xs font-extrabold uppercase tracking-wider text-foreground transition-all hover:bg-secondary active:translate-y-[2px] active:border-b-2"
        >
          Вернуться ко входу
        </Link>
      </div>
    </div>
  );
}
