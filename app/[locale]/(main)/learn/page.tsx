import {
  getClaimedMilestoneKeys,
  getPublishedUnitsWithLessons,
} from '@/features/learning/queries';
import { CoursePathMap } from '@/features/learning/components/course-path-map';
import { UnitHeaderBanner } from '@/features/learning/components/unit-header-banner';
import { LearnTwilightBackdrop } from '@/components/course/LearnTwilightBackdrop';
import { buildPageMetadata, getAbsoluteUrl } from '@/lib/seo';

export const metadata = buildPageMetadata({
  title: 'Курс лезгинского языка — уроки и модули',
  description:
    'Интерактивный курс лезгинского языка с нуля: 11 модулей и 88 уроков — приветствия, семья, числа, прилагательные, быт, глаголы, эргатив и животные.',
  path: '/learn',
  keywords: [
    'курс лезгинского языка',
    'уроки лезгинского языка онлайн',
    'лезгинский язык для начинающих',
  ],
});

export default async function UnitMapPage() {
  const [units, claimedMilestoneKeys] = await Promise.all([
    getPublishedUnitsWithLessons(),
    getClaimedMilestoneKeys(),
  ]);
  const courseJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Course',
    name: 'Курс лезгинского языка с нуля',
    description:
      'Пошаговые уроки лезгинского языка с нуля: 11 модулей и 88 уроков для русскоязычных учеников.',
    provider: {
      '@type': 'Organization',
      name: 'Lezgi Learn',
      url: getAbsoluteUrl('/'),
    },
    inLanguage: ['ru', 'lez'],
    url: getAbsoluteUrl('/learn'),
  };

  return (
    <div className="relative -mx-4 -mt-6 -mb-28 min-h-[calc(100dvh-4rem)] overflow-hidden bg-[#EEF3FA] px-4 pt-3 pb-28 dark:bg-[#080C1E]">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(courseJsonLd) }}
      />
      <div className="relative z-10 space-y-10">
        {units.map((unit) => (
          <section
            id={`unit-${unit.order_index}`}
            key={unit.slug}
            className="relative scroll-mt-20 space-y-6"
          >
            <div className="pointer-events-none absolute -inset-x-4 -top-6 -bottom-5 z-0 overflow-hidden">
              <LearnTwilightBackdrop />
            </div>
            <div className="relative z-10 space-y-6">
              <UnitHeaderBanner unit={unit} allUnits={units} />

              <CoursePathMap
                lessons={unit.lessons}
                unitOrderIndex={unit.order_index}
                initialClaimedChests={claimedMilestoneKeys}
              />
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
