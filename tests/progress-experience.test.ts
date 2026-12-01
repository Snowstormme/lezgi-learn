import { describe, expect, it } from 'vitest';
import {
  buildRealLearningProgress,
  completeSampleLesson,
  SAMPLE_PROGRESS,
} from '@/components/progress/progress';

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

  it('maps real learner session into LearningProgress', () => {
    const todayIso = new Date().toISOString().slice(0, 10);
    const active = buildRealLearningProgress({
      xp: 35,
      streakDays: 4,
      lastActiveDate: todayIso,
    });
    expect(active.xp).toBe(35);
    expect(active.todayXp).toBe(35);
    expect(active.streak).toBe(4);
    expect(active.practicedToday).toBe(true);

    const idle = buildRealLearningProgress({
      xp: 120,
      streakDays: 4,
      lastActiveDate: '2026-01-01',
    });
    expect(idle.todayXp).toBe(0);
    expect(idle.practicedToday).toBe(false);
  });
});
