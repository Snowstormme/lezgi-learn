'use client';

import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  HelpCircle,
  Keyboard,
  RotateCcw,
  SendHorizontal,
} from 'lucide-react';
import { Link } from '@/lib/i18n/routing';
import {
  askAiTutorAction,
  startTutorScenarioAction,
} from '@/features/ai/actions';
import type {
  TutorResponse,
  TutorScenarioId,
} from '@/features/ai/tutor-engine';
import { cn } from '@/lib/utils';

const LEZGI_KEYS = ['Ӏ', 'кӀ', 'пӀ', 'тӀ', 'цӀ', 'чӀ', 'гъ', 'къ', 'хъ', 'уь'];

const SCENARIO_BUTTONS: Array<{
  id: TutorScenarioId;
  title: string;
  subtitle: string;
}> = [
  { id: 'greetings', title: 'Знакомство', subtitle: 'Приветствие и дела' },
  { id: 'hospitality', title: 'В гостях', subtitle: 'Чай и угощение' },
  { id: 'family', title: 'Семья', subtitle: 'Родные и дом' },
  { id: 'numbers', title: 'Числа', subtitle: 'Счёт 1–1000' },
];

const QUICK_QUESTIONS = [
  'Объясни эргатив (за / на)',
  'Как сказать 47?',
  'Разбери: Зи чӀехи стха кӀвале',
  'В чём разница ава и авач?',
];

interface ChatMessage {
  id: string;
  role: 'user' | 'tutor';
  text?: string;
  response?: TutorResponse;
}

export function AiTutorWorkspace() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [showLezgiKeys, setShowLezgiKeys] = useState(false);
  const [activeScenarioId, setActiveScenarioId] =
    useState<TutorScenarioId | null>(null);
  const [activeStepIndex, setActiveStepIndex] = useState<number | null>(null);
  const [revealedHints, setRevealedHints] = useState<Record<string, boolean>>(
    {}
  );

  const inputRef = useRef<HTMLInputElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, loading]);

  async function handleStartScenario(scenarioId: TutorScenarioId) {
    if (loading) return;
    setLoading(true);
    const res = await startTutorScenarioAction({ scenarioId });
    setLoading(false);
    if (!res.ok) return;

    setActiveScenarioId(scenarioId);
    setActiveStepIndex(0);
    setShowLezgiKeys(true);
    setMessages((prev) => [
      ...prev,
      {
        id: `tutor-${Date.now()}`,
        role: 'tutor',
        response: res.data,
      },
    ]);
    window.requestAnimationFrame(() => inputRef.current?.focus());
  }

  async function sendMessage(textToSend: string) {
    const trimmed = textToSend.trim();
    if (!trimmed || loading) return;

    setInput('');
    setLoading(true);
    setMessages((prev) => [
      ...prev,
      {
        id: `user-${Date.now()}`,
        role: 'user',
        text: trimmed,
      },
    ]);

    const res = await askAiTutorAction({
      message: trimmed,
      activeScenarioId,
      activeStepIndex,
    });
    setLoading(false);

    if (!res.ok) return;

    if (res.data.dialogue) {
      if (res.data.dialogue.completed) {
        setActiveScenarioId(null);
        setActiveStepIndex(null);
      } else {
        setActiveScenarioId(res.data.dialogue.scenarioId);
        setActiveStepIndex(res.data.dialogue.stepIndex);
      }
    }

    setMessages((prev) => [
      ...prev,
      {
        id: `tutor-${Date.now() + 1}`,
        role: 'tutor',
        response: res.data,
      },
    ]);
  }

  function handleInsertChar(chars: string) {
    const el = inputRef.current;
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

  function handleReset() {
    setMessages([]);
    setActiveScenarioId(null);
    setActiveStepIndex(null);
    setRevealedHints({});
    setInput('');
  }

  return (
    <div className="flex flex-col space-y-4">
      {/* Compact Header */}
      <div className="flex items-center justify-between gap-2 px-0.5">
        <div>
          <h1 className="text-base font-black tracking-tight text-foreground">
            AI Tutor
          </h1>
          <p className="text-xs text-muted-foreground">
            Диалоги, грамматика и разбор фраз по базе курса
          </p>
        </div>
        {messages.length > 0 && (
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-border bg-card px-2.5 text-xs font-semibold text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Сначала</span>
          </button>
        )}
      </div>

      {/* Empty Welcome State: Dialogues + Quick Questions */}
      {messages.length === 0 && (
        <div className="space-y-4">
          <div className="space-y-1.5">
            <span className="block px-0.5 text-[11px] font-semibold text-muted-foreground">
              Практика диалогов
            </span>
            <div className="grid grid-cols-2 gap-2">
              {SCENARIO_BUTTONS.map((sc) => (
                <button
                  key={sc.id}
                  type="button"
                  onClick={() => handleStartScenario(sc.id)}
                  className="rounded-2xl border border-border bg-card p-3 text-left transition-colors hover:border-primary/45 hover:bg-secondary/40 active:scale-[0.98]"
                >
                  <p className="text-xs font-bold text-foreground">{sc.title}</p>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    {sc.subtitle}
                  </p>
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="block px-0.5 text-[11px] font-semibold text-muted-foreground">
              Или спросите по курсу
            </span>
            <div className="divide-y divide-border/60 overflow-hidden rounded-2xl border border-border bg-card">
              {QUICK_QUESTIONS.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => sendMessage(q)}
                  className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left text-xs font-semibold text-foreground transition-colors hover:bg-secondary/45"
                >
                  <span className="truncate">{q}</span>
                  <ArrowRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Chat Messages */}
      {messages.length > 0 && (
        <div className="space-y-3">
          {messages.map((msg) => {
            if (msg.role === 'user') {
              return (
                <div key={msg.id} className="flex justify-end">
                  <div className="max-w-[85%] rounded-2xl rounded-br-md bg-primary px-3.5 py-2.5 text-sm font-semibold text-[#F8FAFC]">
                    {msg.text}
                  </div>
                </div>
              );
            }

            const resp = msg.response;
            if (!resp) return null;
            const hintVisible = Boolean(revealedHints[msg.id]);

            return (
              <div key={msg.id} className="flex justify-start">
                <div className="w-full max-w-[95%] space-y-2.5 rounded-2xl rounded-bl-md border border-border bg-card p-3.5">
                  <p className="whitespace-pre-line text-xs leading-relaxed text-foreground">
                    {resp.textRu}
                  </p>

                  {resp.lezHighlight && (
                    <div className="rounded-xl border border-border/80 bg-secondary/40 px-3 py-2.5">
                      <p className="text-base font-black text-primary">
                        {resp.lezHighlight}
                      </p>
                      {resp.transcriptionRu && (
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {resp.transcriptionRu}
                        </p>
                      )}
                      {resp.dialogue?.nextPromptRu && (
                        <div className="mt-2 border-t border-border/60 pt-1.5">
                          {hintVisible ? (
                            <p className="text-xs text-muted-foreground">
                              Перевод: {resp.dialogue.nextPromptRu}
                            </p>
                          ) : (
                            <button
                              type="button"
                              onClick={() =>
                                setRevealedHints((prev) => ({
                                  ...prev,
                                  [msg.id]: true,
                                }))
                              }
                              className="text-[11px] font-semibold text-muted-foreground hover:text-foreground"
                            >
                              Показать перевод реплики
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {resp.cards && resp.cards.length > 0 && (
                    <div className="divide-y divide-border/60 rounded-xl border border-border/70 bg-background/50">
                      {resp.cards.map((c, idx) => (
                        <div
                          key={`${c.lez}-${idx}`}
                          className="px-3 py-2 text-xs"
                        >
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="font-bold text-primary">
                              {c.lez}
                            </span>
                            <span className="text-right text-foreground">
                              {c.ru}
                            </span>
                          </div>
                          {c.transcriptionRu && (
                            <p className="text-[11px] text-muted-foreground">
                              {c.transcriptionRu}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {resp.lessonLink && (
                    <Link
                      href={`/lesson/${resp.lessonLink.slug}`}
                      className="inline-flex items-center gap-1.5 text-xs font-bold text-primary hover:underline"
                    >
                      <span>{resp.lessonLink.titleRu}</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  )}
                </div>
              </div>
            );
          })}

          {loading && (
            <div className="flex justify-start">
              <div className="rounded-2xl border border-border bg-card px-3.5 py-2 text-xs text-muted-foreground">
                AI Tutor отвечает...
              </div>
            </div>
          )}
          <div ref={bottomRef} />
        </div>
      )}

      {/* Active Dialogue Controls */}
      {activeScenarioId && activeStepIndex !== null && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-border bg-secondary/40 px-3 py-2 text-xs">
          <span className="font-semibold text-foreground">
            Диалог · шаг {activeStepIndex + 1} / 3
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => sendMessage('подсказка')}
              className="inline-flex items-center gap-1 font-semibold text-primary hover:underline"
            >
              <HelpCircle className="h-3.5 w-3.5" />
              <span>Подсказка</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveScenarioId(null);
                setActiveStepIndex(null);
              }}
              className="text-muted-foreground hover:text-foreground"
            >
              Завершить
            </button>
          </div>
        </div>
      )}

      {/* Input Composer */}
      <div className="space-y-2 rounded-2xl border border-border bg-card p-2.5">
        {showLezgiKeys && (
          <div className="flex flex-wrap items-center gap-1 border-b border-border/60 pb-2">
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

        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendMessage(input);
          }}
          className="flex items-center gap-2"
        >
          <button
            type="button"
            onClick={() => setShowLezgiKeys((v) => !v)}
            aria-label="Клавиатура лезгинских букв"
            title="Лезгинские буквы (Ӏ, кӀ, гъ...)"
            className={cn(
              'flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition-colors',
              showLezgiKeys
                ? 'border-primary/50 bg-primary/15 text-primary'
                : 'border-border bg-secondary/50 text-muted-foreground hover:text-foreground'
            )}
          >
            <Keyboard className="h-4 w-4" />
          </button>

          <input
            ref={inputRef}
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={
              activeScenarioId
                ? 'Напишите ответ по-лезгински...'
                : 'Задайте вопрос или напишите фразу...'
            }
            className="min-w-0 flex-1 bg-transparent text-sm font-medium text-foreground placeholder:text-muted-foreground/60 focus:outline-none"
          />

          <button
            type="submit"
            disabled={!input.trim() || loading}
            aria-label="Отправить"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary text-[#F8FAFC] transition-opacity disabled:opacity-40"
          >
            <SendHorizontal className="h-4 w-4" />
          </button>
        </form>
      </div>
    </div>
  );
}
