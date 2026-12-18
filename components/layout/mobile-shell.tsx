'use client';

import { useEffect, useRef, useState } from 'react';
import { Link, usePathname, useRouter } from '@/lib/i18n/routing';
import { useTranslations } from 'next-intl';
import { LezgiBrandIcon } from '@/components/ui/lezgi-brand-icon';
import { ThemeToggleButton, useTheme } from '@/components/theme/theme-provider';
import { ProgressStatDialogs } from '@/components/progress/ProgressExperience';
import { buildRealLearningProgress } from '@/components/progress/progress';
import {
  CUSTOM_AVATAR_STORAGE_KEY,
  DEFAULT_AVATAR_ID,
  isAvatarPresetId,
  ProfileAvatarGraphic,
} from '@/components/profile/avatars';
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
  avatarId?: string | null;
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
  avatarId = null,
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
  const { uiStyle } = useTheme();
  const isLiquidGlass = uiStyle === 'liquid-glass';
  const [optimisticHref, setOptimisticHref] = useState<string | null>(null);
  const [transitionDir, setTransitionDir] = useState<'left' | 'right' | 'fade'>(
    'fade'
  );
  const prevTabIdxRef = useRef<number>(getTabIndex(pathname));
  const [activeHeaderCard, setActiveHeaderCard] = useState<'streak' | null>(
    null
  );
  const [resolvedAvatarId, setResolvedAvatarId] = useState<string>(
    avatarId && (isAvatarPresetId(avatarId) || avatarId === 'custom')
      ? avatarId
      : DEFAULT_AVATAR_ID
  );
  const [customAvatarUrl, setCustomAvatarUrl] = useState<string | null>(null);

  useEffect(() => {
    const syncAvatarFromStorage = () => {
      try {
        const storedCustom = window.localStorage.getItem(CUSTOM_AVATAR_STORAGE_KEY);
        setCustomAvatarUrl(storedCustom);
        const storedId = window.localStorage.getItem('lezgi_profile_avatar_id_v1');
        if (storedId === 'custom' && storedCustom) {
          setResolvedAvatarId('custom');
        } else if (storedId && isAvatarPresetId(storedId)) {
          setResolvedAvatarId(storedId);
        } else if (avatarId && (isAvatarPresetId(avatarId) || (avatarId === 'custom' && storedCustom))) {
          setResolvedAvatarId(avatarId);
        } else {
          setResolvedAvatarId(DEFAULT_AVATAR_ID);
        }
      } catch {
        // Ignore storage errors
      }
    };
    syncAvatarFromStorage();
    window.addEventListener('lezgi-avatar-changed', syncAvatarFromStorage);
    window.addEventListener('storage', syncAvatarFromStorage);
    return () => {
      window.removeEventListener('lezgi-avatar-changed', syncAvatarFromStorage);
      window.removeEventListener('storage', syncAvatarFromStorage);
    };
  }, [avatarId]);

  // Continuous drag position (0..4) while sliding along the bar (Classic & Liquid Glass)
  const [dragPos, setDragPos] = useState<number | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    dragging: boolean;
    suppressClick: boolean;
  } | null>(null);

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
    { href: '/ai', label: tNav('ai'), iconSrc: '/images/nav/nav-tutor-eagle.webp', prefetch: true },
  ];

  if (isFullWidthStandalone) {
    return <>{children}</>;
  }

  if (isInsideLessonRunner) {
    return (
      <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col border-x-2 border-border bg-background px-4 py-4 md:max-w-2xl md:border-x-0 md:px-6 md:py-4">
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

  function posFromPointer(el: HTMLElement, clientX: number) {
    const rect = el.getBoundingClientRect();
    const cell = rect.width / TAB_ORDER.length;
    const raw = (clientX - rect.left) / cell - 0.5;
    return Math.min(TAB_ORDER.length - 1, Math.max(0, raw));
  }

  function handleBarPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      dragging: false,
      suppressClick: false,
    };
  }

  function handleBarPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    if (!d.dragging) {
      if (Math.abs(e.clientX - d.startX) < 8) return;
      d.dragging = true;
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    setDragPos(posFromPointer(e.currentTarget, e.clientX));
  }

  function handleBarPointerEnd(e: React.PointerEvent<HTMLDivElement>) {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    if (d.dragging) {
      d.suppressClick = true;
      const idx = Math.round(posFromPointer(e.currentTarget, e.clientX));
      const href = TAB_ORDER[idx];
      setDragPos(null);
      if (e.type !== 'pointercancel' && href !== pathname) {
        handleTabSelect(href);
        router.push(href);
      }
    } else {
      dragRef.current = null;
    }
  }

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
    <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col border-x-2 border-border bg-background md:max-w-none md:border-x-0">
      {/* Top Stat Bar (Mobile: Brand + Actions | Desktop: Brand + Centered Horizontal Nav + Actions) */}
      <header className="sticky top-0 z-30 w-full border-b-2 border-border bg-background/95 backdrop-blur">
        <div className="mx-auto flex h-16 w-full max-w-5xl items-center justify-between gap-2 px-3 md:px-6">
        <Link
          href="/learn"
          prefetch
          onClick={() => handleTabSelect('/learn')}
          className="flex shrink-0 items-center gap-2 rounded-xl py-1 transition-transform duration-75 active:scale-95"
        >
          <LezgiBrandIcon size="sm" />
          <span className="text-sm font-extrabold uppercase tracking-wider text-foreground md:text-base">
            Lezgica
          </span>
        </Link>

        {/* Desktop Top Navigation (5 equal-width tabs with mobile-style gliding slider & larger 3D icons) */}
        <nav
          aria-label="Основная навигация"
          className={cn(
            'hidden p-1 md:block',
            isLiquidGlass
              ? 'liquid-glass-bar relative !rounded-2xl'
              : 'rounded-2xl border border-border/70 bg-secondary/50'
          )}
        >
          <div
            className="relative grid h-11 w-[460px] touch-none select-none grid-cols-5 items-center lg:w-[520px]"
            onPointerDown={handleBarPointerDown}
            onPointerMove={handleBarPointerMove}
            onPointerUp={handleBarPointerEnd}
            onPointerCancel={handleBarPointerEnd}
            onClickCapture={(e) => {
              if (dragRef.current?.suppressClick) {
                e.preventDefault();
                e.stopPropagation();
              }
              dragRef.current = null;
            }}
          >
            {(activeTabIdx !== -1 || dragPos !== null) && (
              <span
                aria-hidden="true"
                className={cn(
                  'pointer-events-none absolute inset-y-0 left-0 z-0 w-1/5 px-[2px] will-change-transform motion-reduce:transition-none',
                  dragPos === null &&
                    (isLiquidGlass
                      ? 'transition-transform duration-500 ease-[cubic-bezier(0.34,1.36,0.64,1)]'
                      : 'transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]')
                )}
                style={{
                  transform: `translate3d(${(dragPos ?? activeTabIdx) * 100}%, 0, 0)`,
                }}
              >
                {isLiquidGlass ? (
                  <span
                    key={activeTabIdx}
                    className={cn(
                      'liquid-glass-pill !rounded-xl',
                      dragPos !== null && 'is-dragging'
                    )}
                  />
                ) : (
                  <span
                    className={cn(
                      'block h-full w-full rounded-xl border-2 border-b-[3px] border-primary bg-primary/15 shadow-[0_4px_12px_-4px_rgba(240,78,55,0.42)] transition-transform duration-150',
                      dragPos !== null && 'scale-[1.04]'
                    )}
                  />
                )}
              </span>
            )}

            {navItems.map((item, idx) => {
              const isActive =
                dragPos !== null
                  ? Math.round(dragPos) === idx
                  : activePath === item.href || activePath.startsWith(`${item.href}/`);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  prefetch={item.prefetch}
                  draggable={false}
                  onClick={() => handleTabSelect(item.href)}
                  className={cn(
                    'relative z-10 flex h-11 w-full items-center justify-center gap-1.5 rounded-xl px-2 text-xs font-bold transition-colors duration-200 active:scale-95',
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
                    draggable={false}
                    className={cn(
                      'h-[26px] w-[26px] shrink-0 object-contain transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]',
                      isActive
                        ? '-translate-y-[0.5px] scale-110 opacity-100 drop-shadow-[0_2px_4px_rgba(0,0,0,0.26)]'
                        : 'opacity-85 hover:opacity-100'
                    )}
                  />
                  <span className="truncate">{item.label}</span>
                </Link>
              );
            })}
          </div>
        </nav>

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
              src="/images/nav/icon-streak.webp"
              alt=""
              width={20}
              height={20}
              aria-hidden="true"
              className={cn(
                'h-5 w-5 shrink-0 object-contain transition-all',
                activeHeaderCard === 'streak' || streakDays > 0
                  ? 'drop-shadow-[0_1px_3px_rgba(240,78,55,0.38)]'
                  : 'grayscale opacity-55'
              )}
            />
            <span className="tabular-nums">{streakDays}</span>
          </button>

          <ThemeToggleButton />

          <Link
            href="/profile"
            prefetch
            aria-label={isAuthenticated ? (displayName ?? 'Профиль и настройки') : 'Профиль и настройки'}
            title={isAuthenticated ? (displayName ?? 'Профиль и настройки') : 'Профиль и настройки'}
            className="duo-card-3d flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-xl border-2 border-b-[3px] border-border bg-card transition-colors hover:border-primary/60"
          >
            <div className="h-6 w-6 shrink-0 overflow-hidden rounded-lg shadow-sm [&>img]:h-full [&>img]:w-full [&>img]:object-cover [&>svg]:h-full [&>svg]:w-full">
              <ProfileAvatarGraphic
                avatarId={resolvedAvatarId}
                customDataUrl={customAvatarUrl}
              />
            </div>
          </Link>
        </div>

        {/* Living Flame Streak Modal Window */}
        <ProgressStatDialogs
          openWindow={activeHeaderCard}
          onClose={() => setActiveHeaderCard(null)}
          progress={realProgress}
        />
        </div>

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
        className={cn(
          'mx-auto w-full max-w-5xl flex-1 overflow-x-hidden px-4 py-6 md:px-6 md:py-8 md:pb-12',
          isLiquidGlass ? 'pb-28' : 'pb-24'
        )}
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

      {/* Mobile Bottom Tab Bar — hidden on desktop (md:hidden) where top nav is shown */}
      <nav
        className={cn(
          'md:hidden',
          isLiquidGlass
            ? 'liquid-glass-bar fixed bottom-[max(12px,env(safe-area-inset-bottom))] left-1/2 z-20 flex h-[68px] w-[calc(100%-24px)] max-w-[calc(28rem-24px)] -translate-x-1/2 items-center px-1.5'
            : 'fixed bottom-0 left-1/2 z-20 flex h-20 w-full max-w-md -translate-x-1/2 items-center border-x-2 border-t-2 border-border bg-background/95 px-1.5 backdrop-blur'
        )}
      >
        <div
          className="relative grid h-14 w-full touch-none select-none grid-cols-5 items-center"
          onPointerDown={handleBarPointerDown}
          onPointerMove={handleBarPointerMove}
          onPointerUp={handleBarPointerEnd}
          onPointerCancel={handleBarPointerEnd}
          onClickCapture={(e) => {
            // a finished drag must not also fire the tap on the tab under the finger
            if (dragRef.current?.suppressClick) {
              e.preventDefault();
              e.stopPropagation();
            }
            dragRef.current = null;
          }}
        >
          {(activeTabIdx !== -1 || dragPos !== null) && (
            <span
              aria-hidden="true"
              className={cn(
                'pointer-events-none absolute inset-y-0 left-0 z-0 w-1/5 px-[2px] will-change-transform motion-reduce:transition-none',
                dragPos === null &&
                  (isLiquidGlass
                    ? 'transition-transform duration-500 ease-[cubic-bezier(0.34,1.36,0.64,1)]'
                    : 'transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]')
              )}
              style={{
                transform: `translate3d(${(dragPos ?? activeTabIdx) * 100}%, 0, 0)`,
              }}
            >
              {isLiquidGlass ? (
                <span
                  key={activeTabIdx}
                  className={cn(
                    'liquid-glass-pill',
                    dragPos !== null && 'is-dragging'
                  )}
                />
              ) : (
                <span
                  className={cn(
                    'block h-full w-full rounded-2xl border-2 border-b-[3px] border-primary bg-primary/15 shadow-[0_6px_16px_-6px_rgba(240,78,55,0.42)] transition-transform duration-150',
                    dragPos !== null && 'scale-[1.04]'
                  )}
                />
              )}
            </span>
          )}

          {navItems.map((item, idx) => {
            const isActive =
              dragPos !== null
                ? Math.round(dragPos) === idx
                : activePath === item.href || activePath.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                prefetch={item.prefetch}
                draggable={false}
                onClick={() => handleTabSelect(item.href)}
                className={cn(
                  'relative z-10 flex h-14 w-full flex-col items-center justify-center gap-0.5 rounded-2xl px-1 text-[11px] font-bold tracking-tight transition-all duration-200 active:scale-95',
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
                  draggable={false}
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
