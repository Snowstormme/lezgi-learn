import type { Achievement } from "./achievements";

const MEDAL_ASSET_IDS = new Set([
  "first",
  "fire",
  "bridge",
  "tea",
  "words",
  "eagle",
  "peak",
  "month",
  "roots",
  "library",
  "journey",
  "summit",
]);

export function AchievementBadge({
  achievement,
  large = false,
}: {
  achievement: Achievement;
  large?: boolean;
}) {
  const medalId = MEDAL_ASSET_IDS.has(achievement.id)
    ? achievement.id
    : "first";

  return (
    /* eslint-disable-next-line @next/next/no-img-element */
    <img
      src={`/images/profile/medals/${medalId}.webp`}
      alt=""
      aria-hidden="true"
      width={large ? 112 : 64}
      height={large ? 112 : 64}
      loading="lazy"
      className={`achievement-badge h-full w-full object-contain ${
        achievement.earned ? "" : "is-locked"
      } ${large ? "badge-large" : ""}`}
    />
  );
}
