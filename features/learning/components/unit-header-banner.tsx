'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, X } from 'lucide-react';
import type { UnitWithLessons } from '@/features/learning/queries';
import { toCanonicalLezgiSearchForm } from '@/lib/lezgi-utils';
import { cn } from '@/lib/utils';

interface GuidebookPhrase {
  lez: string;
  ru: string;
  transcription?: string;
}

const GUIDEBOOK_PHRASES_BY_UNIT: Record<number, readonly GuidebookPhrase[]> = {
  1: [
    {
      lez: 'Салам алейкум, стха! — Алейкум салам!',
      ru: 'Здравствуй, брат! — И тебе мир!',
      transcription: 'сала́м але́йкум, стха — але́йкум сала́м',
    },
    {
      lez: 'Пакаман хийирар! — Хийирар хьуй!',
      ru: 'Доброе утро! — Пусть будут блага!',
      transcription: 'пакама́н хийира́р — хийира́р хьуй',
    },
    {
      lez: 'Пара чухсагъул! — Гьалал хьуй!',
      ru: 'Большое спасибо! — На здоровье!',
      transcription: 'пара́ чухсагъу́л — гьала́л хьуй',
    },
    {
      lez: 'Сагъ хьухь! Угъур хьуй!',
      ru: 'До свидания! Удачи!',
      transcription: 'сагъ хьухь! угъу́р хьуй',
    },
  ],
  2: [
    {
      lez: 'Ви тӀвар вуж я? — Зи тӀвар Али я.',
      ru: 'Как тебя зовут? — Меня зовут Али.',
      transcription: 'ви тӀвар вуж я? — зи тӀвар Али́ я',
    },
    {
      lez: 'Им чи хизан я: зи диде ва зи буба.',
      ru: 'Это наша семья: моя мама и мой папа.',
      transcription: 'им чи хиза́н я: зи диде́ ва зи буба́',
    },
    {
      lez: 'Зи буба духтур я.',
      ru: 'Мой отец — врач.',
      transcription: 'зи буба́ духту́р я',
    },
  ],
  3: [
    {
      lez: 'Ваз шумуд йис я? — Заз къад йис я.',
      ru: 'Сколько тебе лет? — Мне двадцать лет.',
      transcription: 'ваз шуму́д йис я? — заз къа́д йис я',
    },
    {
      lez: 'Къе жуьмя я. Пака киш я.',
      ru: 'Сегодня пятница. Завтра суббота.',
      transcription: 'къе жуьмя́ я. пака́ киш я',
    },
    {
      lez: 'Гатфар, гад, зул, кьуьд.',
      ru: 'Весна, лето, осень, зима.',
      transcription: 'гатфа́р, гад, зул, кьуьд',
    },
  ],
  4: [
    {
      lez: 'ЧӀехи стха ва гъвечӀи стха.',
      ru: 'Старший брат и младший брат.',
      transcription: 'чӀехи́ стха ва гъвечӀи́ стха',
    },
    {
      lez: 'Чими гад ва мекьи кьуьд.',
      ru: 'Тёплое лето и холодная зима.',
      transcription: 'чими́ гад ва мекьи́ кьуьд',
    },
    {
      lez: 'Ингье зи дуст!',
      ru: 'Вот мой друг!',
      transcription: 'ингье́ зи дуст',
    },
  ],
  5: [
    {
      lez: 'Им чи кӀвал я. Гьяркьуь куьче.',
      ru: 'Это наш дом. Широкая улица.',
      transcription: 'им чи кӀвал я. гьяркьуь́ куьче́',
    },
    {
      lez: 'Вун гьинай я? — Зун хуьряй я.',
      ru: 'Ты откуда? — Я из села.',
      transcription: 'вун гьина́й я? — зун хуьря́й я',
    },
    {
      lez: 'Къе цав гуьрчег я. Лацу жив.',
      ru: 'Сегодня небо красивое. Белый снег.',
      transcription: 'къе цав гуьрче́г я. лацу́ жив',
    },
  ],
  6: [
    {
      lez: 'Ша, илифа! Буюр, ацукьа!',
      ru: 'Заходи, будь гостем! Пожалуйста, присаживайся!',
      transcription: 'ша, или́фа! бую́р, ацу́кьа',
    },
    {
      lez: 'Ина чими чай ава. Кьел авач.',
      ru: 'Здесь есть тёплый чай. Соли нет.',
      transcription: 'ина́ чими́ чай ава́. кьел ава́ч',
    },
  ],
  7: [
    {
      lez: 'Заз чими чай кӀанзава.',
      ru: 'Я хочу тёплый чай.',
      transcription: 'заз чими́ чай кӀанзава́',
    },
    {
      lez: 'Заз лезги чӀал чида. — Багъишламиша, заз чидач.',
      ru: 'Я знаю лезгинский язык. — Извините, я не знаю.',
      transcription: 'заз лезги́ чӀал чида́ — багъишлами́ша, заз чида́ч',
    },
    {
      lez: 'Минет я, заз куьмек це!',
      ru: 'Пожалуйста, помоги мне!',
      transcription: 'мине́т я, заз куьме́к це',
    },
  ],
  8: [
    {
      lez: 'Зун кӀвализ физва.',
      ru: 'Я иду домой.',
      transcription: 'зун кӀвали́з физва́',
    },
    {
      lez: 'Зун шегьерда яшамиш жезва.',
      ru: 'Я живу в городе.',
      transcription: 'зун шегьерда́ яшами́ш жезва́',
    },
    {
      lez: 'Чун лезгидалди хъсандиз рахазва.',
      ru: 'Мы хорошо говорим по-лезгински.',
      transcription: 'чун лезгида́лди хъса́ндиз рахазва́',
    },
  ],
  9: [
    {
      lez: 'За чими фу незва. На чай хъвазва.',
      ru: 'Я ем тёплый хлеб. Ты пьёшь чай.',
      transcription: 'за чими́ фу незва́. на чай хъвазва́',
    },
    {
      lez: 'За ктаб кӀелзава. За кӀвалах ийизва.',
      ru: 'Я читаю книгу. Я работаю.',
      transcription: 'за ктаб кӀелзава́. за кӀвала́х ийизва́',
    },
    {
      lez: 'Зун физва · Заз кӀанзава · За ийизва.',
      ru: 'Я иду · Я хочу · Я делаю.',
      transcription: 'зун физва́ · заз кӀанзава́ · за ийизва́',
    },
  ],
  10: [
    {
      lez: 'Вун гьикӀ ава? — Чухсагъул, вири хъсан я!',
      ru: 'Как поживаешь? — Спасибо, всё хорошо!',
      transcription: 'вун гьикӀ ава́? — чухсагъу́л, вири́ хъсан я',
    },
    {
      lez: 'Вун хьтин дуст мад авач!',
      ru: 'Такого друга, как ты, больше нет!',
      transcription: 'вун хьти́н дуст мад ава́ч',
    },
  ],
  11: [
    {
      lez: 'Гьаятда кицӀ ва кац ава.',
      ru: 'Во дворе есть собака и кошка.',
      transcription: 'гьаятда́ кицӀ ва кац ава́',
    },
    {
      lez: 'Дагъда чӀехи лекь ава.',
      ru: 'В горах есть большой орёл.',
      transcription: 'дагъда́ чӀехи́ лекь ава́',
    },
    {
      lez: 'ВацӀа балугъ ава.',
      ru: 'В реке есть рыба.',
      transcription: 'вацӀа́ балу́гъ ава́',
    },
  ],
};

function stripUnitPrefix(title: string): string {
  return title.replace(/^Юнит \d+\.\s*/, '');
}

function countUnitWords(u: UnitWithLessons): number {
  const seen = new Set<string>();
  for (const lesson of u.lessons) {
    for (const w of lesson.words ?? []) {
      seen.add(toCanonicalLezgiSearchForm(w.lez));
    }
  }
  return seen.size;
}

interface UnitHeaderBannerProps {
  unit: UnitWithLessons;
  allUnits: UnitWithLessons[];
}

export function UnitHeaderBanner({ unit, allUnits }: UnitHeaderBannerProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<'words' | 'program'>('words');
  const [selectedUnitOrder, setSelectedUnitOrder] = useState<number>(
    unit.order_index
  );
  const [expandedProgramUnit, setExpandedProgramUnit] = useState<number | null>(
    unit.order_index
  );
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
      }
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen]);

  const cleanUnitTitle = stripUnitPrefix(unit.title_ru);

  const selectedUnit =
    allUnits.find((u) => u.order_index === selectedUnitOrder) ?? unit;
  const selectedCleanTitle = stripUnitPrefix(selectedUnit.title_ru);
  const regularLessons = selectedUnit.lessons.filter(
    (l) => !l.slug.includes('exam')
  );
  const selectedUnitPhrases =
    GUIDEBOOK_PHRASES_BY_UNIT[selectedUnit.order_index] ?? [];
  const selectedUnitWordCount = countUnitWords(selectedUnit);

  const totalCourseLessons = allUnits.reduce(
    (acc, u) => acc + u.lessons.length,
    0
  );
  const totalCompletedLessons = allUnits.reduce(
    (acc, u) => acc + u.completed_count,
    0
  );

  function handleOpenWords() {
    setSelectedUnitOrder(unit.order_index);
    setActiveTab('words');
    setIsOpen(true);
  }

  function handleOpenProgram() {
    setExpandedProgramUnit(unit.order_index);
    setActiveTab('program');
    setIsOpen(true);
  }

  function scrollToUnit(orderIndex: number) {
    setIsOpen(false);
    requestAnimationFrame(() => {
      const el = document.getElementById(`unit-${orderIndex}`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  return (
    <>
      {/* Unit Header Banner on the Course Map */}
      <div className="flex items-stretch justify-between overflow-hidden rounded-2xl border-2 border-b-4 border-[#B92B1C] bg-primary text-[#F8FAFC] shadow-[0_8px_20px_-8px_rgba(240,78,55,0.5)]">
        <button
          type="button"
          onClick={handleOpenProgram}
          className="group flex min-w-0 flex-1 flex-col items-start justify-center gap-1 px-4 py-3.5 text-left transition-colors hover:bg-black/10 active:bg-black/15"
          aria-label="Открыть программу и модули курса"
        >
          <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#F8FAFC]/85">
            <span>Раздел 1, Модуль {unit.order_index}</span>
          </span>
          <h2 className="text-balance text-[15px] font-black leading-snug text-[#F8FAFC] sm:text-base">
            {cleanUnitTitle}
          </h2>
        </button>

        <div className="flex shrink-0 items-center border-l-2 border-[#B92B1C]/60 px-3 py-3">
          <button
            type="button"
            onClick={handleOpenWords}
            aria-label="Справочник модуля"
            title="Справочник: слова уроков и программа"
            className="duo-card-3d flex h-11 w-11 items-center justify-center rounded-xl border-2 border-b-4 border-[#B92B1C] bg-[#D93D26] text-[#F8FAFC] transition-colors hover:bg-[#C8351F] active:translate-y-[2px] active:border-b-2"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={`/images/units/unit-${String(
                Math.min(11, Math.max(1, unit.order_index))
              ).padStart(2, '0')}.webp`}
              alt=""
              width={32}
              height={32}
              aria-hidden="true"
              className="h-8 w-8 shrink-0 object-contain drop-shadow-[0_2px_4px_rgba(0,0,0,0.32)]"
            />
          </button>
        </div>
      </div>

      {/* Clean Reference & Course Program Sheet */}
      {mounted &&
        isOpen &&
        createPortal(
          <div
            className="fixed inset-0 z-[100] flex items-end justify-center bg-black/65 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
            onClick={() => setIsOpen(false)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="reference-sheet-title"
              className="flex max-h-[88dvh] w-full max-w-md flex-col overflow-hidden rounded-t-2xl border border-border bg-background text-foreground shadow-2xl sm:rounded-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Minimalist Textbook Header + 2-Tab Switcher */}
              <div className="shrink-0 border-b border-border bg-background px-5 pt-4 pb-3.5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2
                      id="reference-sheet-title"
                      className="text-base font-bold tracking-tight text-foreground"
                    >
                      Справочник курса
                    </h2>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Раздел 1 · Базовый курс (A1) · {allUnits.length} модулей
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => setIsOpen(false)}
                    aria-label="Закрыть"
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                  >
                    <X className="h-4 w-4 stroke-[2.2]" />
                  </button>
                </div>

                <div
                  role="tablist"
                  aria-label="Разделы справочника"
                  className="mt-3 grid grid-cols-2 rounded-lg bg-secondary p-1 text-xs font-semibold"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === 'words'}
                    onClick={() => setActiveTab('words')}
                    className={cn(
                      'h-8 rounded-md transition-colors',
                      activeTab === 'words'
                        ? 'bg-background text-foreground shadow-sm'
                        : 'text-muted-foreground hover:text-foreground'
                    )}
                  >
                    Слова уроков
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === 'program'}
                    onClick={() => setActiveTab('program')}
                    className={cn(
                      'h-8 rounded-md transition-colors',
                      activeTab === 'program'
                        ? 'bg-background text-foreground shadow-sm'
                        : 'text-muted-foreground hover:text-foreground'
                    )}
                  >
                    Программа и модули
                  </button>
                </div>
              </div>

              {/* TAB 1: Exact Lesson Vocabulary & Grammar Notes */}
              {activeTab === 'words' ? (
                <div className="flex min-h-0 flex-1 flex-col">
                  {/* Compact Module 1..10 Selector */}
                  <div className="shrink-0 border-b border-border/70 bg-card/50 px-5 py-2.5">
                    <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
                      {allUnits.map((u) => {
                        const isSelected = u.order_index === selectedUnit.order_index;
                        return (
                          <button
                            key={u.slug}
                            type="button"
                            onClick={() => setSelectedUnitOrder(u.order_index)}
                            className={cn(
                              'flex h-7 min-w-7 shrink-0 items-center justify-center rounded-md px-2 text-xs font-semibold tabular-nums transition-colors',
                              isSelected
                                ? 'bg-primary text-[#F8FAFC]'
                                : 'bg-secondary/80 text-muted-foreground hover:text-foreground'
                            )}
                            title={`Модуль ${u.order_index}. ${stripUnitPrefix(u.title_ru)}`}
                          >
                            {u.order_index}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-6 overflow-y-auto px-5 py-4 pb-6">
                    {/* Selected Module Summary */}
                    <div className="space-y-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <h3 className="text-[15px] font-bold leading-snug text-foreground">
                          Модуль {selectedUnit.order_index}. {selectedCleanTitle}
                        </h3>
                        <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                          {selectedUnitWordCount} сл.
                        </span>
                      </div>
                      {selectedUnit.description_ru && (
                        <p className="text-xs leading-relaxed text-muted-foreground">
                          {selectedUnit.description_ru}
                        </p>
                      )}
                    </div>

                    {/* Lesson-by-Lesson Words & Grammar */}
                    {regularLessons.map((lesson) => {
                      const lessonWords = lesson.words ?? [];
                      const shortLessonTitle = lesson.title_ru.split(':')[0];

                      return (
                        <section key={lesson.slug} className="space-y-2.5">
                          <div className="flex items-baseline justify-between gap-3">
                            <h4 className="text-[13px] font-semibold text-foreground">
                              <span className="mr-1.5 tabular-nums text-primary">
                                {lesson.order_index}.
                              </span>
                              {shortLessonTitle}
                            </h4>
                            <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">
                              {lesson.is_completed ? 'Пройден · ' : ''}
                              {lessonWords.length} сл.
                            </span>
                          </div>

                          {lesson.grammar_tip_ru && (
                            <p className="border-l-2 border-border pl-3 text-xs leading-relaxed text-muted-foreground">
                              {lesson.grammar_tip_ru}
                            </p>
                          )}

                          {lessonWords.length > 0 && (
                            <div className="divide-y divide-border/60 overflow-hidden rounded-xl border border-border bg-card">
                              {lessonWords.map((w) => {
                                const showTranscription =
                                  Boolean(w.transcription_ru) &&
                                  toCanonicalLezgiSearchForm(w.transcription_ru!) !==
                                    toCanonicalLezgiSearchForm(w.lez);

                                return (
                                  <div
                                    key={w.lez}
                                    className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                                  >
                                    <div className="flex min-w-0 items-center gap-2.5">
                                      {w.image_path && (
                                        /* eslint-disable-next-line @next/next/no-img-element */
                                        <img
                                          src={w.image_path}
                                          alt={w.ru}
                                          width={36}
                                          height={36}
                                          loading="lazy"
                                          className="h-9 w-9 shrink-0 rounded-lg border border-border/80 bg-[#131D33] object-cover"
                                        />
                                      )}
                                      <div className="min-w-0">
                                        <span className="text-[13px] font-semibold text-foreground">
                                          {w.lez}
                                        </span>
                                        {showTranscription && (
                                          <span className="ml-1.5 text-[11px] text-muted-foreground">
                                            [{w.transcription_ru}]
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                    <span className="text-right text-xs text-muted-foreground">
                                      {w.ru}
                                    </span>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </section>
                      );
                    })}

                    {/* Compact Key Sentences Summary */}
                    {selectedUnitPhrases.length > 0 && (
                      <section className="space-y-2 pt-1">
                        <h4 className="text-xs font-semibold text-muted-foreground">
                          Примеры фраз модуля
                        </h4>
                        <div className="divide-y divide-border/60 overflow-hidden rounded-xl border border-border bg-card">
                          {selectedUnitPhrases.map((p) => (
                            <div key={p.lez} className="px-3.5 py-2.5">
                              <p className="text-[13px] font-semibold text-foreground">
                                {p.lez}
                              </p>
                              <p className="mt-0.5 text-xs text-muted-foreground">
                                {p.ru}
                              </p>
                            </div>
                          ))}
                        </div>
                      </section>
                    )}
                  </div>
                </div>
              ) : (
                /* TAB 2: Full Course Program & All 10 Modules */
                <div className="space-y-3.5 overflow-y-auto px-5 py-4 pb-6">
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span>{allUnits.length} модулей · {totalCourseLessons} уроков</span>
                    <span className="tabular-nums font-medium text-foreground">
                      Пройдено {totalCompletedLessons} из {totalCourseLessons}
                    </span>
                  </div>

                  <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
                    {allUnits.map((u) => {
                      const isExpanded = expandedProgramUnit === u.order_index;
                      const isDone =
                        u.lessons.length > 0 &&
                        u.completed_count >= u.lessons.length;
                      const uWordCount = countUnitWords(u);

                      return (
                        <div key={u.slug}>
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedProgramUnit((prev) =>
                                prev === u.order_index ? null : u.order_index
                              )
                            }
                            aria-expanded={isExpanded}
                            className="flex w-full items-start justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-secondary/40"
                          >
                            <div className="flex min-w-0 items-start gap-3">
                              <span
                                className={cn(
                                  'mt-0.5 text-xs font-bold tabular-nums',
                                  isDone || u.completed_count > 0
                                    ? 'text-primary'
                                    : 'text-muted-foreground'
                                )}
                              >
                                {String(u.order_index).padStart(2, '0')}
                              </span>
                              <div className="min-w-0">
                                <p className="text-sm font-semibold leading-snug text-foreground">
                                  {stripUnitPrefix(u.title_ru)}
                                </p>
                                <p className="mt-0.5 text-xs text-muted-foreground">
                                  {u.lessons.length - 1} уроков + экзамен ·{' '}
                                  {uWordCount} слов
                                </p>
                              </div>
                            </div>

                            <div className="flex shrink-0 items-center gap-2 pt-0.5">
                              {isDone ? (
                                <Check className="h-4 w-4 text-emerald-500" />
                              ) : (
                                <span className="text-xs tabular-nums text-muted-foreground">
                                  {u.completed_count}/{u.lessons.length}
                                </span>
                              )}
                              <ChevronDown
                                className={cn(
                                  'h-4 w-4 text-muted-foreground transition-transform duration-150',
                                  isExpanded && 'rotate-180'
                                )}
                              />
                            </div>
                          </button>

                          {isExpanded && (
                            <div className="space-y-3 border-t border-border/60 bg-secondary/20 px-4 py-3.5">
                              {u.description_ru && (
                                <p className="text-xs leading-relaxed text-muted-foreground">
                                  {u.description_ru}
                                </p>
                              )}

                              <ol className="space-y-1.5">
                                {u.lessons.map((lesson) => {
                                  const isExam = lesson.slug.includes('exam');
                                  const lTitle = isExam
                                    ? 'Экзамен раздела'
                                    : lesson.title_ru.split(':')[0];
                                  const lWords = lesson.words?.length ?? 0;

                                  return (
                                    <li
                                      key={lesson.slug}
                                      className="flex items-baseline justify-between gap-3 text-xs"
                                    >
                                      <span
                                        className={cn(
                                          'min-w-0 truncate',
                                          lesson.is_completed
                                            ? 'font-medium text-foreground'
                                            : 'text-muted-foreground'
                                        )}
                                      >
                                        <span className="mr-1.5 tabular-nums text-muted-foreground">
                                          {lesson.order_index}.
                                        </span>
                                        {lTitle}
                                      </span>

                                      <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">
                                        {lesson.is_completed
                                          ? 'пройден'
                                          : isExam
                                            ? 'тест'
                                            : `${lWords} сл.`}
                                      </span>
                                    </li>
                                  );
                                })}
                              </ol>

                              <div className="flex items-center gap-2 pt-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedUnitOrder(u.order_index);
                                    setActiveTab('words');
                                  }}
                                  className="h-9 flex-1 rounded-lg border border-border bg-background px-3 text-xs font-semibold text-foreground transition-colors hover:bg-secondary"
                                >
                                  Слова модуля
                                </button>
                                <button
                                  type="button"
                                  onClick={() => scrollToUnit(u.order_index)}
                                  className="h-9 flex-1 rounded-lg bg-primary px-3 text-xs font-semibold text-[#F8FAFC] transition-opacity hover:opacity-90"
                                >
                                  К урокам на карте
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
