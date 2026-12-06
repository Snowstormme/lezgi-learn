'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  ArrowUpLeft,
  Check,
  Copy,
  Volume2,
  X,
} from 'lucide-react';
import type { DictionaryWordItem } from '@/features/dictionary/queries';
import type { PhrasebookEntry } from '@/features/phrasebook/queries';
import {
  runVerifiedFirstTranslation,
  type TranslationDirection,
} from '@/features/translation/engine';
import {
  normalizeLezgiInputForComparison,
  normalizeRussianForLookup,
} from '@/lib/lezgi-utils';
import { cn } from '@/lib/utils';

const RECENT_STORAGE_KEY = 'lezgi_translate_recent_v1';
const LEZGI_KEYS = ['Ӏ', 'кӀ', 'тӀ', 'чӀ', 'къ', 'гъ', 'хъ', 'уь'] as const;

const POS_SHORT: Record<string, string> = {
  noun: 'сущ.',
  verb: 'глаг.',
  adjective: 'прил.',
  pronoun: 'мест.',
  adverb: 'нар.',
  particle: 'част.',
  numeral: 'числ.',
  animal: 'животн.',
  phrase: 'фраза',
};

interface RecentItem {
  source: string;
  target: string;
  direction: TranslationDirection;
}

interface SuggestionCandidate {
  key: string;
  source: string;
  target: string;
  meta: string | null;
}

interface TranslatorWorkspaceProps {
  words: DictionaryWordItem[];
  phrases: PhrasebookEntry[];
}

export function TranslatorWorkspace({
  words,
  phrases,
}: TranslatorWorkspaceProps) {
  const [direction, setDirection] = useState<TranslationDirection>('ru_to_lez');
  const [queryText, setQueryText] = useState('');
  const [copied, setCopied] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [recent, setRecent] = useState<RecentItem[]>([]);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(RECENT_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as RecentItem[];
        if (Array.isArray(parsed)) {
          setRecent(parsed.slice(0, 6));
        }
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  // Auto-resize borderless textarea cleanly
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.max(56, Math.min(180, el.scrollHeight))}px`;
  }, [queryText]);

  const trimmed = queryText.trim();

  // Instant 0ms local lookup against our dictionary & verified phrasebook
  const result = useMemo(() => {
    if (!trimmed) return null;
    return runVerifiedFirstTranslation(trimmed, direction, phrases, words);
  }, [trimmed, direction, phrases, words]);

  // Matched dictionary entry metadata (part of speech, examples) when exact word matches
  const matchedWordMeta = useMemo(() => {
    if (!result?.isVerified || result.matchTier !== 'verified_word') return null;
    return words.find((w) => w.slug === result.matchedSlug) ?? null;
  }, [result, words]);

  // Live prefix/substring suggestions while typing
  const suggestions = useMemo<SuggestionCandidate[]>(() => {
    if (!trimmed) return [];

    const items: SuggestionCandidate[] = [];

    if (direction === 'ru_to_lez') {
      const q = normalizeRussianForLookup(trimmed);
      if (!q) return [];

      for (const w of words) {
        if (result?.isVerified && result.matchedSlug === w.slug) continue;
        const normFull = normalizeRussianForLookup(w.translation_ru);
        const variants = w.translation_ru
          .split(/[/,;()]/)
          .map((v) => normalizeRussianForLookup(v))
          .filter(Boolean);

        const starts =
          normFull.startsWith(q) || variants.some((v) => v.startsWith(q));
        const contains = !starts && normFull.includes(q);

        if (starts || contains) {
          items.push({
            key: `w-${w.slug}`,
            source: variants.find((v) => v.startsWith(q)) ?? w.translation_ru.split(/[/,;]/)[0].trim(),
            target: w.lemma_lez,
            meta: w.part_of_speech ? (POS_SHORT[w.part_of_speech] ?? null) : null,
          });
        }
        if (items.length >= 5) break;
      }

      if (items.length < 5) {
        for (const p of phrases) {
          if (result?.isVerified && result.matchedSlug === p.slug) continue;
          if (normalizeRussianForLookup(p.source_ru).includes(q)) {
            items.push({
              key: `p-${p.slug}`,
              source: p.source_ru,
              target: p.target_lez,
              meta: 'фраза',
            });
          }
          if (items.length >= 5) break;
        }
      }
    } else {
      const q = normalizeLezgiInputForComparison(trimmed);
      if (!q) return [];

      for (const w of words) {
        if (result?.isVerified && result.matchedSlug === w.slug) continue;
        const normLemma = normalizeLezgiInputForComparison(w.lemma_lez);
        if (normLemma.startsWith(q) || normLemma.includes(q)) {
          items.push({
            key: `w-${w.slug}`,
            source: w.lemma_lez,
            target: w.translation_ru,
            meta: w.part_of_speech ? (POS_SHORT[w.part_of_speech] ?? null) : null,
          });
        }
        if (items.length >= 5) break;
      }

      if (items.length < 5) {
        for (const p of phrases) {
          if (result?.isVerified && result.matchedSlug === p.slug) continue;
          if (normalizeLezgiInputForComparison(p.target_lez).includes(q)) {
            items.push({
              key: `p-${p.slug}`,
              source: p.target_lez,
              target: p.source_ru,
              meta: 'фраза',
            });
          }
          if (items.length >= 5) break;
        }
      }
    }

    return items.slice(0, 5);
  }, [trimmed, direction, words, phrases, result]);

  function saveRecentEntry(src: string, dst: string, dir: TranslationDirection) {
    setRecent((prev) => {
      const filtered = prev.filter(
        (item) => !(item.source === src && item.direction === dir)
      );
      const next = [{ source: src, target: dst, direction: dir }, ...filtered].slice(
        0,
        6
      );
      try {
        window.localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }

  // Save verified lookups after brief pause so history stays clean
  useEffect(() => {
    if (!result?.isVerified) return;
    const timer = window.setTimeout(() => {
      saveRecentEntry(result.queryText, result.translatedText, direction);
    }, 650);
    return () => window.clearTimeout(timer);
  }, [result, direction]);

  function handleSwapDirection() {
    const nextDir: TranslationDirection =
      direction === 'ru_to_lez' ? 'lez_to_ru' : 'ru_to_lez';
    const nextQuery = result?.isVerified ? result.translatedText : '';
    setDirection(nextDir);
    setQueryText(nextQuery);
    setCopied(false);
    textareaRef.current?.focus();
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

  function handleSpeak(lezText: string, transcription?: string | null) {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (speaking) {
      window.speechSynthesis.cancel();
      setSpeaking(false);
      return;
    }
    window.speechSynthesis.cancel();
    const spoken = (transcription || lezText)
      .replace(/Ӏ/g, '')
      .replace(/\u0301/g, '');
    const utterance = new SpeechSynthesisUtterance(spoken);
    utterance.lang = 'ru-RU';
    utterance.rate = 0.86;
    utterance.onstart = () => setSpeaking(true);
    utterance.onend = () => setSpeaking(false);
    utterance.onerror = () => setSpeaking(false);
    window.speechSynthesis.speak(utterance);
  }

  function clearRecent() {
    setRecent([]);
    try {
      window.localStorage.removeItem(RECENT_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  }

  const sourceLabel = direction === 'ru_to_lez' ? 'Русский' : 'Лезгинский';
  const targetLabel = direction === 'ru_to_lez' ? 'Лезгинский' : 'Русский';
  const lezTextForAudio = result?.isVerified
    ? direction === 'ru_to_lez'
      ? result.translatedText
      : result.queryText
    : null;

  return (
    <div className="space-y-4">
      {/* Symmetrical Language Switcher Bar */}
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

      {/* Unified Split Translation Sheet (Apple Translate / DeepL pattern) */}
      <div className="overflow-hidden rounded-2xl border border-border bg-card">
        {/* Source Input Zone */}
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

          {/* Subtle Lezgi Character Helper Row (only shown when typing Lezgi) */}
          {direction === 'lez_to_ru' && (
            <div className="mt-2 flex flex-wrap items-center gap-1 pt-2 border-t border-border/60">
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

        {/* Target Output Zone (visible as soon as user starts typing) */}
        {trimmed.length > 0 && result && (
          <div className="border-t border-border bg-secondary/25 p-4">
            <div className="mb-1.5 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-semibold text-primary">
                  {targetLabel}
                </span>
                {matchedWordMeta?.part_of_speech && (
                  <span className="text-[11px] text-muted-foreground">
                    · {POS_SHORT[matchedWordMeta.part_of_speech] ?? matchedWordMeta.part_of_speech}
                  </span>
                )}
              </div>

              {result.isVerified && (
                <div className="flex items-center gap-1">
                  {lezTextForAudio && (
                    <button
                      type="button"
                      onClick={() =>
                        handleSpeak(lezTextForAudio, result.transcriptionRu)
                      }
                      aria-label="Прослушать произношение"
                      title="Прослушать"
                      className={cn(
                        'flex h-8 w-8 items-center justify-center rounded-xl transition-colors',
                        speaking
                          ? 'bg-primary/15 text-primary'
                          : 'text-muted-foreground hover:bg-secondary hover:text-foreground'
                      )}
                    >
                      <Volume2 className="h-4 w-4" />
                    </button>
                  )}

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
                </div>
              )}
            </div>

            {result.isVerified ? (
              <div className="space-y-1.5">
                <p className="text-xl font-black leading-snug tracking-tight text-foreground">
                  {result.translatedText}
                </p>

                {result.transcriptionRu && (
                  <p className="text-xs font-medium text-muted-foreground">
                    {result.transcriptionRu}
                  </p>
                )}

                {result.contextNoteRu && (
                  <p className="pt-2 text-xs leading-relaxed text-muted-foreground">
                    {result.contextNoteRu}
                  </p>
                )}

                {matchedWordMeta && matchedWordMeta.examples.length > 0 && (
                  <div className="mt-2 border-t border-border/60 pt-2.5 space-y-1">
                    <p className="text-xs font-bold text-foreground">
                      {matchedWordMeta.examples[0].sentence_lez}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {matchedWordMeta.examples[0].translation_ru}
                    </p>
                  </div>
                )}
              </div>
            ) : (
              <p className="text-sm font-medium text-muted-foreground">
                {suggestions.length > 0
                  ? 'Выберите подходящее слово ниже'
                  : 'Нет точного совпадения в словаре'}
              </p>
            )}

            {/* Word-by-word dictionary matches for multi-word input */}
            {!result.isVerified && result.wordBreakdown.length > 0 && (
              <div className="mt-3 border-t border-border/60 pt-2.5">
                <p className="mb-1.5 text-[11px] font-semibold text-muted-foreground">
                  Найденные слова в словаре
                </p>
                <div className="divide-y divide-border/50">
                  {result.wordBreakdown.map((item) => (
                    <button
                      key={`${item.sourceToken}-${item.matchedLez}`}
                      type="button"
                      onClick={() =>
                        setQueryText(
                          direction === 'ru_to_lez'
                            ? item.sourceToken
                            : item.matchedLez
                        )
                      }
                      className="flex w-full items-center justify-between py-2 text-left text-xs transition-colors hover:opacity-80"
                    >
                      <span className="font-bold text-foreground">
                        {item.matchedLez}
                      </span>
                      <span className="text-muted-foreground">
                        {item.matchedRu}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Clean Autocomplete Suggestions List */}
        {trimmed.length > 0 && suggestions.length > 0 && (
          <div className="divide-y divide-border/60 border-t border-border">
            {suggestions.map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => setQueryText(item.source)}
                className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors hover:bg-secondary/45"
              >
                <div className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-bold text-foreground">
                    {item.source}
                  </span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {item.target}
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {item.meta && (
                    <span className="text-[11px] text-muted-foreground">
                      {item.meta}
                    </span>
                  )}
                  <ArrowUpLeft className="h-3.5 w-3.5 text-muted-foreground/70" />
                </div>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Minimalist Recent Lookups (only shown when input is empty & history exists) */}
      {trimmed.length === 0 && recent.length > 0 && (
        <div className="space-y-1.5 pt-1">
          <div className="flex items-center justify-between px-1">
            <span className="text-[11px] font-semibold text-muted-foreground">
              Недавние
            </span>
            <button
              type="button"
              onClick={clearRecent}
              className="text-[11px] text-muted-foreground transition-colors hover:text-foreground"
            >
              Очистить
            </button>
          </div>

          <div className="divide-y divide-border/60 overflow-hidden rounded-2xl border border-border bg-card">
            {recent.map((item) => (
              <button
                key={`${item.direction}-${item.source}`}
                type="button"
                onClick={() => {
                  setDirection(item.direction);
                  setQueryText(item.source);
                }}
                className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors hover:bg-secondary/45"
              >
                <span className="truncate text-xs font-semibold text-foreground">
                  {item.source}
                </span>
                <span className="truncate text-xs font-bold text-primary">
                  {item.target}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
