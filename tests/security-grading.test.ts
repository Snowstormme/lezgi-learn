import { describe, expect, it } from 'vitest';
import { loadAndValidateContentBundle } from '@/content/loader';
import {
  computeVerifiedLessonXp,
  gradeLessonSubmissionOnServer,
  type ExerciseSubmissionInput,
} from '@/features/learning/grading';
import {
  checkRateLimit,
  resetRateLimitBuckets,
} from '@/lib/rate-limit';

describe('Server-side lesson grading, XP anti-farming & rate limiting (P0)', () => {
  it('grades real lesson exercises authoritatively and tracks missed word slugs for FSRS', () => {
    const bundle = loadAndValidateContentBundle();
    const lesson = bundle.lessons[0]!;

    // Build a submission with 1 intentionally wrong answer and all others right
    const submissions: ExerciseSubmissionInput[] = lesson.exercises.map(
      (ex, idx) => {
        if (ex.type === 'multiple_choice') {
          return {
            exerciseSlug: ex.slug,
            selectedIndex:
              idx === 0
                ? (ex.payload.correct_index + 1) % ex.payload.options.length
                : ex.payload.correct_index,
            hadMistake: idx === 0,
          };
        }
        if (ex.type === 'word_input') {
          return {
            exerciseSlug: ex.slug,
            textAnswer: ex.payload.accepted_answers[0],
            hadMistake: false,
          };
        }
        return {
          exerciseSlug: ex.slug,
          matchedPairs: ex.payload.pairs,
          hadMistake: false,
        };
      }
    );

    const graded = gradeLessonSubmissionOnServer(lesson.slug, submissions);
    expect(graded.found).toBe(true);
    expect(graded.totalCount).toBe(lesson.exercises.length);
    expect(graded.correctCount).toBe(lesson.exercises.length - 1);
    expect(graded.score).toBe(
      Math.round(((lesson.exercises.length - 1) / lesson.exercises.length) * 100)
    );
    if (lesson.exercises[0]?.word_slug) {
      expect(graded.mistakeWordSlugs).toContain(lesson.exercises[0].word_slug);
    }

    // Tampered empty submission must receive 0 score even if client claims 100%
    const tampered = gradeLessonSubmissionOnServer(lesson.slug, []);
    expect(tampered.score).toBe(0);
    expect(tampered.correctCount).toBe(0);
  });

  it('rejects unknown lessons and prevents replay XP farming', () => {
    expect(gradeLessonSubmissionOnServer('non-existent-lesson', []).found).toBe(
      false
    );

    // First completion yields full XP
    expect(
      computeVerifiedLessonXp({
        score: 100,
        isFirstCompletion: true,
        withinCooldown: false,
      })
    ).toBe(15);

    // Replay yields reduced practice XP
    expect(
      computeVerifiedLessonXp({
        score: 100,
        isFirstCompletion: false,
        withinCooldown: false,
      })
    ).toBe(5);

    // Rapid replay within 60s cooldown yields 0 XP
    expect(
      computeVerifiedLessonXp({
        score: 100,
        isFirstCompletion: false,
        withinCooldown: true,
      })
    ).toBe(0);
  });

  it('enforces sliding-window rate limits cleanly', () => {
    resetRateLimitBuckets();
    const t0 = 1_700_000_000_000;
    expect(checkRateLimit('test:ip', 2, 10_000, t0).allowed).toBe(true);
    expect(checkRateLimit('test:ip', 2, 10_000, t0 + 100).allowed).toBe(true);
    const blocked = checkRateLimit('test:ip', 2, 10_000, t0 + 200);
    expect(blocked.allowed).toBe(false);
    expect(blocked.remaining).toBe(0);
    expect(blocked.retryAfterSec).toBeGreaterThanOrEqual(9);

    // Window expires cleanly
    expect(checkRateLimit('test:ip', 2, 10_000, t0 + 10_500).allowed).toBe(true);
  });
});
