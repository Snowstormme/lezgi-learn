import { loadAndValidateContentBundle } from '@/content/loader';
import {
  buildMilestoneChestKey,
  CHEST_EVERY,
} from './course-path';

export const MILESTONE_XP_REWARD = 25;

export interface AuthoritativeMilestone {
  chestKey: string;
  unitSlug: string;
  unitOrderIndex: number;
  requiredCount: number;
  requiredLessonSlugs: readonly string[];
  xpReward: number;
}

let cachedMilestonesByKey: Map<string, AuthoritativeMilestone> | null = null;
let cachedMilestoneList: readonly AuthoritativeMilestone[] | null = null;

function ensureMilestoneRegistry(): Map<string, AuthoritativeMilestone> {
  if (cachedMilestonesByKey) return cachedMilestonesByKey;

  const bundle = loadAndValidateContentBundle();
  const publishedUnits = [...bundle.units]
    .filter((u) => u.status === 'published')
    .sort((a, b) => a.order_index - b.order_index);

  const map = new Map<string, AuthoritativeMilestone>();
  const list: AuthoritativeMilestone[] = [];

  for (const unit of publishedUnits) {
    const unitLessons = [...bundle.lessons]
      .filter((l) => l.unit_slug === unit.slug && l.status === 'published')
      .sort((a, b) => a.order_index - b.order_index);

    if (unitLessons.length === 0) continue;

    const endsWithExam = unitLessons[unitLessons.length - 1]?.slug.includes('exam');
    const regularLessons = endsWithExam
      ? unitLessons.slice(0, -1)
      : unitLessons;

    for (let i = 0; i < regularLessons.length; i++) {
      if ((i + 1) % CHEST_EVERY === 0 && i < regularLessons.length - 1) {
        const requiredCount = i + 1;
        const chestKey = buildMilestoneChestKey(unit.order_index, requiredCount);
        const milestone: AuthoritativeMilestone = {
          chestKey,
          unitSlug: unit.slug,
          unitOrderIndex: unit.order_index,
          requiredCount,
          requiredLessonSlugs: regularLessons
            .slice(0, requiredCount)
            .map((l) => l.slug),
          xpReward: MILESTONE_XP_REWARD,
        };
        map.set(chestKey, milestone);
        list.push(milestone);
      }
    }
  }

  cachedMilestonesByKey = map;
  cachedMilestoneList = list;
  return map;
}

/**
 * Returns the complete server-authoritative allowlist of published course milestone chests.
 */
export function getAuthoritativeMilestones(): readonly AuthoritativeMilestone[] {
  ensureMilestoneRegistry();
  return cachedMilestoneList ?? [];
}

/**
 * Strictly validates and resolves a milestone chest key against the authoritative allowlist.
 * Returns null for any fabricated, out-of-range, or malformed key.
 */
export function getAuthoritativeMilestoneByKey(
  chestKey: string
): AuthoritativeMilestone | null {
  if (typeof chestKey !== 'string') return null;
  const registry = ensureMilestoneRegistry();
  return registry.get(chestKey.trim()) ?? null;
}

/**
 * Verifies that every prerequisite lesson belonging to this specific unit milestone
 * has been completed by the learner.
 */
export function hasCompletedMilestonePrerequisites(
  milestone: AuthoritativeMilestone,
  completedLessonSlugs: ReadonlySet<string>
): boolean {
  return milestone.requiredLessonSlugs.every((slug) =>
    completedLessonSlugs.has(slug)
  );
}
