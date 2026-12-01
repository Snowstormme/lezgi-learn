export interface LearningProgress {
  xp: number;
  todayXp: number;
  goal: number;
  streak: number;
  practicedToday: boolean;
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
  streakDays: number;
  lastActiveDate?: string | null;
  goal?: number;
}): LearningProgress {
  const goal = input.goal ?? 50;
  const todayIso = new Date().toISOString().slice(0, 10);
  const practicedToday =
    input.lastActiveDate != null
      ? input.lastActiveDate.slice(0, 10) === todayIso
      : input.streakDays > 0 && input.xp > 0;

  return {
    xp: Math.max(0, input.xp),
    todayXp: practicedToday ? Math.min(goal, Math.max(0, input.xp)) : 0,
    goal,
    streak: Math.max(0, input.streakDays),
    practicedToday,
  };
}
