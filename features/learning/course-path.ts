export const MAP_WIDTH = 336;
export const MAP_CENTER = 168;
export const ROW_HEIGHT = 136;
export const MAP_TOP = 78;
export const MAP_BOTTOM_PAD = 70;
export const CHEST_EVERY = 5;
export const CANONICAL_MILESTONE_KEY_RE = /^chest-u([1-9]\d*)-after-([1-9]\d*)$/;

/**
 * Canonical milestone chest key shared across UI, Server Actions, and Postgres constraints.
 * Example: Unit 1 after 5 lessons -> `chest-u1-after-5`, Unit 2 -> `chest-u2-after-5`.
 */
export function buildMilestoneChestKey(
  unitOrderIndex: number,
  afterLessonCount: number = CHEST_EVERY
): string {
  return `chest-u${unitOrderIndex}-after-${afterLessonCount}`;
}
export const LABEL_WIDTH = 132;
export const LABEL_GAP = 49;

export const OFFSETS = [-24, -64, -72, -32, 32, 64, 72, 32] as const;

export type PathItemKind = 'lesson' | 'chest' | 'finish';

export interface PathItem {
  kind: PathItemKind;
  key: string;
  index: number;
  lessonIdx: number | null;
  cx: number;
  cy: number;
  offset: number;
  labelSide: 'left' | 'right';
  reached: boolean;
}

export interface RoadCobble {
  x: number;
  y: number;
  angleDeg: number;
  side: -1 | 1;
}

export interface RoadSegment {
  key: string;
  d: string;
  dWall: string;
  dShadow: string;
  stones: RoadCobble[];
  lit: boolean;
}

export type LandmarkKind =
  | 'campfire'
  | 'watchtower'
  | 'bridge'
  | 'samovar'
  | 'shalbuzdag'
  | 'carpet_loom'
  | 'cradle_hearth'
  | 'tandoor_bread'
  | 'sundial_clock'
  | 'pomegranate_tree'
  | 'hot_spring'
  | 'beehive_apiary'
  | 'eagle_nest'
  | 'lezginka_drum'
  | 'mountain_horse'
  | 'shepherd_flock'
  | 'lantern_gazebo';

export interface MountainDecor {
  key: string;
  kind: LandmarkKind;
  x: number;
  y: number;
  reached: boolean;
}

interface RawPathItem {
  kind: PathItemKind;
  key: string;
  lessonIdx: number | null;
  reached: boolean;
}

/**
 * Builds ordered nodes (lessons, intermediate bonus chests every 5 regular lessons,
 * and a trailing finish flag if the unit does not already end with a Unit Exam lesson)
 * positioned along the winding mountain road coordinate grid.
 */
export function buildCoursePathItems<
  T extends { slug: string; is_completed: boolean },
>(lessons: T[]): PathItem[] {
  if (lessons.length === 0) return [];

  const endsWithUnitExam = lessons[lessons.length - 1]?.slug.includes('exam');
  const regularLessonsEnd = endsWithUnitExam
    ? lessons.length - 1
    : lessons.length;

  const raw: RawPathItem[] = [];

  for (let i = 0; i < lessons.length; i++) {
    const lesson = lessons[i];
    raw.push({
      kind: 'lesson',
      key: lesson.slug,
      lessonIdx: i,
      reached: lesson.is_completed,
    });

    if ((i + 1) % CHEST_EVERY === 0 && i < regularLessonsEnd - 1) {
      raw.push({
        kind: 'chest',
        key: `chest-after-${i + 1}`,
        lessonIdx: null,
        reached: lesson.is_completed,
      });
    }
  }

  if (!endsWithUnitExam) {
    raw.push({
      kind: 'finish',
      key: 'unit-finish',
      lessonIdx: null,
      reached: lessons.every((l) => l.is_completed),
    });
  }

  return raw.map((item, index) => {
    const offset = OFFSETS[index % OFFSETS.length] ?? 0;
    const cx = MAP_CENTER + offset;
    const cy = MAP_TOP + index * ROW_HEIGHT;
    const labelSide = offset < 0 ? 'right' : 'left';

    return {
      ...item,
      index,
      cx,
      cy,
      offset,
      labelSide,
    };
  });
}

const COBBLE_T_STEPS = [0.24, 0.34, 0.44, 0.56, 0.66, 0.76] as const;

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function sampleSegmentCobbles(
  x0: number,
  y0: number,
  my: number,
  x3: number,
  y3: number
): RoadCobble[] {
  return COBBLE_T_STEPS.map((t, idx) => {
    const mt = 1 - t;
    const x = (mt * mt * mt + 3 * mt * mt * t) * x0 + (3 * mt * t * t + t * t * t) * x3;
    const y =
      mt * mt * mt * y0 +
      3 * mt * mt * t * my +
      3 * mt * t * t * my +
      t * t * t * y3;
    const dx = 6 * mt * t * (x3 - x0);
    const dy = 3 * (mt * mt + t * t) * ((y3 - y0) / 2);
    const angleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;

    return {
      x: round1(x),
      y: round1(y),
      angleDeg: round1(angleDeg),
      side: idx % 2 === 0 ? -1 : 1,
    };
  });
}

/**
 * Builds smooth cubic Bezier 3D cobblestone mountain trail segments linking consecutive path items.
 */
export function buildRoadSegments(items: PathItem[]): RoadSegment[] {
  const segments: RoadSegment[] = [];

  for (let k = 0; k < items.length - 1; k++) {
    const a = items[k];
    const b = items[k + 1];
    const my = (a.cy + b.cy) / 2;
    const wallDy = 6.5;
    const shadowDy = 11.5;

    segments.push({
      key: `${a.key}->${b.key}`,
      d: `M ${a.cx} ${a.cy} C ${a.cx} ${my}, ${b.cx} ${my}, ${b.cx} ${b.cy}`,
      dWall: `M ${a.cx} ${a.cy + wallDy} C ${a.cx} ${my + wallDy}, ${b.cx} ${my + wallDy}, ${b.cx} ${b.cy + wallDy}`,
      dShadow: `M ${a.cx} ${a.cy + shadowDy} C ${a.cx} ${my + shadowDy}, ${b.cx} ${my + shadowDy}, ${b.cx} ${b.cy + shadowDy}`,
      stones: sampleSegmentCobbles(a.cx, a.cy, my, b.cx, b.cy),
      lit: a.reached,
    });
  }

  return segments;
}

export function getMapHeight(items: PathItem[]): number {
  if (items.length === 0) return 0;
  return MAP_TOP + (items.length - 1) * ROW_HEIGHT + MAP_BOTTOM_PAD;
}

export const UNIT_LANDMARK_SETS: Record<
  number,
  readonly [LandmarkKind, LandmarkKind, LandmarkKind, LandmarkKind]
> = {
  1: ['campfire', 'watchtower', 'bridge', 'samovar'],
  2: ['carpet_loom', 'cradle_hearth', 'lantern_gazebo', 'samovar'],
  3: ['sundial_clock', 'watchtower', 'lantern_gazebo', 'campfire'],
  4: ['carpet_loom', 'pomegranate_tree', 'hot_spring', 'beehive_apiary'],
  5: ['watchtower', 'bridge', 'shepherd_flock', 'eagle_nest'],
  6: ['tandoor_bread', 'samovar', 'pomegranate_tree', 'beehive_apiary'],
  7: ['lezginka_drum', 'carpet_loom', 'lantern_gazebo', 'sundial_clock'],
  8: ['mountain_horse', 'bridge', 'lantern_gazebo', 'campfire'],
  9: ['tandoor_bread', 'carpet_loom', 'cradle_hearth', 'mountain_horse'],
  10: ['hot_spring', 'pomegranate_tree', 'lezginka_drum', 'cradle_hearth'],
  11: ['eagle_nest', 'beehive_apiary', 'shepherd_flock', 'mountain_horse'],
};

/**
 * Places animated 3D Caucasian/Lezgi cultural floating-island dioramas
 * tailored to each unit's theme in the vertical gaps (`cy + ROW_HEIGHT / 2`)
 * alternating left and right along the mountain path, with zero overlap
 * with any lesson node or road segment.
 */
export function getMountainDecor(
  items: PathItem[],
  unitOrderIndex: number = 1
): MountainDecor[] {
  const normalizedUnit =
    ((Math.max(1, Math.trunc(unitOrderIndex)) - 1) % 11) + 1;
  const quartet =
    UNIT_LANDMARK_SETS[normalizedUnit] ?? UNIT_LANDMARK_SETS[1];

  const specs: Array<{
    afterIndex: number;
    kind: LandmarkKind;
  }> = [
    { afterIndex: 0, kind: quartet[0] },
    { afterIndex: 2, kind: quartet[1] },
    { afterIndex: 4, kind: quartet[2] },
    { afterIndex: 6, kind: quartet[3] },
    { afterIndex: 9, kind: 'shalbuzdag' },
  ];

  const decors: MountainDecor[] = [];

  for (let idx = 0; idx < specs.length; idx++) {
    const spec = specs[idx];
    const a = items[spec.afterIndex];
    const b = items[spec.afterIndex + 1];
    if (!a || !b) continue;

    // Strictly alternate left and right sides along the path
    const x = idx % 2 === 0 ? 46 : MAP_WIDTH - 46;
    const y = Math.round((a.cy + b.cy) / 2);

    decors.push({
      key: `landmark-u${normalizedUnit}-${spec.kind}-${spec.afterIndex}`,
      kind: spec.kind,
      x,
      y,
      reached: a.reached,
    });
  }

  return decors;
}
