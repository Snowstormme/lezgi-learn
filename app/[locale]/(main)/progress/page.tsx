import { ArrowLeft } from "lucide-react";
import { Link } from "@/lib/i18n/routing";
import { ProgressExperience } from "@/components/progress/ProgressExperience";
import { buildRealLearningProgress } from "@/components/progress/progress";
import { getCurrentUserSession } from "@/features/profile/queries";
import { buildPageMetadata } from "@/lib/seo";

export const metadata = buildPageMetadata({
  title: "Опыт, серия занятий и результат урока",
  description:
    "Прогресс дня, живой огонь серии занятий и награда за завершённый урок в Lezgi Learn.",
  path: "/progress",
  noIndex: true,
});

export default async function ProgressPage() {
  const session = await getCurrentUserSession();
  const realProgress = buildRealLearningProgress({
    xp: session.xp,
    todayXp: session.todayXp,
    streakDays: session.streakDays,
    lastActiveDate: session.lastActiveDate,
    todayDateStr: session.todayDateStr,
    activeDates: session.activeDates,
  });

  return (
    <main className="progress-page">
      <nav className="progress-page-nav" aria-label="Основная навигация">
        <Link
          href="/learn"
          className="progress-page-brand"
          aria-label="Вернуться к курсу"
        >
          <ArrowLeft aria-hidden="true" />
          <span aria-hidden="true">❖</span> ЛЕЗГИ / ПРОГРЕСС
        </Link>
      </nav>
      <div className="progress-page-content">
        <span className="section-kicker">ЛЕЗГИ · ТВОЙ ПУТЬ</span>
        <h1>Шаг за шагом.</h1>
        <p className="progress-page-subtitle">Каждый урок имеет значение.</p>
        <ProgressExperience showLesson initialProgress={realProgress} />
      </div>
    </main>
  );
}
