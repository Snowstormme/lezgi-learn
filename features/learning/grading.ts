import { loadAndValidateContentBundle } from '@/content/loader';
import { isLezgiAnswerCorrect } from '@/lib/lezgi-utils';
import { applySequentialUnlockAcrossUnits } from './progression';

export const DAILY_PRACTICE_XP_LIMIT = 50;

export interface ExerciseSubmissionInput {
  exerciseSlug: string;
  selectedIndex?: number;
  textAnswer?: string;
  matchedPairs?: Array<{ left: string; right: string }>;
  hadMistake?: boolean;
}

export interface GradedExerciseItem {
  exerciseSlug: string;
  wordSlug: string | null;
  correct: boolean;
  firstPassClean: boolean;
}

export interface ServerLessonGradeResult {
  found: boolean;
  lessonSlug: string;
  unitSlug: string | null;
  score: number;
  correctCount: number;
  totalCount: number;
  mistakeWordSlugs: string[];
  allWordSlugs: string[];
  items: GradedExerciseItem[];
}

/**
 * Authoritatively grades a learner's lesson submission on the server against the
 * published content bundle so clients cannot self-certify scores or XP.
 */
export function gradeLessonSubmissionOnServer(
  lessonSlug: string,
  submissions: ExerciseSubmissionInput[]
): ServerLessonGradeResult {
  const bundle = loadAndValidateContentBundle();
  const lesson = bundle.lessons.find(
    (l) => l.slug === lessonSlug && l.status === 'published'
  );

  if (!lesson) {
    return {
      found: false,
      lessonSlug,
      unitSlug: null,
      score: 0,
      correctCount: 0,
      totalCount: 0,
      mistakeWordSlugs: [],
      allWordSlugs: [],
      items: [],
    };
  }

  const publishedExercises = lesson.exercises.filter(
    (ex) => ex.status === 'published'
  );
  const subBySlug = new Map<string, ExerciseSubmissionInput>();
  for (const s of submissions) {
    if (!subBySlug.has(s.exerciseSlug)) {
      subBySlug.set(s.exerciseSlug, s);
    }
  }

  const items: GradedExerciseItem[] = [];
  const mistakeWords = new Set<string>();
  const allWords = new Set<string>();
  let firstPassCleanCount = 0;

  for (const ex of publishedExercises) {
    if (ex.word_slug) allWords.add(ex.word_slug);
    const sub = subBySlug.get(ex.slug);
    let isCorrect = false;

    if (sub) {
      if (ex.type === 'multiple_choice') {
        isCorrect = sub.selectedIndex === ex.payload.correct_index;
      } else if (ex.type === 'word_input') {
        isCorrect =
          typeof sub.textAnswer === 'string' &&
          isLezgiAnswerCorrect(sub.textAnswer, ex.payload.accepted_answers);
      } else if (ex.type === 'matching') {
        const expected = new Map(
          ex.payload.pairs.map((p) => [p.left.trim(), p.right.trim()])
        );
        const submitted = sub.matchedPairs ?? [];
        if (submitted.length === expected.size) {
          const seenLeft = new Set<string>();
          isCorrect = submitted.every((pair) => {
            const left = pair.left.trim();
            const right = pair.right.trim();
            if (seenLeft.has(left)) return false;
            seenLeft.add(left);
            return expected.get(left) === right;
          });
        }
      }
    }

    const firstPassClean = isCorrect && !sub?.hadMistake;
    if (firstPassClean) {
      firstPassCleanCount++;
    } else if (ex.word_slug) {
      mistakeWords.add(ex.word_slug);
    }

    items.push({
      exerciseSlug: ex.slug,
      wordSlug: ex.word_slug ?? null,
      correct: isCorrect,
      firstPassClean,
    });
  }

  const totalCount = publishedExercises.length;
  const score =
    totalCount > 0 ? Math.round((firstPassCleanCount / totalCount) * 100) : 0;

  return {
    found: true,
    lessonSlug,
    unitSlug: lesson.unit_slug,
    score,
    correctCount: firstPassCleanCount,
    totalCount,
    mistakeWordSlugs: Array.from(mistakeWords),
    allWordSlugs: Array.from(allWords),
    items,
  };
}

/**
 * Returns trusted server UTC date (`YYYY-MM-DD`) for streak & daily XP enforcement,
 * completely ignoring client-supplied timezone offset cookies.
 */
export function getTrustedServerDateString(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/**
 * Authoritatively checks whether a published lesson is sequentially unlocked
 * given a learner's set of completed lesson slugs.
 */
export function isLessonUnlockedForCompletedSet(
  lessonSlug: string,
  completedLessonSlugs: ReadonlySet<string>
): { exists: boolean; isUnlocked: boolean } {
  const bundle = loadAndValidateContentBundle();
  const publishedUnits = [...bundle.units]
    .filter((u) => u.status === 'published')
    .sort((a, b) => a.order_index - b.order_index);

  const unitsWithCompletion = publishedUnits.map((unit) => ({
    slug: unit.slug,
    lessons: [...bundle.lessons]
      .filter((l) => l.unit_slug === unit.slug && l.status === 'published')
      .sort((a, b) => a.order_index - b.order_index)
      .map((l) => ({
        slug: l.slug,
        is_completed: completedLessonSlugs.has(l.slug),
      })),
  }));

  const unlockedUnits = applySequentialUnlockAcrossUnits(unitsWithCompletion);
  for (const unit of unlockedUnits) {
    for (const lesson of unit.lessons) {
      if (lesson.slug === lessonSlug) {
        return { exists: true, isUnlocked: lesson.is_unlocked };
      }
    }
  }

  return { exists: false, isUnlocked: false };
}

/**
 * Computes anti-farming XP award:
 * - First completion of a lesson: full XP (5..15)
 * - Subsequent replay outside cooldown: reduced practice XP (2..5), capped by DAILY_PRACTICE_XP_LIMIT
 * - Replay within 60 seconds: 0 XP
 */
export function computeVerifiedLessonXp(params: {
  score: number;
  isFirstCompletion: boolean;
  withinCooldown: boolean;
  dailyPracticeXpUsed?: number;
}): number {
  const clamped = Math.max(0, Math.min(100, Math.round(params.score)));
  if (params.withinCooldown) return 0;
  if (params.isFirstCompletion) {
    return Math.max(5, Math.round(clamped * 0.15));
  }
  const rawReplay = Math.max(2, Math.min(5, Math.round(clamped * 0.05)));
  const used = Math.max(0, params.dailyPracticeXpUsed ?? 0);
  const remaining = Math.max(0, DAILY_PRACTICE_XP_LIMIT - used);
  return Math.min(remaining, rawReplay);
}
