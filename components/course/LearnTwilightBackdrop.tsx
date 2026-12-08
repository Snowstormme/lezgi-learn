'use client';

import { useId } from 'react';
import { useTheme } from '@/components/theme/theme-provider';

/**
 * Deterministic starfield evenly distributed for a single unit (0..448 x 0..1120)
 * [cx, cy, radius, color, twinkleDelay, hasCrossGlint]
 */
const UNIT_STARS: Array<[number, number, number, string, string, boolean?]> = [
  [28, 36, 1.1, '#F8FAFC', '0.2s'],
  [94, 28, 1.4, '#FFE082', '1.1s', true],
  [168, 22, 0.9, '#BAE6FD', '2.3s'],
  [252, 32, 1.2, '#F8FAFC', '0.7s'],
  [338, 24, 1.5, '#F8FAFC', '1.8s', true],
  [412, 40, 1.0, '#FFE082', '2.9s'],
  [22, 128, 1.2, '#BAE6FD', '1.4s'],
  [424, 136, 1.3, '#F8FAFC', '0.5s'],
  [54, 178, 1.5, '#FFE082', '2.1s', true],
  [134, 166, 0.9, '#F8FAFC', '0.9s'],
  [312, 162, 1.1, '#BAE6FD', '1.6s'],
  [390, 186, 1.4, '#F8FAFC', '2.7s'],
  [28, 244, 1.0, '#F8FAFC', '0.3s'],
  [88, 258, 1.6, '#BAE6FD', '1.9s', true],
  [286, 234, 1.1, '#FFE082', '2.4s'],
  [360, 252, 1.5, '#F8FAFC', '0.8s', true],
  [422, 270, 0.9, '#F8FAFC', '1.3s'],
  [42, 326, 1.3, '#F8FAFC', '2.6s'],
  [122, 344, 1.0, '#FFE082', '0.4s'],
  [212, 332, 1.4, '#BAE6FD', '1.7s', true],
  [304, 318, 1.1, '#F8FAFC', '2.2s'],
  [408, 348, 1.3, '#FFE082', '1.0s'],
  [66, 396, 1.1, '#F8FAFC', '1.5s'],
  [338, 392, 1.2, '#F8FAFC', '0.6s'],
  // Subtle lower-valley stars near the bottom of each unit
  [36, 860, 1.1, '#BAE6FD', '0.8s'],
  [108, 910, 1.3, '#FFE082', '2.2s', true],
  [362, 886, 1.1, '#F8FAFC', '1.4s'],
  [416, 948, 1.2, '#F8FAFC', '0.4s'],
  [48, 1020, 1.0, '#F8FAFC', '1.9s'],
  [384, 1046, 1.2, '#BAE6FD', '2.6s'],
];

/**
 * Warm golden window/lantern lights of distant Lezgi mountain auls on the slopes
 * [cx, cy, radius, opacity, delay]
 */
const AUL_LIGHTS: Array<[number, number, number, number, string]> = [
  [68, 594, 1.4, 0.92, '0.2s'],
  [75, 597, 1.1, 0.78, '1.5s'],
  [82, 592, 1.5, 0.95, '0.8s'],
  [89, 598, 1.0, 0.72, '2.3s'],
  [78, 602, 1.2, 0.85, '1.1s'],
  [62, 600, 1.0, 0.68, '2.7s'],
  [264, 574, 1.3, 0.88, '0.6s'],
  [272, 578, 1.5, 0.94, '1.9s'],
  [280, 575, 1.1, 0.76, '0.3s'],
  [269, 583, 1.2, 0.82, '2.4s'],
  [348, 668, 1.3, 0.86, '1.2s'],
  [356, 672, 1.1, 0.75, '2.5s'],
  [363, 667, 1.4, 0.9, '0.7s'],
];

interface LearnTwilightBackdropProps {
  unitCount?: number;
}

export function LearnTwilightBackdrop(_props: LearnTwilightBackdropProps) {
  const { theme } = useTheme();
  const isNight = theme === 'dark';
  const tid = useId().replace(/[^a-zA-Z0-9_-]/g, '');

  return (
    <div
      aria-hidden="true"
      className={
        isNight
          ? 'pointer-events-none absolute inset-0 z-0 overflow-hidden bg-[#080C1E]'
          : 'pointer-events-none absolute inset-0 z-0 overflow-hidden bg-[#EEF3FA]'
      }
    >
      <svg
        className="block h-full w-full"
        viewBox="0 0 448 1120"
        preserveAspectRatio="xMidYMid slice"
      >
        <defs>
          {isNight ? (
            <>
              {/* Seamless #080C1E at both 0% and 100% so consecutive units blend with zero seam */}
              <linearGradient id={`${tid}-sky`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#080C1E" />
                <stop offset="16%" stopColor="#121840" />
                <stop offset="34%" stopColor="#2A1D4B" />
                <stop offset="44%" stopColor="#462445" />
                <stop offset="56%" stopColor="#121633" />
                <stop offset="78%" stopColor="#0A1026" />
                <stop offset="100%" stopColor="#080C1E" />
              </linearGradient>

              <radialGradient id={`${tid}-dusk`} cx="50%" cy="40%" r="44%">
                <stop offset="0%" stopColor="#FB923C" stopOpacity="0.26" />
                <stop offset="52%" stopColor="#F43F5E" stopOpacity="0.11" />
                <stop offset="100%" stopColor="#121840" stopOpacity="0" />
              </radialGradient>
            </>
          ) : (
            <>
              {/* Seamless #EEF3FA at both 0% and 100% */}
              <linearGradient id={`${tid}-day-sky`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#EEF3FA" />
                <stop offset="18%" stopColor="#F5F8FD" />
                <stop offset="38%" stopColor="#FFF2E2" />
                <stop offset="60%" stopColor="#EDF3FB" />
                <stop offset="100%" stopColor="#EEF3FA" />
              </linearGradient>

              <radialGradient id={`${tid}-day-glow`} cx="50%" cy="38%" r="42%">
                <stop offset="0%" stopColor="#FDE68A" stopOpacity="0.4" />
                <stop offset="60%" stopColor="#FED7AA" stopOpacity="0.16" />
                <stop offset="100%" stopColor="#F5F8FD" stopOpacity="0" />
              </radialGradient>
            </>
          )}

          <filter
            id={`${tid}-cloud-blur`}
            x="-20%"
            y="-40%"
            width="140%"
            height="180%"
          >
            <feGaussianBlur stdDeviation="11" />
          </filter>
        </defs>

        {isNight ? (
          <>
            <rect width="448" height="1120" fill={`url(#${tid}-sky)`} />
            <rect width="448" height="900" fill={`url(#${tid}-dusk)`} />

            {/* Twinkling Stars & Delicate Cross Glints */}
            {UNIT_STARS.map(([sx, sy, sr, col, delay, glint], idx) => (
              <g
                key={idx}
                className="duo-sky-twinkle"
                style={{ animationDelay: delay }}
              >
                <circle cx={sx} cy={sy} r={sr} fill={col} />
                {glint && (
                  <path
                    d={`M${sx - 3.5} ${sy} H${sx + 3.5} M${sx} ${sy - 3.5} V${sy + 3.5}`}
                    stroke={col}
                    strokeWidth="0.55"
                    opacity="0.65"
                  />
                )}
              </g>
            ))}

            {/* Mountain Ridge Vista centered per unit */}
            <path
              d="M -16 536 L 62 478 L 132 514 L 218 448 L 302 504 L 382 458 L 464 496 V 820 H -16 Z"
              fill="#1D1A3F"
            />

            <g
              filter={`url(#${tid}-cloud-blur)`}
              opacity="0.3"
              fill="#E2E8F0"
            >
              <ellipse cx="92" cy="562" rx="115" ry="18" />
              <ellipse cx="324" cy="554" rx="128" ry="20" />
              <ellipse cx="212" cy="578" rx="148" ry="17" />
            </g>

            <path
              d="M -16 618 L 88 568 L 174 608 L 274 554 L 370 598 L 464 564 V 880 H -16 Z"
              fill="#121633"
            />

            <path
              d="M -16 698 L 118 658 L 246 694 L 372 650 L 464 682 V 1120 H -16 Z"
              fill="#080C1E"
            />

            {/* Warm Golden Lights of Distant Lezgi Mountain Auls */}
            <g>
              {AUL_LIGHTS.map(([lx, ly, lr, lop, delay], idx) => (
                <g
                  key={idx}
                  className="duo-sky-twinkle"
                  style={{ animationDelay: delay }}
                >
                  <circle
                    cx={lx}
                    cy={ly}
                    r={lr * 2.4}
                    fill="#F59E0B"
                    opacity={lop * 0.22}
                  />
                  <circle
                    cx={lx}
                    cy={ly}
                    r={lr}
                    fill="#FCD34D"
                    opacity={lop}
                  />
                </g>
              ))}
            </g>
          </>
        ) : (
          <>
            <rect width="448" height="1120" fill={`url(#${tid}-day-sky)`} />
            <rect width="448" height="860" fill={`url(#${tid}-day-glow)`} />

            <path
              d="M -16 536 L 62 478 L 132 514 L 218 448 L 302 504 L 382 458 L 464 496 V 820 H -16 Z"
              fill="#DCE6F5"
              opacity="0.8"
            />

            <g
              filter={`url(#${tid}-cloud-blur)`}
              opacity="0.7"
              fill="#FFFFFF"
            >
              <ellipse cx="92" cy="562" rx="115" ry="18" />
              <ellipse cx="324" cy="554" rx="128" ry="20" />
              <ellipse cx="212" cy="578" rx="148" ry="17" />
            </g>

            <path
              d="M -16 618 L 88 568 L 174 608 L 274 554 L 370 598 L 464 564 V 880 H -16 Z"
              fill="#CFDCF0"
              opacity="0.72"
            />

            <path
              d="M -16 698 L 118 658 L 246 694 L 372 650 L 464 682 V 1120 H -16 Z"
              fill="#EEF3FA"
            />
          </>
        )}
      </svg>
    </div>
  );
}
