import {
  computeEffectiveStreak,
  getLocalDateString,
} from '@/lib/daily-activity';

export interface LearningProgress {
  xp: number;
  todayXp: number;
  goal: number;
  streak: number;
  practicedToday: boolean;
  todayDateStr?: string;
  activeDates?: string[];
}

export const SAMPLE_PROGRESS: LearningProgress = {
  xp: 2450,
  todayXp: 30,
  goal: 50,
  streak: 12,
  practicedToday: false,
};

export interface LessonCompletionOutcome {
  progress: LearningProgress;
  reward: number;
  streakAdded: boolean;
  goalReached: boolean;
}

export function completeSampleLesson(
  previous: LearningProgress,
): LessonCompletionOutcome {
  const reward = 20;
  const streakAdded = !previous.practicedToday;
  const goalReached =
    previous.todayXp < previous.goal &&
    previous.todayXp + reward >= previous.goal;
  return {
    progress: {
      ...previous,
      xp: previous.xp + reward,
      todayXp: previous.todayXp + reward,
      streak: previous.streak + (streakAdded ? 1 : 0),
      practicedToday: true,
    },
    reward,
    streakAdded,
    goalReached,
  };
}

export function buildRealLearningProgress(input: {
  xp: number;
  todayXp?: number;
  streakDays: number;
  lastActiveDate?: string | null;
  todayDateStr?: string;
  activeDates?: string[];
  goal?: number;
}): LearningProgress {
  const goal = input.goal ?? 50;
  const todayStr = input.todayDateStr ?? getLocalDateString();
  const normalizedLast = input.lastActiveDate?.slice(0, 10) ?? null;
  const activeDates = input.activeDates ?? [];

  const practicedToday =
    normalizedLast === todayStr ||
    activeDates.includes(todayStr) ||
    (input.todayXp ?? 0) > 0;

  const effectiveStreak = practicedToday
    ? Math.max(1, input.streakDays)
    : computeEffectiveStreak(input.streakDays, normalizedLast, todayStr);

  const todayXp =
    input.todayXp !== undefined
      ? Math.max(0, input.todayXp)
      : practicedToday
        ? Math.min(goal, Math.max(0, input.xp))
        : 0;

  return {
    xp: Math.max(0, input.xp),
    todayXp,
    goal,
    streak: effectiveStreak,
    practicedToday,
    todayDateStr: todayStr,
    activeDates,
  };
}
