import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadAndValidateContentBundle } from '@/content/loader';
import {
  buildMilestoneChestKey,
  CANONICAL_MILESTONE_KEY_RE,
  CHEST_EVERY,
} from '@/features/learning/course-path';
import {
  computeVerifiedLessonXp,
  DAILY_PRACTICE_XP_LIMIT,
  getTrustedServerDateString,
  type ExerciseSubmissionInput,
} from '@/features/learning/grading';
import {
  getAuthoritativeMilestoneByKey,
  getAuthoritativeMilestones,
  hasCompletedMilestonePrerequisites,
} from '@/features/learning/milestones';
import { resetLearningSecurityGuards } from '@/features/learning/security-guards';
import {
  checkRateLimit,
  getRateLimitBucketCount,
  resetRateLimitBuckets,
} from '@/lib/rate-limit';
import { ACTIVITY_LOG_COOKIE, TZ_OFFSET_COOKIE } from '@/lib/daily-activity';
import { GUEST_COMPLETED_COOKIE } from '@/features/learning/progression';

// --- Mock state for Next.js cookies/headers and Supabase client ---
const mockCookieMap = new Map<string, string>();
let mockClientIp = '203.0.113.10';
let mockSupabaseConfigured = false;
let mockAuthUser: { id: string } | null = null;
const mockRpcCalls: Array<{ fn: string; args: Record<string, unknown> }> = [];
const mockDirectTableWrites: Array<{ table: string; op: string }> = [];
let mockRpcHandler: (
  fn: string,
  args: Record<string, unknown>
) => Promise<{ data: unknown; error: { message: string; code?: string } | null }> = async () => ({
  data: null,
  error: null,
});
let mockExistingCardRow: Record<string, unknown> | null = null;

vi.mock('next/headers', () => ({
  cookies: vi.fn(async () => ({
    get: (name: string) => {
      const value = mockCookieMap.get(name);
      return value === undefined ? undefined : { name, value };
    },
    getAll: () =>
      Array.from(mockCookieMap.entries()).map(([name, value]) => ({ name, value })),
    set: (name: string, value: string) => {
      mockCookieMap.set(name, value);
    },
  })),
  headers: vi.fn(async () => new Headers({ 'cf-connecting-ip': mockClientIp })),
}));

vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
}));

vi.mock('@/lib/env', () => ({
  isSupabaseConfigured: () => mockSupabaseConfigured,
}));

vi.mock('@/lib/supabase/server', () => ({
  getCurrentAuthUser: vi.fn(async () => mockAuthUser),
  createSupabaseServerClient: vi.fn(async () => ({
    auth: {
      getUser: async () => ({ data: { user: mockAuthUser }, error: null }),
    },
    rpc: async (fn: string, args: Record<string, unknown>) => {
      mockRpcCalls.push({ fn, args });
      return await mockRpcHandler(fn, args);
    },
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: table === 'user_word_cards' ? mockExistingCardRow : null,
              error: null,
            }),
          }),
        }),
      }),
      insert: () => {
        mockDirectTableWrites.push({ table, op: 'insert' });
        return { error: { message: 'FORBIDDEN_DIRECT_WRITE' } };
      },
      update: () => {
        mockDirectTableWrites.push({ table, op: 'update' });
        return { eq: () => ({ error: { message: 'FORBIDDEN_DIRECT_WRITE' } }) };
      },
      upsert: () => {
        mockDirectTableWrites.push({ table, op: 'upsert' });
        return { error: { message: 'FORBIDDEN_DIRECT_WRITE' } };
      },
    }),
  })),
}));

import {
  claimMilestoneChestAction,
  completeLessonAction,
} from '@/features/learning/actions';
import { reviewWordCardAction } from '@/features/learning/srs-actions';

function buildPerfectSubmissions(lessonSlug: string): ExerciseSubmissionInput[] {
  const bundle = loadAndValidateContentBundle();
  const lesson = bundle.lessons.find((l) => l.slug === lessonSlug)!;
  return lesson.exercises
    .filter((ex) => ex.status === 'published')
    .map((ex) => {
      if (ex.type === 'multiple_choice') {
        return {
          exerciseSlug: ex.slug,
          selectedIndex: ex.payload.correct_index,
          hadMistake: false,
        };
      }
      if (ex.type === 'word_input') {
        return {
          exerciseSlug: ex.slug,
          textAnswer: ex.payload.accepted_answers[0]!,
          hadMistake: false,
        };
      }
      return {
        exerciseSlug: ex.slug,
        matchedPairs: ex.payload.pairs.map((p) => ({ left: p.left, right: p.right })),
        hadMistake: false,
      };
    });
}

function buildWrongSubmissions(lessonSlug: string): ExerciseSubmissionInput[] {
  const bundle = loadAndValidateContentBundle();
  const lesson = bundle.lessons.find((l) => l.slug === lessonSlug)!;
  return lesson.exercises
    .filter((ex) => ex.status === 'published')
    .map((ex) => {
      if (ex.type === 'multiple_choice') {
        return {
          exerciseSlug: ex.slug,
          selectedIndex: (ex.payload.correct_index + 1) % ex.payload.options.length,
          hadMistake: true,
        };
      }
      if (ex.type === 'word_input') {
        return {
          exerciseSlug: ex.slug,
          textAnswer: 'заведомо-неверный-ответ',
          hadMistake: true,
        };
      }
      return {
        exerciseSlug: ex.slug,
        matchedPairs: [],
        hadMistake: true,
      };
    });
}

beforeEach(() => {
  mockCookieMap.clear();
  mockClientIp = '203.0.113.10';
  mockSupabaseConfigured = false;
  mockAuthUser = null;
  mockRpcCalls.length = 0;
  mockDirectTableWrites.length = 0;
  mockExistingCardRow = null;
  mockRpcHandler = async () => ({ data: null, error: null });
  resetRateLimitBuckets();
  resetLearningSecurityGuards();
});

// ============================================================================
// TASK 1 — CRITICAL-01: MILESTONE CHEST EXPLOIT & CANONICAL ALLOWLIST
// ============================================================================
describe('CRITICAL-01: Canonical milestone chest allowlist & exploit prevention', () => {
  it('defines canonical chest keys matching frontend and DB constraint for all 11 units', () => {
    const milestones = getAuthoritativeMilestones();
    expect(milestones).toHaveLength(11);

    for (let u = 1; u <= 11; u++) {
      const uiKey = buildMilestoneChestKey(u, CHEST_EVERY);
      expect(uiKey).toBe(`chest-u${u}-after-5`);
      expect(CANONICAL_MILESTONE_KEY_RE.test(uiKey)).toBe(true);

      const resolved = getAuthoritativeMilestoneByKey(uiKey);
      expect(resolved).not.toBeNull();
      expect(resolved!.unitOrderIndex).toBe(u);
      expect(resolved!.requiredCount).toBe(5);
      expect(resolved!.requiredLessonSlugs).toHaveLength(5);
      expect(resolved!.xpReward).toBe(25);
    }
  });

  it('allows every legitimate Unit 1–11 milestone when its own 5 prerequisite lessons are completed', async () => {
    const milestones = getAuthoritativeMilestones();

    for (const m of milestones) {
      resetRateLimitBuckets();
      resetLearningSecurityGuards();
      mockCookieMap.clear();
      const guestProgress: Record<string, number> = {};
      for (const slug of m.requiredLessonSlugs) {
        guestProgress[slug] = 100;
      }
      mockCookieMap.set(GUEST_COMPLETED_COOKIE, JSON.stringify(guestProgress));

      const res = await claimMilestoneChestAction({ chestKey: m.chestKey });
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.data.xpAwarded).toBe(25);
        expect(res.data.alreadyClaimed).toBe(false);
      }
    }
  });

  it('rejects invalid unit numbers and fabricated milestone keys (original CRITICAL-01 exploit)', async () => {
    // Seed 5 completed lessons in Unit 1 (enough to trigger old global count >= 1 exploit)
    const u1 = getAuthoritativeMilestoneByKey('chest-u1-after-5')!;
    const guestProgress: Record<string, number> = {};
    for (const slug of u1.requiredLessonSlugs) guestProgress[slug] = 100;
    mockCookieMap.set(GUEST_COMPLETED_COOKIE, JSON.stringify(guestProgress));

    const maliciousKeys = [
      'chest-u999-after-1',
      'chest-u1-after-1',
      'chest-u0-after-5',
      'chest-u12-after-5',
      'chest-u999-after-5',
      'chest-u2-chest-after-5',
      'chest-after-1',
      'chest-after-5',
      'chest-u1-after-5; DROP TABLE profiles',
      '',
    ];

    for (const badKey of maliciousKeys) {
      const res = await claimMilestoneChestAction({ chestKey: badKey });
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.code).toBe('VALIDATION_ERROR');
      }
    }
  });

  it('blocks users who have not completed the 5 required lessons in THAT specific unit (cross-unit exploit)', async () => {
    const u1 = getAuthoritativeMilestoneByKey('chest-u1-after-5')!;
    const u2 = getAuthoritativeMilestoneByKey('chest-u2-after-5')!;

    // User completed all 5 lessons of Unit 1, 0 lessons of Unit 2
    const guestProgress: Record<string, number> = {};
    for (const slug of u1.requiredLessonSlugs) guestProgress[slug] = 100;
    mockCookieMap.set(GUEST_COMPLETED_COOKIE, JSON.stringify(guestProgress));

    expect(
      hasCompletedMilestonePrerequisites(u2, new Set(u1.requiredLessonSlugs))
    ).toBe(false);

    const crossUnitAttempt = await claimMilestoneChestAction({
      chestKey: 'chest-u2-after-5',
    });
    expect(crossUnitAttempt.ok).toBe(false);
    if (!crossUnitAttempt.ok) {
      expect(crossUnitAttempt.code).toBe('PREREQUISITE_NOT_MET');
    }

    // Also block Unit 1 if only 4 of 5 lessons completed
    const partialU1: Record<string, number> = {};
    for (const slug of u1.requiredLessonSlugs.slice(0, 4)) partialU1[slug] = 100;
    mockCookieMap.set(GUEST_COMPLETED_COOKIE, JSON.stringify(partialU1));

    const incompleteAttempt = await claimMilestoneChestAction({
      chestKey: 'chest-u1-after-5',
    });
    expect(incompleteAttempt.ok).toBe(false);
    if (!incompleteAttempt.ok) {
      expect(incompleteAttempt.code).toBe('PREREQUISITE_NOT_MET');
    }
  });

  it('prevents repeated claims even after cookie deletion and blocks concurrent double claims', async () => {
    const u1 = getAuthoritativeMilestoneByKey('chest-u1-after-5')!;
    const guestProgress: Record<string, number> = {};
    for (const slug of u1.requiredLessonSlugs) guestProgress[slug] = 100;
    mockCookieMap.set(GUEST_COMPLETED_COOKIE, JSON.stringify(guestProgress));

    const first = await claimMilestoneChestAction({ chestKey: 'chest-u1-after-5' });
    expect(first.ok).toBe(true);
    if (first.ok) {
      expect(first.data).toEqual({ xpAwarded: 25, alreadyClaimed: false });
    }

    // Immediate repeat with cookie intact -> 0 XP
    const second = await claimMilestoneChestAction({ chestKey: 'chest-u1-after-5' });
    expect(second.ok).toBe(true);
    if (second.ok) {
      expect(second.data).toEqual({ xpAwarded: 0, alreadyClaimed: true });
    }

    // Attacker strips chest key from cookie -> still blocked in memory guard
    mockCookieMap.set(GUEST_COMPLETED_COOKIE, JSON.stringify(guestProgress));
    const afterCookieWipe = await claimMilestoneChestAction({
      chestKey: 'chest-u1-after-5',
    });
    expect(afterCookieWipe.ok).toBe(true);
    if (afterCookieWipe.ok) {
      expect(afterCookieWipe.data).toEqual({ xpAwarded: 0, alreadyClaimed: true });
    }

    // Concurrent claims against authenticated RPC (simulated network latency)
    mockSupabaseConfigured = true;
    mockAuthUser = { id: 'user-concurrent-chest' };
    let rpcInvocations = 0;
    mockRpcHandler = async () => {
      rpcInvocations++;
      await new Promise((r) => setTimeout(r, 25));
      return {
        data: [{ xp_awarded: rpcInvocations === 1 ? 25 : 0, already_claimed: rpcInvocations > 1 }],
        error: null,
      };
    };

    const [c1, c2] = await Promise.all([
      claimMilestoneChestAction({ chestKey: 'chest-u3-after-5' }),
      claimMilestoneChestAction({ chestKey: 'chest-u3-after-5' }),
    ]);

    const awardedTotal =
      (c1.ok ? c1.data.xpAwarded : 0) + (c2.ok ? c2.data.xpAwarded : 0);
    expect(awardedTotal).toBe(25);
    expect(c1.ok !== c2.ok || (c1.ok && c2.ok && (c1.data.alreadyClaimed || c2.data.alreadyClaimed))).toBe(true);
    expect(rpcInvocations).toBe(1);
  });

  it('fails closed on DB error for authenticated milestone claims and verifies UI checks server response', async () => {
    mockSupabaseConfigured = true;
    mockAuthUser = { id: 'user-db-err' };
    mockRpcHandler = async () => ({
      data: null,
      error: { message: 'relation "user_milestone_claims" does not exist', code: '42P01' },
    });

    const res = await claimMilestoneChestAction({ chestKey: 'chest-u1-after-5' });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe('DB_ERROR');
    }

    // Verify UI component checks res.ok before setting claimed state or confetti
    const mapSrc = fs.readFileSync(
      path.join(process.cwd(), 'features/learning/components/course-path-map.tsx'),
      'utf8'
    );
    expect(mapSrc).toContain('buildMilestoneChestKey');
    expect(mapSrc).toContain('const res = await claimMilestoneChestAction');
    expect(mapSrc).toContain('if (!res.ok)');
    expect(mapSrc).not.toContain('`chest-u${unitOrderIndex}-${item.key}`');
  });
});

// ============================================================================
// TASK 3 — HIGH-01: LESSON COMPLETION HARDENING
// ============================================================================
describe('HIGH-01: Server-authoritative lesson completion, unlock, replay cap & UTC streak', () => {
  it('blocks completing locked lessons before prerequisite lessons are done', async () => {
    const bundle = loadAndValidateContentBundle();
    const u1Lessons = bundle.lessons
      .filter((l) => l.unit_slug === 'unit-01-greetings' && l.status === 'published')
      .sort((a, b) => a.order_index - b.order_index);
    const lesson2 = u1Lessons[1]!;

    const res = await completeLessonAction({
      lessonSlug: lesson2.slug,
      score: 100,
      submissions: buildPerfectSubmissions(lesson2.slug),
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe('LESSON_LOCKED');
    }

    // Also block final unit exam directly
    const u11Exam = bundle.lessons.find((l) => l.slug.includes('u11') && l.slug.includes('exam'))!;
    const examRes = await completeLessonAction({
      lessonSlug: u11Exam.slug,
      score: 100,
      submissions: buildPerfectSubmissions(u11Exam.slug),
    });
    expect(examRes.ok).toBe(false);
    if (!examRes.ok) {
      expect(examRes.code).toBe('LESSON_LOCKED');
    }
  });

  it('rejects missing/empty submissions and ignores fabricated client score', async () => {
    const bundle = loadAndValidateContentBundle();
    const firstLesson = bundle.lessons
      .filter((l) => l.unit_slug === 'unit-01-greetings' && l.status === 'published')
      .sort((a, b) => a.order_index - b.order_index)[0]!;

    // 1. Omitted submissions (original exploit) -> rejected
    const missingSubs = await completeLessonAction({
      lessonSlug: firstLesson.slug,
      score: 100,
    } as unknown as Parameters<typeof completeLessonAction>[0]);
    expect(missingSubs.ok).toBe(false);
    if (!missingSubs.ok) {
      expect(missingSubs.code).toBe('VALIDATION_ERROR');
    }

    // 2. Empty submissions array -> rejected
    const emptySubs = await completeLessonAction({
      lessonSlug: firstLesson.slug,
      score: 100,
      submissions: [],
    });
    expect(emptySubs.ok).toBe(false);
    if (!emptySubs.ok) {
      expect(emptySubs.code).toBe('VALIDATION_ERROR');
    }

    // 3. Wrong answers + forged client score=100 -> server grades 0%, awards min 5 XP (not 15)
    const forged = await completeLessonAction({
      lessonSlug: firstLesson.slug,
      score: 100,
      submissions: buildWrongSubmissions(firstLesson.slug),
    });
    expect(forged.ok).toBe(true);
    if (forged.ok) {
      expect(forged.data.verifiedScore).toBe(0);
      expect(forged.data.bestScore).toBe(0);
      expect(forged.data.xpEarned).toBe(5);
      expect(forged.data.verifiedByServer).toBe(true);
    }
  });

  it('enforces replay cooldown (0 XP within 60s) and daily practice XP cap (50 XP/day)', async () => {
    const bundle = loadAndValidateContentBundle();
    const firstLesson = bundle.lessons
      .filter((l) => l.unit_slug === 'unit-01-greetings' && l.status === 'published')
      .sort((a, b) => a.order_index - b.order_index)[0]!;
    const subs = buildPerfectSubmissions(firstLesson.slug);

    // First completion -> 15 XP
    const first = await completeLessonAction({
      lessonSlug: firstLesson.slug,
      submissions: subs,
    });
    expect(first.ok).toBe(true);
    if (first.ok) expect(first.data.xpEarned).toBe(15);

    // Immediate replay within 60s cooldown -> 0 XP
    const replayImmediate = await completeLessonAction({
      lessonSlug: firstLesson.slug,
      submissions: subs,
    });
    expect(replayImmediate.ok).toBe(true);
    if (replayImmediate.ok) expect(replayImmediate.data.xpEarned).toBe(0);

    // Unit-level daily practice cap verification: replays cap strictly at DAILY_PRACTICE_XP_LIMIT (50)
    let accumulatedPracticeXp = 0;
    for (let i = 0; i < 20; i++) {
      const earned = computeVerifiedLessonXp({
        score: 100,
        isFirstCompletion: false,
        withinCooldown: false,
        dailyPracticeXpUsed: accumulatedPracticeXp,
      });
      accumulatedPracticeXp += earned;
    }
    expect(accumulatedPracticeXp).toBe(DAILY_PRACTICE_XP_LIMIT);
    expect(
      computeVerifiedLessonXp({
        score: 100,
        isFirstCompletion: false,
        withinCooldown: false,
        dailyPracticeXpUsed: DAILY_PRACTICE_XP_LIMIT,
      })
    ).toBe(0);
  });

  it('blocks concurrent lesson completion requests from double-awarding XP', async () => {
    const bundle = loadAndValidateContentBundle();
    const firstLesson = bundle.lessons
      .filter((l) => l.unit_slug === 'unit-01-greetings' && l.status === 'published')
      .sort((a, b) => a.order_index - b.order_index)[0]!;

    mockSupabaseConfigured = true;
    mockAuthUser = { id: 'user-concurrent-lesson' };
    let rpcCalls = 0;
    mockRpcHandler = async () => {
      rpcCalls++;
      await new Promise((r) => setTimeout(r, 25));
      return {
        data: [
          {
            xp_awarded: 15,
            best_score: 100,
            verified_score: 100,
            daily_practice_xp_used: 0,
            mistake_word_ids: [],
          },
        ],
        error: null,
      };
    };

    const subs = buildPerfectSubmissions(firstLesson.slug);
    const [r1, r2] = await Promise.all([
      completeLessonAction({ lessonSlug: firstLesson.slug, submissions: subs }),
      completeLessonAction({ lessonSlug: firstLesson.slug, submissions: subs }),
    ]);

    expect(rpcCalls).toBe(1);
    const okCount = [r1, r2].filter((r) => r.ok).length;
    const lockRejected = [r1, r2].filter(
      (r) => !r.ok && r.code === 'CONCURRENT_REQUEST'
    ).length;
    expect(okCount).toBe(1);
    expect(lockRejected).toBe(1);
  });

  it('ignores client timezone manipulation cookies and records XP strictly on trusted server UTC date', async () => {
    const bundle = loadAndValidateContentBundle();
    const firstLesson = bundle.lessons
      .filter((l) => l.unit_slug === 'unit-01-greetings' && l.status === 'published')
      .sort((a, b) => a.order_index - b.order_index)[0]!;

    // Attacker sets extreme +14h / -14h timezone offset cookies
    mockCookieMap.set(TZ_OFFSET_COOKIE, '-840');
    const serverUtcDate = getTrustedServerDateString();

    const res = await completeLessonAction({
      lessonSlug: firstLesson.slug,
      submissions: buildPerfectSubmissions(firstLesson.slug),
    });
    expect(res.ok).toBe(true);

    const logRaw = mockCookieMap.get(ACTIVITY_LOG_COOKIE);
    expect(logRaw).toBeDefined();
    const activityLog = JSON.parse(logRaw!) as Record<string, number>;
    expect(Object.keys(activityLog)).toEqual([serverUtcDate]);
    expect(activityLog[serverUtcDate]).toBe(15);
  });
});

// ============================================================================
// TASK 2 & TASK 4 — CRITICAL-02 & HIGH-02: RPC MUTATION BOUNDARY & SQL AUDIT
// ============================================================================
describe('CRITICAL-02 & HIGH-02: Authenticated mutations use verified RPCs & SQL migration 0005 integrity', () => {
  it('routes authenticated lesson, milestone, and FSRS writes exclusively through verified RPCs with zero direct table writes', async () => {
    const bundle = loadAndValidateContentBundle();
    const firstLesson = bundle.lessons
      .filter((l) => l.unit_slug === 'unit-01-greetings' && l.status === 'published')
      .sort((a, b) => a.order_index - b.order_index)[0]!;

    mockSupabaseConfigured = true;
    mockAuthUser = { id: 'user-rpc-only' };
    mockRpcHandler = async (fn) => {
      if (fn === 'complete_lesson_verified') {
        return {
          data: [
            {
              xp_awarded: 15,
              best_score: 100,
              verified_score: 100,
              daily_practice_xp_used: 0,
              mistake_word_ids: [],
            },
          ],
          error: null,
        };
      }
      if (fn === 'claim_milestone_chest_verified') {
        return {
          data: [{ xp_awarded: 25, already_claimed: false }],
          error: null,
        };
      }
      if (fn === 'record_word_card_review_verified') {
        return {
          data: {
            state: 2,
            due: new Date(Date.now() + 86400_000).toISOString(),
            stability: 3.1,
            difficulty: 4.5,
            elapsed_days: 0,
            scheduled_days: 1,
            reps: 1,
            lapses: 0,
            last_review: new Date().toISOString(),
          },
          error: null,
        };
      }
      return { data: null, error: { message: 'UNKNOWN_RPC' } };
    };

    const lessonRes = await completeLessonAction({
      lessonSlug: firstLesson.slug,
      submissions: buildPerfectSubmissions(firstLesson.slug),
    });
    expect(lessonRes.ok).toBe(true);

    const chestRes = await claimMilestoneChestAction({
      chestKey: 'chest-u1-after-5',
    });
    expect(chestRes.ok).toBe(true);

    // Tampered client currentState must be ignored; FSRS RPC receives fresh server-computed values
    const srsRes = await reviewWordCardAction({
      wordId: '00000000-0000-4000-8000-000000000001',
      slug: 'salam',
      grade: 3,
      currentState: {
        state: 2,
        due: '2099-01-01T00:00:00.000Z',
        stability: 99999,
        difficulty: 1,
        elapsed_days: 500,
        scheduled_days: 9999,
        reps: 9999,
        lapses: 0,
        last_review: '2020-01-01T00:00:00.000Z',
      },
    });
    expect(srsRes.ok).toBe(true);
    if (srsRes.ok) {
      expect(srsRes.data.savedToDb).toBe(true);
      expect(srsRes.data.nextState.reps).toBe(1);
    }

    const srsCall = mockRpcCalls.find(
      (c) => c.fn === 'record_word_card_review_verified'
    );
    expect(srsCall).toBeDefined();
    expect(Number(srsCall!.args.p_stability)).toBeLessThan(30);

    // Zero direct table writes attempted on profiles, user_progress, user_word_cards, or user_milestone_claims
    expect(mockDirectTableWrites).toEqual([]);
    expect(mockRpcCalls.map((c) => c.fn)).toEqual([
      'complete_lesson_verified',
      'claim_milestone_chest_verified',
      'record_word_card_review_verified',
    ]);
  });

  it('fails closed on FSRS DB error and blocks rapid <3s FSRS review spam', async () => {
    mockSupabaseConfigured = true;
    mockAuthUser = { id: 'user-srs-spam' };
    mockExistingCardRow = {
      state: 2,
      due: new Date().toISOString(),
      stability: 2.5,
      difficulty: 5.0,
      elapsed_days: 0,
      scheduled_days: 1,
      reps: 1,
      lapses: 0,
      last_review: new Date().toISOString(),
    };

    const spamRes = await reviewWordCardAction({
      wordId: '00000000-0000-4000-8000-000000000001',
      slug: 'salam',
      grade: 4,
    });
    expect(spamRes.ok).toBe(false);
    if (!spamRes.ok) {
      expect(spamRes.code).toBe('RATE_LIMITED');
    }

    // DB error fails closed (must NOT fall back to guest cookie)
    mockExistingCardRow = null;
    mockRpcHandler = async () => ({
      data: null,
      error: { message: 'DB failure' },
    });
    const errRes = await reviewWordCardAction({
      wordId: '00000000-0000-4000-8000-000000000001',
      slug: 'salam',
      grade: 3,
    });
    expect(errRes.ok).toBe(false);
    if (!errRes.ok) {
      expect(errRes.code).toBe('DB_ERROR');
    }
  });

  it('blocks concurrent FSRS reviews, invalid grades, unpublished guest words, and bounds rate-limit memory under IP rotation', async () => {
    // 1. Concurrent authenticated FSRS reviews on the same card -> only 1 RPC call executes
    mockSupabaseConfigured = true;
    mockAuthUser = { id: 'user-srs-concurrent' };
    let srsRpcCount = 0;
    mockRpcHandler = async () => {
      srsRpcCount++;
      await new Promise((r) => setTimeout(r, 25));
      return {
        data: {
          state: 2,
          due: new Date(Date.now() + 86400_000).toISOString(),
          stability: 3.1,
          difficulty: 4.5,
          elapsed_days: 0,
          scheduled_days: 1,
          reps: 1,
          lapses: 0,
          last_review: new Date().toISOString(),
        },
        error: null,
      };
    };

    const [s1, s2] = await Promise.all([
      reviewWordCardAction({
        wordId: '00000000-0000-4000-8000-000000000002',
        slug: 'salam',
        grade: 3,
      }),
      reviewWordCardAction({
        wordId: '00000000-0000-4000-8000-000000000002',
        slug: 'salam',
        grade: 3,
      }),
    ]);
    expect(srsRpcCount).toBe(1);
    expect([s1, s2].filter((r) => r.ok)).toHaveLength(1);
    expect([s1, s2].filter((r) => !r.ok && r.code === 'CONCURRENT_REQUEST')).toHaveLength(1);

    // 2. Invalid FSRS grades rejected
    for (const badGrade of [0, 5, -1, 2.5]) {
      const badRes = await reviewWordCardAction({
        wordId: '00000000-0000-4000-8000-000000000002',
        grade: badGrade as unknown as 1,
      });
      expect(badRes.ok).toBe(false);
      if (!badRes.ok) expect(badRes.code).toBe('VALIDATION_ERROR');
    }

    // 3. Unpublished / nonexistent word slug rejected in guest mode
    mockSupabaseConfigured = false;
    mockAuthUser = null;
    const unknownWordRes = await reviewWordCardAction({
      slug: 'nonexistent-unpublished-word-xyz',
      grade: 3,
    });
    expect(unknownWordRes.ok).toBe(false);
    if (!unknownWordRes.ok) expect(unknownWordRes.code).toBe('NOT_FOUND');

    // 4. Lesson DB failure leaves activity cookie untouched (no phantom XP recorded)
    mockSupabaseConfigured = true;
    mockAuthUser = { id: 'user-lesson-db-fail' };
    mockRpcHandler = async () => ({
      data: null,
      error: { message: 'connection terminated unexpectedly' },
    });
    const bundle = loadAndValidateContentBundle();
    const firstLesson = bundle.lessons
      .filter((l) => l.unit_slug === 'unit-01-greetings' && l.status === 'published')
      .sort((a, b) => a.order_index - b.order_index)[0]!;
    const failLesson = await completeLessonAction({
      lessonSlug: firstLesson.slug,
      submissions: buildPerfectSubmissions(firstLesson.slug),
    });
    expect(failLesson.ok).toBe(false);
    if (!failLesson.ok) expect(failLesson.code).toBe('DB_ERROR');
    expect(mockCookieMap.get(ACTIVITY_LOG_COOKIE)).toBeUndefined();

    // 5. Rate-limit map stays strictly bounded under >2,500 distinct IP flood
    resetRateLimitBuckets();
    const t0 = Date.now();
    for (let i = 0; i < 2500; i++) {
      checkRateLimit(`flood:${i}`, 5, 60_000, t0);
    }
    expect(getRateLimitBucketCount()).toBeLessThanOrEqual(2001);
  });

  it('verifies migration 0005 fixes all CRITICAL-01, CRITICAL-02, and HIGH-02 SQL defects', () => {
    const sql = fs.readFileSync(
      path.join(
        process.cwd(),
        'supabase/migrations/0005_multilingual_nlp_platform.sql'
      ),
      'utf8'
    );

    // 1. audio_assets FK uses ON DELETE CASCADE (fixes check_violation on parent delete)
    const audioBlock = sql.slice(
      sql.indexOf('create table if not exists public.audio_assets'),
      sql.indexOf('create table if not exists public.reviews')
    );
    expect(audioBlock).toContain('references public.lexemes(id) on delete cascade');
    expect(audioBlock).toContain('references public.sentences(id) on delete cascade');
    expect(audioBlock).toContain('updated_at timestamptz not null default now()');

    // 2. reviews.reviewer_id is nullable with ON DELETE SET NULL (fixes auth.users delete blocker)
    const reviewsBlock = sql.slice(
      sql.indexOf('create table if not exists public.reviews'),
      sql.indexOf('create index if not exists idx_reviews_entity')
    );
    expect(reviewsBlock).toContain(
      'reviewer_id uuid references public.profiles(id) on delete set null'
    );
    expect(reviewsBlock).not.toContain('on delete restrict');

    // 3. protect_profile_role() uses session_user (NEVER SECURITY DEFINER current_user) & blocks direct xp/streak/last_active_date
    const triggerBlock = sql.slice(
      sql.indexOf('create or replace function public.protect_profile_role()'),
      sql.indexOf('create or replace function public.normalize_lezgi_answer')
    );
    expect(triggerBlock).toContain("set search_path = ''");
    expect(triggerBlock).toContain("session_user in ('postgres', 'supabase_admin') and jwt_role is null");
    expect(triggerBlock).not.toContain("current_user in ('postgres'");
    expect(triggerBlock).toContain("current_setting('app.trusted_profile_mutation', true)");
    expect(triggerBlock).toContain('if new.xp is distinct from old.xp then');
    expect(triggerBlock).toContain('if new.streak_days is distinct from old.streak_days then');
    expect(triggerBlock).toContain('if new.last_active_date is distinct from old.last_active_date then');
    expect(triggerBlock).not.toContain('(new.xp - old.xp) > 50');

    // 4. Direct DML revoked & permissive write RLS policies dropped on protected tables
    expect(sql).toContain('revoke insert, update, delete on public.user_progress from anon, authenticated;');
    expect(sql).toContain('revoke insert, update, delete on public.user_word_cards from anon, authenticated;');
    expect(sql).toContain('revoke insert, update, delete on public.user_milestone_claims from anon, authenticated;');
    expect(sql).toContain('revoke insert, update, delete on public.user_daily_xp from anon, authenticated;');
    expect(sql).toContain('drop policy if exists "Users can insert own progress" on public.user_progress;');
    expect(sql).toContain('drop policy if exists "Users can update own progress" on public.user_progress;');
    expect(sql).toContain('drop policy if exists "Users can insert own word cards" on public.user_word_cards;');
    expect(sql).toContain('drop policy if exists "Users can update own word cards" on public.user_word_cards;');
    expect(sql).toContain('drop policy if exists "Users insert own milestone claims" on public.user_milestone_claims;');

    // 5. Canonical chest_key CHECK matches canonical format and rejects old bug/exploit formats
    expect(sql).toContain("chest_key ~ '^chest-u[1-9][0-9]*-after-[1-9][0-9]*$'");
    const sqlChestRe = /^chest-u[1-9][0-9]*-after-[1-9][0-9]*$/;
    for (let u = 1; u <= 11; u++) {
      expect(sqlChestRe.test(`chest-u${u}-after-5`)).toBe(true);
    }
    expect(sqlChestRe.test('chest-u0-after-5')).toBe(false);
    expect(sqlChestRe.test('chest-u2-chest-after-5')).toBe(false);
    expect(sqlChestRe.test('chest-after-5')).toBe(false);

    // 6. Every function in 0005 (including all 5 SECURITY DEFINER functions) sets search_path = ''
    const sqlNoComments = sql.replace(/--[^\n]*/g, '');
    const fnHeaders =
      sqlNoComments.match(/create\s+or\s+replace\s+function[\s\S]*?as\s+\$\$/gi) ?? [];
    expect(fnHeaders).toHaveLength(8);
    for (const header of fnHeaders) {
      expect(header).toMatch(/set\s+search_path\s*=\s*''/i);
    }
    const secDefHeaders = fnHeaders.filter((h) => /security\s+definer/i.test(h));
    expect(secDefHeaders).toHaveLength(5);

    // 7. Missing indexes, unique translation guards, and updated_at triggers added
    expect(sql).toContain('idx_words_normalized_search_lez');
    expect(sql).toContain('idx_translations_one_primary_per_sense_lang');
    expect(sql).toContain('idx_translations_unique_sense_lang_norm');
    expect(sql).toContain('trg_morphological_annotations_updated_at');
    expect(sql).toContain('trg_pronunciation_updated_at');
    expect(sql).toContain('trg_audio_assets_updated_at');
    expect(sql).toContain('trg_user_daily_xp_updated_at');

    // 8. Zero duplicate `for all` policies on the 10 public linguistic tables
    const linguisticTables = [
      'lexemes',
      'senses',
      'word_forms',
      'translations',
      'sentences',
      'sentence_translations',
      'grammar_rules',
      'morphological_annotations',
      'pronunciation',
      'audio_assets',
    ];
    for (const tbl of linguisticTables) {
      expect(sql).not.toMatch(new RegExp(`create policy .* on public\\.${tbl} for all`, 'i'));
    }
  });
});
