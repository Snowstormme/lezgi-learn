import { cache } from 'react';
import { cookies } from 'next/headers';
import { isSupabaseConfigured } from '@/lib/env';
import {
  createSupabaseServerClient,
  getCurrentAuthUser,
} from '@/lib/supabase/server';
import {
  GUEST_COMPLETED_COOKIE,
  parseGuestProgressCookie,
} from '@/features/learning/progression';
import {
  ACTIVITY_LOG_COOKIE,
  computeEffectiveStreak,
  computeStreakFromActivityMap,
  getLocalDateString,
  parseActivityLogCookie,
  parseTzOffsetCookie,
  TZ_OFFSET_COOKIE,
  type ActivityLogMap,
} from '@/lib/daily-activity';
import type { UserRole } from '@/features/shared/types';

export const PINNED_MEDAL_COOKIE = 'lezgi_pinned_medal';
export const PROFILE_AVATAR_COOKIE = 'lezgi_profile_avatar';

export interface CurrentUserSession {
  isAuthenticated: boolean;
  email: string | null;
  displayName: string | null;
  role: UserRole;
  xp: number;
  todayXp: number;
  streakDays: number;
  todayDateStr: string;
  activeDates: string[];
  pinnedMedalId: string | null;
  avatarId: string | null;
  createdAt: string | null;
  lastActiveDate: string | null;
}

async function readDailyActivityContextSafe(): Promise<{
  todayDateStr: string;
  activityMap: ActivityLogMap;
}> {
  try {
    const cookieStore = await cookies();
    const tzOffset = parseTzOffsetCookie(
      cookieStore.get(TZ_OFFSET_COOKIE)?.value
    );
    const todayDateStr = getLocalDateString(new Date(), tzOffset);
    const activityMap = parseActivityLogCookie(
      cookieStore.get(ACTIVITY_LOG_COOKIE)?.value
    );
    return { todayDateStr, activityMap };
  } catch {
    return { todayDateStr: getLocalDateString(), activityMap: {} };
  }
}

async function readPinnedMedalCookieSafe(): Promise<string | null> {
  try {
    const cookieStore = await cookies();
    return cookieStore.get(PINNED_MEDAL_COOKIE)?.value?.trim() || null;
  } catch {
    return null;
  }
}

async function readProfileAvatarCookieSafe(): Promise<string | null> {
  try {
    const cookieStore = await cookies();
    return cookieStore.get(PROFILE_AVATAR_COOKIE)?.value?.trim() || null;
  } catch {
    return null;
  }
}

async function computeGuestStatsFromCookie(
  todayDateStr: string,
  activityMap: ActivityLogMap
): Promise<{
  xp: number;
  todayXp: number;
  streakDays: number;
  lastActiveDate: string | null;
  activeDates: string[];
}> {
  try {
    const cookieStore = await cookies();
    const guestMap = parseGuestProgressCookie(
      cookieStore.get(GUEST_COMPLETED_COOKIE)?.value
    );
    const entries = Object.entries(guestMap);
    const activeDates = Object.keys(activityMap).filter(
      (d) => (activityMap[d] ?? 0) > 0
    );
    const fromLog = computeStreakFromActivityMap(activityMap, todayDateStr);
    const todayXp = activityMap[todayDateStr] ?? 0;

    if (entries.length === 0) {
      return {
        xp: 0,
        todayXp,
        streakDays: fromLog.streakDays,
        lastActiveDate: fromLog.lastActiveDate,
        activeDates,
      };
    }

    let xp = 0;
    for (const [key, score] of entries) {
      if (key.startsWith('chest-')) {
        xp += 25;
      } else {
        xp += Math.max(5, Math.round(score * 0.15));
      }
    }

    // Backwards-compatible fallback for guests who completed lessons before activity log cookie existed
    const streakDays =
      activeDates.length > 0 ? fromLog.streakDays : 1;
    const lastActiveDate =
      activeDates.length > 0 ? fromLog.lastActiveDate : todayDateStr;
    const resolvedTodayXp =
      activeDates.length > 0 ? todayXp : Math.min(xp, 50);

    return {
      xp,
      todayXp: resolvedTodayXp,
      streakDays,
      lastActiveDate,
      activeDates:
        activeDates.length > 0 ? activeDates : [todayDateStr],
    };
  } catch {
    return {
      xp: 0,
      todayXp: 0,
      streakDays: 0,
      lastActiveDate: null,
      activeDates: [],
    };
  }
}

export const getCurrentUserSession = cache(
  async (): Promise<CurrentUserSession> => {
    const [cookiePinned, cookieAvatar, dailyCtx] = await Promise.all([
      readPinnedMedalCookieSafe(),
      readProfileAvatarCookieSafe(),
      readDailyActivityContextSafe(),
    ]);
    const { todayDateStr, activityMap } = dailyCtx;

    if (!isSupabaseConfigured()) {
      const guest = await computeGuestStatsFromCookie(todayDateStr, activityMap);
      return {
        isAuthenticated: false,
        email: null,
        displayName: null,
        role: 'learner',
        xp: guest.xp,
        todayXp: guest.todayXp,
        streakDays: guest.streakDays,
        todayDateStr,
        activeDates: guest.activeDates,
        pinnedMedalId: cookiePinned,
        avatarId: cookieAvatar,
        createdAt: null,
        lastActiveDate: guest.lastActiveDate,
      };
    }

    try {
      const user = await getCurrentAuthUser();

      if (!user) {
        const guest = await computeGuestStatsFromCookie(
          todayDateStr,
          activityMap
        );
        return {
          isAuthenticated: false,
          email: null,
          displayName: null,
          role: 'learner',
          xp: guest.xp,
          todayXp: guest.todayXp,
          streakDays: guest.streakDays,
          todayDateStr,
          activeDates: guest.activeDates,
          pinnedMedalId: cookiePinned,
          avatarId: cookieAvatar,
          createdAt: null,
          lastActiveDate: guest.lastActiveDate,
        };
      }

      const supabase = await createSupabaseServerClient();

      // Try reading pinned_medal_id & avatar_id from profiles first; fall back cleanly if migrations 0003/0004 are not yet applied
      let profileRow: {
        display_name: string | null;
        role: UserRole | null;
        xp: number | null;
        streak_days: number | null;
        created_at?: string | null;
        last_active_date?: string | null;
        pinned_medal_id?: string | null;
        avatar_id?: string | null;
      } | null = null;

      const fullRes = await supabase
        .from('profiles')
        .select(
          'display_name, role, xp, streak_days, created_at, last_active_date, pinned_medal_id, avatar_id'
        )
        .eq('id', user.id)
        .single();

      if (!fullRes.error && fullRes.data) {
        profileRow = fullRes.data;
      } else {
        const baseRes = await supabase
          .from('profiles')
          .select(
            'display_name, role, xp, streak_days, created_at, last_active_date'
          )
          .eq('id', user.id)
          .single();
        profileRow = baseRes.data;
      }

      const metaPinned =
        typeof user.user_metadata?.pinned_medal_id === 'string'
          ? user.user_metadata.pinned_medal_id
          : null;
      const metaAvatar =
        typeof user.user_metadata?.avatar_id === 'string'
          ? user.user_metadata.avatar_id
          : null;

      const activeDates = Object.keys(activityMap).filter(
        (d) => (activityMap[d] ?? 0) > 0
      );
      const lastActiveDate = profileRow?.last_active_date?.slice(0, 10) ?? null;
      const effectiveStreak = computeEffectiveStreak(
        profileRow?.streak_days ?? 0,
        lastActiveDate,
        todayDateStr
      );
      const todayXpFromCookie = activityMap[todayDateStr] ?? 0;
      const practicedToday =
        lastActiveDate === todayDateStr || todayXpFromCookie > 0;

      return {
        isAuthenticated: true,
        email: user.email ?? null,
        displayName:
          profileRow?.display_name ??
          (user.user_metadata?.display_name as string | undefined) ??
          user.email?.split('@')[0] ??
          'Ученик',
        role: profileRow?.role ?? 'learner',
        xp: profileRow?.xp ?? 0,
        todayXp:
          todayXpFromCookie > 0
            ? todayXpFromCookie
            : practicedToday
              ? Math.min(15, profileRow?.xp ?? 0)
              : 0,
        streakDays: practicedToday ? Math.max(1, effectiveStreak) : effectiveStreak,
        todayDateStr,
        activeDates:
          practicedToday && !activeDates.includes(todayDateStr)
            ? [...activeDates, todayDateStr]
            : activeDates,
        pinnedMedalId: profileRow?.pinned_medal_id ?? metaPinned ?? cookiePinned,
        avatarId: profileRow?.avatar_id ?? metaAvatar ?? cookieAvatar,
        createdAt: profileRow?.created_at ?? user.created_at ?? null,
        lastActiveDate,
      };
    } catch {
      const guest = await computeGuestStatsFromCookie(todayDateStr, activityMap);
      return {
        isAuthenticated: false,
        email: null,
        displayName: null,
        role: 'learner',
        xp: guest.xp,
        todayXp: guest.todayXp,
        streakDays: guest.streakDays,
        todayDateStr,
        activeDates: guest.activeDates,
        pinnedMedalId: cookiePinned,
        avatarId: cookieAvatar,
        createdAt: null,
        lastActiveDate: guest.lastActiveDate,
      };
    }
  }
);
