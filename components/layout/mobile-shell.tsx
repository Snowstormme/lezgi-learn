'use client';

import { useEffect, useRef, useState } from 'react';
import { Link, usePathname, useRouter } from '@/lib/i18n/routing';
import { useTranslations } from 'next-intl';
import { LezgiBrandIcon } from '@/components/ui/lezgi-brand-icon';
import { ThemeToggleButton } from '@/components/theme/theme-provider';
import { ProgressStatDialogs } from '@/components/progress/ProgressExperience';
import { buildRealLearningProgress } from '@/components/progress/progress';
import { TZ_OFFSET_COOKIE } from '@/lib/daily-activity';
import { cn } from '@/lib/utils';

const TAB_ORDER = ['/learn', '/review', '/dictionary', '/translate', '/ai'] as const;

function getTabIndex(path: string): number {
  return TAB_ORDER.findIndex(
    (tab) => path === tab || path.startsWith(`${tab}/`)
  );
}

interface MobileShellProps {
  children: React.ReactNode;
  isAuthenticated: boolean;
  displayName: string | null;
  xp?: number;
  todayXp?: number;
  streakDays?: number;
  lastActiveDate?: string | null;
  todayDateStr?: string;
  activeDates?: string[];
}

export function MobileShell({
  children,
  isAuthenticated,
  displayName,
  xp = 0,
  todayXp,
  streakDays = 0,
  lastActiveDate = null,
  todayDateStr,
  activeDates,
}: MobileShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const tNav = useTranslations('nav');
  const [optimisticHref, setOptimisticHref] = useState<string | null>(null);
  const [transitionDir, setTransitionDir] = useState<'left' | 'right' | 'fade'>(
    'fade'
  );
  const prevTabIdxRef = useRef<number>(getTabIndex(pathname));
  const [activeHeaderCard, setActiveHeaderCard] = useState<'streak' | null>(
    null
  );

  useEffect(() => {
    const nextIdx = getTabIndex(pathname);
    const prevIdx = prevTabIdxRef.current;
    if (prevIdx !== -1 && nextIdx !== -1 && prevIdx !== nextIdx) {
      setTransitionDir(nextIdx > prevIdx ? 'right' : 'left');
    } else {
      setTransitionDir('fade');
    }
    prevTabIdxRef.current = nextIdx;
    setOptimisticHref(null);
    setActiveHeaderCard(null);
  }, [pathname]);

  // Sync browser local timezone offset cookie so server-side streak & weekday dates match user's local midnight
  useEffect(() => {
    try {
      const offset = new Date().getTimezoneOffset();
      document.cookie = `${TZ_OFFSET_COOKIE}=${offset}; path=/; max-age=${60 * 60 * 24 * 365}; SameSite=Lax`;
    } catch {
      // Ignore cookie write errors
    }
  }, []);

  // Pre-warm all main tabs and profile route right after mount for instant switching
  useEffect(() => {
    const timer = window.setTimeout(() => {
      for (const href of [...TAB_ORDER, '/profile']) {
        try {
          router.prefetch(href);
        } catch {
          // Ignore prefetch errors
        }
      }
    }, 80);
    return () => window.clearTimeout(timer);
  }, [router]);

  // Hide shell chrome inside active lesson runner for distraction-free focus
  const isInsideLessonRunner =
    pathname.startsWith('/lesson/') && !pathname.endsWith('/result');
  const isFullWidthStandalone =
    pathname === '/profile' ||
    pathname.startsWith('/profile/');

  const navItems = [
    { href: '/learn', label: tNav('learn'), iconSrc: '/images/nav/nav-learn.png', prefetch: true },
    { href: '/review', label: tNav('review'), iconSrc: '/images/nav/nav-review.png', prefetch: true },
    { href: '/dictionary', label: tNav('dictionary'), iconSrc: '/images/nav/nav-dictionary.png', prefetch: true },
    { href: '/translate', label: tNav('translate'), iconSrc: '/images/nav/nav-translate.png', prefetch: true },
    { href: '/ai', label: tNav('ai'), iconSrc: '/images/nav/nav-ai.png', prefetch: true },
  ];

  if (isFullWidthStandalone) {
    return <>{children}</>;
  }

  if (isInsideLessonRunner) {
    return (
      <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col border-x-2 border-border bg-background px-4 py-4">
        {children}
      </div>
    );
  }

  const activePath = optimisticHref ?? pathname;
  const activeTabIdx = getTabIndex(activePath);
  const isPendingNavigation =
    optimisticHref !== null && optimisticHref !== pathname;
  const realProgress = buildRealLearningProgress({
    xp,
    todayXp,
    streakDays,
    lastActiveDate,
    todayDateStr,
    activeDates,
  });
  const enterAnimClass =
    transitionDir === 'right'
      ? 'animate-tab-enter-right'
      : transitionDir === 'left'
        ? 'animate-tab-enter-left'
        : 'animate-tab-enter';

  function handleTabSelect(targetHref: string) {
    if (targetHref === pathname) return;
    const currentIdx = getTabIndex(pathname);
    const targetIdx = getTabIndex(targetHref);
    if (currentIdx !== -1 && targetIdx !== -1 && currentIdx !== targetIdx) {
      setTransitionDir(targetIdx > currentIdx ? 'right' : 'left');
    } else {
      setTransitionDir('fade');
    }
    setOptimisticHref(targetHref);
  }

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col border-x-2 border-border bg-background">
      {/* Top Stat Bar */}
      <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-1.5 border-b-2 border-border bg-background/95 px-3 backdrop-blur">
        <Link
          href="/learn"
          prefetch
          onClick={() => handleTabSelect('/learn')}
          className="flex shrink-0 items-center gap-2 rounded-xl py-1 transition-transform duration-75 active:scale-95"
        >
          <LezgiBrandIcon size="sm" />
          <span className="text-sm font-extrabold uppercase tracking-wider text-foreground">
            Lezgica
          </span>
        </Link>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() =>
              setActiveHeaderCard((prev) =>
                prev === 'streak' ? null : 'streak'
              )
            }
            className={cn(
              'duo-card-3d flex h-9 items-center gap-1 rounded-xl border-2 border-b-[3px] px-2.5 text-sm font-extrabold transition-colors',
              activeHeaderCard === 'streak'
                ? 'border-[#B92B1C] bg-primary text-[#F8FAFC]'
                : streakDays > 0
                  ? 'border-border bg-card text-primary hover:border-primary/60'
                  : 'border-border bg-card text-muted-foreground hover:border-primary/50 hover:text-primary'
            )}
            title="Ударный режим (дней подряд)"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/images/profile/medals/fire.webp"
              alt=""
              width={22}
              height={22}
              aria-hidden="true"
              className={cn(
                'h-[22px] w-[22px] shrink-0 object-contain transition-all',
                activeHeaderCard === 'streak' || streakDays > 0
                  ? 'drop-shadow-[0_1px_3px_rgba(0,0,0,0.28)]'
                  : 'grayscale opacity-65'
              )}
            />
            <span className="tabular-nums">{streakDays}</span>
          </button>

          <ThemeToggleButton />
        </div>

        <Link
          href={isAuthenticated ? '/profile' : '/login'}
          prefetch
          className={cn(
            'duo-card-3d flex h-9 shrink-0 items-center gap-1.5 rounded-xl border-2 border-b-[3px] px-2.5 pt-[1px] text-xs font-extrabold uppercase tracking-wide',
            isAuthenticated
              ? 'border-border bg-card text-foreground'
              : 'border-border bg-card text-foreground dark:border-[#CBD5E1] dark:bg-[#F8FAFC] dark:text-[#0B132B]'
          )}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/images/profile/avatars/peaks.webp"
            alt=""
            width={22}
            height={22}
            aria-hidden="true"
            className="h-[22px] w-[22px] shrink-0 rounded-md object-cover shadow-sm"
          />
          <span className="max-w-[76px] truncate">
            {isAuthenticated ? (displayName ?? 'Профиль') : 'Войти'}
          </span>
        </Link>

        {/* Living Flame Streak Modal Window */}
        <ProgressStatDialogs
          openWindow={activeHeaderCard}
          onClose={() => setActiveHeaderCard(null)}
          progress={realProgress}
        />

        {isPendingNavigation && (
          <div
            className="pointer-events-none absolute inset-x-0 bottom-[-2px] h-[3px] overflow-hidden bg-primary/20"
            aria-hidden="true"
          >
            <div className="duo-nav-progress-bar h-full w-1/2 rounded-full bg-gradient-to-r from-primary via-[#FFC800] to-primary" />
          </div>
        )}
      </header>

      <main
        className="flex-1 overflow-x-hidden px-4 py-6 pb-28"
        onClick={() => {
          if (activeHeaderCard) setActiveHeaderCard(null);
        }}
      >
        <div
          key={pathname}
          className={cn(
            enterAnimClass,
            isPendingNavigation &&
              'pointer-events-none opacity-75 transition-opacity duration-100'
          )}
        >
          {children}
        </div>
      </main>

      {/* Bottom Tab Bar (5 equal-width tactile tabs with smooth gliding active slider) */}
      <nav className="fixed bottom-0 left-1/2 z-20 flex h-20 w-full max-w-md -translate-x-1/2 items-center border-x-2 border-t-2 border-border bg-background/95 px-1.5 backdrop-blur">
        <div className="relative grid h-14 w-full grid-cols-5 items-center">
          {activeTabIdx !== -1 && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 left-0 z-0 w-1/5 px-[2px] transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform motion-reduce:transition-none"
              style={{ transform: `translate3d(${activeTabIdx * 100}%, 0, 0)` }}
            >
              <span className="block h-full w-full rounded-2xl border-2 border-b-[3px] border-primary bg-primary/15 shadow-[0_6px_16px_-6px_rgba(240,78,55,0.42)]" />
            </span>
          )}

          {navItems.map((item) => {
            const isActive =
              activePath === item.href || activePath.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                prefetch={item.prefetch}
                onClick={() => handleTabSelect(item.href)}
                className={cn(
                  'relative z-10 flex h-14 w-full flex-col items-center justify-center gap-0.5 rounded-2xl px-1 text-[10px] font-extrabold uppercase tracking-wide transition-all duration-200 active:scale-95',
                  isActive
                    ? 'text-primary'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={item.iconSrc}
                  alt=""
                  width={26}
                  height={26}
                  aria-hidden="true"
                  className={cn(
                    'h-[26px] w-[26px] shrink-0 object-contain transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]',
                    isActive
                      ? '-translate-y-[1px] scale-110 opacity-100 drop-shadow-[0_2px_4px_rgba(0,0,0,0.28)]'
                      : 'opacity-80 hover:opacity-100'
                  )}
                />
                <span className="max-w-full truncate">{item.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
