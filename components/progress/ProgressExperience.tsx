"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Check, Flame, X } from "lucide-react";
import {
  buildCurrentWeekDays,
  getLocalDateString,
} from "@/lib/daily-activity";
import { type LearningProgress } from "./progress";
import "./progress.css";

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
      const fraction = Math.min((now - start) / 850, 1);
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

export function LivingFlame() {
  return (
    <svg className="progress-flame" viewBox="0 0 100 120" aria-hidden="true">
      <path
        d="M22 103Q50 114 78 103"
        stroke="var(--profile-line)"
        strokeWidth="3"
        fill="none"
      />
      <path
        className="progress-flame-outer"
        d="M52 8C60 37 82 43 80 72C78 95 66 103 50 103C25 103 15 85 20 67C22 57 31 43 37 35C33 53 44 57 44 45C46 33 55 28 52 8Z"
      />
      <path
        className="progress-flame-middle"
        d="M52 39C55 57 69 61 66 79C64 96 42 105 32 87C26 73 40 66 43 55C43 66 48 68 49 59Z"
      />
      <path
        className="progress-flame-inner"
        d="M51 69C52 79 62 82 57 94C54 103 41 100 41 91C41 84 49 78 51 69Z"
      />
      <circle className="progress-ember" cx="30" cy="34" r="1.6" />
      <circle className="progress-ember second" cx="70" cy="28" r="1.2" />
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
        className="progress-window"
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <button
          ref={close}
          className="btn dialog-close"
          type="button"
          onClick={onClose}
          aria-label="Закрыть окно"
        >
          <X />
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
    <div className="progress-week" aria-label="Неделя занятий">
      {days.map((day) => {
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
            className={`week-day ${!day.isToday && day.isDone ? "week-done" : ""} ${day.isToday ? `week-today ${day.isDone ? "week-lit" : ""}` : ""}`}
            aria-label={`${day.label}: ${statusLabel}`}
          >
            <span>{day.label}</span>
            <span className="week-mark">
              {!day.isToday && day.isDone ? (
                <Check />
              ) : day.isToday ? (
                <Flame />
              ) : (
                <span>·</span>
              )}
            </span>
            <b>{day.isToday ? "сегодня" : "\u00a0"}</b>
          </div>
        );
      })}
    </div>
  );
}

/**
 * Controlled Streak modal window used directly by the main site header chip.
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

  return (
    <ProgressDialog title="Серия дней" onClose={onClose}>
      <LivingFlame />
      <div className="progress-number">
        <AnimatedNumber value={progress.streak} />
        <small>дней подряд</small>
      </div>
      <h2>Серия дней</h2>
      <p>
        {progress.practicedToday
          ? "Сегодня занятие засчитано."
          : "Пройдите один урок сегодня, чтобы продолжить серию."}
      </p>
      <StreakWeekRow
        streak={progress.streak}
        practicedToday={progress.practicedToday}
        todayDateStr={progress.todayDateStr}
        activeDates={progress.activeDates}
      />
    </ProgressDialog>
  );
}
