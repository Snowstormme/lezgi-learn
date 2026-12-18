'use client';

import { useTheme } from '@/components/theme/theme-provider';

interface LearnTwilightBackdropProps {
  unitCount?: number;
}

/**
 * Full-viewport fixed panoramic Caucasus mountain backdrop (Variant 1 — Nano Banana)
 * pinned strictly behind the scrolling course path inside the max-w-md mobile column.
 * Eliminates seams between consecutive modules and smoothly cross-fades between
 * Alpine Dawn (light theme) and Caucasus Starry Night (dark theme) over the exact same ridges.
 */
export function LearnTwilightBackdrop(_props: LearnTwilightBackdropProps) {
  const { theme } = useTheme();
  const isNight = theme === 'dark';

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed top-16 bottom-20 left-1/2 z-0 w-full max-w-[calc(28rem-4px)] -translate-x-1/2 overflow-hidden bg-[#C7DDF0] dark:bg-[#0B122A] md:bottom-0 md:max-w-[680px] md:border-x md:border-border/40 md:shadow-[0_0_50px_-15px_rgba(15,23,42,0.28)]"
    >
      {/* Light theme: Alpine Dawn over Shalbuzdag */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/images/backdrops/learn-dawn-light.jpg"
        alt=""
        decoding="async"
        className={`absolute inset-0 h-full w-full object-cover object-bottom transition-opacity duration-500 ${
          isNight ? 'opacity-0' : 'opacity-100'
        }`}
      />

      {/* Dark theme: Paired Caucasus Starry Night over the exact same ridges */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/images/backdrops/learn-night-dark.jpg"
        alt=""
        decoding="async"
        className={`absolute inset-0 h-full w-full object-cover object-bottom transition-opacity duration-500 ${
          isNight ? 'opacity-100' : 'opacity-0'
        }`}
      />
    </div>
  );
}
