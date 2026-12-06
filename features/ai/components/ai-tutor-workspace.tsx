'use client';

import { Fragment, useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  ArrowUpRight,
  Eye,
  EyeOff,
  Keyboard,
  SquarePen,
} from 'lucide-react';
import { Link } from '@/lib/i18n/routing';
import { chatWithAiTutorAction } from '@/features/ai/actions';
import type {
  HybridTutorReply,
  TutorChatTurn,
} from '@/features/ai/tutor-llm';
import { cn } from '@/lib/utils';

const STORAGE_KEY = 'lezgi_ai_tutor_chat_v2';
const MAX_STORED_MESSAGES = 40;
const MAX_HISTORY_SENT = 24;

const LEZGI_KEYS = ['Ӏ', 'кӀ', 'пӀ', 'тӀ', 'цӀ', 'чӀ', 'гъ', 'къ', 'хъ', 'уь'];

const STARTER_PROMPTS = [
  'Потренируем диалог знакомства',
  'Объясни разницу зун, за и заз',
  'Переведи: В горах есть большой орёл',
  'Проверь фразу: Зун кӀвализ физва',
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
  source?: 'workers-ai' | 'local-ml';
}

function renderInlineBold(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-foreground">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <Fragment key={idx}>{part}</Fragment>;
  });
}

function FormattedTeacherText({ text }: { text: string }) {
  const paragraphs = text.split(/\n{2,}/).filter((p) => p.trim().length > 0);

  return (
    <div className="space-y-2.5 text-[14px] leading-[1.6] text-foreground/95">
      {paragraphs.map((block, pIdx) => {
        const lines = block.split('\n').filter((l) => l.trim().length > 0);
        const isList = lines.every((l) => /^[-•*]\s+/.test(l.trim()));

        if (isList) {
          return (
            <ul key={pIdx} className="space-y-1.5 pl-4 list-disc marker:text-muted-foreground/60">
              {lines.map((line, lIdx) => (
                <li key={lIdx} className="pl-0.5">
                  {renderInlineBold(line.trim().replace(/^[-•*]\s+/, ''))}
                </li>
              ))}
            </ul>
          );
        }

        return (
          <p key={pIdx} className="whitespace-pre-line">
            {renderInlineBold(block.trim())}
          </p>
        );
      })}
    </div>
  );
}

export function AiTutorWorkspace() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [hydrated, setHydrated] = useState(false);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [showLezgiKeys, setShowLezgiKeys] = useState(false);
  const [revealedTranslations, setRevealedTranslations] = useState<
    Record<string, boolean>
  >({});

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  // Restore saved chat from localStorage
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

  // Persist chat to localStorage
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

  // Auto-scroll to latest message
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, loading]);

  // Auto-resize textarea smoothly
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 132)}px`;
  }, [input]);

  async function sendMessage(rawText: string) {
    const trimmed = rawText.trim();
    if (!trimmed || loading) return;

    setErrorText(null);
    setInput('');
    setLoading(true);

    const historyPayload: TutorChatTurn[] = messages
      .slice(-MAX_HISTORY_SENT)
      .map((m) => ({ role: m.role, content: m.content }));

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: trimmed,
    };
    setMessages((prev) => [...prev, userMsg].slice(-MAX_STORED_MESSAGES));

    try {
      const res = await chatWithAiTutorAction({
        message: trimmed,
        history: historyPayload,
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
        source: data.source,
      };
      setMessages((prev) => [...prev, assistantMsg].slice(-MAX_STORED_MESSAGES));
    } catch {
      setErrorText('Не удалось получить ответ. Попробуйте ещё раз.');
    } finally {
      setLoading(false);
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

  return (
    <div className="flex min-h-[calc(100dvh-10.5rem)] flex-col">
      {/* Minimal Top Bar */}
      <header className="flex items-center justify-between border-b border-border/70 pb-3">
        <div className="min-w-0">
          <h1 className="text-[15px] font-bold tracking-tight text-foreground">
            Репетитор лезгинского
          </h1>
          <p className="text-xs text-muted-foreground">
            Свободный диалог · база 1 430 слов и грамматика курса
          </p>
        </div>

        {messages.length > 0 && (
          <button
            type="button"
            onClick={handleNewChat}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
          >
            <SquarePen className="h-3.5 w-3.5" />
            <span>Новый чат</span>
          </button>
        )}
      </header>

      {/* Main Conversation Stream */}
      <div className="flex-1 py-5">
        {messages.length === 0 ? (
          <div className="flex h-full flex-col justify-between gap-8 pt-4">
            <div className="space-y-2.5">
              <p className="text-[15px] font-semibold leading-snug text-foreground">
                Салам алейкум. Чем займёмся сегодня?
              </p>
              <p className="max-w-md text-sm leading-relaxed text-muted-foreground">
                Можете писать на русском или по-лезгински: задавать любые
                вопросы о грамматике, просить перевести фразу, присылать свои
                предложения на проверку или просто пообщаться.
              </p>
            </div>

            {/* Single unobtrusive prompt strip */}
            <div className="flex flex-wrap gap-2">
              {STARTER_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => void sendMessage(prompt)}
                  className="rounded-full border border-border bg-card/70 px-3.5 py-1.5 text-left text-xs font-medium text-foreground/90 transition-colors hover:border-foreground/30 hover:bg-secondary/60"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-6">
            {messages.map((msg) => {
              if (msg.role === 'user') {
                return (
                  <div key={msg.id} className="flex justify-end">
                    <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-secondary px-4 py-2.5 text-[14px] leading-relaxed text-foreground">
                      {msg.content}
                    </div>
                  </div>
                );
              }

              const showRu = Boolean(revealedTranslations[msg.id]);

              return (
                <div key={msg.id} className="space-y-3">
                  <FormattedTeacherText text={msg.content} />

                  {/* Optional verified Lezgi phrase callout */}
                  {msg.lezHighlight && (
                    <div className="border-l-2 border-primary/70 pl-3.5 py-0.5 space-y-1">
                      <p className="text-sm font-semibold text-foreground">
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

                  {/* Optional lesson reference link */}
                  {msg.lessonLink && (
                    <div>
                      <Link
                        href={`/lesson/${msg.lessonLink.slug}`}
                        className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground transition-colors hover:text-primary"
                      >
                        <span>Урок по теме: {msg.lessonLink.titleRu}</span>
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      </Link>
                    </div>
                  )}
                </div>
              );
            })}

            {loading && (
              <div className="flex items-center gap-1.5 py-1 text-xs text-muted-foreground">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-muted-foreground/70" />
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-muted-foreground/70 [animation-delay:150ms]" />
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-muted-foreground/70 [animation-delay:300ms]" />
              </div>
            )}

            {errorText && (
              <p className="text-xs font-medium text-destructive">{errorText}</p>
            )}

            <div ref={bottomRef} />
          </div>
        )}
      </div>

      {/* Sticky Bottom Composer */}
      <div className="sticky bottom-20 z-10 bg-background/95 pt-2 backdrop-blur sm:bottom-4">
        {showLezgiKeys && (
          <div className="mb-2 flex flex-wrap gap-1.5">
            {LEZGI_KEYS.map((ch) => (
              <button
                key={ch}
                type="button"
                onClick={() => handleInsertChar(ch)}
                className="flex h-8 min-w-[34px] items-center justify-center rounded-lg border border-border bg-card px-2 text-xs font-semibold text-foreground transition-colors hover:bg-secondary active:scale-95"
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
          className="flex items-end gap-2 rounded-2xl border border-border bg-card px-3 py-2 shadow-sm transition-colors focus-within:border-foreground/35"
        >
          <button
            type="button"
            onClick={() => setShowLezgiKeys((v) => !v)}
            aria-label="Лезгинские буквы"
            title="Лезгинские буквы (Ӏ, кӀ, гъ…)"
            className={cn(
              'flex h-8 w-8 shrink-0 items-center justify-center rounded-xl transition-colors',
              showLezgiKeys
                ? 'bg-secondary text-foreground'
                : 'text-muted-foreground hover:bg-secondary/60 hover:text-foreground'
            )}
          >
            <Keyboard className="h-4 w-4" />
          </button>

          <textarea
            ref={textareaRef}
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Напишите вопрос, фразу для перевода или ответ…"
            className="max-h-32 min-h-[32px] flex-1 resize-none bg-transparent py-1 text-sm leading-relaxed text-foreground placeholder:text-muted-foreground/70 focus:outline-none"
          />

          <button
            type="submit"
            disabled={!input.trim() || loading}
            aria-label="Отправить"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-foreground text-background transition-opacity hover:opacity-90 disabled:opacity-30"
          >
            <ArrowUp className="h-4 w-4 stroke-[2.5]" />
          </button>
        </form>
      </div>
    </div>
  );
}
