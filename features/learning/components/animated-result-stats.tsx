'use client';

import { useEffect, useState } from 'react';
import { Check, Target } from 'lucide-react';

interface AnimatedResultStatsProps {
  xpEarned?: number;
  score: number;
  correct: number;
  total: number;
}

export function AnimatedResultStats({
  score,
  correct,
  total,
}: AnimatedResultStatsProps) {
  const [displayScore, setDisplayScore] = useState(0);

  useEffect(() => {
    const durationMs = 550;
    const startTime = performance.now();
    let frameId = 0;

    function tick(now: number) {
      const elapsed = Math.min(1, (now - startTime) / durationMs);
      const eased = 1 - Math.pow(1 - elapsed, 3);
      setDisplayScore(Math.round(score * eased));

      if (elapsed < 1) {
        frameId = requestAnimationFrame(tick);
      }
    }

    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [score]);

  return (
    <div className="grid grid-cols-2 gap-3">
      {/* Accuracy Box */}
      <div className="animate-duo-pop overflow-hidden rounded-2xl border-2 border-b-4 border-[#B92B1C] bg-primary">
        <p className="py-1.5 text-center text-[11px] font-black uppercase tracking-wider text-[#F8FAFC]">
          ТОЧНОСТЬ
        </p>
        <div className="flex items-center justify-center gap-1.5 rounded-xl bg-background py-3 text-lg font-black tabular-nums text-primary">
          <Target className="h-5 w-5 text-primary" />
          <span>{displayScore}%</span>
        </div>
      </div>

      {/* Correct Answers Box */}
      <div className="animate-duo-pop overflow-hidden rounded-2xl border-2 border-b-4 border-border bg-secondary">
        <p className="py-1.5 text-center text-[11px] font-black uppercase tracking-wider text-foreground">
          ВЕРНО
        </p>
        <div className="flex items-center justify-center gap-1.5 rounded-xl bg-background py-3 text-lg font-black tabular-nums text-foreground">
          <Check className="h-5 w-5 stroke-[3] text-primary" />
          <span>
            {correct}/{total}
          </span>
        </div>
      </div>
    </div>
  );
}
