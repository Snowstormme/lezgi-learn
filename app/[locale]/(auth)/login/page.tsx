import { getTranslations } from 'next-intl/server';
import { Link } from '@/lib/i18n/routing';
import { AuthForm } from '@/features/auth/components/auth-form';
import { ThemeToggleButton } from '@/components/theme/theme-provider';
import { buildPageMetadata } from '@/lib/seo';

export const metadata = buildPageMetadata({
  title: 'Вход и сохранение прогресса',
  description: 'Войдите в аккаунт Lezgica, чтобы сохранять прогресс изучения лезгинского языка.',
  path: '/login',
  noIndex: true,
});

export default async function LoginPage() {
  const tAuth = await getTranslations('auth');

  return (
    <div className="relative mx-auto flex min-h-dvh max-w-md flex-col justify-center overflow-hidden border-x-2 border-border bg-background px-5 py-12 md:max-w-none md:items-center md:border-x-0">
      {/* Full-bleed Lezgica mountain artwork backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-cover bg-center bg-no-repeat"
        style={{
          backgroundImage: "url('/images/brand/lezgica-hero.jpg')",
        }}
      />
      {/* Light/Dark adaptive high-contrast scrim so heading & subtitle stay legible over mountain peaks */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#F8FAFC]/94 via-[#F5F7FA]/88 to-[#F1F5F9]/96 dark:from-[#0D0E12]/92 dark:via-[#111113]/86 dark:to-[#111113]/96"
      />

      <ThemeToggleButton className="absolute right-4 top-4 z-20" />

      <div className="relative z-10 w-full max-w-md">
        <div className="mb-6 flex flex-col items-center space-y-2.5 text-center">
          <div className="relative flex h-[76px] w-[76px] items-center justify-center">
            <span
              aria-hidden="true"
              className="pointer-events-none absolute -inset-2 rounded-[26px] bg-gradient-to-tr from-primary/30 via-amber-400/30 to-transparent blur-xl"
            />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/images/brand/lezgica-icon.webp"
              alt="Lezgica"
              width={72}
              height={72}
              className="relative z-10 h-[72px] w-[72px] rounded-[20px] shadow-[0_12px_28px_rgba(0,0,0,0.28)] ring-1 ring-white/30 dark:ring-white/20"
            />
          </div>

          <h1 className="text-2xl font-black tracking-tight text-foreground">
            {tAuth('title')}
          </h1>
          <p className="max-w-xs text-sm font-medium text-foreground/80">
            {tAuth('subtitle')}
          </p>
        </div>

        <AuthForm />

        <div className="mt-4">
          <Link
            href="/learn"
            className="flex min-h-[48px] w-full items-center justify-center rounded-2xl border-2 border-b-4 border-border bg-card/90 px-4 py-2.5 text-center text-xs font-extrabold uppercase tracking-wider text-foreground backdrop-blur-md transition-all hover:bg-card active:translate-y-[2px] active:border-b-2"
          >
            {tAuth('continueAsGuest')}
          </Link>
        </div>
      </div>
    </div>
  );
}
