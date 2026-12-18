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
    <div className="mx-auto w-full max-w-4xl space-y-4">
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

      {/* Main ML Input / Output Card (stacked on mobile, 2-column side-by-side on desktop) */}
      <div className="overflow-hidden rounded-2xl border border-border bg-card md:grid md:grid-cols-2 md:divide-x md:divide-border">
        <div className="flex flex-col p-4 md:p-5">
          <div className="mb-2 flex h-7 items-center justify-between">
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
            placeholder="Введите слово или фразу"
            className="w-full resize-none bg-transparent text-lg font-bold leading-snug text-foreground placeholder:font-medium placeholder:text-muted-foreground/55 focus:outline-none"
          />

          {direction === 'lez_to_ru' && (
            <div className="mt-2 grid grid-cols-10 gap-1 border-t border-border/60 pt-2">
              {LEZGI_KEYS.map((ch) => (
                <button
                  key={ch}
                  type="button"
                  onClick={() => handleInsertChar(ch)}
                  className="flex h-7 min-w-0 items-center justify-center whitespace-nowrap rounded-lg border border-border bg-secondary/60 px-0 text-[11px] font-semibold text-foreground transition-colors hover:border-primary/50 hover:bg-secondary active:scale-95"
                >
                  {ch}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* ML Output Zone */}
        <div
          className={cn(
            'border-t border-border bg-secondary/25 p-4 md:border-t-0 md:p-5',
            trimmed.length === 0 && 'hidden md:flex md:flex-col md:justify-between'
          )}
        >
          {trimmed.length === 0 ? (
            <div className="space-y-2">
              <div className="mb-2 flex h-7 items-center justify-between">
                <span className="text-[11px] font-semibold text-primary">
                  {targetLabel}
                </span>
              </div>
              <p className="text-lg font-medium text-muted-foreground/50">
                Перевод появится здесь
              </p>
            </div>
          ) : (
          <>
            <div className="mb-2 flex h-7 items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-semibold text-primary">
                  {targetLabel}
                </span>
                {result && !loading && result.confidence >= 80 && (
                  <span className="rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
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
                Переводим...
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
                    Не найдено:{' '}
                    <span className="font-semibold text-foreground">
                      {result.unknownTokens.join(', ')}
                    </span>
                  </p>
                )}

                {/* Word-by-word model alignment weights */}
                {result.alignments.length > 1 && (
                  <div className="mt-2 border-t border-border/60 pt-2.5">
                    <p className="mb-1.5 text-[11px] font-semibold text-muted-foreground">
                      По словам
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
                          <span className="text-muted-foreground/50">—</span>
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
          </>
          )}
        </div>

        {/* Nearest corpus examples in 56-dim embedding space */}
        {trimmed.length > 0 && result && result.nearestExamples.length > 0 && (
          <div className="divide-y divide-border/60 border-t border-border md:col-span-2">
            <div className="px-4 py-2 text-[11px] font-semibold text-muted-foreground">
              Похожие фразы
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
            Примеры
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
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
