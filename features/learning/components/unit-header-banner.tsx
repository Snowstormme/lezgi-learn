'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Lightbulb,
  Lock,
  MessageSquareQuote,
  NotebookText,
  Sparkles,
  X,
} from 'lucide-react';
import type { UnitWithLessons } from '@/features/learning/queries';
import { cn } from '@/lib/utils';

interface GuidebookPhrase {
  lez: string;
  ru: string;
  transcription: string;
  note?: string;
}

const GUIDEBOOK_PHRASES_BY_UNIT: Record<number, readonly GuidebookPhrase[]> = {
  1: [
    {
      lez: 'Салам алейкум, стха! — Алейкум салам!',
      ru: 'Здравствуй, брат! — И тебе мир!',
      transcription: 'сала́м але́йкум, стха — але́йкум сала́м',
      note: 'Традиционное уважительное приветствие и ответ на него.',
    },
    {
      lez: 'Пакаман хийирар! — Хийирар хьуй!',
      ru: 'Доброе утро! — Пусть будут блага!',
      transcription: 'пакама́н хийира́р — хийира́р хьуй',
      note: 'Днём говорят «Нисинин хийирар», вечером — «Нянин хийирар».',
    },
    {
      lez: 'Пара чухсагъул! — Гьалал хьуй!',
      ru: 'Большое спасибо! — На здоровье (пожалуйста)!',
      transcription: 'пара́ чухсагъу́л — гьала́л хьуй',
    },
    {
      lez: 'Ун, гьелбетда! / Ваъ, багъишламиша.',
      ru: 'Да, конечно! / Нет, извините.',
      transcription: 'ун, гьелбе́тда / ваъ, багъишлами́ша',
    },
    {
      lez: 'Сагъ хьухь! Угъур хьуй!',
      ru: 'До свидания (будь здоров)! Удачи!',
      transcription: 'сагъ хьухь! угъу́р хьуй',
    },
  ],
  2: [
    {
      lez: 'Ви тӀвар вуж я? — Зи тӀвар Али я.',
      ru: 'Как тебя зовут? — Меня зовут Али.',
      transcription: 'ви тӀвар вуж я? — зи тӀвар Али́ я',
      note: 'В лезгинском нет рода: «зи» — и мой, и моя; «ам» — и он, и она.',
    },
    {
      lez: 'Зун гзаф шад я!',
      ru: 'Я очень рад (приятно познакомиться)!',
      transcription: 'зун гзаф шад я',
    },
    {
      lez: 'Им чи хизан я: зи диде ва зи буба.',
      ru: 'Это наша семья: моя мама и мой папа.',
      transcription: 'им чи хиза́н я: зи диде́ ва зи буба́',
    },
    {
      lez: 'Им зи чӀехи буба я.',
      ru: 'Это мой дедушка.',
      transcription: 'им зи чӀехи́ буба́ я',
    },
    {
      lez: 'Зи буба духтур я.',
      ru: 'Мой отец — врач.',
      transcription: 'зи буба́ духту́р я',
      note: 'Глагол-связка «я» всегда ставится в самый конец предложения.',
    },
  ],
  3: [
    {
      lez: 'Сад, кьвед, пуд, кьуд, вад.',
      ru: 'Один, два, три, четыре, пять.',
      transcription: 'са́д, кьве́д, пу́д, кьу́д, ва́д',
      note: 'После числительных существительное всегда стоит в ед. числе: «пуд югъ» (три дня).',
    },
    {
      lez: 'Къад (20) · Къанни цӀуд (30) · ЯхцӀур (40) · ЯхцӀурни цӀуд (50).',
      ru: 'Двадцать · Тридцать · Сорок · Пятьдесят.',
      transcription: 'къа́д · къанни́ цӀу́д · яхцӀу́р · яхцӀурни́ цӀу́д',
      note: 'Двадцатеричный счёт: 30 = 20 + 10, а 50 = 40 + 10.',
    },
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
      lez: 'Лацу · ЧӀулав · Яру · Къацу · Хъипи · Рехи.',
      ru: 'Белый · Чёрный · Красный · Зелёный · Жёлтый · Серый.',
      transcription: 'лацу́ · чӀула́в · яру́ · къацу́ · хъипи́ · рехи́',
      note: 'Прилагательное перед существительным никогда не меняет окончаний.',
    },
    {
      lez: 'ЧӀехи стха ва гъвечӀи стха.',
      ru: 'Старший брат и младший брат.',
      transcription: 'чӀехи́ стха ва гъвечӀи́ стха',
    },
    {
      lez: 'Чими гад ва мекьи кьуьд.',
      ru: 'Тёплое лето и холодная зима.',
      transcription: 'чими́ гад ва мекьи́ кьуьд',
      note: 'О погоде говорят «мекьи», а о холодной воде и предметах — «къайи».',
    },
    {
      lez: 'ЦӀийи йис · Яргъи югъ · Къуватлу инсан.',
      ru: 'Новый год · Длинный день · Сильный человек.',
      transcription: 'цӀийи́ йис · яргъи́ югъ · къуватлу́ инса́н',
    },
    {
      lez: 'Ингье зи дуст!',
      ru: 'Вот (рядом) мой друг!',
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
      note: '«Гьина?» — где?, а «гьинай?» — откуда?.',
    },
    {
      lez: 'Къайи булах · Дерин гьуьл · Гуьрчег дагъ.',
      ru: 'Холодный родник · Глубокое море · Красивая гора.',
      transcription: 'къайи́ була́х · дери́н гьуьл · гуьрче́г дагъ',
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
      note: '«Ава» означает наличие предмета в месте, а «авач» — отсутствие.',
    },
    {
      lez: 'Чими фу · Лацу нек · Ширин вирт · Яру ич.',
      ru: 'Тёплый хлеб · Белое молоко · Сладкий мёд · Красное яблоко.',
      transcription: 'чими́ фу · лацу́ нек · шири́н вирт · яру́ ич',
    },
    {
      lez: 'Са истикан яд ва гъвечӀи тӀур.',
      ru: 'Один стакан воды и маленькая ложка.',
      transcription: 'са истика́н яд ва гъвечӀи́ тӀур',
    },
  ],
  7: [
    {
      lez: 'Заз чими чай кӀанзава.',
      ru: 'Я хочу тёплый чай.',
      transcription: 'заз чими́ чай кӀанзава́',
      note: 'С глаголами желания, любви и знания субъект ставится в дательный падеж: «заз» (мне), «ваз» (тебе).',
    },
    {
      lez: 'Заз лезги чӀал чида. — Багъишламиша, заз чидач.',
      ru: 'Я знаю лезгинский язык. — Извините, я не знаю.',
      transcription: 'заз лезги́ чӀал чида́ — багъишлами́ша, заз чида́ч',
    },
    {
      lez: 'Им цӀийи гафарган я. Ви жаваб дуьз я!',
      ru: 'Это новый словарь. Твой ответ правильный!',
      transcription: 'им цӀийи́ гафарга́н я. ви жава́б дуьз я',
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
      note: 'С глаголами движения подлежащее стоит в обычной форме «зун / вун», а суффикс «-зва» образует настоящее время для всех лиц.',
    },
    {
      lez: 'Зун шегьерда яшамиш жезва.',
      ru: 'Я живу в городе.',
      transcription: 'зун шегьерда́ яшами́ш жезва́',
    },
    {
      lez: 'ДакӀардиз килиг! Аял ксузва.',
      ru: 'Посмотри в окно! Ребёнок спит.',
      transcription: 'дакӀарди́з кили́г! ая́л ксузва́',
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
      note: 'Эргатив: когда действие переходит на предмет, вместо «зун / вун» ставится «за / на», а сам предмет остаётся без окончаний!',
    },
    {
      lez: 'За ктаб кӀелзава. На чар кхьизва.',
      ru: 'Я читаю книгу. Ты пишешь письмо.',
      transcription: 'за ктаб кӀелзава́. на чар кхьизва́',
    },
    {
      lez: 'На дуьз лугьузва! За кӀвалах ийизва.',
      ru: 'Ты правильно говоришь! Я работаю.',
      transcription: 'на дуьз лугьузва́! за кӀвала́х ийизва́',
    },
    {
      lez: 'Зун физва · Заз кӀанзава · За ийизва.',
      ru: 'Я иду · Я хочу · Я делаю (три модели субъекта).',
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
      lez: 'Кьил · Вил · Яб · Гъил · КӀвач · РикӀ.',
      ru: 'Голова · Глаз · Ухо · Рука · Нога · Сердце.',
      transcription: 'кьил · вил · яб · гъил · кӀвач · рикӀ',
    },
    {
      lez: 'Бахтлу уьмуьр ва чӀехи шадвал!',
      ru: 'Счастливой жизни и большой радости!',
      transcription: 'бахтлу́ уьмуь́р ва чӀехи́ шадва́л',
    },
    {
      lez: 'Вун хьтин дуст мад авач!',
      ru: 'Такого друга, как ты, больше нет!',
      transcription: 'вун хьти́н дуст мад ава́ч',
      note: 'Частицы «хьиз» (словно) и «хьтин» (такой как) ставятся после слова сравнения.',
    },
  ],
};

interface UnitHeaderBannerProps {
  unit: UnitWithLessons;
  allUnits: UnitWithLessons[];
}

export function UnitHeaderBanner({ unit, allUnits }: UnitHeaderBannerProps) {
  const [openModal, setOpenModal] = useState<'sections' | 'guidebook' | null>(
    null
  );
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!openModal) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpenModal(null);
      }
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [openModal]);

  const cleanUnitTitle = unit.title_ru.replace(/^Юнит \d+\.\s*/, '');
  const lessonsWithTips = unit.lessons.filter(
    (l) => Boolean(l.grammar_tip_ru) && !l.slug.includes('exam')
  );
  const guidebookPhrases =
    GUIDEBOOK_PHRASES_BY_UNIT[unit.order_index] ?? GUIDEBOOK_PHRASES_BY_UNIT[1]!;

  const activeUnitSlug =
    allUnits.find((u) => u.lessons.some((l) => l.is_unlocked && !l.is_completed))
      ?.slug ?? allUnits[0]?.slug;

  function scrollToUnit(orderIndex: number) {
    setOpenModal(null);
    requestAnimationFrame(() => {
      const el = document.getElementById(`unit-${orderIndex}`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  return (
    <>
      {/* Duolingo-style Unit Header Banner */}
      <div className="flex items-stretch justify-between overflow-hidden rounded-2xl border-2 border-b-4 border-[#B92B1C] bg-primary text-[#F8FAFC] shadow-[0_8px_20px_-8px_rgba(240,78,55,0.5)]">
        {/* Left interactive area: opens Sections / Modules overview */}
        <button
          type="button"
          onClick={() => setOpenModal('sections')}
          className="group flex min-w-0 flex-1 flex-col items-start justify-center gap-1 px-4 py-3.5 text-left transition-colors hover:bg-black/10 active:bg-black/15"
          aria-label="Открыть разделы и модули курса"
        >
          <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#F8FAFC]/85">
            <span>Раздел 1, Модуль {unit.order_index}</span>
            <span className="rounded-md bg-black/20 px-1.5 py-0.5 text-[10px] tabular-nums text-[#F8FAFC]">
              {unit.completed_count}/{unit.lessons.length}
            </span>
          </span>
          <h2 className="text-balance text-[15px] font-black leading-snug text-[#F8FAFC] sm:text-base">
            {cleanUnitTitle}
          </h2>
        </button>

        {/* Duolingo vertical divider + compact right-side Guidebook icon button */}
        <div className="flex shrink-0 items-center border-l-2 border-[#B92B1C]/60 px-3 py-3">
          <button
            type="button"
            onClick={() => setOpenModal('guidebook')}
            aria-label="Справочник модуля"
            title="Справочник модуля — фразы и подсказки"
            className="duo-card-3d flex h-11 w-11 items-center justify-center rounded-xl border-2 border-b-4 border-[#B92B1C] bg-[#D93D26] text-[#F8FAFC] transition-colors hover:bg-[#C8351F] active:translate-y-[2px] active:border-b-2"
          >
            <NotebookText className="h-5 w-5 stroke-[2.3]" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Modal 1: Course Section 1 & All 10 Modules Roadmap */}
      {mounted &&
        openModal === 'sections' &&
        createPortal(
          <div
            className="fixed inset-0 z-[100] flex items-end justify-center bg-black/70 p-0 backdrop-blur-sm sm:items-center sm:p-4"
            onClick={() => setOpenModal(null)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="course-sections-title"
              className="animate-duo-popover flex max-h-[86dvh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl border-2 border-border bg-background text-foreground shadow-2xl sm:rounded-3xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b-2 border-border bg-card px-5 py-4">
                <div>
                  <p className="text-[10px] font-extrabold uppercase tracking-widest text-primary">
                    Раздел 1 · Основы (A1) · 10 модулей
                  </p>
                  <h2
                    id="course-sections-title"
                    className="text-lg font-black tracking-tight"
                  >
                    Модули курса
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setOpenModal(null)}
                  aria-label="Закрыть"
                  className="duo-card-3d flex h-9 w-9 items-center justify-center rounded-xl border-2 border-border bg-secondary text-muted-foreground hover:text-foreground"
                >
                  <X className="h-4 w-4 stroke-[2.5]" />
                </button>
              </div>

              <div className="space-y-3 overflow-y-auto p-4 pb-6">
                {allUnits.map((u) => {
                  const total = Math.max(1, u.lessons.length);
                  const pct = Math.min(
                    100,
                    Math.round((u.completed_count / total) * 100)
                  );
                  const isDone = u.completed_count >= u.lessons.length;
                  const isCurrentUnit = u.slug === activeUnitSlug;
                  const isUnlockedUnit = u.lessons.some((l) => l.is_unlocked);

                  return (
                    <div
                      key={u.slug}
                      className={cn(
                        'rounded-2xl border-2 border-b-4 bg-card p-4 shadow-sm',
                        isCurrentUnit || isDone ? 'border-primary' : 'border-border'
                      )}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <span
                            className={cn(
                              'inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider',
                              isDone
                                ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                : isCurrentUnit
                                  ? 'bg-primary/15 text-primary'
                                  : 'bg-secondary text-muted-foreground'
                            )}
                          >
                            {isDone ? (
                              <>
                                <Check className="h-3 w-3 stroke-[3]" />
                                Модуль пройден
                              </>
                            ) : isCurrentUnit ? (
                              <>
                                <Sparkles className="h-3 w-3" />
                                Текущий модуль
                              </>
                            ) : (
                              <>
                                <Lock className="h-3 w-3" />
                                Раздел 1 · Модуль {u.order_index}
                              </>
                            )}
                          </span>
                          <h3 className="mt-1.5 text-base font-black leading-snug">
                            Модуль {u.order_index}.{' '}
                            {u.title_ru.replace(/^Юнит \d+\.\s*/, '')}
                          </h3>
                        </div>
                        <span className="shrink-0 rounded-xl border border-border bg-secondary px-2.5 py-1 text-xs font-extrabold tabular-nums">
                          {u.completed_count}/{u.lessons.length}
                        </span>
                      </div>

                      {u.description_ru && (
                        <p className="mt-1.5 text-xs font-semibold leading-relaxed text-muted-foreground">
                          {u.description_ru}
                        </p>
                      )}

                      <ol className="mt-2.5 space-y-1 rounded-xl border border-border/70 bg-secondary/45 px-3 py-2">
                        {u.lessons.map((lesson) => {
                          const shortTitle = lesson.slug.includes('exam')
                            ? 'Экзамен раздела'
                            : lesson.title_ru.split(':')[0];
                          return (
                            <li
                              key={lesson.slug}
                              className="flex items-center justify-between gap-2 text-[11px] font-bold leading-snug"
                            >
                              <span
                                className={cn(
                                  'truncate',
                                  lesson.is_completed
                                    ? 'text-foreground'
                                    : 'text-muted-foreground'
                                )}
                              >
                                <span className="mr-1.5 tabular-nums text-primary">
                                  {String(lesson.order_index).padStart(2, '0')}.
                                </span>
                                {shortTitle}
                              </span>
                              {lesson.is_completed && (
                                <Check className="h-3 w-3 shrink-0 stroke-[3] text-emerald-500" />
                              )}
                            </li>
                          );
                        })}
                      </ol>

                      <div className="mt-3 h-2.5 w-full overflow-hidden rounded-full border border-border bg-secondary">
                        <div
                          className="h-full rounded-full bg-primary transition-all duration-300"
                          style={{
                            width: `${Math.max(pct, u.completed_count > 0 ? 10 : 0)}%`,
                          }}
                        />
                      </div>

                      <button
                        type="button"
                        onClick={() => scrollToUnit(u.order_index)}
                        className={cn(
                          'duo-card-3d mt-3.5 flex h-10 w-full items-center justify-center rounded-xl border-2 border-b-4 text-xs font-extrabold uppercase tracking-wider',
                          isUnlockedUnit
                            ? 'border-[#B92B1C] bg-primary text-[#F8FAFC]'
                            : 'border-border bg-secondary text-foreground'
                        )}
                      >
                        {isDone
                          ? 'Повторить модуль'
                          : isCurrentUnit
                            ? 'Продолжить обучение'
                            : 'Посмотреть уроки на карте'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Modal 2: Duolingo-style Unit Guidebook */}
      {mounted &&
        openModal === 'guidebook' &&
        createPortal(
          <div
            className="fixed inset-0 z-[100] flex items-end justify-center bg-black/70 p-0 backdrop-blur-sm sm:items-center sm:p-4"
            onClick={() => setOpenModal(null)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="unit-guidebook-title"
              className="animate-duo-popover flex max-h-[88dvh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl border-2 border-border bg-background text-foreground shadow-2xl sm:rounded-3xl"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Vermillion Guidebook Header */}
              <div className="flex items-start justify-between gap-3 border-b-2 border-[#B92B1C] bg-primary px-5 py-4 text-[#F8FAFC]">
                <div className="flex items-center gap-3">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border-2 border-[#F8FAFC]/30 bg-black/15">
                    <NotebookText className="h-6 w-6 stroke-[2.2]" />
                  </div>
                  <div>
                    <p className="text-[10px] font-extrabold uppercase tracking-widest text-[#F8FAFC]/85">
                      Справочник · Модуль {unit.order_index}
                    </p>
                    <h2
                      id="unit-guidebook-title"
                      className="text-base font-black leading-snug"
                    >
                      {cleanUnitTitle}
                    </h2>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setOpenModal(null)}
                  aria-label="Закрыть справочник"
                  className="duo-card-3d flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border-2 border-[#B92B1C] bg-[#D93D26] text-[#F8FAFC] hover:bg-[#C8351F]"
                >
                  <X className="h-4 w-4 stroke-[2.6]" />
                </button>
              </div>

              <div className="space-y-5 overflow-y-auto p-4 pb-6">
                {/* Key Phrases Section */}
                <section className="space-y-2.5">
                  <div className="flex items-center gap-2 px-1">
                    <MessageSquareQuote className="h-4 w-4 text-primary" />
                    <h3 className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground">
                      Ключевые фразы модуля
                    </h3>
                  </div>

                  <div className="space-y-2">
                    {guidebookPhrases.map((phrase) => (
                      <div
                        key={phrase.lez}
                        className="rounded-2xl border-2 border-border bg-card p-3.5"
                      >
                        <p className="text-sm font-black text-foreground">
                          {phrase.lez}
                        </p>
                        <p className="mt-0.5 text-[11px] font-bold text-primary">
                          [{phrase.transcription}]
                        </p>
                        <p className="mt-1 text-xs font-bold text-muted-foreground">
                          {phrase.ru}
                        </p>
                        {phrase.note && (
                          <p className="mt-1.5 border-t border-border/70 pt-1.5 text-[11px] leading-snug text-muted-foreground">
                            {phrase.note}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </section>

                {/* Grammar & Cultural Tips per Lesson */}
                {lessonsWithTips.length > 0 && (
                  <section className="space-y-2.5">
                    <div className="flex items-center gap-2 px-1">
                      <Lightbulb className="h-4 w-4 text-amber-500" />
                      <h3 className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground">
                        Подсказки и грамматика по урокам
                      </h3>
                    </div>

                    <div className="space-y-2.5">
                      {lessonsWithTips.map((lesson) => (
                        <div
                          key={lesson.slug}
                          className="rounded-2xl border-2 border-border bg-card p-3.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-primary">
                              <span>Урок {lesson.order_index}</span>
                            </span>
                            {lesson.is_completed && (
                              <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-extrabold text-emerald-600 dark:text-emerald-400">
                                <Check className="h-3 w-3 stroke-[3]" />
                                Пройден
                              </span>
                            )}
                          </div>
                          <h4 className="mt-1 text-xs font-black text-foreground">
                            {lesson.title_ru}
                          </h4>
                          <p
                            className={cn(
                              'mt-1.5 text-xs leading-relaxed text-muted-foreground'
                            )}
                          >
                            {lesson.grammar_tip_ru}
                          </p>
                        </div>
                      ))}
                    </div>
                  </section>
                )}
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
