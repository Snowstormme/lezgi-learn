'use client';

import { Fragment, useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  Check,
  ChevronDown,
  Copy,
  Eye,
  EyeOff,
  Keyboard,
  RotateCw,
  SquarePen,
} from 'lucide-react';
import { Link } from '@/lib/i18n/routing';
import { LezgiBrandIcon } from '@/components/ui/lezgi-brand-icon';
import { chatWithAiTutorAction } from '@/features/ai/actions';
import type {
  HybridTutorReply,
  TutorChatTurn,
  TutorMode,
} from '@/features/ai/tutor-llm';
import { cn } from '@/lib/utils';

const STORAGE_KEY = 'lezgi_ai_tutor_chat_v2';
const QUOTA_STORAGE_KEY = 'lezgi_ai_tutor_daily_quota_v1';
const DAILY_MESSAGE_LIMIT = 5;
const MAX_STORED_MESSAGES = 40;
const MAX_HISTORY_SENT = 6;

function getTodayDateKey(): string {
  return new Date().toISOString().slice(0, 10);
}

const LEZGI_KEYS = ['Ӏ', 'кӀ', 'пӀ', 'тӀ', 'цӀ', 'чӀ', 'гъ', 'къ', 'хъ', 'уь'];

function getTimeGreeting(hour: number): string {
  if (hour >= 5 && hour < 12) return 'Пакаман хийирар!';
  if (hour >= 12 && hour < 18) return 'Нисинин хийирар!';
  if (hour >= 18 && hour < 23) return 'Нянин хийирар!';
  return 'Йифен хийирар!';
}

const TUTOR_MODES: ReadonlyArray<{ id: TutorMode; label: string }> = [
  { id: 'tutor', label: 'Учитель' },
  { id: 'dialogue', label: 'Диалог' },
  { id: 'practice', label: 'Тренажёр' },
];

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  lezHighlight?: string;
  transcription?: string;
  translationRu?: string;
  lessonLink?: {
    slug: string;
    titleRu: string;
  };
}

function renderInlineFormatting(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-foreground">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={idx}
          className="rounded-md bg-secondary/90 px-1.5 py-0.5 text-[13px] font-medium text-foreground"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <Fragment key={idx}>{part}</Fragment>;
  });
}

function EditorialProse({ text }: { text: string }) {
  const blocks = text.split(/\n{2,}/).filter((b) => b.trim().length > 0);

  return (
    <div className="space-y-3 text-[15px] leading-[1.68] text-foreground/95">
      {blocks.map((block, bIdx) => {
        const lines = block.split('\n').filter((l) => l.trim().length > 0);
        const isBulletList =
          lines.length > 0 && lines.every((l) => /^[-•*]\s+/.test(l.trim()));
        const isOrderedList =
          lines.length > 0 && lines.every((l) => /^\d+\.\s+/.test(l.trim()));

        if (isBulletList) {
          return (
            <ul
              key={bIdx}
              className="list-disc space-y-1.5 pl-5 marker:text-muted-foreground/60"
            >
              {lines.map((line, lIdx) => (
                <li key={lIdx} className="pl-0.5">
                  {renderInlineFormatting(line.trim().replace(/^[-•*]\s+/, ''))}
                </li>
              ))}
            </ul>
          );
        }

        if (isOrderedList) {
          return (
            <ol
              key={bIdx}
              className="list-decimal space-y-1.5 pl-5 marker:text-muted-foreground/70"
            >
              {lines.map((line, lIdx) => (
                <li key={lIdx} className="pl-0.5">
                  {renderInlineFormatting(line.trim().replace(/^\d+\.\s+/, ''))}
                </li>
              ))}
            </ol>
          );
        }

        return (
          <p key={bIdx} className="whitespace-pre-line">
            {renderInlineFormatting(block.trim())}
          </p>
        );
      })}
    </div>
  );
}

export function AiTutorWorkspace() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [mode, setMode] = useState<TutorMode>('tutor');
  const [modeMenuOpen, setModeMenuOpen] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [greeting, setGreeting] = useState<string>('Нисинин хийирар!');
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [usedToday, setUsedToday] = useState(0);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [showLezgiKeys, setShowLezgiKeys] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [revealedTranslations, setRevealedTranslations] = useState<
    Record<string, boolean>
  >({});

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const modeMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!modeMenuOpen) return;
    function handleOutsideClick(event: MouseEvent) {
      if (
        modeMenuRef.current &&
        !modeMenuRef.current.contains(event.target as Node)
      ) {
        setModeMenuOpen(false);
      }
    }
    function handleEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') setModeMenuOpen(false);
    }
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [modeMenuOpen]);

  useEffect(() => {
    setGreeting(getTimeGreeting(new Date().getHours()));
    try {
      const today = getTodayDateKey();
      const rawQuota = window.localStorage.getItem(QUOTA_STORAGE_KEY);
      if (rawQuota) {
        const parsedQuota = JSON.parse(rawQuota) as { date?: string; count?: number };
        if (parsedQuota.date === today && typeof parsedQuota.count === 'number') {
          setUsedToday(Math.min(DAILY_MESSAGE_LIMIT, Math.max(0, parsedQuota.count)));
        }
      }
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as ChatMessage[];
        if (Array.isArray(parsed)) {
          setMessages(parsed.slice(-MAX_STORED_MESSAGES));
        }
      }
    } catch {
      // Ignore storage read errors
    } finally {
      setHydrated(true);
    }
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      if (messages.length === 0) {
        window.localStorage.removeItem(STORAGE_KEY);
      } else {
        window.localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify(messages.slice(-MAX_STORED_MESSAGES))
        );
      }
    } catch {
      // Ignore quota errors
    }
  }, [messages, hydrated]);

  useEffect(() => {
    if (messages.length > 0) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [messages, loading]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 150)}px`;
  }, [input]);

  async function runAssistantTurn(
    trimmed: string,
    baseMessages: ChatMessage[]
  ) {
    setErrorText(null);
    setLoading(true);

    const historyPayload: TutorChatTurn[] = baseMessages
      .slice(-MAX_HISTORY_SENT)
      .map((m) => ({ role: m.role, content: m.content }));

    try {
      const res = await chatWithAiTutorAction({
        message: trimmed,
        history: historyPayload,
        mode,
      });

      if (!res.ok) {
        if (res.code === 'RATE_LIMITED') {
          setUsedToday(DAILY_MESSAGE_LIMIT);
          try {
            window.localStorage.setItem(
              QUOTA_STORAGE_KEY,
              JSON.stringify({ date: getTodayDateKey(), count: DAILY_MESSAGE_LIMIT })
            );
          } catch {
            // ignore
          }
        }
        setErrorText(res.error);
        return;
      }

      setUsedToday((prev) => {
        const next = Math.min(DAILY_MESSAGE_LIMIT, prev + 1);
        try {
          window.localStorage.setItem(
            QUOTA_STORAGE_KEY,
            JSON.stringify({ date: getTodayDateKey(), count: next })
          );
        } catch {
          // ignore
        }
        return next;
      });

      const data: HybridTutorReply = res.data;
      const assistantMsg: ChatMessage = {
        id: `a-${Date.now() + 1}`,
        role: 'assistant',
        content: data.replyText,
        lezHighlight: data.lezHighlight,
        transcription: data.transcription,
        translationRu: data.translationRu,
        lessonLink: data.lessonLink,
      };
      setMessages((prev) => [...prev, assistantMsg].slice(-MAX_STORED_MESSAGES));
    } catch {
      setErrorText('Не удалось получить ответ. Попробуйте ещё раз.');
    } finally {
      setLoading(false);
    }
  }

  async function sendMessage(rawText: string) {
    const trimmed = rawText.trim();
    if (!trimmed || loading) return;
    if (usedToday >= DAILY_MESSAGE_LIMIT) {
      setErrorText(
        `Дневной лимит исчерпан (${DAILY_MESSAGE_LIMIT} сообщений в день). Попробуйте завтра.`
      );
      return;
    }

    const priorMessages = messages;
    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: trimmed,
    };

    setInput('');
    setMessages((prev) => [...prev, userMsg].slice(-MAX_STORED_MESSAGES));
    await runAssistantTurn(trimmed, priorMessages);
  }

  async function handleRegenerateLast() {
    if (loading || messages.length < 2) return;
    const lastMsg = messages[messages.length - 1];
    const prevUser = messages[messages.length - 2];
    if (
      !lastMsg ||
      lastMsg.role !== 'assistant' ||
      !prevUser ||
      prevUser.role !== 'user'
    ) {
      return;
    }

    const baseWithoutLastAssistant = messages.slice(0, -1);
    const historyBeforeUser = messages.slice(0, -2);
    setMessages(baseWithoutLastAssistant);
    await runAssistantTurn(prevUser.content, historyBeforeUser);
  }

  async function handleCopy(id: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => {
        setCopiedId((cur) => (cur === id ? null : cur));
      }, 1500);
    } catch {
      // Ignore clipboard permission errors
    }
  }

  function handleInsertChar(chars: string) {
    const el = textareaRef.current;
    if (!el) {
      setInput((prev) => prev + chars);
      return;
    }
    const start = el.selectionStart ?? input.length;
    const end = el.selectionEnd ?? input.length;
    const next = input.slice(0, start) + chars + input.slice(end);
    setInput(next);
    window.requestAnimationFrame(() => {
      el.focus();
      const pos = start + chars.length;
      el.setSelectionRange(pos, pos);
    });
  }

  function handleNewChat() {
    setMessages([]);
    setRevealedTranslations({});
    setErrorText(null);
    setInput('');
    window.requestAnimationFrame(() => textareaRef.current?.focus());
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void sendMessage(input);
    }
  }

  const remainingToday = Math.max(0, DAILY_MESSAGE_LIMIT - usedToday);
  const limitReached = remainingToday === 0;
  const isEmpty = messages.length === 0;
  const hasText = input.trim().length > 0;

  const composerElement = (
    <div className="w-full space-y-2">
      {showLezgiKeys && (
        <div className="grid grid-cols-10 gap-1">
          {LEZGI_KEYS.map((ch) => (
            <button
              key={ch}
              type="button"
              onClick={() => handleInsertChar(ch)}
              className="flex h-7 min-w-0 items-center justify-center whitespace-nowrap rounded-lg border border-border bg-card px-0 text-[11px] font-semibold text-foreground transition-colors hover:bg-secondary active:scale-95"
            >
              {ch}
            </button>
          ))}
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void sendMessage(input);
        }}
        className="flex items-center gap-2 rounded-3xl border border-border/90 bg-card px-3 py-2 shadow-sm transition-colors focus-within:border-foreground/30"
      >
        <button
          type="button"
          onClick={() => setShowLezgiKeys((v) => !v)}
          aria-label="Лезгинские буквы"
          title="Лезгинские буквы (Ӏ, кӀ, гъ…)"
          className={cn(
            'flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors',
            showLezgiKeys
              ? 'bg-secondary text-foreground'
              : 'text-muted-foreground hover:bg-secondary/70 hover:text-foreground'
          )}
        >
          <Keyboard className="h-4 w-4" />
        </button>

        <textarea
          ref={textareaRef}
          rows={1}
          value={input}
          disabled={limitReached}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={
            limitReached
              ? 'Лимит 5 сообщений на сегодня исчерпан'
              : 'Напишите сообщение…'
          }
          aria-label="Сообщение репетитору"
          className="block max-h-36 min-h-[24px] flex-1 resize-none overflow-hidden bg-transparent py-1.5 text-[15px] leading-6 text-foreground placeholder:text-muted-foreground/65 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        />

        <span
          title="Осталось сообщений на сегодня"
          className="shrink-0 text-[11px] font-medium tabular-nums text-muted-foreground/75"
        >
          {remainingToday}/{DAILY_MESSAGE_LIMIT}
        </span>

        {/* Compact mode selector right before Send button */}
        <div ref={modeMenuRef} className="relative shrink-0">
          <button
            type="button"
            onClick={() => setModeMenuOpen((v) => !v)}
            aria-haspopup="menu"
            aria-expanded={modeMenuOpen}
            aria-label="Выбрать режим"
            className={cn(
              'inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-xs font-medium transition-colors',
              modeMenuOpen
                ? 'bg-secondary text-foreground'
                : 'text-muted-foreground hover:bg-secondary/80 hover:text-foreground'
            )}
          >
            <span>
              {TUTOR_MODES.find((m) => m.id === mode)?.label ?? 'Учитель'}
            </span>
            <ChevronDown
              className={cn(
                'h-3 w-3 transition-transform duration-150',
                modeMenuOpen && 'rotate-180'
              )}
            />
          </button>

          {modeMenuOpen && (
            <div
              role="menu"
              className={cn(
                'animate-duo-popover absolute right-0 z-30 w-36 overflow-hidden rounded-2xl border border-border bg-card p-1 shadow-xl',
                messages.length === 0
                  ? 'top-full mt-2'
                  : 'bottom-full mb-2'
              )}
            >
              {TUTOR_MODES.map((m) => {
                const active = mode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={active}
                    onClick={() => {
                      setMode(m.id);
                      setModeMenuOpen(false);
                    }}
                    className={cn(
                      'flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs font-medium transition-colors',
                      active
                        ? 'bg-secondary text-foreground font-semibold'
                        : 'text-muted-foreground hover:bg-secondary/60 hover:text-foreground'
                    )}
                  >
                    <span>{m.label}</span>
                    {active && <Check className="h-3.5 w-3.5 text-primary" />}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <button
          type="submit"
          disabled={!hasText || loading || limitReached}
          aria-label="Отправить"
          className={cn(
            'flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors',
            hasText && !loading && !limitReached
              ? 'bg-primary text-[#F8FAFC] hover:opacity-90 active:scale-95'
              : 'bg-secondary text-muted-foreground/60'
          )}
        >
          <ArrowUp className="h-[18px] w-[18px] stroke-[2.6]" />
        </button>
      </form>
    </div>
  );

  // Empty State: clean minimal greeting & centered composer
  if (isEmpty) {
    return (
      <div className="flex min-h-[calc(100dvh-11rem)] flex-col items-center justify-center px-1 py-6">
        <div className="w-full max-w-xl space-y-6">
          <div className="flex flex-col items-center gap-3 text-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/images/nav/nav-tutor-eagle.webp"
              alt=""
              width={64}
              height={64}
              className="h-16 w-16 object-contain drop-shadow-[0_8px_16px_rgba(0,0,0,0.28)]"
            />
            <h1 className="text-2xl font-bold tracking-tight text-foreground">
              {greeting}
            </h1>
          </div>

          {composerElement}
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto flex min-h-[calc(100dvh-10.5rem)] w-full max-w-2xl flex-col md:min-h-[calc(100dvh-8rem)]">
      <header className="sticky top-0 z-10 flex items-center justify-between bg-background/90 pb-3 pt-0.5 backdrop-blur">
        <div className="flex items-center gap-2">
          <LezgiBrandIcon className="h-5 w-5" />
          <span className="text-sm font-semibold tracking-tight text-foreground">
            Репетитор
          </span>
        </div>

        <button
          type="button"
          onClick={handleNewChat}
          className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
        >
          <SquarePen className="h-3.5 w-3.5" />
          <span>Новый чат</span>
        </button>
      </header>

      <div className="flex-1 space-y-7 py-4">
        {messages.map((msg, idx) => {
          const isLastMessage = idx === messages.length - 1;

          if (msg.role === 'user') {
            return (
              <div key={msg.id} className="flex justify-end">
                <div className="max-w-[82%] rounded-3xl bg-secondary/90 px-4 py-2.5 text-[15px] leading-relaxed text-foreground">
                  {msg.content}
                </div>
              </div>
            );
          }

          const showRu = Boolean(revealedTranslations[msg.id]);
          const isCopied = copiedId === msg.id;

          return (
            <div key={msg.id} className="flex items-start gap-3">
              <div className="mt-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-border/80 bg-card">
                <LezgiBrandIcon className="h-3.5 w-3.5" />
              </div>

              <div className="min-w-0 flex-1 space-y-3">
                <EditorialProse text={msg.content} />

                {msg.lezHighlight && (
                  <div className="space-y-1 border-l-2 border-primary/65 py-0.5 pl-3.5">
                    <p className="text-[15px] font-semibold text-foreground">
                      {msg.lezHighlight}
                      {msg.transcription && (
                        <span className="ml-2 text-xs font-normal text-muted-foreground">
                          [{msg.transcription}]
                        </span>
                      )}
                    </p>
                    {msg.translationRu && (
                      <div>
                        {showRu ? (
                          <div className="flex items-center gap-2 text-xs text-muted-foreground">
                            <span>{msg.translationRu}</span>
                            <button
                              type="button"
                              onClick={() =>
                                setRevealedTranslations((prev) => ({
                                  ...prev,
                                  [msg.id]: false,
                                }))
                              }
                              className="inline-flex items-center gap-1 text-muted-foreground/80 hover:text-foreground"
                            >
                              <EyeOff className="h-3 w-3" />
                              <span>Скрыть</span>
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              setRevealedTranslations((prev) => ({
                                ...prev,
                                [msg.id]: true,
                              }))
                            }
                            className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
                          >
                            <Eye className="h-3 w-3" />
                            <span>Показать перевод</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-1 pt-0.5 text-muted-foreground">
                  <button
                    type="button"
                    onClick={() => void handleCopy(msg.id, msg.content)}
                    aria-label="Копировать ответ"
                    className="inline-flex h-7 items-center gap-1 rounded-lg px-2 text-xs transition-colors hover:bg-secondary hover:text-foreground"
                  >
                    {isCopied ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-500" />
                        <span>Скопировано</span>
                      </>
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                  </button>

                  {isLastMessage && !loading && (
                    <button
                      type="button"
                      onClick={() => void handleRegenerateLast()}
                      aria-label="Ответить иначе"
                      title="Ответить иначе"
                      className="inline-flex h-7 items-center gap-1 rounded-lg px-2 text-xs transition-colors hover:bg-secondary hover:text-foreground"
                    >
                      <RotateCw className="h-3.5 w-3.5" />
                    </button>
                  )}

                  {msg.lessonLink && (
                    <Link
                      href={`/lesson/${msg.lessonLink.slug}`}
                      className="ml-1 inline-flex h-7 items-center gap-1 rounded-lg px-2 text-xs font-medium transition-colors hover:bg-secondary hover:text-foreground"
                    >
                      <span>Урок: {msg.lessonLink.titleRu}</span>
                    </Link>
                  )}
                </div>
              </div>
            </div>
          );
        })}

        {loading && (
          <div className="flex items-start gap-3">
            <div className="mt-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-border/80 bg-card">
              <LezgiBrandIcon className="h-3.5 w-3.5 animate-pulse" />
            </div>
            <div className="flex items-center gap-1.5 pt-2.5">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-muted-foreground/70" />
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-muted-foreground/70 [animation-delay:150ms]" />
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-muted-foreground/70 [animation-delay:300ms]" />
            </div>
          </div>
        )}

        {errorText && (
          <p className="pl-9 text-xs font-medium text-destructive">{errorText}</p>
        )}

        <div ref={bottomRef} />
      </div>

      <div className="sticky bottom-20 z-10 bg-background/95 pt-2 backdrop-blur sm:bottom-4">
        {composerElement}
      </div>
    </div>
  );
}
