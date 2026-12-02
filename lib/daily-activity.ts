export const ACTIVITY_LOG_COOKIE = 'lezgi_activity_log';
export const TZ_OFFSET_COOKIE = 'lezgi_tz_offset';

/** Default timezone offset in minutes (UTC+3 Moscow = -180, matching JS Date.getTimezoneOffset()) */
export const DEFAULT_TZ_OFFSET_MINUTES = -180;

export type ActivityLogMap = Record<string, number>;

export interface WeekDayStatus {
  label: string;
  dateStr: string;
  isToday: boolean;
  isDone: boolean;
  isFuture: boolean;
}

const WEEK_LABELS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'] as const;

export function parseTzOffsetCookie(raw: string | undefined): number {
  if (!raw) return DEFAULT_TZ_OFFSET_MINUTES;
  const n = Number.parseInt(raw, 10);
  if (Number.isNaN(n) || n < -840 || n > 840) {
    return DEFAULT_TZ_OFFSET_MINUTES;
  }
  return n;
}

/**
 * Returns local calendar date `YYYY-MM-DD` for a given `Date` and JS `getTimezoneOffset()` value
 * (where Moscow UTC+3 is `-180`, UTC is `0`, NYC UTC-5 is `+300`).
 */
export function getLocalDateString(
  now: Date = new Date(),
  tzOffsetMinutes: number = DEFAULT_TZ_OFFSET_MINUTES
): string {
  const shifted = new Date(now.getTime() - tzOffsetMinutes * 60_000);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function shiftDateString(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

/** Returns Monday-first weekday index (`0 = Пн` .. `6 = Вс`) for a `YYYY-MM-DD` string. */
export function getWeekdayIndexMondayFirst(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  const jsDay = new Date(Date.UTC(y, (m || 1) - 1, d || 1)).getUTCDay();
  return jsDay === 0 ? 6 : jsDay - 1;
}

/**
 * Computes the next streak count when a learner completes a lesson or earns XP on `todayStr`.
 * - Same day (`lastActiveDate === todayStr`): keeps current streak (min 1)
 * - Consecutive day (`lastActiveDate === yesterdayStr`): increments streak by 1
 * - Gap >= 2 days or first ever activity: starts fresh at 1
 */
export function computeNextStreak(
  currentStreak: number,
  lastActiveDate: string | null | undefined,
  todayStr: string
): number {
  const normalizedLast = lastActiveDate?.slice(0, 10) ?? null;
  if (!normalizedLast) {
    return 1;
  }
  if (normalizedLast === todayStr) {
    return Math.max(1, currentStreak);
  }
  const yesterdayStr = shiftDateString(todayStr, -1);
  if (normalizedLast === yesterdayStr) {
    return Math.max(1, currentStreak) + 1;
  }
  return 1;
}

/**
 * Returns the active streak visible right now:
 * if `lastActiveDate` is neither today nor yesterday, the streak has expired (0).
 */
export function computeEffectiveStreak(
  storedStreak: number,
  lastActiveDate: string | null | undefined,
  todayStr: string
): number {
  const normalizedLast = lastActiveDate?.slice(0, 10) ?? null;
  if (!normalizedLast || storedStreak <= 0) {
    return 0;
  }
  const yesterdayStr = shiftDateString(todayStr, -1);
  if (normalizedLast === todayStr || normalizedLast === yesterdayStr) {
    return storedStreak;
  }
  return 0;
}

export function parseActivityLogCookie(
  raw: string | undefined
): ActivityLogMap {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    const clean: ActivityLogMap = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (
        /^\d{4}-\d{2}-\d{2}$/.test(k) &&
        typeof v === 'number' &&
        Number.isFinite(v) &&
        v > 0
      ) {
        clean[k] = Math.round(v);
      }
    }
    return clean;
  } catch {
    return {};
  }
}

/**
 * Adds `xpDelta` to `todayStr` in the activity map and trims entries older than 14 days.
 */
export function recordActivityXp(
  current: ActivityLogMap,
  todayStr: string,
  xpDelta: number
): ActivityLogMap {
  const cutoff = shiftDateString(todayStr, -14);
  const next: ActivityLogMap = {};
  for (const [dateStr, xp] of Object.entries(current)) {
    if (dateStr >= cutoff && xp > 0) {
      next[dateStr] = xp;
    }
  }
  if (xpDelta > 0) {
    next[todayStr] = (next[todayStr] ?? 0) + xpDelta;
  }
  return next;
}

/**
 * Computes consecutive streak days directly from an ActivityLogMap ending at `todayStr` or `yesterdayStr`.
 */
export function computeStreakFromActivityMap(
  map: ActivityLogMap,
  todayStr: string
): { streakDays: number; lastActiveDate: string | null } {
  const dates = Object.keys(map)
    .filter((d) => (map[d] ?? 0) > 0 && d <= todayStr)
    .sort();
  if (dates.length === 0) {
    return { streakDays: 0, lastActiveDate: null };
  }

  const lastActiveDate = dates[dates.length - 1];
  const yesterdayStr = shiftDateString(todayStr, -1);
  if (lastActiveDate !== todayStr && lastActiveDate !== yesterdayStr) {
    return { streakDays: 0, lastActiveDate };
  }

  let streak = 0;
  let cursor = lastActiveDate;
  while ((map[cursor] ?? 0) > 0) {
    streak += 1;
    cursor = shiftDateString(cursor, -1);
  }

  return { streakDays: streak, lastActiveDate };
}

/**
 * Builds the Monday–Sunday 7-day calendar week status row for `todayStr`.
 */
export function buildCurrentWeekDays(input: {
  todayStr: string;
  activeDates: readonly string[];
  streak: number;
  practicedToday: boolean;
}): WeekDayStatus[] {
  const todayIdx = getWeekdayIndexMondayFirst(input.todayStr);
  const mondayStr = shiftDateString(input.todayStr, -todayIdx);
  const activeSet = new Set(input.activeDates);

  // Also backfill consecutive streak dates ending at today (if practicedToday) or yesterday
  const anchorStr = input.practicedToday
    ? input.todayStr
    : shiftDateString(input.todayStr, -1);
  const streakCount = Math.min(7, Math.max(0, input.streak));
  for (let i = 0; i < streakCount; i++) {
    activeSet.add(shiftDateString(anchorStr, -i));
  }

  return WEEK_LABELS.map((label, idx) => {
    const dateStr = shiftDateString(mondayStr, idx);
    const isToday = idx === todayIdx;
    const isFuture = idx > todayIdx;
    const isDone = isToday
      ? input.practicedToday || activeSet.has(dateStr)
      : !isFuture && activeSet.has(dateStr);

    return {
      label,
      dateStr,
      isToday,
      isDone,
      isFuture,
    };
  });
}
