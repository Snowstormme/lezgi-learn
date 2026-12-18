"use client";

import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Camera,
  Check,
  ChevronRight,
  ImagePlus,
  LockKeyhole,
  Pin,
  X,
} from "lucide-react";

import { Link } from "@/lib/i18n/routing";
import { ThemeToggleButton, useTheme } from "@/components/theme/theme-provider";
import { LezgiBrandIcon } from "@/components/ui/lezgi-brand-icon";
import {
  pinProfileMedalAction,
  updateProfileAvatarAction,
} from "@/features/profile/actions";
import { cn } from "@/lib/utils";
import { AchievementBadge } from "./AchievementBadge";
import {
  AVATAR_PRESETS,
  CUSTOM_AVATAR_STORAGE_KEY,
  DEFAULT_AVATAR_ID,
  isAvatarPresetId,
  ProfileAvatarGraphic,
  resizeImageFileToDataUrl,
} from "./avatars";
import {
  achievements as defaultAchievements,
  type Achievement,
  type Category,
} from "./achievements";

const CATEGORIES: readonly Category[] = ["Все", "Учёба", "Постоянство", "Открытия"];

interface ProfilePreviewProps {
  homeHref?: string;
  profileHref?: string;
  sampleLabel?: string;
  items?: Achievement[];
  initialShowcase?: string | null;
  initialAvatarId?: string | null;
  learnerName?: string;
  level?: number;
  subtitle?: string;
  streakLabel?: string;
  joinedLabel?: string;
  wordsLearned?: number;
  completedLessonsCount?: number;
  xp?: number;
}

export function ProfilePreview({
  homeHref = "/learn",
  profileHref: _profileHref = "/profile",
  sampleLabel,
  items = defaultAchievements,
  initialShowcase,
  initialAvatarId,
  learnerName = "Ученик",
  level = 1,
  subtitle = "",
  streakLabel = "0 дней подряд",
  joinedLabel = "В пути с ноября 2026",
  wordsLearned = 0,
  completedLessonsCount = 0,
}: ProfilePreviewProps) {
  const earned = items.filter((item) => item.earned);
  const resolvedInitialShowcase =
    (initialShowcase && earned.some((item) => item.id === initialShowcase)
      ? initialShowcase
      : earned[0]?.id) ?? "";

  const resolvedInitialAvatarId =
    initialAvatarId === "custom" || isAvatarPresetId(initialAvatarId)
      ? initialAvatarId
      : DEFAULT_AVATAR_ID;

  const [category, setCategory] = useState<Category>("Все");
  const [earnedOnly, setEarnedOnly] = useState(false);
  const [selected, setSelected] = useState<Achievement | null>(null);
  const [showcase, setShowcase] = useState<string>(resolvedInitialShowcase);

  const [avatarId, setAvatarId] = useState<string>(resolvedInitialAvatarId);
  const [customAvatarUrl, setCustomAvatarUrl] = useState<string | null>(null);
  const [avatarDialogOpen, setAvatarDialogOpen] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const closeRef = useRef<HTMLButtonElement>(null);
  const avatarCloseRef = useRef<HTMLButtonElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    try {
      const savedCustom = window.localStorage.getItem(CUSTOM_AVATAR_STORAGE_KEY);
      if (savedCustom && savedCustom.startsWith("data:image/")) {
        setCustomAvatarUrl(savedCustom);
      }
    } catch {
      // Ignore storage access errors
    }
  }, []);

  const featured =
    items.find((item) => item.id === showcase && item.earned) ?? earned[0];
  const filtered = items.filter(
    (item) =>
      (category === "Все" || item.category === category) &&
      (!earnedOnly || item.earned),
  );
  const progressPercent =
    items.length > 0 ? Math.round((earned.length / items.length) * 100) : 0;

  const streakNumberMatch = streakLabel.match(/\d+/);
  const streakNumber = streakNumberMatch ? streakNumberMatch[0] : "0";
  const isGuest = learnerName === "Гость";

  useEffect(() => {
    if (!selected) return;
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSelected(null);
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKey);
    };
  }, [selected]);

  useEffect(() => {
    if (!avatarDialogOpen) return;
    avatarCloseRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setAvatarDialogOpen(false);
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKey);
    };
  }, [avatarDialogOpen]);

  function handlePinMedal(medalId: string) {
    setShowcase(medalId);
    setSelected(null);
    void pinProfileMedalAction(medalId);
  }

  function handleSelectAvatarPreset(nextId: string) {
    setUploadError(null);
    setAvatarId(nextId);
    try {
      window.localStorage.setItem("lezgi_profile_avatar_id_v1", nextId);
      window.dispatchEvent(new Event("lezgi-avatar-changed"));
    } catch {
      // Ignore storage errors
    }
    void updateProfileAvatarAction(nextId);
  }

  async function handleCustomFileChange(
    event: React.ChangeEvent<HTMLInputElement>,
  ) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      setUploadError("Выберите изображение (PNG, JPG или WebP).");
      return;
    }

    try {
      setUploadError(null);
      const resizedDataUrl = await resizeImageFileToDataUrl(file, 160);
      try {
        window.localStorage.setItem(CUSTOM_AVATAR_STORAGE_KEY, resizedDataUrl);
        window.localStorage.setItem("lezgi_profile_avatar_id_v1", "custom");
        window.dispatchEvent(new Event("lezgi-avatar-changed"));
      } catch {
        // Ignore quota errors
      }
      setCustomAvatarUrl(resizedDataUrl);
      setAvatarId("custom");
      void updateProfileAvatarAction("custom");
    } catch {
      setUploadError("Не удалось обработать фото. Попробуйте другой файл.");
    }
  }

  const { theme, setTheme, uiStyle, setUiStyle } = useTheme();
  const activePreset = AVATAR_PRESETS.find((preset) => preset.id === avatarId);

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col border-x-2 border-border bg-background text-foreground md:max-w-none md:border-x-0">
      {/* Clean Sticky Header */}
      <header className="sticky top-0 z-30 w-full border-b-2 border-border bg-background/95 backdrop-blur">
        <div className="mx-auto flex h-16 w-full max-w-5xl items-center justify-between gap-2 px-3 md:px-6">
          <Link
            href={homeHref}
            className="flex items-center gap-2 rounded-xl px-1.5 py-1.5 text-sm font-bold text-foreground transition-colors hover:bg-secondary active:scale-95"
            aria-label="Вернуться к курсу"
          >
            <ArrowLeft className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            <LezgiBrandIcon size="sm" className="h-7 w-7" />
            <span className="text-sm font-extrabold tracking-tight md:text-base">Профиль</span>
          </Link>

          <ThemeToggleButton />
        </div>
      </header>

      <main className="mx-auto w-full max-w-4xl flex-1 space-y-5 px-4 py-5 pb-12 md:space-y-6 md:px-6 md:py-8">
        {sampleLabel && (
          <div className="inline-flex rounded-full border border-border bg-secondary px-2.5 py-0.5 text-[11px] font-semibold text-muted-foreground">
            {sampleLabel}
          </div>
        )}

        {/* Top Desktop 2-Column Grid: Identity + Appearance Settings */}
        <div className="grid grid-cols-1 gap-5 md:grid-cols-12 md:items-start">
        {/* Hero Identity Card */}
        <section
          aria-label="Профиль ученика"
          className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm md:col-span-7"
        >
          {/* Subtle Shalbuzdag Cover Strip */}
          <div className="relative h-24 w-full overflow-hidden bg-[#0B132B]">
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-cover bg-center"
              style={{ backgroundImage: "url('/images/brand/lezgica-hero.jpg')" }}
            />
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-gradient-to-b from-[#080E22]/25 via-transparent to-[#080E22]/70"
            />
            <span className="absolute right-3 top-3 rounded-lg border border-white/20 bg-[#0B132B]/70 px-2.5 py-1 text-[11px] font-bold text-amber-200 backdrop-blur-md">
              Уровень {level}
            </span>
          </div>

          <div className="px-4 pb-4">
            {/* Avatar overlapping banner + Name */}
            <div className="-mt-10 flex items-end justify-between gap-3">
              <button
                type="button"
                onClick={() => {
                  setUploadError(null);
                  setAvatarDialogOpen(true);
                }}
                aria-label="Изменить фото профиля"
                title="Изменить фото профиля"
                className="group relative h-20 w-20 shrink-0 overflow-hidden rounded-2xl border-[3px] border-card bg-secondary shadow-md transition-transform active:scale-95"
              >
                <div className="h-full w-full [&>img]:h-full [&>img]:w-full [&>img]:object-cover [&>svg]:h-full [&>svg]:w-full">
                  <ProfileAvatarGraphic
                    avatarId={avatarId}
                    customDataUrl={customAvatarUrl}
                  />
                </div>
                <span
                  aria-hidden="true"
                  className="absolute bottom-1 right-1 flex h-6 w-6 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-sm transition-transform group-hover:scale-105"
                >
                  <Camera className="h-3.5 w-3.5" />
                </span>
              </button>

              <span className="pb-1 text-[11px] font-medium text-muted-foreground">
                {joinedLabel}
              </span>
            </div>

            <div className="mt-3 space-y-1">
              <h1 className="truncate text-xl font-extrabold tracking-tight text-foreground">
                {learnerName}
              </h1>
              {subtitle && (
                <p className="text-xs text-muted-foreground">{subtitle}</p>
              )}
            </div>

            {/* Pinned Medal Bar (if user earned at least 1 medal) */}
            {featured && (
              <button
                type="button"
                onClick={() => setSelected(featured)}
                className="mt-3.5 flex w-full items-center gap-3 rounded-xl border border-border bg-secondary/50 px-3 py-2 text-left transition-colors hover:bg-secondary"
              >
                <div className="h-10 w-10 shrink-0 [&>svg]:h-full [&>svg]:w-full">
                  <AchievementBadge achievement={featured} />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-bold text-foreground">
                    {featured.name}
                  </p>
                  <p className="truncate text-[11px] text-muted-foreground">
                    {featured.subtitle}
                  </p>
                </div>
                <Pin className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
              </button>
            )}

            {isGuest && (
              <Link
                href="/login"
                className="mt-3.5 flex items-center justify-between rounded-xl border border-primary/25 bg-primary/8 px-3.5 py-2.5 text-xs font-semibold text-primary transition-colors hover:bg-primary/15"
              >
                <span>Войти для синхронизации прогресса</span>
                <ChevronRight className="h-4 w-4 shrink-0" />
              </Link>
            )}
          </div>
        </section>

        {/* Appearance Settings (Theme + Interface Style: Classic vs Liquid Glass) */}
        <section
          aria-label="Настройки оформления"
          className="space-y-3 rounded-2xl border border-border bg-card p-4 shadow-sm md:col-span-5"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Настройки оформления
            </h2>
          </div>

          <div className="space-y-2.5">
            {/* Interface Style Switcher */}
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-bold text-foreground">Стиль интерфейса</p>
                <p className="text-[11px] text-muted-foreground">
                  {uiStyle === "liquid-glass"
                    ? "Стеклянная панель навигации"
                    : "Чёткий классический стиль"}
                </p>
              </div>
              <div
                role="radiogroup"
                aria-label="Стиль интерфейса"
                className="inline-flex shrink-0 rounded-xl border border-border bg-secondary/70 p-0.5"
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={uiStyle === "classic"}
                  onClick={() => setUiStyle("classic")}
                  className={cn(
                    "rounded-[10px] px-2.5 py-1.5 text-[11px] font-bold transition-all",
                    uiStyle === "classic"
                      ? "bg-card text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  Классика
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={uiStyle === "liquid-glass"}
                  onClick={() => setUiStyle("liquid-glass")}
                  className={cn(
                    "rounded-[10px] px-2.5 py-1.5 text-[11px] font-bold transition-all",
                    uiStyle === "liquid-glass"
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  Liquid Glass
                </button>
              </div>
            </div>

            <div className="h-px bg-border/60" />

            {/* Light / Dark Theme Switcher */}
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-bold text-foreground">Цветовая тема</p>
                <p className="text-[11px] text-muted-foreground">
                  {theme === "dark" ? "Тёмный Обсидиан" : "Светлый рассвет"}
                </p>
              </div>
              <div
                role="radiogroup"
                aria-label="Цветовая тема"
                className="inline-flex shrink-0 rounded-xl border border-border bg-secondary/70 p-0.5"
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={theme === "light"}
                  onClick={() => setTheme("light")}
                  className={cn(
                    "rounded-[10px] px-2.5 py-1.5 text-[11px] font-bold transition-all",
                    theme === "light"
                      ? "bg-card text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  Светлая
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={theme === "dark"}
                  onClick={() => setTheme("dark")}
                  className={cn(
                    "rounded-[10px] px-2.5 py-1.5 text-[11px] font-bold transition-all",
                    theme === "dark"
                      ? "bg-card text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  Тёмная
                </button>
              </div>
            </div>
          </div>
        </section>
        </div>

        {/* Clean 3-Column Bento Stats with 3D Nano Banana Emblems */}
        <section
          aria-label="Статистика обучения"
          className="grid grid-cols-3 gap-2.5"
        >
          <div className="flex flex-col items-center rounded-2xl border border-border bg-card px-2.5 py-3.5 text-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/images/profile/medals/fire.webp"
              alt=""
              aria-hidden="true"
              width={36}
              height={36}
              className="h-9 w-9 object-contain drop-shadow-[0_4px_8px_rgba(240,78,55,0.28)]"
            />
            <strong className="mt-1.5 text-lg font-extrabold tabular-nums text-foreground">
              {streakNumber}
            </strong>
            <span className="mt-0.5 text-[11px] font-medium text-muted-foreground">
              серия дней
            </span>
          </div>

          <div className="flex flex-col items-center rounded-2xl border border-border bg-card px-2.5 py-3.5 text-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/images/profile/medals/first.webp"
              alt=""
              aria-hidden="true"
              width={36}
              height={36}
              className="h-9 w-9 object-contain drop-shadow-[0_4px_8px_rgba(16,185,129,0.22)]"
            />
            <strong className="mt-1.5 text-lg font-extrabold tabular-nums text-foreground">
              {completedLessonsCount.toLocaleString("ru-RU")}
            </strong>
            <span className="mt-0.5 text-[11px] font-medium text-muted-foreground">
              уроков
            </span>
          </div>

          <div className="flex flex-col items-center rounded-2xl border border-border bg-card px-2.5 py-3.5 text-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/images/profile/medals/words.webp"
              alt=""
              aria-hidden="true"
              width={36}
              height={36}
              className="h-9 w-9 object-contain drop-shadow-[0_4px_8px_rgba(245,158,11,0.26)]"
            />
            <strong className="mt-1.5 text-lg font-extrabold tabular-nums text-foreground">
              {wordsLearned.toLocaleString("ru-RU")}
            </strong>
            <span className="mt-0.5 text-[11px] font-medium text-muted-foreground">
              слов изучено
            </span>
          </div>
        </section>

        {/* Achievements Collection */}
        <section className="space-y-3.5" aria-label="Достижения">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-base font-extrabold tracking-tight text-foreground">
              Достижения
            </h2>
            <span className="text-xs font-bold tabular-nums text-muted-foreground">
              <span className="text-foreground">{earned.length}</span> / {items.length}
            </span>
          </div>

          {/* Slim collection progress bar */}
          <div
            className="h-2 w-full overflow-hidden rounded-full bg-secondary"
            role="progressbar"
            aria-label="Открытые достижения"
            aria-valuenow={earned.length}
            aria-valuemin={0}
            aria-valuemax={items.length}
          >
            <div
              className="h-full rounded-full bg-primary transition-all duration-300"
              style={{ width: `${progressPercent}%` }}
            />
          </div>

          {/* Compact Filter Chips */}
          <div className="flex flex-wrap items-center gap-1.5">
            {CATEGORIES.map((tab) => {
              const active = category === tab;
              return (
                <button
                  key={tab}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setCategory(tab)}
                  className={cn(
                    "h-8 rounded-lg border px-2.5 text-xs font-semibold transition-colors",
                    active
                      ? "border-foreground bg-foreground text-background"
                      : "border-border bg-card text-muted-foreground hover:text-foreground",
                  )}
                >
                  {tab}
                </button>
              );
            })}

            <button
              type="button"
              aria-pressed={earnedOnly}
              onClick={() => setEarnedOnly((current) => !current)}
              className={cn(
                "ml-auto inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-xs font-semibold transition-colors",
                earnedOnly
                  ? "border-primary/40 bg-primary/10 text-primary"
                  : "border-border bg-card text-muted-foreground hover:text-foreground",
              )}
            >
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Открытые</span>
            </button>
          </div>

          {/* 2-Column Clean Achievement Cards */}
          {filtered.length === 0 ? (
            <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-border bg-card/50 px-4 py-8 text-center">
              <LockKeyhole className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
              <p className="text-xs font-medium text-muted-foreground">
                В этой категории пока нет открытых наград.
              </p>
              <button
                type="button"
                onClick={() => {
                  setCategory("Все");
                  setEarnedOnly(false);
                }}
                className="mt-1 rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-secondary"
              >
                Показать все
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4 md:gap-3.5">
              {filtered.map((item) => {
                const pct =
                  item.target > 0
                    ? Math.min(100, Math.round((item.current / item.target) * 100))
                    : 0;
                const isPinned = item.earned && item.id === featured?.id;

                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelected(item)}
                    aria-label={`Открыть достижение «${item.name}»`}
                    className={cn(
                      "group flex flex-col items-center rounded-2xl border bg-card p-3.5 text-center transition-all hover:border-primary/40 active:scale-[0.98]",
                      item.earned
                        ? "border-border"
                        : "border-border/70 bg-card/60",
                    )}
                  >
                    <div className="flex w-full items-center justify-between text-[10px] font-semibold text-muted-foreground">
                      <span>{item.category}</span>
                      {isPinned ? (
                        <Pin className="h-3 w-3 text-primary" aria-hidden="true" />
                      ) : !item.earned ? (
                        <LockKeyhole className="h-3 w-3 opacity-60" aria-hidden="true" />
                      ) : null}
                    </div>

                    <div className="my-2.5 h-16 w-16 transition-transform duration-200 group-hover:scale-105 [&>svg]:h-full [&>svg]:w-full">
                      <AchievementBadge achievement={item} />
                    </div>

                    <p className="text-xs font-bold leading-snug text-foreground">
                      {item.name}
                    </p>
                    <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-muted-foreground">
                      {item.subtitle}
                    </p>

                    <div className="mt-auto w-full pt-3">
                      {item.earned ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/12 px-2 py-0.5 text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                          <Check className="h-3 w-3" aria-hidden="true" />
                          Получено
                        </span>
                      ) : (
                        <div className="space-y-1">
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
                            <div
                              className="h-full rounded-full bg-emerald-500"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <p className="text-[10px] font-medium tabular-nums text-muted-foreground">
                            {item.current} / {item.target} {item.unit}
                          </p>
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </main>

      {/* Achievement Detail Modal */}
      {selected && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
          onClick={() => setSelected(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="achievement-dialog-title"
            onClick={(e) => e.stopPropagation()}
            className="relative w-full max-w-sm rounded-3xl border border-border bg-card p-6 text-center shadow-2xl"
          >
            <button
              ref={closeRef}
              type="button"
              onClick={() => setSelected(null)}
              aria-label="Закрыть окно"
              className="absolute right-3.5 top-3.5 flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>

            <span className="inline-block rounded-full bg-secondary px-2.5 py-0.5 text-[11px] font-semibold text-muted-foreground">
              {selected.category}
            </span>

            <div className="badge-arrive mx-auto my-4 h-28 w-28 [&>svg]:h-full [&>svg]:w-full">
              <AchievementBadge achievement={selected} />
            </div>

            <h3
              id="achievement-dialog-title"
              className="text-lg font-extrabold tracking-tight text-foreground"
            >
              {selected.name}
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
              {selected.description}
            </p>

            {selected.earned ? (
              <div className="mt-5 space-y-3">
                {selected.date && (
                  <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    Получено {selected.date}
                  </p>
                )}
                <button
                  type="button"
                  disabled={selected.id === featured?.id}
                  onClick={() => handlePinMedal(selected.id)}
                  className={cn(
                    "flex h-11 w-full items-center justify-center gap-2 rounded-xl text-xs font-bold transition-colors",
                    selected.id === featured?.id
                      ? "bg-secondary text-muted-foreground"
                      : "bg-primary text-primary-foreground hover:opacity-90",
                  )}
                >
                  <Pin className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    {selected.id === featured?.id
                      ? "Закреплено в профиле"
                      : "Закрепить в профиле"}
                  </span>
                </button>
              </div>
            ) : (
              <div className="mt-5 space-y-1.5 rounded-xl border border-border bg-secondary/40 p-3">
                <div className="flex items-center justify-between text-xs font-semibold">
                  <span className="text-muted-foreground">Прогресс</span>
                  <span className="tabular-nums text-foreground">
                    {selected.current} / {selected.target} {selected.unit}
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-secondary">
                  <div
                    className="h-full rounded-full bg-emerald-500"
                    style={{
                      width: `${
                        selected.target > 0
                          ? Math.min(100, Math.round((selected.current / selected.target) * 100))
                          : 0
                      }%`,
                    }}
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Avatar Picker Modal */}
      {avatarDialogOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
          onClick={() => setAvatarDialogOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="avatar-dialog-title"
            onClick={(e) => e.stopPropagation()}
            className="relative max-h-[88dvh] w-full max-w-md overflow-y-auto rounded-3xl border border-border bg-card p-5 text-center shadow-2xl"
          >
            <button
              ref={avatarCloseRef}
              type="button"
              onClick={() => setAvatarDialogOpen(false)}
              aria-label="Закрыть окно выбора аватара"
              className="absolute right-3.5 top-3.5 flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>

            <h3
              id="avatar-dialog-title"
              className="text-base font-extrabold text-foreground"
            >
              Фото профиля
            </h3>
            <p className="mt-1 text-xs text-muted-foreground">
              {avatarId === "custom"
                ? "Собственное фото"
                : (activePreset?.name ?? "Выберите аватар")}
            </p>

            <div className="mx-auto my-4 h-20 w-20 overflow-hidden rounded-2xl border-2 border-primary bg-secondary shadow-md [&>img]:h-full [&>img]:w-full [&>img]:object-cover [&>svg]:h-full [&>svg]:w-full">
              <ProfileAvatarGraphic
                avatarId={avatarId}
                customDataUrl={customAvatarUrl}
              />
            </div>

            <div className="grid grid-cols-4 gap-2">
              {AVATAR_PRESETS.map((preset) => {
                const isActive = avatarId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => handleSelectAvatarPreset(preset.id)}
                    className={cn(
                      "relative flex flex-col items-center gap-1 rounded-xl border p-2 transition-colors",
                      isActive
                        ? "border-primary bg-primary/10"
                        : "border-border bg-secondary/40 hover:bg-secondary",
                    )}
                  >
                    <div className="h-11 w-11 overflow-hidden rounded-xl [&>svg]:h-full [&>svg]:w-full">
                      <ProfileAvatarGraphic avatarId={preset.id} />
                    </div>
                    <span className="truncate text-[10px] font-semibold text-foreground">
                      {preset.name}
                    </span>
                    {isActive && (
                      <span className="absolute right-1 top-1 flex h-4 w-4 items-center justify-center rounded-full bg-primary text-primary-foreground">
                        <Check className="h-2.5 w-2.5 stroke-[3]" />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="mt-4 space-y-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleCustomFileChange}
                className="sr-only"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-secondary/40 text-xs font-semibold text-foreground transition-colors hover:border-primary/50 hover:bg-secondary"
              >
                <ImagePlus className="h-4 w-4 text-muted-foreground" />
                <span>Загрузить своё фото</span>
              </button>
              {uploadError && (
                <p className="text-xs font-medium text-destructive">
                  {uploadError}
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
