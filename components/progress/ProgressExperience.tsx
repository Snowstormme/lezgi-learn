"use client";

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ArrowRight, Check, Flame, RotateCcw, Target, Trophy, X, Zap } from "lucide-react";
import { Link } from "@/lib/i18n/routing";
import {
  buildCurrentWeekDays,
  getLocalDateString,
} from "@/lib/daily-activity";
import {
  completeSampleLesson,
  SAMPLE_PROGRESS,
  type LearningProgress,
} from "./progress";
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

export function XpGoalBlock({ progress }: { progress: LearningProgress }) {
  const clamped = Math.min(progress.todayXp, progress.goal);
  return (
    <div className="progress-goal">
      <div className="progress-goal-label">
        <span>Цель на сегодня</span>
        <strong>
          {clamped} / {progress.goal} XP
        </strong>
      </div>
      <progress aria-label="Опыт за сегодня" max={progress.goal} value={clamped} />
      <p>
        {progress.todayXp >= progress.goal
          ? "Готово! Сегодня ты сделал ещё один шаг."
          : `Ещё ${progress.goal - progress.todayXp} XP — и цель достигнута.`}
      </p>
    </div>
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
 * Controlled XP & Streak modal windows used directly by the main site header chips
 * (connected to the learner's real XP and streak data).
 */
export function ProgressStatDialogs({
  openWindow,
  onClose,
  progress,
  progressHref = "/progress",
}: {
  openWindow: "xp" | "streak" | null;
  onClose: () => void;
  progress: LearningProgress;
  progressHref?: string;
}) {
  if (!openWindow) return null;

  return (
    <ProgressDialog
      title={openWindow === "xp" ? "Твой опыт" : "Твой огонь"}
      onClose={onClose}
    >
      {openWindow === "xp" && (
        <>
          <span className="section-kicker">КАЖДОЕ СЛОВО В СЧЁТ</span>
          <div className="xp-emblem">
            <Zap />
          </div>
          <h2>Твой опыт</h2>
          <div className="progress-number">
            <AnimatedNumber value={progress.xp} />
            <small>очков опыта за весь путь</small>
          </div>
          <XpGoalBlock progress={progress} />
          <p>Не обязательно быстрее. Главное — продолжать.</p>
          <div className="progress-window-footer">
            <Link
              className="progress-link"
              href={progressHref}
              onClick={onClose}
            >
              Результат урока <span aria-hidden="true">↗</span>
            </Link>
          </div>
        </>
      )}

      {openWindow === "streak" && (
        <>
          <span className="section-kicker">МАЛЕНЬКИЙ ШАГ. КАЖДЫЙ ДЕНЬ.</span>
          <LivingFlame />
          <div className="progress-number">
            <AnimatedNumber value={progress.streak} />
            <small>дней подряд</small>
          </div>
          <h2>Твой огонь</h2>
          <p>
            {progress.practicedToday
              ? "Сегодня огонь уже зажжён. Отличная работа!"
              : "Один урок сегодня — и огонь продолжит жить."}
          </p>
          <StreakWeekRow
            streak={progress.streak}
            practicedToday={progress.practicedToday}
            todayDateStr={progress.todayDateStr}
            activeDates={progress.activeDates}
          />
          <p>Несколько уроков в один день — всё ещё один день серии.</p>
          <div className="progress-window-footer">
            <Link
              className="progress-link"
              href={progressHref}
              onClick={onClose}
            >
              Результат урока <span aria-hidden="true">↗</span>
            </Link>
          </div>
        </>
      )}
    </ProgressDialog>
  );
}

export function ProgressExperience({
  showLesson = false,
  progressHref = "/progress",
  initialProgress = SAMPLE_PROGRESS,
}: {
  showLesson?: boolean;
  progressHref?: string;
  initialProgress?: LearningProgress;
}) {
  const [progress, setProgress] = useState(initialProgress);
  const [windowName, setWindowName] = useState<"xp" | "streak" | "result" | null>(
    null,
  );
  const [result, setResult] = useState<ReturnType<
    typeof completeSampleLesson
  > | null>(null);
  const [flight, setFlight] = useState<CSSProperties | null>(null);
  const [received, setReceived] = useState(false);
  const [toast, setToast] = useState("");
  const xpButton = useRef<HTMLButtonElement>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const onCloseRef = useRef(() => setWindowName(null));

  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  const finishLesson = () => {
    setResult(completeSampleLesson(progress));
    setWindowName("result");
  };

  const collectReward = () => {
    if (!result) return;
    const destination = xpButton.current?.getBoundingClientRect();
    const origin = document
      .querySelector(".result-metrics")
      ?.getBoundingClientRect();
    if (
      destination &&
      origin &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      const x = origin.left + origin.width / 4;
      const y = origin.top + origin.height / 2;
      setFlight({
        left: x,
        top: y,
        "--flight-x": `${destination.left + destination.width / 2 - x}px`,
        "--flight-y": `${destination.top + destination.height / 2 - y}px`,
      } as CSSProperties);
    }
    setProgress(result.progress);
    setWindowName(null);
    setReceived(true);
    setToast(
      result.goalReached
        ? "Цель дня достигнута · 50 XP"
        : result.streakAdded
          ? "Сегодняшний огонь зажжён"
          : `+${result.reward} XP в твою копилку`,
    );
    timers.current.push(
      setTimeout(() => {
        setFlight(null);
        setReceived(false);
      }, 1000),
    );
    timers.current.push(setTimeout(() => setToast(""), 3500));
  };

  const reset = () => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
    setProgress(initialProgress);
    setResult(null);
    setToast("");
    setFlight(null);
    setReceived(false);
  };

  return (
    <section className="progress-experience" aria-label="Опыт и серия занятий">
      <div className="progress-toolbar">
        <button
          ref={xpButton}
          className={`btn progress-chip ${received ? "chip-reward" : ""}`}
          onClick={() => setWindowName("xp")}
          type="button"
          aria-label={`Опыт: ${progress.xp} XP`}
        >
          <Zap />
          <AnimatedNumber value={progress.xp} />
          <small>XP</small>
        </button>
        <button
          className="btn progress-chip streak-chip"
          onClick={() => setWindowName("streak")}
          type="button"
          aria-label={`Серия: ${progress.streak} дней`}
        >
          <Flame />
          <AnimatedNumber value={progress.streak} />
          <small>дней</small>
        </button>
        {!showLesson && (
          <Link className="progress-link" href={progressHref}>
            Результат урока <span aria-hidden="true">↗</span>
          </Link>
        )}
      </div>

      {showLesson && (
        <div className="lesson-preview">
          <span className="section-kicker">ПРИВЕТСТВИЯ · УРОК 01</span>
          <h2>Ещё один шаг к общению.</h2>
          <p>Пример завершённого урока</p>
          <div className="lesson-summary">
            <span>
              <Check />
              10 ответов
            </span>
            <span>
              <Target />
              100% точность
            </span>
            <span>
              <Zap />
              20 XP
            </span>
          </div>
          <button
            type="button"
            className="btn lesson-complete"
            onClick={finishLesson}
          >
            Завершить пример урока <ArrowRight />
          </button>
          <button type="button" className="btn progress-reset" onClick={reset}>
            <RotateCcw />
            Начать пример заново
          </button>
        </div>
      )}

      {windowName && (
        <ProgressDialog
          title={
            windowName === "xp"
              ? "Твой опыт"
              : windowName === "streak"
                ? "Твой огонь"
                : "Урок завершён"
          }
          onClose={onCloseRef.current}
        >
          {windowName === "xp" && (
            <>
              <span className="section-kicker">КАЖДОЕ СЛОВО В СЧЁТ</span>
              <div className="xp-emblem">
                <Zap />
              </div>
              <h2>Твой опыт</h2>
              <div className="progress-number">
                <AnimatedNumber value={progress.xp} />
                <small>очков опыта за весь путь</small>
              </div>
              <XpGoalBlock progress={progress} />
              <p>Не обязательно быстрее. Главное — продолжать.</p>
            </>
          )}

          {windowName === "streak" && (
            <>
              <span className="section-kicker">
                МАЛЕНЬКИЙ ШАГ. КАЖДЫЙ ДЕНЬ.
              </span>
              <LivingFlame />
              <div className="progress-number">
                <AnimatedNumber value={progress.streak} />
                <small>дней подряд</small>
              </div>
              <h2>Твой огонь</h2>
              <p>
                {progress.practicedToday
                  ? "Сегодня огонь уже зажжён. Отличная работа!"
                  : "Один урок сегодня — и огонь продолжит жить."}
              </p>
              <StreakWeekRow
                streak={progress.streak}
                practicedToday={progress.practicedToday}
                todayDateStr={progress.todayDateStr}
                activeDates={progress.activeDates}
              />
              <p>Несколько уроков в один день — всё ещё один день серии.</p>
            </>
          )}

          {windowName === "result" && result && (
            <>
              <span className="section-kicker">ПРИВЕТСТВИЯ · УРОК 01</span>
              <div className="xp-emblem result-emblem">
                <Check />
              </div>
              <h2>Слово за словом — вперёд.</h2>
              <p>Урок завершён. Ты отлично справился!</p>
              <div className="result-metrics">
                <div>
                  <strong>+{result.reward}</strong>
                  <span>очков опыта</span>
                </div>
                <div>
                  <strong>100%</strong>
                  <span>точность</span>
                </div>
              </div>
              {result.streakAdded && (
                <div className="result-event">
                  <Flame />
                  <div>
                    <strong>{result.progress.streak} дней подряд</strong>
                    <span>Сегодняшний огонь зажжён</span>
                  </div>
                </div>
              )}
              {result.goalReached && (
                <div className="result-event goal-event">
                  <Trophy />
                  <div>
                    <strong>Цель дня достигнута</strong>
                    <span>50 XP — маленькая победа сегодня</span>
                  </div>
                </div>
              )}
              <button
                type="button"
                className="btn lesson-complete"
                onClick={collectReward}
              >
                Забрать {result.reward} XP <ArrowRight />
              </button>
            </>
          )}
        </ProgressDialog>
      )}

      {flight && (
        <span className="xp-flight" style={flight} aria-hidden="true">
          +20 XP
        </span>
      )}
      <span className={toast ? "progress-toast" : ""} role="status">
        {toast}
      </span>
    </section>
  );
}
