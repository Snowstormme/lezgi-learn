import { DAILY_PRACTICE_XP_LIMIT } from './grading';

export const LESSON_XP_COOLDOWN_MS = 60_000;
const MAX_TRACKED_KEYS = 2000;

const recentLessonAwards = new Map<string, number>();
const dailyPracticeXpByActor = new Map<string, number>();
const claimedGuestMilestones = new Set<string>();
const inFlightLessonLocks = new Set<string>();
const inFlightMilestoneLocks = new Set<string>();
const inFlightSrsLocks = new Set<string>();

function pruneMapIfOversized<V>(map: Map<string, V>) {
  if (map.size <= MAX_TRACKED_KEYS) return;
  const excess = map.size - MAX_TRACKED_KEYS;
  let removed = 0;
  for (const key of map.keys()) {
    map.delete(key);
    removed++;
    if (removed >= excess) break;
  }
}

export function tryAcquireLessonLock(actorKey: string, lessonSlug: string): boolean {
  const key = `${actorKey}:${lessonSlug}`;
  if (inFlightLessonLocks.has(key)) return false;
  inFlightLessonLocks.add(key);
  return true;
}

export function releaseLessonLock(actorKey: string, lessonSlug: string): void {
  inFlightLessonLocks.delete(`${actorKey}:${lessonSlug}`);
}

export function tryAcquireMilestoneLock(actorKey: string, chestKey: string): boolean {
  const key = `${actorKey}:${chestKey}`;
  if (inFlightMilestoneLocks.has(key)) return false;
  inFlightMilestoneLocks.add(key);
  return true;
}

export function releaseMilestoneLock(actorKey: string, chestKey: string): void {
  inFlightMilestoneLocks.delete(`${actorKey}:${chestKey}`);
}

export function tryAcquireSrsReviewLock(actorKey: string, cardKey: string): boolean {
  const key = `${actorKey}:${cardKey}`;
  if (inFlightSrsLocks.has(key)) return false;
  inFlightSrsLocks.add(key);
  return true;
}

export function releaseSrsReviewLock(actorKey: string, cardKey: string): void {
  inFlightSrsLocks.delete(`${actorKey}:${cardKey}`);
}

export function checkAndMarkLessonCooldown(
  actorKey: string,
  lessonSlug: string,
  nowMs: number = Date.now()
): boolean {
  const key = `${actorKey}:${lessonSlug}`;
  const last = recentLessonAwards.get(key);
  if (last !== undefined && nowMs - last < LESSON_XP_COOLDOWN_MS) {
    return true;
  }
  recentLessonAwards.set(key, nowMs);
  pruneMapIfOversized(recentLessonAwards);
  return false;
}

export function getActorDailyPracticeXp(
  actorKey: string,
  serverDateUtc: string
): number {
  return dailyPracticeXpByActor.get(`${actorKey}:${serverDateUtc}`) ?? 0;
}

export function recordActorDailyPracticeXp(
  actorKey: string,
  serverDateUtc: string,
  xpDelta: number
): number {
  if (xpDelta <= 0) return getActorDailyPracticeXp(actorKey, serverDateUtc);
  const key = `${actorKey}:${serverDateUtc}`;
  const next = Math.min(
    DAILY_PRACTICE_XP_LIMIT,
    (dailyPracticeXpByActor.get(key) ?? 0) + xpDelta
  );
  dailyPracticeXpByActor.set(key, next);
  pruneMapIfOversized(dailyPracticeXpByActor);
  return next;
}

export function hasGuestClaimedMilestone(actorKey: string, chestKey: string): boolean {
  return claimedGuestMilestones.has(`${actorKey}:${chestKey}`);
}

export function markGuestClaimedMilestone(actorKey: string, chestKey: string): void {
  if (claimedGuestMilestones.size >= MAX_TRACKED_KEYS) {
    const first = claimedGuestMilestones.values().next().value;
    if (first !== undefined) claimedGuestMilestones.delete(first);
  }
  claimedGuestMilestones.add(`${actorKey}:${chestKey}`);
}

export function resetLearningSecurityGuards(): void {
  recentLessonAwards.clear();
  dailyPracticeXpByActor.clear();
  claimedGuestMilestones.clear();
  inFlightLessonLocks.clear();
  inFlightMilestoneLocks.clear();
  inFlightSrsLocks.clear();
}
