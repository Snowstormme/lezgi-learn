# Changelog

All notable changes to **Lezgi Learn** are documented in this file.
Versioning follows [Semantic Versioning](https://semver.org/).

## [0.4.0] — 2026-12-05

### Added
- **Вкладка AI и собственная ML-модель перевода (`/ai`)**:
  - Обучена компактная двунаправленная модель (`ru ↔ lez`) исключительно на внутренней проверенной базе проекта (**952 параллельные пары**, **327 слов словаря**, разговорник и примеры из 80 уроков) без внешних корпусов и сторонних LLM API (`npm run ml:train`).
  - Гибридная архитектура: 56-мерный субсловный нейроэнкодер (InfoNCE + Adam, `Int8`-квантование) для распознавания падежных и родовых словоформ + статистическое выравнивание **IBM Model 1** (20 итераций EM), биграммная языковая модель и учёт порядка слов SOV.
  - Честная обработка слов вне базы без выдумывания несуществующей лексики, показ процента уверенности, пословного выравнивания и ближайших примеров из корпуса.
- **Растровые иконки ковра «Сумаг» и обновлённое SEO-превью**:
  - Добавлены `favicon.ico`, `favicon-48.png`, `icon-192.png`, `icon-512.png`, `apple-touch-icon.png` и обновлённый баннер `og-image.png` под требования Google Search и PWA.

### Changed & Removed
- **Чистка интерфейса и отказ от лишней геймификации**:
  - Убрана система очков опыта (**XP**), дублирующая страница `/progress`, комбо-плашки в уроках, лишние значки проверки в словаре и шаблонный маркетинговый текст в профиле, достижениях и уроках.
  - В профиле вместо XP отображается число пройденных уроков; цель медали «300 слов» приведена в соответствие с объёмом словаря (327 слов).
  - Убрана синтетическая `ru-RU` озвучка в карточках курса и словаря до добавления записей носителей.
- **Точечная поисковая индексация и уборка кода**:
  - В `sitemap.xml` и `robots.txt` оставлены для индексации только `/`, `/learn` и `/translate`.
  - Удалены неиспользуемые модули, устаревшие CSS-правила и лишние ключи локализации; обновлён `README.md`.

## [0.3.0] — 2026-12-05

### Added
- **Полная учебная программа Раздела 1 (A1) — 10 модулей, 80 уроков и 480 упражнений (`/learn`)**:
  - Курс расширен с 1 модуля до пошаговой методической программы из **10 модулей** (по 7 обучающих уроков + сундук этапа + итоговый экзамен раздела в каждом модуле) с полным охватом всех **327 слов** словаря:
    1. Приветствия, вежливость и прощание
    2. Знакомство, местоимения и семья
    3. Числа, возраст и календарь (включая двадцатеричный счёт `20–1000`)
    4. Цвета, качества и парные противоположности
    5. Дом, аул, погода и природа гор
    6. Гостеприимство, еда и глагол наличия `ава / авач`
    7. Хочу, люблю и знаю: модель дательного субъекта `заз / ваз` и язык
    8. Движение, встречи и повседневный день (непереходные глаголы на `-зва`)
    9. Активное действие: эргатив `за / на` и переходные глаголы
    10. Человек, здоровье, чувства и частицы живой речи
  - **Чистый книжный «Справочник курса» и «Программа и модули»**: точные таблицы слов каждого урока (`лезгинский`, `[транскрипция с ударением]`, `перевод`), правила по урокам, переключение между модулями `1–10` и полное оглавление курса с быстрым переходом на карту.
- **Расширенный и на 100% проверенный словарь (`/dictionary` — 327 слов)**:
  - Добавлены существительные, ключевые глаголы (`тӀуьн`, `фин`, `кӀан хьун`, `авун`, `лугьун`, `яшамиш хьун`, `килигун`, `ава / авач` и др.), числительные от `1` до `1000` с сортировкой по возрастанию, цвета и антонимы прилагательных, частицы живой речи, лексика погоды и частей тела.
  - Все **327 опубликованных карточек** и все фильтры частей речи отмечены статусом **«Проверено»** (`verified: true`).
- **Минималистичный строгий переводчик по словарю (`/translate`)**:
  - Чистый split-интерфейс в духе Apple Translate / DeepL с мгновенным клиентским поиском (`0 мс`), оранжевым выделением языков (`Русский` ↔ `Лезгинский`), поиском числительных цифрами и словами, без выдуманных черновых склеек.
- **Прогресс, «Живой огонь» серии дней и учёт часового пояса (`/progress`)**:
  - Корректное определение локального дня недели и серии занятий подряд (`lezgi_tz_offset`, `lezgi_activity_log`), тёмные модальные окна опыта (XP) и серии дней с живым пламенем, обновлённый экран результатов урока.
- **Профиль ученика с 12 коллекционными медалями и выбором аватара (`/profile`)**:
  - 12 наград с прогрессом и закреплением главной медали (`pinned_medal_id`), 8 авторских пресетов аватаров и загрузка собственного фото (`avatar_id`), встроенное редактирование имени.
- **Визуал горной тропы, светлая/тёмная тема и плавная навигация**:
  - 3D каменная горная тропа (`RoadCobble`), медальоны-маяки уроков (`01..07`), бесшовный горный фон сумерек/рассвета (`LearnTwilightBackdrop`), светлая и тёмная темы сайта, предзагрузка вкладок и плавный скользящий индикатор нижнего меню.

## [0.2.0] — 2026-11-23

### Added
- **Daily Spaced Repetition (SRS) Review Mode (`/review`)**:
  - Replaced the generic starter deck with a strict daily review queue built **only from words taught in lessons the user has already completed** (`collectLearnedWordSlugs`).
  - Simplified flashcard grading to 2 tactile 3D buttons: **«Не помню»** (re-queues at the end of today's session) and **«Помню»** (schedules the next FSRS interval).
  - Added cookie-backed SRS persistence (`lezgi_guest_srs`) so spaced repetition works seamlessly for guests without login, alongside Supabase `user_word_cards` for signed-in users.
  - Added clean empty state (prompting Lesson 1 when no lessons are completed yet), all-caught-up state with next review countdown, and celebratory CSS confetti burst on session completion.

## [0.1.0] — 2026-11-22

### Added
- **Course Path & Progression (`/learn`)**:
  - 10 structured lessons + capstone **«Экзамен раздела»** (`u1-l11-unit-exam`) with sequential lesson unlocking for both guests (cookie-backed) and authenticated Supabase users.
  - Winding mountain road with glossy 3D lesson pucks, interactive «Сундук этапа» golden 3D milestone chest (`+25 XP`), night-sky mountain backdrop, and 5 animated SVG scenes (`PathDecor`).
  - Pure-CSS celebratory confetti bursts on chest claims and lesson completion (`70%+`).
- **Start Screen & Brand Identity (`/`)**:
  - Minimalist start screen with authentic stepped South Dagestan **«Сумаг»** carpet medallion portal (`app/icon.svg`, `public/icon.svg`, `LezgiBrandIcon`, `public/og-image.png`).
- **Dictionary, Translator & SRS Review**:
  - Lezgi–Russian dictionary (`/dictionary`) with search, examples, and speech/audio playback.
  - Phrase-backed translator (`/translate`) and spaced-repetition review deck (`/review`).
- **SEO & Deployment**:
  - `robots.txt`, `sitemap.xml`, per-section canonical/OpenGraph/JSON-LD metadata, Google Search Console verification, IndexNow submission script, and Cloudflare Workers OpenNext deployment.
