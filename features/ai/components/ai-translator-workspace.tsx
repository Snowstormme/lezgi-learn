'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowLeftRight, Check, Copy, X } from 'lucide-react';
import { translateWithMlAction } from '@/features/ai/actions';
import type {
  MlDirection,
  MlTranslationOutput,
  SerializedLezgiMlModel,
} from '@/features/ai/ml-types';
import { cn } from '@/lib/utils';

const LEZGI_KEYS = ['Ӏ', 'кӀ', 'пӀ', 'тӀ', 'цӀ', 'чӀ', 'гъ', 'къ', 'хъ', 'уь'];

const SAMPLE_QUERIES: Record<MlDirection, string[]> = {
  ru_to_lez: [
    'Мой старший брат дома',
    'Холодная вода и тёплый хлеб',
    'Где наша школа?',
    'Добрый вечер, дорогой друг!',
  ],
  lez_to_ru: [
    'Зи чӀехи стха кӀвале',
    'Мекьи яд, чими фу',
    'Ви кӀвалахар гьикӀ я?',
    'Салам, играми дуст!',
  ],
};

interface AiTranslatorWorkspaceProps {
  stats?: SerializedLezgiMlModel['stats'];
}

export function AiTranslatorWorkspace({
  stats: _stats,
}: AiTranslatorWorkspaceProps) {
  const [direction, setDirection] = useState<MlDirection>('ru_to_lez');
  const [queryText, setQueryText] = useState('');
  const [result, setResult] = useState<MlTranslationOutput | null>(null);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const reqCounterRef = useRef(0);

  const trimmed = queryText.trim();

  useEffect(() => {
    if (!trimmed) {
      setResult(null);
      setLoading(false);
      return;
    }

    const reqId = ++reqCounterRef.current;
    setLoading(true);

    const timer = window.setTimeout(async () => {
      const res = await translateWithMlAction({
        queryText: trimmed,
        direction,
      });
      if (reqId !== reqCounterRef.current) return;
      setLoading(false);
      if (res.ok) {
        setResult(res.data);
      }
    }, 140);

    return () => window.clearTimeout(timer);
  }, [trimmed, direction]);

  function handleSwapDirection() {
    const nextDir: MlDirection = direction === 'ru_to_lez' ? 'lez_to_ru' : 'ru_to_lez';
    const nextQuery =
      result && result.unknownTokens.length === 0 && result.translatedText
        ? result.translatedText
        : '';
    setDirection(nextDir);
    setQueryText(nextQuery);
    setCopied(false);
  }

  function handleInsertChar(chars: string) {
    const el = textareaRef.current;
    if (!el) {
      setQueryText((prev) => prev + chars);
      return;
    }
    const start = el.selectionStart ?? queryText.length;
    const end = el.selectionEnd ?? queryText.length;
    const next = queryText.slice(0, start) + chars + queryText.slice(end);
    setQueryText(next);
    window.requestAnimationFrame(() => {
      el.focus();
      const pos = start + chars.length;
      el.setSelectionRange(pos, pos);
    });
  }

  async function handleCopy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Ignore clipboard failure
    }
  }

  const sourceLabel = direction === 'ru_to_lez' ? 'Русский' : 'Лезгинский';
  const targetLabel = direction === 'ru_to_lez' ? 'Лезгинский' : 'Русский';

  return (
    <div className="mx-auto w-full max-w-5xl space-y-5">
      {/* Unified Apple / Google Translate Style Split Card */}
      <div className="overflow-hidden rounded-3xl border border-border/80 bg-card shadow-[0_10px_34px_-16px_rgba(15,23,42,0.18)] dark:shadow-[0_14px_38px_-14px_rgba(0,0,0,0.55)]">
        {/* Integrated Language Header Bar (zero duplicate labels) */}
        <div className="relative grid grid-cols-[1fr_auto_1fr] items-center border-b border-border/70 bg-secondary/20 px-3 py-2 md:px-5 md:py-2.5">
          <div className="flex items-center justify-between pr-2">
            <button
              type="button"
              onClick={() => {
                if (direction !== 'ru_to_lez') handleSwapDirection();
              }}
              className="inline-flex items-center gap-2 rounded-xl px-2.5 py-1.5 text-sm font-bold tracking-tight text-foreground transition-colors hover:bg-secondary/70"
            >
              <span className="h-2 w-2 rounded-full bg-primary" aria-hidden="true" />
              <span>{sourceLabel}</span>
            </button>

            {queryText.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setQueryText('');
                  setResult(null);
                  setCopied(false);
                  textareaRef.current?.focus();
                }}
                aria-label="Очистить текст"
                title="Очистить"
                className="flex h-7 w-7 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={handleSwapDirection}
            aria-label="Поменять языки местами"
            title="Поменять языки местами"
            className="flex h-9 w-9 items-center justify-center rounded-full border border-border/80 bg-card text-foreground shadow-sm transition-all duration-200 hover:border-primary/50 hover:text-primary active:scale-95"
          >
            <ArrowLeftRight className="h-4 w-4" />
          </button>

          <div className="flex items-center justify-between pl-2 md:pl-4">
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-1.5 text-sm font-bold tracking-tight text-primary">
                {targetLabel}
              </span>
              {result && !loading && result.confidence >= 80 && (
                <span className="rounded-full bg-emerald-500/14 px-2 py-0.5 text-[11px] font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                  {result.confidence}%
                </span>
              )}
            </div>

            {result?.translatedText && (
              <button
                type="button"
                onClick={() => handleCopy(result.translatedText)}
                aria-label="Скопировать перевод"
                title="Скопировать перевод"
                className="inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-xs font-semibold text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-500" />
                    <span className="hidden text-emerald-600 dark:text-emerald-400 sm:inline">
                      Скопировано
                    </span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Копировать</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>

        {/* Dual Translation Panes */}
        <div className="md:grid md:grid-cols-2 md:divide-x md:divide-border/70">
          {/* Source Pane */}
          <div className="flex flex-col justify-between p-4 md:min-h-[220px] md:p-6">
            <textarea
              ref={textareaRef}
              rows={3}
              value={queryText}
              onChange={(e) => setQueryText(e.target.value)}
              placeholder="Введите слово или фразу…"
              aria-label={`Текст (${sourceLabel})`}
              className="w-full flex-1 resize-none bg-transparent text-lg font-semibold leading-relaxed text-foreground placeholder:font-medium placeholder:text-muted-foreground/45 focus:outline-none md:min-h-[130px] md:text-[22px]"
            />

            <div className="mt-3 space-y-2.5">
              {direction === 'lez_to_ru' && (
                <div className="grid grid-cols-10 gap-1 border-t border-border/50 pt-2.5">
                  {LEZGI_KEYS.map((ch) => (
                    <button
                      key={ch}
                      type="button"
                      onClick={() => handleInsertChar(ch)}
                      className="flex h-8 min-w-0 items-center justify-center whitespace-nowrap rounded-lg border border-border/80 bg-secondary/55 px-0 text-xs font-semibold text-foreground transition-colors hover:border-primary/50 hover:bg-secondary active:scale-95"
                    >
                      {ch}
                    </button>
                  ))}
                </div>
              )}

              <div className="flex items-center justify-between text-[11px] font-medium text-muted-foreground/70">
                <span>
                  {direction === 'lez_to_ru'
                    ? 'Лезгинская клавиатура: палочка Ӏ и диграфы'
                    : 'Поддерживаются слова, фразы и числа 1–1000'}
                </span>
                <span className="tabular-nums">{queryText.length}</span>
              </div>
            </div>
          </div>

          {/* Target Output Pane */}
          <div
            className={cn(
              'flex flex-col justify-between border-t border-border/70 bg-secondary/15 p-4 md:min-h-[220px] md:border-t-0 md:p-6',
              trimmed.length === 0 && 'hidden md:flex'
            )}
          >
            {trimmed.length === 0 ? (
              <div className="flex flex-1 items-start">
                <p className="text-lg font-medium text-muted-foreground/40 md:text-[22px]">
                  Перевод появится здесь
                </p>
              </div>
            ) : loading && !result ? (
              <div className="flex flex-1 items-start">
                <p className="animate-pulse text-base font-medium text-muted-foreground">
                  Переводим…
                </p>
              </div>
            ) : result && result.translatedText ? (
              <div className="space-y-3">
                <p
                  className={cn(
                    'text-xl font-bold leading-snug tracking-tight text-foreground transition-opacity md:text-[24px]',
                    loading && 'opacity-60'
                  )}
                >
                  {result.translatedText}
                </p>

                {result.transcriptionRu && (
                  <p className="inline-block rounded-lg bg-secondary/70 px-2.5 py-1 text-xs font-medium text-muted-foreground">
                    [{result.transcriptionRu}]
                  </p>
                )}

                {result.unknownTokens.length > 0 && (
                  <p className="text-xs text-muted-foreground">
                    Не найдено в базе:{' '}
                    <span className="font-semibold text-foreground">
                      {result.unknownTokens.join(', ')}
                    </span>
                  </p>
                )}
              </div>
            ) : null}
          </div>
        </div>
      </div>

      {/* Supporting Details: Word-by-Word & Corpus Examples (side-by-side on desktop) */}
      {trimmed.length > 0 &&
        result &&
        (result.alignments.length > 1 || result.nearestExamples.length > 0) && (
          <div
            className={cn(
              'grid grid-cols-1 gap-4',
              result.alignments.length > 1 &&
                result.nearestExamples.length > 0 &&
                'md:grid-cols-2'
            )}
          >
            {result.alignments.length > 1 && (
              <section className="rounded-2xl border border-border/80 bg-card p-4 shadow-sm">
                <h2 className="mb-3 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Разбор по словам
                </h2>
                <div className="flex flex-wrap gap-2">
                  {result.alignments.map((item, idx) => (
                    <span
                      key={`${item.sourceToken}-${idx}`}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-border/70 bg-secondary/35 px-2.5 py-1.5 text-xs"
                    >
                      <span className="text-muted-foreground">
                        {item.sourceToken}
                      </span>
                      <span className="text-muted-foreground/45">·</span>
                      <span className="font-bold text-foreground">
                        {item.targetToken ?? '—'}
                      </span>
                    </span>
                  ))}
                </div>
              </section>
            )}

            {result.nearestExamples.length > 0 && (
              <section className="overflow-hidden rounded-2xl border border-border/80 bg-card shadow-sm">
                <div className="border-b border-border/60 px-4 py-3">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    Похожие фразы
                  </h2>
                </div>
                <div className="divide-y divide-border/60">
                  {result.nearestExamples.map((ex) => {
                    const src = direction === 'ru_to_lez' ? ex.ru : ex.lez;
                    const tgt = direction === 'ru_to_lez' ? ex.lez : ex.ru;
                    return (
                      <button
                        key={`${ex.ru}-${ex.lez}`}
                        type="button"
                        onClick={() => setQueryText(src)}
                        className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors hover:bg-secondary/45"
                      >
                        <div className="min-w-0 flex-1">
                          <span className="block truncate text-xs font-bold text-foreground">
                            {src}
                          </span>
                          <span className="block truncate text-xs text-muted-foreground">
                            {tgt}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}
          </div>
        )}

      {/* Quick Phrase Grid when empty (2x2 on desktop) */}
      {trimmed.length === 0 && (
        <div className="space-y-2.5 pt-1">
          <span className="block px-1 text-xs font-bold uppercase tracking-wider text-muted-foreground">
            Попробуйте перевести
          </span>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {SAMPLE_QUERIES[direction].map((sample) => (
              <button
                key={sample}
                type="button"
                onClick={() => setQueryText(sample)}
                className="group flex items-center justify-between gap-3 rounded-2xl border border-border/80 bg-card px-4 py-3.5 text-left text-sm font-semibold text-foreground shadow-sm transition-all hover:border-primary/45 hover:bg-secondary/35 active:scale-[0.99]"
              >
                <span className="truncate">{sample}</span>
                <span className="shrink-0 text-[11px] font-bold text-primary opacity-0 transition-opacity group-hover:opacity-100">
                  Перевести
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
