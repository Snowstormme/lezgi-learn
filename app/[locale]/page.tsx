import { Link } from '@/lib/i18n/routing';
import { ThemeToggleButton } from '@/components/theme/theme-provider';
import { buildPageMetadata, getSiteUrl } from '@/lib/seo';

export const metadata = buildPageMetadata({
  title: 'Lezgica — Экосистема лезгинского языка',
  description:
    'Единая платформа лезгинского языка: 11 модулей, 88 уроков, словарь на 2 188 слов, 45-буквенный алфавит, повторение слов, переводчик и репетитор.',
  path: '/',
  keywords: [
    'лезгинский язык онлайн',
    'учить лезгинский язык с нуля',
    'лезги чӀал уроки',
    'лезгинско-русский словарь',
    'лезгинский переводчик',
    'Lezgica',
  ],
});

const ECOSYSTEM_PILLARS = [
  'Курс · 88 уроков',
  'Словарь · 2 188 слов',
  'Переводчик',
  'AI-Репетитор',
] as const;

export default function StartScreenPage() {
  const siteUrl = getSiteUrl();
  const websiteJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: 'Lezgica',
    url: siteUrl,
    inLanguage: 'ru',
    description:
      'Единая платформа лезгинского языка: курс, словарь на 2 188 слов, алфавит, повторение слов, переводчик и репетитор.',
  };

  return (
    <main className="relative mx-auto flex min-h-dvh max-w-md flex-col items-center justify-between overflow-hidden border-x-2 border-border bg-[#0B132B] px-6 pt-14 pb-10 select-none dark:border-[#16213E] md:max-w-none md:justify-center md:gap-10 md:border-x-0 md:py-16">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(websiteJsonLd) }}
      />

      {/* Full-bleed Nano Banana Lezgica ecosystem hero artwork */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-cover bg-center bg-no-repeat"
        style={{
          backgroundImage: "url('/images/brand/lezgica-hero.jpg')",
        }}
      />
      {/* Balanced readability scrim for crisp contrast on top & bottom */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#080E22]/80 via-[#080E22]/30 to-[#080E22]/90"
      />

      <ThemeToggleButton className="absolute right-5 top-5 z-20" />

      {/* Top Brand Lockup with 3D Icon 1 */}
      <div className="relative z-10 flex flex-col items-center space-y-3 pt-4 text-center">
        <Link
          href="/learn"
          aria-label="Lezgica — Перейти к курсу"
          className="group relative inline-flex items-center justify-center rounded-[24px] focus:outline-none"
        >
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -inset-3 rounded-[30px] bg-primary/25 blur-xl transition-opacity duration-300 group-hover:opacity-90"
          />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/images/brand/lezgica-icon.webp"
            alt="Lezgica"
            width={88}
            height={88}
            className="relative h-[88px] w-[88px] rounded-[22px] shadow-[0_14px_32px_rgba(0,0,0,0.55)] ring-1 ring-white/20 transition-transform duration-300 ease-out group-hover:scale-[1.04] group-active:scale-[0.96]"
          />
        </Link>

        <div className="space-y-1.5">
          <p className="text-[11px] font-bold uppercase tracking-[0.26em] text-amber-200/90 drop-shadow-[0_1px_6px_rgba(0,0,0,0.6)]">
            ЭКОСИСТЕМА ЛЕЗГИНСКОГО ЯЗЫКА
          </p>
          <h1 className="text-4xl font-extrabold tracking-tight text-white drop-shadow-[0_2px_14px_rgba(0,0,0,0.55)]">
            Lezgica
          </h1>
        </div>
      </div>

      {/* Ecosystem Pillars & Bottom Action Buttons */}
      <div className="relative z-10 w-full max-w-xs space-y-5 md:max-w-xl">
        <div className="flex flex-wrap justify-center gap-1.5 md:gap-2">
          {ECOSYSTEM_PILLARS.map((pillar) => (
            <span
              key={pillar}
              className="rounded-full border border-white/20 bg-[#0B132B]/70 px-3 py-1 text-[11px] font-semibold text-slate-100 backdrop-blur-md"
            >
              {pillar}
            </span>
          ))}
        </div>

        <div className="mx-auto w-full max-w-xs space-y-3">
          <Link
            href="/learn"
            className="flex min-h-[54px] w-full items-center justify-center rounded-2xl border-2 border-b-4 border-[#B92B1C] bg-primary px-6 py-3 text-sm font-black uppercase tracking-wider text-[#F8FAFC] shadow-[0_10px_24px_rgba(240,78,55,0.35)] transition-all hover:brightness-105 active:translate-y-[2px] active:border-b-2"
          >
            Открыть платформу
          </Link>
          <Link
            href="/login"
            className="flex min-h-[48px] w-full items-center justify-center rounded-2xl border-2 border-b-4 border-white/20 bg-[#0F172A]/80 px-6 py-2.5 text-xs font-extrabold uppercase tracking-wider text-white backdrop-blur-md transition-all hover:bg-[#16213E]/90 active:translate-y-[2px] active:border-b-2"
          >
            Уже есть аккаунт
          </Link>
        </div>
      </div>
    </main>
  );
}
