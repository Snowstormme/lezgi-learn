'use client';

import { Fragment, useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  ArrowUpRight,
  Check,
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
const MAX_STORED_MESSAGES = 40;
const MAX_HISTORY_SENT = 24;

const LEZGI_KEYS = ['Ӏ', 'кӀ', 'пӀ', 'тӀ', 'цӀ', 'чӀ', 'гъ', 'къ', 'хъ', 'уь'];

const MODE_OPTIONS: Array<{ id: TutorMode; label: string; placeholder: string }> = [
  {
    id: 'tutor',
    label: 'Учитель',
    placeholder: 'Спросите о лезгинском языке, переводе или грамматике…',
  },
  {
    id: 'dialogue',
    label: 'Диалог',
    placeholder: 'Напишите реплику на лезгинском или русском для диалога…',
  },
  {
    id: 'check',
    label: 'Проверка',
    placeholder: 'Вставьте вашу фразу на лезгинском для разбора ошибок…',
  },
];

const STARTER_CHIPS: Array<{ label: string; prompt: string; mode: TutorMode }> = [
  {
    label: 'Диалог знакомства',
    prompt: 'Давай потренируем диалог знакомства на лезгинском',
    mode: 'dialogue',
  },
  {
    label: 'Эргатив: зун, за, заз',
    prompt: 'Объясни просто разницу между зун, за и заз с примерами',
    mode: 'tutor',
  },
  {
    label: 'Перевод про горы',
    prompt: 'Как сказать по-лезгински «В горах есть большой орёл»?',
    mode: 'tutor',
  },
  {
    label: 'Проверить фразу',
    prompt: 'Проверь мою фразу: Зун кӀвализ физва',
    mode: 'check',
  },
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
        const isBulletList = lines.length > 0 && lines.every((l) => /^[-•*]\s+/.test(l.trim()));
        const isOrderedList = lines.length > 0 && lines.every((l) => /^\d+\.\s+/.test(l.trim()));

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
  const [hydrated, setHydrated] = useState(false);
  const [mode, setMode] = useState<TutorMode>('tutor');
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [showLezgiKeys, setShowLezgiKeys] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [revealedTranslations, setRevealedTranslations] = useState<
    Record<string, boolean>
  >({});

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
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

  const activeModeConfig =
    MODE_OPTIONS.find((m) => m.id === mode) ?? MODE_OPTIONS[0]!;

  async function runAssistantTurn(
    trimmed: string,
    baseMessages: ChatMessage[],
    effectiveMode: TutorMode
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
        mode: effectiveMode,
      });

      if (!res.ok) {
        setErrorText(res.error);
        return;
      }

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

  async function sendMessage(rawText: string, overrideMode?: TutorMode) {
    const trimmed = rawText.trim();
    if (!trimmed || loading) return;

    const effectiveMode = overrideMode ?? mode;
    if (overrideMode) setMode(overrideMode);

    const priorMessages = messages;
    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: trimmed,
    };

    setInput('');
    setMessages((prev) => [...prev, userMsg].slice(-MAX_STORED_MESSAGES));
    await runAssistantTurn(trimmed, priorMessages, effectiveMode);
  }

  async function handleRegenerateLast() {
    if (loading || messages.length < 2) return;
    const lastMsg = messages[messages.length - 1];
    const prevUser = messages[messages.length - 2];
    if (!lastMsg || lastMsg.role !== 'assistant' || !prevUser || prevUser.role !== 'user') {
      return;
    }

    const baseWithoutLastAssistant = messages.slice(0, -1);
    const historyBeforeUser = messages.slice(0, -2);
    setMessages(baseWithoutLastAssistant);
    await runAssistantTurn(prevUser.content, historyBeforeUser, mode);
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

  const memoryUsed = Math.min(messages.length, MAX_HISTORY_SENT);
  const isEmpty = messages.length === 0;

  // Shared Claude × ChatGPT two-row floating composer
  const composerElement = (
    <div className="w-full space-y-2">
      {showLezgiKeys && (
        <div className="flex flex-wrap justify-center gap-1.5 px-1">
          {LEZGI_KEYS.map((ch) => (
            <button
              key={ch}
              type="button"
              onClick={() => handleInsertChar(ch)}
              className="flex h-8 min-w-[34px] items-center justify-center rounded-xl border border-border bg-card px-2.5 text-xs font-semibold text-foreground shadow-2xs transition-colors hover:bg-secondary active:scale-95"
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
        className="rounded-3xl border border-border/90 bg-card shadow-sm transition-colors focus-within:border-foreground/30"
      >
        <textarea
          ref={textareaRef}
          rows={1}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={activeModeConfig.placeholder}
          className="block max-h-36 min-h-[44px] w-full resize-none bg-transparent px-4 pt-3.5 pb-1.5 text-[15px] leading-relaxed text-foreground placeholder:text-muted-foreground/70 focus:outline-none"
        />

        <div className="flex items-center justify-between gap-2 px-3 pb-2.5 pt-1">
          {/* Left: Lezgi keyboard + Claude-style compact mode switcher */}
          <div className="flex min-w-0 items-center gap-1 overflow-x-auto">
            <button
              type="button"
              onClick={() => setShowLezgiKeys((v) => !v)}
              aria-label="Лезгинские буквы"
              title="Лезгинские буквы (Ӏ, кӀ, гъ…)"
              className={cn(
                'flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors',
                showLezgiKeys
                  ? 'bg-secondary text-foreground'
                  : 'text-muted-foreground hover:bg-secondary/70 hover:text-foreground'
              )}
            >
              <Keyboard className="h-4 w-4" />
            </button>

            <div className="mx-0.5 h-4 w-px shrink-0 bg-border/70" />

            <div className="flex items-center gap-0.5">
              {MODE_OPTIONS.map((opt) => {
                const active = mode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setMode(opt.id)}
                    className={cn(
                      'h-7 shrink-0 rounded-full px-2.5 text-xs font-medium transition-colors',
                      active
                        ? 'bg-secondary text-foreground'
                        : 'text-muted-foreground hover:bg-secondary/50 hover:text-foreground'
                    )}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right: memory counter + ChatGPT-style circular send button */}
          <div className="flex shrink-0 items-center gap-2">
            {messages.length > 0 && (
              <span
                title="Память диалога (сообщений в контексте)"
                className="hidden text-[11px] tabular-nums text-muted-foreground/70 sm:inline"
              >
                {memoryUsed}/{MAX_HISTORY_SENT}
              </span>
            )}
            <button
              type="submit"
              disabled={!input.trim() || loading}
              aria-label="Отправить"
              className="flex h-8 w-8 items-center justify-center rounded-full bg-foreground text-background transition-opacity hover:opacity-90 disabled:opacity-25"
            >
              <ArrowUp className="h-4 w-4 stroke-[2.5]" />
            </button>
          </div>
        </div>
      </form>
    </div>
  );

  // Empty State: Claude-inspired centered editorial greeting + Composer in center
  if (isEmpty) {
    return (
      <div className="flex min-h-[calc(100dvh-11rem)] flex-col items-center justify-center px-1 py-6">
        <div className="w-full max-w-xl space-y-6">
          <div className="space-y-2 text-center">
            <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-2xl border border-border/80 bg-card shadow-2xs">
              <LezgiBrandIcon className="h-6 w-6" />
            </div>
            <h1 className="text-2xl font-semibold tracking-tight text-foreground">
              Салам алейкум
            </h1>
            <p className="mx-auto max-w-sm text-sm leading-relaxed text-muted-foreground">
              Репетитор лезгинского на базе словаря и курса. Пишите на любую
              тему — объясню, переведу и проверю.
            </p>
          </div>

          {composerElement}

          <div className="flex flex-wrap justify-center gap-2">
            {STARTER_CHIPS.map((chip) => (
              <button
                key={chip.label}
                type="button"
                onClick={() => void sendMessage(chip.prompt, chip.mode)}
                className="rounded-full border border-border/80 bg-card/60 px-3.5 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:border-foreground/25 hover:bg-secondary/60 hover:text-foreground"
              >
                {chip.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  // Active Conversation State: Minimal bar + Clean ChatGPT/Claude stream + Sticky composer
  return (
    <div className="mx-auto flex min-h-[calc(100dvh-10.5rem)] w-full max-w-2xl flex-col">
      {/* Ultra-minimal Header */}
      <header className="sticky top-0 z-10 flex items-center justify-between bg-background/90 pb-3 pt-0.5 backdrop-blur">
        <div className="flex items-center gap-2">
          <LezgiBrandIcon className="h-5 w-5" />
          <span className="text-sm font-semibold tracking-tight text-foreground">
            Репетитор
          </span>
          <span className="text-xs text-muted-foreground">
            · {activeModeConfig.label}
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

      {/* Conversation Stream */}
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

                {/* Verified Lezgi phrase callout */}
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

                {/* ChatGPT & Claude style micro-action bar */}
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
                      aria-label="Сгенерировать заново"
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
                      <ArrowUpRight className="h-3.5 w-3.5" />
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

      {/* Sticky Bottom Composer */}
      <div className="sticky bottom-20 z-10 bg-background/95 pt-2 backdrop-blur sm:bottom-4">
        {composerElement}
      </div>
    </div>
  );
}
