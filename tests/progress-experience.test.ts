import { describe, expect, it } from 'vitest';
import {
  buildRealLearningProgress,
  completeSampleLesson,
  SAMPLE_PROGRESS,
} from '@/components/progress/progress';
import {
  buildCurrentWeekDays,
  computeEffectiveStreak,
  computeNextStreak,
  computeStreakFromActivityMap,
  getLocalDateString,
  getWeekdayIndexMondayFirst,
  recordActivityXp,
} from '@/lib/daily-activity';

describe('progress experience reward & streak transitions', () => {
  it('awards 20 XP, lights streak once, and triggers goalReached only when crossing 50 XP', () => {
    const first = completeSampleLesson(SAMPLE_PROGRESS);
    expect(first.reward).toBe(20);
    expect(first.progress.xp).toBe(2470);
    expect(first.progress.todayXp).toBe(50);
    expect(first.progress.streak).toBe(13);
    expect(first.progress.practicedToday).toBe(true);
    expect(first.streakAdded).toBe(true);
    expect(first.goalReached).toBe(true);

    // Completing a second lesson the same day does NOT extend streak or re-trigger goalReached
    const second = completeSampleLesson(first.progress);
    expect(second.progress.xp).toBe(2490);
    expect(second.progress.todayXp).toBe(70);
    expect(second.progress.streak).toBe(13);
    expect(second.streakAdded).toBe(false);
    expect(second.goalReached).toBe(false);
  });

  it('tracks real consecutive-day streaks, resets on multi-day gaps, and keeps daily XP separate from lifetime XP', () => {
    // Same day keeps streak
    expect(computeNextStreak(5, '2026-12-02', '2026-12-02')).toBe(5);
    // Yesterday -> today increments streak
    expect(computeNextStreak(5, '2026-12-01', '2026-12-02')).toBe(6);
    // 2+ days missed resets streak to 1
    expect(computeNextStreak(5, '2026-11-29', '2026-12-02')).toBe(1);

    // Effective streak expires if neither today nor yesterday
    expect(computeEffectiveStreak(5, '2026-12-01', '2026-12-02')).toBe(5);
    expect(computeEffectiveStreak(5, '2026-11-30', '2026-12-02')).toBe(0);

    // Real daily XP is NOT inflated by lifetime XP
    const progress = buildRealLearningProgress({
      xp: 240,
      todayXp: 15,
      streakDays: 3,
      lastActiveDate: '2026-12-02',
      todayDateStr: '2026-12-02',
      activeDates: ['2026-11-30', '2026-12-01', '2026-12-02'],
    });
    expect(progress.xp).toBe(240);
    expect(progress.todayXp).toBe(15);
    expect(progress.streak).toBe(3);
    expect(progress.practicedToday).toBe(true);
  });

  it('computes local Moscow calendar dates and Monday-first weekdays accurately across midnight', () => {
    // 2026-12-02 22:30 UTC is already 2026-12-03 01:30 MSK (Thursday)
    const utcLateNight = new Date('2026-12-02T22:30:00Z');
    expect(getLocalDateString(utcLateNight, 0)).toBe('2026-12-02');
    expect(getLocalDateString(utcLateNight, -180)).toBe('2026-12-03');
    // 2026-12-02 is Wednesday (index 2), 2026-12-03 is Thursday (index 3)
    expect(getWeekdayIndexMondayFirst('2026-12-02')).toBe(2);
    expect(getWeekdayIndexMondayFirst('2026-12-03')).toBe(3);

    const log = recordActivityXp(
      recordActivityXp({}, '2026-12-01', 15),
      '2026-12-02',
      20
    );
    expect(computeStreakFromActivityMap(log, '2026-12-02')).toEqual({
      streakDays: 2,
      lastActiveDate: '2026-12-02',
    });

    const week = buildCurrentWeekDays({
      todayStr: '2026-12-02',
      activeDates: ['2026-12-01', '2026-12-02'],
      streak: 2,
      practicedToday: true,
    });
    expect(week).toHaveLength(7);
    expect(week[0]).toMatchObject({ label: 'Пн', dateStr: '2026-11-30', isDone: false, isToday: false });
    expect(week[1]).toMatchObject({ label: 'Вт', dateStr: '2026-12-01', isDone: true, isToday: false });
    expect(week[2]).toMatchObject({ label: 'Ср', dateStr: '2026-12-02', isDone: true, isToday: true });
    expect(week[3]).toMatchObject({ label: 'Чт', dateStr: '2026-12-03', isDone: false, isFuture: true });
  });
});
