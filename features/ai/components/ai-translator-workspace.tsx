'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowLeftRight, ArrowUpLeft, Check, Copy, X } from 'lucide-react';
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
  stats: SerializedLezgiMlModel['stats'];
}

export function AiTranslatorWorkspace({ stats }: AiTranslatorWorkspaceProps) {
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
    <div className="space-y-4">
      {/* Language Direction Bar */}
      <div className="grid h-11 grid-cols-[1fr_auto_1fr] items-center rounded-2xl border border-border bg-card px-2">
        <span className="text-center text-xs font-bold tracking-wide text-primary">
          {sourceLabel}
        </span>

        <button
          type="button"
          onClick={handleSwapDirection}
          aria-label="Поменять языки местами"
          title="Поменять языки местами"
          className="flex h-8 w-8 items-center justify-center rounded-xl text-muted-foreground transition-all duration-200 hover:bg-secondary hover:text-foreground active:scale-95"
        >
          <ArrowLeftRight className="h-4 w-4" />
        </button>

        <span className="text-center text-xs font-bold tracking-wide text-primary">
          {targetLabel}
        </span>
      </div>

      {/* Main ML Input / Output Card */}
      <div className="overflow-hidden rounded-2xl border border-border bg-card">
        <div className="p-4">
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-[11px] font-semibold text-primary">
              {sourceLabel}
            </span>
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
                className="flex h-6 w-6 items-center justify-center rounded-full bg-secondary text-muted-foreground transition-colors hover:text-foreground"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <textarea
            ref={textareaRef}
            rows={2}
            value={queryText}
            onChange={(e) => setQueryText(e.target.value)}
            placeholder="Введите слово или составную фразу"
            className="w-full resize-none bg-transparent text-lg font-bold leading-snug text-foreground placeholder:font-medium placeholder:text-muted-foreground/55 focus:outline-none"
          />

          {direction === 'lez_to_ru' && (
            <div className="mt-2 flex flex-wrap items-center gap-1 border-t border-border/60 pt-2">
              {LEZGI_KEYS.map((ch) => (
                <button
                  key={ch}
                  type="button"
                  onClick={() => handleInsertChar(ch)}
                  className="h-7 min-w-[2rem] rounded-lg border border-border bg-secondary/60 px-2 text-xs font-bold text-foreground transition-colors hover:border-primary/50 hover:bg-secondary active:scale-95"
                >
                  {ch}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* ML Output Zone */}
        {trimmed.length > 0 && (
          <div className="border-t border-border bg-secondary/25 p-4">
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-semibold text-primary">
                  {targetLabel} · ML
                </span>
                {result && !loading && (
                  <span
                    className={cn(
                      'rounded-md px-1.5 py-0.5 text-[10px] font-bold tabular-nums',
                      result.confidence >= 80
                        ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                        : result.confidence >= 55
                          ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                          : 'bg-secondary text-muted-foreground'
                    )}
                  >
                    {result.confidence}%
                  </span>
                )}
              </div>

              {result?.translatedText && (
                <button
                  type="button"
                  onClick={() => handleCopy(result.translatedText)}
                  aria-label="Скопировать перевод"
                  title="Скопировать"
                  className="flex h-8 w-8 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                >
                  {copied ? (
                    <Check className="h-4 w-4 text-emerald-500" />
                  ) : (
                    <Copy className="h-4 w-4" />
                  )}
                </button>
              )}
            </div>

            {loading && !result ? (
              <p className="text-sm font-medium text-muted-foreground">
                Расчёт модели...
              </p>
            ) : result && result.translatedText ? (
              <div className="space-y-2">
                <p
                  className={cn(
                    'text-xl font-black leading-snug tracking-tight text-foreground transition-opacity',
                    loading && 'opacity-60'
                  )}
                >
                  {result.translatedText}
                </p>

                {result.transcriptionRu && (
                  <p className="text-xs font-medium text-muted-foreground">
                    {result.transcriptionRu}
                  </p>
                )}

                {result.unknownTokens.length > 0 && (
                  <p className="text-xs text-muted-foreground">
                    Нет в базе курса:{' '}
                    <span className="font-semibold text-foreground">
                      {result.unknownTokens.join(', ')}
                    </span>
                  </p>
                )}

                {/* Word-by-word model alignment weights */}
                {result.alignments.length > 1 && (
                  <div className="mt-2 border-t border-border/60 pt-2.5">
                    <p className="mb-1.5 text-[11px] font-semibold text-muted-foreground">
                      Выравнивание токенов
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {result.alignments.map((item, idx) => (
                        <span
                          key={`${item.sourceToken}-${idx}`}
                          className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2 py-1 text-[11px]"
                        >
                          <span className="text-muted-foreground">
                            {item.sourceToken}
                          </span>
                          <span className="text-muted-foreground/60">→</span>
                          <span className="font-bold text-foreground">
                            {item.targetToken ?? '—'}
                          </span>
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : null}
          </div>
        )}

        {/* Nearest corpus examples in 56-dim embedding space */}
        {trimmed.length > 0 && result && result.nearestExamples.length > 0 && (
          <div className="divide-y divide-border/60 border-t border-border">
            <div className="px-4 py-2 text-[11px] font-semibold text-muted-foreground">
              Ближайшие примеры из базы
            </div>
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
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="text-[11px] tabular-nums text-muted-foreground">
                      {ex.similarity}%
                    </span>
                    <ArrowUpLeft className="h-3.5 w-3.5 text-muted-foreground/70" />
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Quick Test Phrases when empty */}
      {trimmed.length === 0 && (
        <div className="space-y-1.5 pt-1">
          <span className="block px-1 text-[11px] font-semibold text-muted-foreground">
            Примеры составных фраз
          </span>
          <div className="divide-y divide-border/60 overflow-hidden rounded-2xl border border-border bg-card">
            {SAMPLE_QUERIES[direction].map((sample) => (
              <button
                key={sample}
                type="button"
                onClick={() => setQueryText(sample)}
                className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left text-xs font-semibold text-foreground transition-colors hover:bg-secondary/45"
              >
                <span className="truncate">{sample}</span>
                <ArrowUpLeft className="h-3.5 w-3.5 shrink-0 text-muted-foreground/70" />
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Compact Factual Model Info */}
      <p className="px-1 text-[11px] leading-relaxed text-muted-foreground">
        Модель обучена только на базе курса ({stats.totalPairs} пар,{' '}
        {stats.dictionaryWords} слов словаря, эмбеддинги {stats.embeddingDim}d +
        IBM Model 1). Слова вне базы не выдумываются.
      </p>
    </div>
  );
}
