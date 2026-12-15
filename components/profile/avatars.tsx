export const AVATAR_PRESET_IDS = [
  "peaks",
  "eagle",
  "tower",
  "flame",
  "sumag",
  "samovar",
  "bridge",
  "crescent",
] as const;

export type AvatarPresetId = (typeof AVATAR_PRESET_IDS)[number];

export interface AvatarPreset {
  id: AvatarPresetId;
  name: string;
  subtitle: string;
}

export const AVATAR_PRESETS: readonly AvatarPreset[] = [
  {
    id: "peaks",
    name: "Горные вершины",
    subtitle: "Шалбуздаг",
  },
  {
    id: "eagle",
    name: "Горный орёл",
    subtitle: "Высота и точность",
  },
  {
    id: "tower",
    name: "Сторожевая башня",
    subtitle: "Аул и опора",
  },
  {
    id: "flame",
    name: "Огонь очага",
    subtitle: "Серия дней",
  },
  {
    id: "sumag",
    name: "Ковёр сумах",
    subtitle: "Лезгинский орнамент",
  },
  {
    id: "samovar",
    name: "Медный самовар",
    subtitle: "Гостеприимство",
  },
  {
    id: "bridge",
    name: "Каменный мост",
    subtitle: "Путь через реку",
  },
  {
    id: "crescent",
    name: "Полумесяц",
    subtitle: "Вечерние занятия",
  },
] as const;

export const DEFAULT_AVATAR_ID: AvatarPresetId = "peaks";
export const CUSTOM_AVATAR_STORAGE_KEY = "lezgi_profile_custom_avatar_v1";

export function isAvatarPresetId(value: unknown): value is AvatarPresetId {
  return (
    typeof value === "string" &&
    (AVATAR_PRESET_IDS as readonly string[]).includes(value)
  );
}

export function ProfileAvatarGraphic({
  avatarId,
  customDataUrl,
}: {
  avatarId?: string | null;
  customDataUrl?: string | null;
}) {
  if (avatarId === "custom" && customDataUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={customDataUrl}
        alt="Фото профиля"
        className="learner-avatar-img h-full w-full object-cover"
      />
    );
  }

  if (avatarId && avatarId.startsWith("data:image/")) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={avatarId}
        alt="Фото профиля"
        className="learner-avatar-img h-full w-full object-cover"
      />
    );
  }

  const presetId: AvatarPresetId = isAvatarPresetId(avatarId)
    ? avatarId
    : DEFAULT_AVATAR_ID;

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={`/images/profile/avatars/${presetId}.webp`}
      alt="Фото профиля"
      width={192}
      height={192}
      className="learner-avatar-img h-full w-full object-cover"
    />
  );
}

/**
 * Resizes and center-crops an uploaded image file to a compact 160x160 JPEG data URL.
 */
export function resizeImageFileToDataUrl(
  file: File,
  size = 160,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Не удалось прочитать файл"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Некорректный формат изображения"));
      img.onload = () => {
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("Canvas недоступен"));
          return;
        }
        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
        resolve(canvas.toDataURL("image/jpeg", 0.84));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}
