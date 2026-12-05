export type BadgeKind = "flame" | "book" | "bridge" | "mountain" | "tea" | "eagle";
export type Category = "Все" | "Учёба" | "Постоянство" | "Открытия";

export interface Achievement {
  id: string;
  name: string;
  subtitle: string;
  category: Exclude<Category, "Все">;
  kind: BadgeKind;
  tone: "gold" | "jade" | "coral" | "ice";
  current: number;
  target: number;
  unit: string;
  earned: boolean;
  description: string;
  date?: string;
}

export const ACHIEVEMENT_IDS = [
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
] as const;

export type AchievementId = (typeof ACHIEVEMENT_IDS)[number];

export interface LearnerAchievementProgressInput {
  completedLessonsCount: number;
  completedUnitsCount: number;
  unit1Completed: boolean;
  hospitalityCompleted: boolean;
  cultureThemesCompleted: number;
  perfectExamCount: number;
  wordsLearned: number;
  streakDays: number;
  earnedDateLabel?: string;
}

export function buildLearnerAchievements(
  input: LearnerAchievementProgressInput,
): Achievement[] {
  const date = input.earnedDateLabel;

  const firstCurrent = Math.min(1, input.completedLessonsCount);
  const fireCurrent = Math.min(7, input.streakDays);
  const bridgeCurrent = input.unit1Completed ? 1 : 0;
  const teaCurrent = input.hospitalityCompleted ? 1 : 0;
  const wordsCurrent = Math.min(100, input.wordsLearned);
  const eagleCurrent = Math.min(1, input.perfectExamCount);
  const peakCurrent = Math.min(3, input.completedUnitsCount);
  const monthCurrent = Math.min(30, input.streakDays);
  const rootsCurrent = Math.min(5, input.cultureThemesCompleted);
  const libraryCurrent = Math.min(300, input.wordsLearned);
  const journeyCurrent = Math.min(100, input.streakDays);
  const summitCurrent = Math.min(10, input.completedUnitsCount);

  return [
    {
      id: "first",
      name: "Первое слово",
      subtitle: "1 пройденный урок",
      category: "Учёба",
      kind: "book",
      tone: "coral",
      current: firstCurrent,
      target: 1,
      unit: "урок",
      earned: firstCurrent >= 1,
      description: "Пройти первый урок лезгинского языка.",
      date: firstCurrent >= 1 ? date : undefined,
    },
    {
      id: "fire",
      name: "Неделя подряд",
      subtitle: "7 дней без перерыва",
      category: "Постоянство",
      kind: "flame",
      tone: "gold",
      current: fireCurrent,
      target: 7,
      unit: "дней подряд",
      earned: fireCurrent >= 7,
      description: "Заниматься 7 дней подряд.",
      date: fireCurrent >= 7 ? date : undefined,
    },
    {
      id: "bridge",
      name: "Первый модуль",
      subtitle: "Приветствия и знакомство",
      category: "Учёба",
      kind: "bridge",
      tone: "ice",
      current: bridgeCurrent,
      target: 1,
      unit: "модуль",
      earned: bridgeCurrent >= 1,
      description: "Завершить модуль «Приветствия и знакомство».",
      date: bridgeCurrent >= 1 ? date : undefined,
    },
    {
      id: "tea",
      name: "Дорогой гость",
      subtitle: "Семья и гостеприимство",
      category: "Открытия",
      kind: "tea",
      tone: "jade",
      current: teaCurrent,
      target: 1,
      unit: "тема",
      earned: teaCurrent >= 1,
      description: "Пройти тему о гостеприимстве и семье.",
      date: teaCurrent >= 1 ? date : undefined,
    },
    {
      id: "words",
      name: "100 слов",
      subtitle: "Базовый словарный запас",
      category: "Учёба",
      kind: "book",
      tone: "gold",
      current: wordsCurrent,
      target: 100,
      unit: "слов",
      earned: wordsCurrent >= 100,
      description: "Выучить первые 100 слов.",
      date: wordsCurrent >= 100 ? date : undefined,
    },
    {
      id: "eagle",
      name: "Без ошибок",
      subtitle: "Идеальный экзамен",
      category: "Учёба",
      kind: "eagle",
      tone: "coral",
      current: eagleCurrent,
      target: 1,
      unit: "экзамен",
      earned: eagleCurrent >= 1,
      description: "Сдать экзамен модуля без ошибок.",
      date: eagleCurrent >= 1 ? date : undefined,
    },
    {
      id: "peak",
      name: "Три модуля",
      subtitle: "3 завершённых модуля",
      category: "Учёба",
      kind: "mountain",
      tone: "ice",
      current: peakCurrent,
      target: 3,
      unit: "модуля",
      earned: peakCurrent >= 3,
      description: "Завершить 3 учебных модуля.",
      date: peakCurrent >= 3 ? date : undefined,
    },
    {
      id: "month",
      name: "Месяц подряд",
      subtitle: "30 дней без перерыва",
      category: "Постоянство",
      kind: "flame",
      tone: "coral",
      current: monthCurrent,
      target: 30,
      unit: "дней подряд",
      earned: monthCurrent >= 30,
      description: "Поддерживать серию занятий 30 дней.",
      date: monthCurrent >= 30 ? date : undefined,
    },
    {
      id: "roots",
      name: "Пять тем",
      subtitle: "Семья, быт и традиции",
      category: "Открытия",
      kind: "tea",
      tone: "gold",
      current: rootsCurrent,
      target: 5,
      unit: "тем",
      earned: rootsCurrent >= 5,
      description: "Пройти 5 тем о культуре, семье и традициях.",
      date: rootsCurrent >= 5 ? date : undefined,
    },
    {
      id: "library",
      name: "300 слов",
      subtitle: "Почти весь словарь",
      category: "Учёба",
      kind: "book",
      tone: "jade",
      current: libraryCurrent,
      target: 300,
      unit: "слов",
      earned: libraryCurrent >= 300,
      description: "Пополнить словарный запас до 300 слов.",
      date: libraryCurrent >= 300 ? date : undefined,
    },
    {
      id: "journey",
      name: "100 дней",
      subtitle: "100 дней без перерыва",
      category: "Постоянство",
      kind: "bridge",
      tone: "gold",
      current: journeyCurrent,
      target: 100,
      unit: "дней подряд",
      earned: journeyCurrent >= 100,
      description: "Заниматься 100 дней подряд.",
      date: journeyCurrent >= 100 ? date : undefined,
    },
    {
      id: "summit",
      name: "Раздел 1 пройден",
      subtitle: "Все 10 модулей",
      category: "Открытия",
      kind: "mountain",
      tone: "jade",
      current: summitCurrent,
      target: 10,
      unit: "модулей",
      earned: summitCurrent >= 10,
      description: "Завершить все 10 модулей Раздела 1.",
      date: summitCurrent >= 10 ? date : undefined,
    },
  ];
}

// Default zero-state list when no learner progress is passed.
export const achievements: Achievement[] = buildLearnerAchievements({
  completedLessonsCount: 0,
  completedUnitsCount: 0,
  unit1Completed: false,
  hospitalityCompleted: false,
  cultureThemesCompleted: 0,
  perfectExamCount: 0,
  wordsLearned: 0,
  streakDays: 0,
});
