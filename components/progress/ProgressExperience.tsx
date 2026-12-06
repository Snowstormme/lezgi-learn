"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Check, Flame, Trophy, X } from "lucide-react";
import { Link } from "@/lib/i18n/routing";
import {
  buildCurrentWeekDays,
  getLocalDateString,
} from "@/lib/daily-activity";
import { type LearningProgress } from "./progress";
import "./progress.css";

function pluralizeDays(n: number): string {
  const abs = Math.abs(n) % 100;
  const last = abs % 10;
  if (abs >= 11 && abs <= 19) return "дней";
  if (last === 1) return "день";
  if (last >= 2 && last <= 4) return "дня";
  return "дней";
}

function getNextStreakMilestone(streak: number): number {
  const milestones = [3, 7, 14, 30, 50, 100, 365];
  for (const m of milestones) {
    if (streak < m) return m;
  }
  return Math.ceil((streak + 1) / 100) * 100;
}

export function AnimatedNumber({ value }: { value: number }) {
  const [display, setDisplay] = useState(value);
  const previous = useRef(value);
  useEffect(() => {
    const from = previous.current;
    previous.current = value;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setDisplay(value);
      return;
    }
    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const fraction = Math.min((now - start) / 700, 1);
      setDisplay(
        Math.round(from + (value - from) * (1 - Math.pow(1 - fraction, 3))),
      );
      if (fraction < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return <span aria-hidden="true">{display.toLocaleString("ru-RU")}</span>;
}

export function LivingFlame({ active = true }: { active?: boolean }) {
  return (
    <svg
      className={`duo-streak-flame ${active ? "is-lit" : "is-dim"}`}
      viewBox="0 0 112 128"
      aria-hidden="true"
    >
      {/* Outer Duolingo silhouette */}
      <path
        className="duo-flame-outer"
        d="M58 6C62 28 84 36 92 58C99 78 90 105 68 115C58 119 45 119 35 113C17 103 11 81 18 61C22 49 30 39 36 30C35 42 41 47 45 43C48 39 46 21 58 6Z"
      />
      {/* Warm mid flame */}
      <path
        className="duo-flame-mid"
        d="M57 38C63 53 77 61 77 79C77 96 64 109 49 108C35 107 27 94 30 79C32 69 39 62 44 55C45 63 50 65 53 60C56 55 55 46 57 38Z"
      />
      {/* Bright golden core */}
      <path
        className="duo-flame-core"
        d="M55 68C59 77 65 82 64 92C63 101 55 106 48 104C41 102 38 94 41 86C43 79 51 74 55 68Z"
      />
      {/* Tactile Duolingo specular shine */}
      <ellipse
        className="duo-flame-shine"
        cx="38"
        cy="72"
        rx="4"
        ry="9"
        transform="rotate(-14 38 72)"
      />
    </svg>
  );
}

export function ProgressDialog({
  title,
  children,
  onClose,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!mounted) return;
    const opener =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    close.current?.focus();
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      if (event.key !== "Tab") return;
      const elements = panel.current?.querySelectorAll<HTMLElement>(
        'button:not(:disabled), a[href], [tabindex="0"]',
      );
      const first = elements?.[0];
      const last = elements?.[elements.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    document.addEventListener("keydown", handleKey);
    return () => {
      document.body.style.overflow = overflow;
      document.removeEventListener("keydown", handleKey);
      opener?.focus();
    };
  }, [mounted, onClose]);

  if (!mounted) return null;

  return createPortal(
    <div
      className="progress-overlay"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={panel}
        className="duo-streak-modal"
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <button
          ref={close}
          className="duo-streak-close"
          type="button"
          onClick={onClose}
          aria-label="Закрыть окно"
        >
          <X className="h-5 w-5 stroke-[2.6]" />
        </button>
        {children}
      </div>
    </div>,
    document.body,
  );
}

export function StreakWeekRow({
  streak,
  practicedToday,
  todayDateStr,
  activeDates = [],
}: {
  streak: number;
  practicedToday: boolean;
  todayDateStr?: string;
  activeDates?: string[];
}) {
  const resolvedToday =
    todayDateStr ??
    getLocalDateString(new Date(), new Date().getTimezoneOffset());
  const days = buildCurrentWeekDays({
    todayStr: resolvedToday,
    activeDates,
    streak,
    practicedToday,
  });

  return (
    <div className="duo-week-card" aria-label="Неделя занятий">
      <div className="duo-week-grid">
        {days.map((day, idx) => {
          const prevDone = idx > 0 && days[idx - 1]!.isDone;
          const nextDone = idx < days.length - 1 && days[idx + 1]!.isDone;
          const statusLabel = day.isDone
            ? "урок пройден"
            : day.isToday
              ? "сегодня, урок впереди"
              : day.isFuture
                ? "впереди"
                : "пропущен";

          return (
            <div
              key={day.dateStr}
              className={`duo-week-col ${day.isDone ? "is-done" : ""} ${day.isToday ? "is-today" : ""}`}
              aria-label={`${day.label}: ${statusLabel}`}
            >
              <span className="duo-week-label">{day.label}</span>
              <div className="duo-week-node-wrap">
                {/* Connected Duolingo orange bar between consecutive completed days */}
                {day.isDone && prevDone && (
                  <span className="duo-week-connector left" aria-hidden="true" />
                )}
                {day.isDone && nextDone && (
                  <span className="duo-week-connector right" aria-hidden="true" />
                )}
                <span className="duo-week-circle">
                  {day.isDone ? (
                    <Check className="h-4 w-4 stroke-[3.2]" />
                  ) : day.isToday ? (
                    <Flame className="h-4 w-4 stroke-[2.4]" />
                  ) : null}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Controlled Duolingo-style Streak modal window used by the main site header chip.
 */
export function ProgressStatDialogs({
  openWindow,
  onClose,
  progress,
}: {
  openWindow: "streak" | null;
  onClose: () => void;
  progress: LearningProgress;
}) {
  if (!openWindow) return null;

  const isLit = progress.practicedToday && progress.streak > 0;
  const nextMilestone = getNextStreakMilestone(progress.streak);
  const milestonePercent = Math.min(
    100,
    Math.round((progress.streak / nextMilestone) * 100),
  );
  const daysLeft = Math.max(0, nextMilestone - progress.streak);

  return (
    <ProgressDialog title="Ударный режим" onClose={onClose}>
      {/* Duolingo Hero Banner */}
      <div className={`duo-streak-hero ${isLit ? "is-lit" : "is-pending"}`}>
        <div className="duo-streak-hero-row">
          <div className="duo-streak-hero-text">
            <span className="duo-streak-kicker">УДАРНЫЙ РЕЖИМ</span>
            <div className="duo-streak-count">
              <AnimatedNumber value={progress.streak} />
            </div>
            <p className="duo-streak-unit">
              {pluralizeDays(progress.streak)} подряд
            </p>
          </div>
          <LivingFlame active={isLit || progress.streak > 0} />
        </div>
      </div>

      {/* Body */}
      <div className="duo-streak-body">
        <p className="duo-streak-status">
          {isLit
            ? "Отлично! Сегодняшний день уже в зачёте."
            : progress.streak > 0
              ? "Пройдите 1 урок сегодня, чтобы продлить ударный режим!"
              : "Пройдите первый урок сегодня, чтобы зажечь огонёк."}
        </p>

        <StreakWeekRow
          streak={progress.streak}
          practicedToday={progress.practicedToday}
          todayDateStr={progress.todayDateStr}
          activeDates={progress.activeDates}
        />

        {/* Duolingo Next Milestone Goal Card */}
        <div className="duo-milestone-card">
          <div className="duo-milestone-head">
            <span className="duo-milestone-title">
              <Trophy className="h-4 w-4 text-[#FF9600]" />
              Цель: {nextMilestone} {pluralizeDays(nextMilestone)}
            </span>
            <span className="duo-milestone-ratio">
              {progress.streak} / {nextMilestone}
            </span>
          </div>
          <div className="duo-milestone-track">
            <div
              className="duo-milestone-fill"
              style={{ width: `${Math.max(milestonePercent, progress.streak > 0 ? 8 : 0)}%` }}
            />
          </div>
          <p className="duo-milestone-sub">
            {daysLeft > 0
              ? `До следующей награды осталось ${daysLeft} ${pluralizeDays(daysLeft)}`
              : "Цель достигнута!"}
          </p>
        </div>

        {/* Duolingo 3D Tactile CTA */}
        {isLit ? (
          <button
            type="button"
            onClick={onClose}
            className="duo-streak-cta is-done"
          >
            ПРОДОЛЖИТЬ
          </button>
        ) : (
          <Link
            href="/learn"
            onClick={onClose}
            className="duo-streak-cta is-action"
          >
            ПРОДЛИТЬ СЕРИЮ
          </Link>
        )}
      </div>
    </ProgressDialog>
  );
}
