"use client";

import { useEffect, useId, useState } from "react";

/**
 * Lezgi Learn — learning-path 3D live dioramas (v4: Nano Banana 3D floating islands + live SVG/CSS FX).
 * Renders an SVG <g> placed at (x, y) inside the course-path <svg>.
 * Supports 16 photorealistic 3D Caucasian floating-island dioramas + Shalbuzdag peak,
 * each animated with multi-layer live SVG/CSS flames, sparks, smoke, flags, waterfalls,
 * rising steam, weaving shuttles, hourglass sand, falling petals, buzzing bees, soaring eagles,
 * musical notes, butterflies, and glowing lanterns across Day & Night modes.
 */
export interface PathDecorItem {
  kind: string;
  x: number;
  y: number;
}

export type TimeOfDay = "day" | "night";

export const DAY_START = 7;
export const NIGHT_START = 19;

export function getTimeOfDay(date: Date = new Date()): TimeOfDay {
  const h = date.getHours();
  return h >= DAY_START && h < NIGHT_START ? "day" : "night";
}

export function useTimeOfDay(): TimeOfDay {
  const [time, setTime] = useState<TimeOfDay>("night");
  useEffect(() => {
    const update = () => setTime(getTimeOfDay());
    update();
    const id = window.setInterval(update, 60_000);
    return () => window.clearInterval(id);
  }, []);
  return time;
}

type SceneProps = { night: boolean };

const DIORAMA_ASSETS = new Set([
  "campfire",
  "watchtower",
  "bridge",
  "samovar",
  "carpet_loom",
  "cradle_hearth",
  "tandoor_bread",
  "sundial_clock",
  "pomegranate_tree",
  "hot_spring",
  "beehive_apiary",
  "eagle_nest",
  "lezginka_drum",
  "mountain_horse",
  "shepherd_flock",
  "lantern_gazebo",
]);

const SPARKLE =
  "M0 -2.6 C0.25 -0.8 0.8 -0.25 2.6 0 C0.8 0.25 0.25 0.8 0 2.6 C-0.25 0.8 -0.8 0.25 -2.6 0 C-0.8 -0.25 -0.25 -0.8 0 -2.6 Z";

const WISP = "M0 0 C-1.6 -2.4 1.6 -4.8 0 -7.2 C-1.6 -9.4 1.2 -11.4 0 -13.2";

function useUid(prefix: string) {
  return prefix + useId().replace(/[^a-zA-Z0-9_-]/g, "");
}

function sunRays(cx: number, cy: number, r1: number, rLong: number, rShort: number, count = 12) {
  return Array.from({ length: count }, (_, i) => {
    const a = (i / count) * Math.PI * 2;
    const r2 = i % 2 ? rShort : rLong;
    return `M${(cx + Math.cos(a) * r1).toFixed(2)} ${(cy + Math.sin(a) * r1).toFixed(2)} L${(cx + Math.cos(a) * r2).toFixed(2)} ${(cy + Math.sin(a) * r2).toFixed(2)}`;
  }).join(" ");
}

export function PathDecor({ decor, time }: { decor: PathDecorItem; time?: TimeOfDay }) {
  const auto = useTimeOfDay();
  const night = (time ?? auto) === "night";
  const { kind, x, y } = decor;
  const phase = Math.abs(Math.round(x + y)) % 4;
  const phaseCls = phase > 0 ? ` ld-phase-${phase}` : "";
  const desktopSideCls = x < 168 ? "ld-desktop-left" : "ld-desktop-right";

  if (!DIORAMA_ASSETS.has(kind)) {
    return (
      <g
        transform={`translate(${x}, ${y}) scale(2)`}
        className="ld-scene"
        data-time={night ? "night" : "day"}
        aria-hidden="true"
      >
        <g className={desktopSideCls}>
          <ShalbuzdagVector night={night} />
        </g>
      </g>
    );
  }

  return (
    <g
      transform={`translate(${x}, ${y}) scale(1.5)`}
      className="ld-scene"
      data-time={night ? "night" : "day"}
      aria-hidden="true"
    >
      <g className={desktopSideCls}>
        {/* Ambient ground contact shadow breathing beneath the floating 3D island */}
        <ellipse
          cx="0"
          cy="42"
          rx="27"
          ry="4.8"
          fill="#020617"
          opacity={night ? 0.48 : 0.2}
          className={`ld-island-shadow${phaseCls}`}
        />

        <g className={`ld-island-float${phaseCls}`}>
          <image
            href={`/images/dioramas/${kind}.webp`}
            x={-46}
            y={-46}
            width={92}
            height={92}
            className={night ? "ld-diorama-img-night" : "ld-diorama-img-day"}
          />
          <DioramaLiveOverlay kind={kind} night={night} />
        </g>
      </g>
    </g>
  );
}

/* --------------------------------------------------- shared micro-elements */

function SkyStarsOrBirds({
  night,
  x,
  y,
}: {
  night: boolean;
  x: number;
  y: number;
}) {
  const bird = "M-2.3 0 Q-1.1 -1.4 0 0 Q1.1 -1.4 2.3 0";
  return night ? (
    <g transform={`translate(${x} ${y})`}>
      <g transform="scale(0.58)">
        <path d={SPARKLE} fill="#FFE58A" className="ld-twinkle-1" />
      </g>
      <g transform="translate(11 -4) scale(0.45)">
        <path d={SPARKLE} fill="#F8FAFC" className="ld-twinkle-2" />
      </g>
      <circle cx="6" cy="4" r="0.65" fill="#F8FAFC" className="ld-twinkle-3" />
    </g>
  ) : (
    <g transform={`translate(${x} ${y})`}>
      <g className="ld-birds">
        <path
          d={bird}
          stroke="#475569"
          strokeWidth="0.75"
          strokeLinecap="round"
          fill="none"
          className="ld-bird-1"
        />
        <g transform="translate(5 2.4) scale(0.75)">
          <path
            d={bird}
            stroke="#64748B"
            strokeWidth="0.8"
            strokeLinecap="round"
            fill="none"
            className="ld-bird-2"
          />
        </g>
      </g>
    </g>
  );
}

function SoaringEagle({ x, y, night }: { x: number; y: number; night: boolean }) {
  const wingFill = night ? "#CBD5E1" : "#5C4033";
  const wingTip = night ? "#94A3B8" : "#2F1E16";
  return (
    <g transform={`translate(${x} ${y}) scale(0.85)`}>
      <g className="ld-eagle">
        <g className="ld-wing-l">
          <path
            d="M0 0 C-2 -3 -6 -4 -10.5 -2.4 C-8 -1.9 -6.3 -1 -5.8 0.3 C-4.2 -0.5 -2 0 0 1 Z"
            fill={wingFill}
          />
          <path
            d="M-10.5 -2.4 C-9 -2 -8 -1.6 -7.4 -1 L-9.4 -1.3 Z"
            fill={wingTip}
          />
        </g>
        <g className="ld-wing-r">
          <path
            d="M0 0 C2 -3 6 -4 10.5 -2.4 C8 -1.9 6.3 -1 5.8 0.3 C4.2 -0.5 2 0 0 1 Z"
            fill={wingFill}
          />
          <path
            d="M10.5 -2.4 C9 -2 8 -1.6 7.4 -1 L9.4 -1.3 Z"
            fill={wingTip}
          />
        </g>
        <ellipse cx="0" cy="0.6" rx="1.2" ry="2.2" fill={wingFill} />
        <circle cx="0" cy="-1.6" r="0.95" fill="#FEF3C7" />
      </g>
    </g>
  );
}

function Butterfly({ x, y, delay = false }: { x: number; y: number; delay?: boolean }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <g className={delay ? "ld-butterfly ld-delay" : "ld-butterfly"}>
        <g className="ld-bwing">
          <path
            d="M0 0 C-1.3 -2.7 -3.7 -2.7 -3.4 -0.6 C-3.1 0.6 -1.4 0.6 0 0 Z"
            fill="#FFC800"
          />
          <path
            d="M0 0 C1.3 -2.7 3.7 -2.7 3.4 -0.6 C3.1 0.6 1.4 0.6 0 0 Z"
            fill="#FFC800"
          />
          <path
            d="M0 0 C-1 1.8 -2.6 2 -2.4 0.8 Z M0 0 C1 1.8 2.6 2 2.4 0.8 Z"
            fill="#F04E37"
          />
        </g>
        <ellipse cx="0" cy="0" rx="0.35" ry="1.3" fill="#1E293B" />
      </g>
    </g>
  );
}

function HoneyBee({
  x,
  y,
  cls,
}: {
  x: number;
  y: number;
  cls: string;
}) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <g className={cls}>
        <g className="ld-bee-wing">
          <ellipse cx="-0.4" cy="-1.3" rx="1.1" ry="0.7" fill="#F8FAFC" opacity="0.9" />
          <ellipse cx="0.6" cy="-1.2" rx="1.0" ry="0.65" fill="#E2E8F0" opacity="0.85" />
        </g>
        <ellipse cx="0" cy="0" rx="1.45" ry="0.95" fill="#FACC15" stroke="#451A03" strokeWidth="0.35" />
        <line x1="-0.3" y1="-0.85" x2="-0.3" y2="0.85" stroke="#451A03" strokeWidth="0.45" />
        <line x1="0.55" y1="-0.8" x2="0.55" y2="0.8" stroke="#451A03" strokeWidth="0.45" />
      </g>
    </g>
  );
}

/* ------------------------------------------- per-diorama live FX overlays */

function DioramaLiveOverlay({ kind, night }: { kind: string; night: boolean }) {
  const u = useUid("fx");
  const smokeCol = night ? "#94A3B8" : "#F8FAFC";
  const steamCol = night ? "#E2E8F0" : "#FFFFFF";

  switch (kind) {
    /* 1. CAMPFIRE: live flames, pulsing firelight halo, rising sparks & smoke */
    case "campfire":
      return (
        <>
          <defs>
            <radialGradient id={`${u}-fg`}>
              <stop offset="0" stopColor="#FFC857" stopOpacity={night ? 0.78 : 0.42} />
              <stop offset="0.5" stopColor="#F04E37" stopOpacity={night ? 0.34 : 0.14} />
              <stop offset="1" stopColor="#F04E37" stopOpacity="0" />
            </radialGradient>
            <linearGradient id={`${u}-fo`} x1="0" y1="1" x2="0" y2="0">
              <stop offset="0" stopColor="#FF922B" />
              <stop offset="0.6" stopColor="#F04E37" />
              <stop offset="1" stopColor="#C92A2A" stopOpacity="0.85" />
            </linearGradient>
            <linearGradient id={`${u}-fc`} x1="0" y1="1" x2="0" y2="0">
              <stop offset="0" stopColor="#FFFFFF" />
              <stop offset="0.55" stopColor="#FFE066" />
              <stop offset="1" stopColor="#FF922B" />
            </linearGradient>
          </defs>
          <circle cx="0" cy="-11" r="20" fill={`url(#${u}-fg)`} className="ld-halo" />
          {/* Live flame tongues emerging seamlessly from the 3D fire pit (0, -10) */}
          <path
            d="M0 -25 C2.5 -19 7 -15 7 -9.5 C7 -5.5 4 -3 0 -3 C-4 -3 -7 -5.5 -7 -9.5 C-7 -14.5 -3.5 -18 -2 -22 C-1 -19 0 -19 0 -25 Z"
            fill={`url(#${u}-fo)`}
            opacity="0.86"
            className="ld-flame-outer"
          />
          <path
            d="M0 -19.5 C1.8 -15.5 4.6 -13 4.6 -9 C4.6 -6 2.6 -4 0 -4 C-2.6 -4 -4.6 -6 -4.6 -9 C-4.6 -12.5 -2.2 -15 0 -19.5 Z"
            fill={`url(#${u}-fc)`}
            opacity="0.92"
            className="ld-flame-core"
          />
          {/* Rising glowing embers & sparks */}
          <circle cx="-2.5" cy="-18" r="1.05" fill="#FFE066" className="ld-spark-1" />
          <circle cx="3.2" cy="-19" r="0.9" fill="#FFF9DB" className="ld-spark-2" />
          <circle cx="0.4" cy="-22" r="0.85" fill="#FF922B" className="ld-spark-3" />
          <circle cx="-4.8" cy="-15" r="0.75" fill="#FFD43B" className="ld-spark-4" />
          <circle cx="4.6" cy="-16" r="0.95" fill="#FFA94D" className="ld-spark-5" />
          {/* Rising campfire smoke wisps */}
          <circle cx="0" cy="-27" r="2.6" fill={smokeCol} opacity="0.35" className="ld-smoke-1" />
          <circle cx="1.5" cy="-28" r="2.3" fill={smokeCol} opacity="0.3" className="ld-smoke-2" />
        </>
      );

    /* 2. WATCHTOWER: waving crimson banner on battlements, chimney smoke, flickering windows */
    case "watchtower":
      return (
        <>
          <defs>
            <radialGradient id={`${u}-wg`}>
              <stop offset="0" stopColor="#FFC800" stopOpacity="0.72" />
              <stop offset="1" stopColor="#FF8A1F" stopOpacity="0" />
            </radialGradient>
          </defs>
          <SkyStarsOrBirds night={night} x={14} y={-34} />
          {/* Flagpole & animated waving red banner on top of tower battlements (-17.4, -33.8) */}
          <line
            x1="-17.4"
            y1="-33.2"
            x2="-17.4"
            y2="-43.8"
            stroke="#CBD5E1"
            strokeWidth="1.05"
            strokeLinecap="round"
          />
          <circle cx="-17.4" cy="-44.1" r="0.85" fill="#FACC15" />
          <path
            d="M-16.9 -43.6 C-13.8 -44.7 -10.8 -42.5 -7.2 -43.6 V-38.8 C-10.8 -37.7 -13.8 -39.8 -16.9 -38.8 Z"
            fill="#EF4444"
            stroke="#991B1B"
            strokeWidth="0.35"
            className="ld-flag"
          />
          {/* Rising smoke puffs from saklya stone chimney (19.4, -12.5) */}
          <circle cx="19.4" cy="-14.2" r="1.9" fill={smokeCol} className="ld-chimney-1" />
          <circle cx="20.1" cy="-14.6" r="1.7" fill={smokeCol} className="ld-chimney-2" />
          {/* Warm flickering candle light in saklya windows */}
          {night && (
            <>
              <circle cx="12.2" cy="1.4" r="6.5" fill={`url(#${u}-wg)`} className="ld-win-glow" />
              <circle cx="21.5" cy="-0.5" r="5.5" fill={`url(#${u}-wg)`} className="ld-win-glow ld-delay" />
            </>
          )}
        </>
      );

    /* 3. BRIDGE: animated rushing creek currents, waterfall spray, glints & butterfly/fireflies */
    case "bridge":
      return (
        <>
          {/* Flowing water streams curving down the waterfall cascade */}
          <path
            d="M0 1 Q9 7 15.5 13 Q19.5 17.5 21.5 24.5"
            stroke="#E0F2FE"
            strokeWidth="1.45"
            strokeLinecap="round"
            fill="none"
            strokeDasharray="4 7"
            opacity="0.82"
            className="ld-flow-1"
          />
          <path
            d="M-4 4.5 Q6 10.5 12.5 16 Q16.5 20.5 18 26.5"
            stroke="#BAE6FD"
            strokeWidth="1.15"
            strokeLinecap="round"
            fill="none"
            strokeDasharray="3 8"
            opacity="0.75"
            className="ld-flow-2"
          />
          {/* Pulsing waterfall mist & splash at cascade base */}
          <ellipse cx="19.5" cy="24.5" rx="7.5" ry="3.2" fill="#F0F9FF" opacity="0.45" className="ld-foam" />
          <ellipse cx="14" cy="12" rx="1.6" ry="0.55" fill="#FFFFFF" className="ld-glint-1" />
          <ellipse cx="19" cy="19" rx="1.5" ry="0.5" fill="#FFFFFF" className="ld-glint-2" />
          {night ? (
            <>
              <circle cx="-6" cy="-16" r="0.95" fill="#FDE047" className="ld-firefly-1" />
              <circle cx="9" cy="-19" r="0.8" fill="#FEF08A" className="ld-firefly-2" />
            </>
          ) : (
            <Butterfly x={7} y={-18} />
          )}
        </>
      );

    /* 4. SAMOVAR: rising aromatic steam from teapot & armudu glass, glowing coal base */
    case "samovar":
      return (
        <>
          <defs>
            <radialGradient id={`${u}-sc`}>
              <stop offset="0" stopColor="#FF922B" stopOpacity={night ? 0.72 : 0.35} />
              <stop offset="1" stopColor="#F04E37" stopOpacity="0" />
            </radialGradient>
          </defs>
          {/* Warm coal glow at samovar base */}
          <ellipse cx="-7.5" cy="4.5" rx="9" ry="4.5" fill={`url(#${u}-sc)`} className="ld-flicker" />
          {/* Steam rising from porcelain teapot (-8.6, -35.3) & spout (-13.2, -33.5) */}
          <g transform="translate(-13.2 -33.8)">
            <path d={WISP} stroke={steamCol} strokeWidth="1.25" strokeLinecap="round" fill="none" className="ld-steam-1" />
          </g>
          <g transform="translate(-8.6 -36.5)">
            <path d={WISP} stroke={steamCol} strokeWidth="1.05" strokeLinecap="round" fill="none" className="ld-steam-2" />
          </g>
          {/* Steam rising from hot armudu tea glass (6.8, -4.5) */}
          <g transform="translate(6.8 -4.8) scale(0.75)">
            <path d={WISP} stroke={steamCol} strokeWidth="1.3" strokeLinecap="round" fill="none" className="ld-steam-3" />
          </g>
        </>
      );

    /* 5. CARPET LOOM: gliding wooden shuttle & shimmering golden Lezgi sumakh medallion threads */
    case "carpet_loom":
      return (
        <>
          {/* Gliding weaver shuttle across warp threads */}
          <g transform="translate(0.5 -18.5)">
            <g className="ld-shuttle">
              <ellipse cx="0" cy="0" rx="3.4" ry="1.05" fill="#F59E0B" stroke="#78350F" strokeWidth="0.45" />
              <line x1="-2.2" y1="0" x2="2.2" y2="0" stroke="#FEF3C7" strokeWidth="0.45" />
            </g>
          </g>
          {/* Shimmering golden threads on the woven Lezgi carpet medallion (0.9, -11.5) */}
          <g transform="translate(0.9 -11.5) scale(0.62)">
            <path d={SPARKLE} fill="#FDE047" className="ld-twinkle-1" />
          </g>
          <g transform="translate(-4.5 -7.5) scale(0.48)">
            <path d={SPARKLE} fill="#FEF08A" className="ld-twinkle-2" />
          </g>
          <g transform="translate(6.2 -14.8) scale(0.5)">
            <path d={SPARKLE} fill="#FACC15" className="ld-twinkle-3" />
          </g>
          <circle cx="-16" cy="-12" r="0.7" fill="#FDE68A" className="ld-firefly-1" />
        </>
      );

    /* 6. CRADLE & HEARTH: live cauldron hearth fire, warm arch glow, pot steam & lullaby sparkles */
    case "cradle_hearth":
      return (
        <>
          <defs>
            <radialGradient id={`${u}-hg`}>
              <stop offset="0" stopColor="#FFA94D" stopOpacity={night ? 0.82 : 0.45} />
              <stop offset="1" stopColor="#F04E37" stopOpacity="0" />
            </radialGradient>
          </defs>
          {/* Stone hearth firelight & dancing flame under cauldron (13.9, -8.1) */}
          <circle cx="13.9" cy="-7.5" r="13" fill={`url(#${u}-hg)`} className="ld-halo" />
          <path
            d="M13.9 -12.2 C15.2 -10 16.5 -8.5 16.5 -6.5 C16.5 -4.8 15.3 -3.8 13.9 -3.8 C12.5 -3.8 11.3 -4.8 11.3 -6.5 C11.3 -8.5 12.6 -10 13.9 -12.2 Z"
            fill="#FFE066"
            opacity="0.88"
            className="ld-flame-core"
          />
          <circle cx="12.5" cy="-10" r="0.7" fill="#FFD43B" className="ld-spark-1" />
          <circle cx="15.4" cy="-10.5" r="0.65" fill="#FFA94D" className="ld-spark-2" />
          {/* Simmering cauldron steam */}
          <g transform="translate(13.6 -13.5) scale(0.62)">
            <path d={WISP} stroke={steamCol} strokeWidth="1.25" strokeLinecap="round" fill="none" className="ld-steam-1" />
          </g>
          {/* Gentle golden lullaby stars floating above carved cradle кьеб (-9, -3) */}
          <g transform="translate(-10 -8.5) scale(0.5)">
            <path d={SPARKLE} fill="#FDE68A" className="ld-twinkle-1" />
          </g>
          <g transform="translate(-4.5 -11.5) scale(0.42)">
            <path d={SPARKLE} fill="#FEF3C7" className="ld-twinkle-2" />
          </g>
        </>
      );

    /* 7. TANDOOR BREAD OVEN: glowing oven fire, dome smoke & warm steam off fresh хьаран фу */
    case "tandoor_bread":
      return (
        <>
          <defs>
            <radialGradient id={`${u}-tg`}>
              <stop offset="0" stopColor="#FF7A1A" stopOpacity={night ? 0.8 : 0.45} />
              <stop offset="1" stopColor="#E03131" stopOpacity="0" />
            </radialGradient>
          </defs>
          {/* Glowing tandoor arch fire (0.5, -11.9) */}
          <circle cx="0.8" cy="-11.5" r="11" fill={`url(#${u}-tg)`} className="ld-halo" />
          <path
            d="M1 -16.2 C2.3 -14 3.5 -12.4 3.5 -10.5 C3.5 -8.8 2.3 -7.8 0.9 -7.8 C-0.5 -7.8 -1.6 -8.8 -1.6 -10.5 C-1.6 -12.4 -0.3 -14 1 -16.2 Z"
            fill="#FFD43B"
            opacity="0.85"
            className="ld-flame-mid"
          />
          <circle cx="0.2" cy="-14" r="0.7" fill="#FFE066" className="ld-spark-1" />
          {/* Wood-oven smoke puffs from top clay vent (-4, -27.5) */}
          <circle cx="-4.2" cy="-27.8" r="2.2" fill={smokeCol} className="ld-chimney-1" />
          <circle cx="-3.4" cy="-28.4" r="1.9" fill={smokeCol} className="ld-chimney-2" />
          {/* Aromatic steam curling off freshly baked golden flatbreads (-9.6, 8.1) & (19, 4) */}
          <g transform="translate(-9.5 4.5) scale(0.68)">
            <path d={WISP} stroke={steamCol} strokeWidth="1.25" strokeLinecap="round" fill="none" className="ld-steam-1" />
          </g>
          <g transform="translate(-5.5 5.2) scale(0.58)">
            <path d={WISP} stroke={steamCol} strokeWidth="1.2" strokeLinecap="round" fill="none" className="ld-steam-2" />
          </g>
          <g transform="translate(19.5 1.5) scale(0.55)">
            <path d={WISP} stroke={steamCol} strokeWidth="1.2" strokeLinecap="round" fill="none" className="ld-steam-3" />
          </g>
        </>
      );

    /* 8. SUNDIAL & HOURGLASS: rotating golden sun-rays, trickling hourglass sand & time sparkles */
    case "sundial_clock":
      return (
        <>
          {/* Rotating celestial ring / sunbeams above stone sundial gnomon (2.7, -23) */}
          <g transform="translate(3 -24)">
            <g className="ld-rays">
              <path
                d={sunRays(0, 0, 5.5, 8.5, 6.8, 10)}
                stroke={night ? "#93C5FD" : "#FACC15"}
                strokeWidth="0.75"
                strokeLinecap="round"
                opacity={night ? 0.55 : 0.78}
              />
            </g>
          </g>
          {/* Trickling golden sand stream inside the glass hourglass (25.1, -4.7) */}
          <line
            x1="25.1"
            y1="-6.4"
            x2="25.1"
            y2="-1.6"
            stroke="#FDE047"
            strokeWidth="1.05"
            strokeLinecap="round"
            className="ld-sand-stream"
          />
          <g transform="translate(25.1 -4.7) scale(0.45)">
            <path d={SPARKLE} fill="#FEF08A" className="ld-twinkle-1" />
          </g>
          <g transform="translate(-14 -16) scale(0.52)">
            <path d={SPARKLE} fill="#FDE047" className="ld-twinkle-2" />
          </g>
        </>
      );

    /* 9. POMEGRANATE TREE: drifting coral petals, ruby fruit sparkles & mountain birds */
    case "pomegranate_tree":
      return (
        <>
          <SkyStarsOrBirds night={night} x={17} y={-32} />
          {/* Drifting coral-crimson pomegranate blossom petals */}
          <ellipse cx="-14" cy="-18" rx="1.5" ry="0.85" fill="#FB7185" className="ld-petal-1" />
          <ellipse cx="-4" cy="-21" rx="1.4" ry="0.8" fill="#F43F5E" className="ld-petal-2" />
          <ellipse cx="3" cy="-16" rx="1.35" ry="0.75" fill="#FDA4AF" className="ld-petal-3" />
          {/* Ruby jewel glints on ripe tree & basket pomegranates */}
          <g transform="translate(-15 -24) scale(0.5)">
            <path d={SPARKLE} fill="#FFE4E6" className="ld-twinkle-1" />
          </g>
          <g transform="translate(18 -5) scale(0.55)">
            <path d={SPARKLE} fill="#FECDD3" className="ld-twinkle-2" />
          </g>
        </>
      );

    /* 10. HOT SPRING: pouring feeder cascade, expanding turquoise pool ripples & warm mineral steam */
    case "hot_spring":
      return (
        <>
          {/* Mini feeder waterfall stream (-14, -17 -> -12.5, -9) */}
          <path
            d="M-14.2 -17.5 Q-13.2 -13.5 -12.5 -9.2"
            stroke="#E0F2FE"
            strokeWidth="1.4"
            strokeLinecap="round"
            fill="none"
            strokeDasharray="3 5"
            className="ld-flow-1"
          />
          {/* Expanding concentric ripples on turquoise thermal pool (0.7, -6.0) */}
          <ellipse
            cx="0.7"
            cy="-5.8"
            rx="13.5"
            ry="5.8"
            fill="none"
            stroke="#BAE6FD"
            strokeWidth="0.85"
            className="ld-pool-ripple-1"
          />
          <ellipse
            cx="-1.5"
            cy="-6.5"
            rx="11"
            ry="4.6"
            fill="none"
            stroke="#E0F2FE"
            strokeWidth="0.75"
            className="ld-pool-ripple-2"
          />
          {/* Warm rising mineral steam wisps */}
          <g transform="translate(-6 -11)">
            <path d={WISP} stroke={steamCol} strokeWidth="1.35" strokeLinecap="round" fill="none" className="ld-steam-1" />
          </g>
          <g transform="translate(3 -9.5)">
            <path d={WISP} stroke={steamCol} strokeWidth="1.25" strokeLinecap="round" fill="none" className="ld-steam-2" />
          </g>
          <g transform="translate(10 -11.5) scale(0.85)">
            <path d={WISP} stroke={steamCol} strokeWidth="1.2" strokeLinecap="round" fill="none" className="ld-steam-3" />
          </g>
        </>
      );

    /* 11. BEEHIVE APIARY: 4 buzzing golden honeybees orbiting hives + glistening honey drop */
    case "beehive_apiary":
      return (
        <>
          <HoneyBee x={-16} y={-20} cls="ld-bee-1" />
          <HoneyBee x={8} y={-24} cls="ld-bee-2" />
          <HoneyBee x={-3} y={-10} cls="ld-bee-3" />
          <HoneyBee x={18} y={-12} cls="ld-bee-4" />
          {/* Glistening golden honey drip & sparkle on the clay honey pot (24.2, -0.1) */}
          <circle cx="19.5" cy="-1.2" r="0.85" fill="#FACC15" className="ld-drip" />
          <g transform="translate(24.5 -2.5) scale(0.5)">
            <path d={SPARKLE} fill="#FEF08A" className="ld-twinkle-1" />
          </g>
        </>
      );

    /* 12. EAGLE NEST: soaring mountain eagle circling overhead + drifting alpine cloud */
    case "eagle_nest":
      return (
        <>
          <SoaringEagle x={-18} y={-33} night={night} />
          <g className="ld-cloud-slow">
            <path
              d="M-34 -18 H-20 A3.2 3.2 0 0 0 -21 -24 A4.2 4.2 0 0 0 -29 -24.5 A3.2 3.2 0 0 0 -34 -18 Z"
              fill={night ? "#475569" : "#F8FAFC"}
              opacity={night ? 0.55 : 0.78}
            />
          </g>
          {night && (
            <g transform="translate(22 -34) scale(0.58)">
              <path d={SPARKLE} fill="#FDE68A" className="ld-twinkle-1" />
            </g>
          )}
        </>
      );

    /* 13. LEZGINKA DRUM & CHUNGUR: floating golden folk melody notes & rhythmic pulse */
    case "lezginka_drum":
      return (
        <>
          {/* Rhythmic sound-wave ring above далдам drumhead (-13.2, -18.3) */}
          <ellipse
            cx="-13.2"
            cy="-19"
            rx="8.5"
            ry="3.6"
            fill="none"
            stroke="#FBBF24"
            strokeWidth="0.8"
            className="ld-ripple"
          />
          {/* Floating golden eighth & beamed musical notes */}
          <g transform="translate(-16 -25)" className="ld-note-1">
            <ellipse cx="0" cy="0" rx="1.6" ry="1.15" fill="#FACC15" transform="rotate(-18)" />
            <line x1="1.3" y1="0" x2="1.3" y2="-5.5" stroke="#FACC15" strokeWidth="0.85" />
            <path d="M1.3 -5.5 C3 -4.8 3.6 -3.5 3.1 -2.2" stroke="#FACC15" strokeWidth="0.85" fill="none" />
          </g>
          <g transform="translate(2 -26)" className="ld-note-2">
            <ellipse cx="-2.2" cy="0.6" rx="1.45" ry="1.05" fill="#FB923C" transform="rotate(-18 -2.2 0.6)" />
            <ellipse cx="2.2" cy="-0.4" rx="1.45" ry="1.05" fill="#FACC15" transform="rotate(-18 2.2 -0.4)" />
            <path d="M-0.9 0.5 V-4.8 L3.5 -5.8 V-0.5" stroke="#FACC15" strokeWidth="0.85" fill="none" />
          </g>
          <g transform="translate(-6 -31)" className="ld-note-3">
            <ellipse cx="0" cy="0" rx="1.45" ry="1.05" fill="#FDE047" transform="rotate(-18)" />
            <line x1="1.2" y1="0" x2="1.2" y2="-5" stroke="#FDE047" strokeWidth="0.8" />
          </g>
        </>
      );

    /* 14. MOUNTAIN HORSE: drifting alpine wind seeds, trail birds/stars & saddle brass glint */
    case "mountain_horse":
      return (
        <>
          <SkyStarsOrBirds night={night} x={-18} y={-33} />
          {/* Drifting mountain breeze pollen/seeds */}
          <circle cx="-16" cy="-6" r="0.85" fill="#FEF9C3" className="ld-breeze-1" />
          <circle cx="-8" cy="4" r="0.75" fill="#F8FAFC" className="ld-breeze-2" />
          <circle cx="-12" cy="-14" r="0.7" fill="#FEF08A" className="ld-breeze-3" />
          {/* Warm glint on ornate saddle & trail cairn */}
          <g transform="translate(9 -17) scale(0.46)">
            <path d={SPARKLE} fill="#FDE68A" className="ld-twinkle-1" />
          </g>
        </>
      );

    /* 15. SHEPHERD FLOCK: fluttering pasture butterflies (or fireflies) & soft alpine cloud */
    case "shepherd_flock":
      return (
        <>
          <g className="ld-cloud-slow">
            <path
              d="M-26 -27 H-12 A3 3 0 0 0 -13 -32.5 A4 4 0 0 0 -20.5 -33 A3 3 0 0 0 -26 -27 Z"
              fill={night ? "#475569" : "#FFFFFF"}
              opacity={night ? 0.55 : 0.82}
            />
          </g>
          {night ? (
            <>
              <circle cx="-8" cy="-14" r="0.9" fill="#FDE047" className="ld-firefly-1" />
              <circle cx="11" cy="-12" r="0.8" fill="#FEF08A" className="ld-firefly-2" />
              <g transform="translate(18 -31) scale(0.55)">
                <path d={SPARKLE} fill="#FFE58A" className="ld-twinkle-1" />
              </g>
            </>
          ) : (
            <>
              <Butterfly x={-6} y={-15} />
              <Butterfly x={13} y={-11} delay />
            </>
          )}
        </>
      );

    /* 16. LANTERN GAZEBO: breathing golden hanging-lantern glow, candle flicker & orbiting fireflies */
    case "lantern_gazebo":
      return (
        <>
          <defs>
            <radialGradient id={`${u}-lg`}>
              <stop offset="0" stopColor="#FFE066" stopOpacity={night ? 0.92 : 0.55} />
              <stop offset="0.45" stopColor="#FF922B" stopOpacity={night ? 0.45 : 0.2} />
              <stop offset="1" stopColor="#FF922B" stopOpacity="0" />
            </radialGradient>
          </defs>
          {/* Warm breathing lantern light centered on (-4.4, -18.0) */}
          <circle cx="-4.4" cy="-18.0" r="15" fill={`url(#${u}-lg)`} className="ld-lamp-glow" />
          <circle cx="-4.4" cy="-18.0" r="1.9" fill="#FFF9DB" className="ld-lamp" />
          {/* Orbiting moths / golden fireflies */}
          <circle cx="-11" cy="-16" r="0.85" fill="#FDE047" className="ld-firefly-1" />
          <circle cx="3" cy="-19" r="0.75" fill="#FEF08A" className="ld-firefly-2" />
          {night && (
            <g transform="translate(20 -33) scale(0.55)">
              <path d={SPARKLE} fill="#FFE58A" className="ld-twinkle-1" />
            </g>
          )}
        </>
      );

    default:
      return null;
  }
}

/* ------------------------------------------- fallback Shalbuzdag peak scene */

function ShalbuzdagVector({ night }: SceneProps) {
  const u = useUid("mt");
  const rays = sunRays(11, -15, 9, 12.4, 10.8);
  return (
    <>
      <defs>
        <radialGradient id={`${u}-glow`}>
          <stop offset="0" stopColor="#FFD27A" stopOpacity="0.9" />
          <stop offset="0.4" stopColor="#F04E37" stopOpacity="0.35" />
          <stop offset="1" stopColor="#F04E37" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${u}-lit`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={night ? "#3A4F80" : "#5D7AB8"} />
          <stop offset="1" stopColor={night ? "#1B2849" : "#2C3F6E"} />
        </linearGradient>
        <linearGradient id={`${u}-dark`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={night ? "#1B2849" : "#2C3F6E"} />
          <stop offset="1" stopColor={night ? "#0B1328" : "#16223F"} />
        </linearGradient>
        <linearGradient id={`${u}-snow`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={night ? "#E6ECF8" : "#FFFFFF"} />
          <stop offset="1" stopColor={night ? "#A8B8D8" : "#DCE4F2"} />
        </linearGradient>
      </defs>

      {!night && (
        <>
          <circle cx="11" cy="-15" r="14" fill={`url(#${u}-glow)`} className="ld-sun-glow" />
          <g className="ld-rays">
            <path d={rays} stroke="#FFD27A" strokeWidth="0.9" strokeLinecap="round" opacity="0.75" />
          </g>
          <circle cx="11" cy="-15" r="6.4" fill="#FFC800" />
        </>
      )}

      <ellipse cx="0" cy="19" rx="30" ry="2.6" fill="#000" opacity="0.28" />
      <polygon points="-29,18 -7,-17 15,18" fill={`url(#${u}-dark)`} stroke="#0E1730" strokeWidth="0.8" strokeLinejoin="round" />
      <polygon points="-7,-17 15,18 -1,18 -3.5,7 -6,-1" fill={`url(#${u}-lit)`} />
      <polygon points="-7,-17 -13.6,-6.5 -10.5,-7.8 -8.5,-4.5 -6,-7.6 -3,-5 -0.7,-7" fill={`url(#${u}-snow)`} />
      <polygon points="2,18 16,-4 30,18" fill={`url(#${u}-dark)`} stroke="#0B132B" strokeWidth="0.8" strokeLinejoin="round" />
      <polygon points="16,-4 30,18 20,18 18,8" fill={`url(#${u}-lit)`} opacity="0.85" />
      <polygon points="16,-4 11.5,3 13.5,2 15,4.5 17,2 18.8,3.6 20.5,3" fill={`url(#${u}-snow)`} />
      <SoaringEagle x={-13} y={-24} night={night} />
    </>
  );
}
