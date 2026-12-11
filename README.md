# Lezgi Learn (`lezgi-learn`)

Открытая образовательная и AI/NLP-платформа для изучения, сохранения и технологического развития лезгинского языка.

**Живой сайт:** https://lezgi-learn.notsnowstorm.workers.dev

## Что реализовано (`v0.4.0` + ветка `feat/nlp-platform-audit-v1`)

- **Курс (Раздел 1, A1):** **11 модулей**, **88 уроков** и **528 упражнений** (приветствия, семья, числа 1–1000, прилагательные, родина и природа, гостеприимство, язык, движение, эргативный строй, самочувствие и эмоции, мир животных) с серверной проверкой ответов и защитой начисления XP.
- **Словарь и алфавит (`/dictionary`):** **1 732 опубликованные записи** (1 737 всего в бандле: существительные, глаголы, прилагательные, местоимения, числительные 1–1000, 52 животных с портретами, 371 фраза, 314 примеров) + интерактивный **45-буквенный лезгинский алфавит** (12 особых диграфов + 33 базовые буквы с IPA и переходом к словам).
- **Повторение (SRS / FSRS, `/review`):** интервальное повторение на `ts-fsrs` с серверным состоянием карточек и автоматическим планированием слов, в которых ученик ошибся в уроках.
- **Лезгинский NLP-движок:**
  - безопасная Unicode-нормализация палочки `Ӏ` (`U+04C0`), детектор смешения кириллицы/латиницы и фонетический IPA-разбор (`lib/lezgi-orthography.ts`);
  - морфологический анализатор корней, падежей, глагольных форм и грамматических ошибок (эргатив, датив, согласование с числительными, SOV — `features/nlp/morphology-engine.ts`).
- **Собственная ML-модель и честная оценка качества (`/translate`):**
  - baseline `lezgi-mt-db-1.0` (56-мерные субсловные эмбеддинги Int8 + IBM Model 1 EM + Bigram LM + SOV/SVO-декодер);
  - независимый zero-leakage бенчмарк (`npm run ml:eval`) с реальными метриками **BLEU-4, chrF++, Exact Match, Token F1, OOV** и проверкой утечки между обучающим и тестовым набором.
- **AI Tutor (`/ai`):** 5 режимов (**Учитель**, **Диалог**, **Проверка**, **Практика**, **Оценка**), реальный контекст ученика (уровень CEFR, текущий урок, слабые слова FSRS), единая оркестрация со словарём/морфологией/ML и дневная квота (5 сообщений/день).
- **Открытый REST API (`/api/v1/*`) и MCP-сервер (`/api/mcp` + `npm run mcp:stdio`):** 8 публичных API-эндпоинтов и 8 MCP-инструментов для Claude / ChatGPT поверх единого бэкенда.
- **Мультиязычная схема БД (`supabase/migrations/0005_multilingual_nlp_platform.sql`):** обратно совместимая схема PostgreSQL для `lez / ru / az / en`, источников, лицензий, диалектов, словоформ, аннотаций, аудиоресурсов и рецензирования носителями.

## Стек

- **Frontend / App:** Next.js 15 (App Router, TypeScript), Tailwind CSS, `next-intl`.
- **Backend / DB:** Supabase (PostgreSQL 15+, Auth, RLS), Cloudflare Workers (`@opennextjs/cloudflare`, Workers AI).
- **ML / NLP / SRS:** TypeScript IBM Model 1 + InfoNCE Dual-Encoder, `ts-fsrs`, Zod, Vitest.

---

## Быстрый старт и проверки

```bash
npm install
npm run content:validate   # Zod + целостность всех 1737 слов и 88 уроков
npm run typecheck          # TypeScript (tsc --noEmit)
npm run lint               # ESLint (next lint)
npm test                   # Все unit/integration/security/ML/MCP тесты (Vitest)
npm run ml:eval            # Независимый zero-leakage бенчмарк (BLEU-4, chrF++, Recall)
npm run build              # Production-сборка Next.js
```

Запуск локального сервера разработки и локального MCP-сервера:

```bash
npm run dev
npm run mcp:stdio
```

---

## Переменные окружения (`.env.example`)

- `NEXT_PUBLIC_SUPABASE_URL` — URL проекта Supabase (опционально для локального режима на JSON).
- `NEXT_PUBLIC_SUPABASE_ANON_KEY` — публичный anon-ключ Supabase.
- `SUPABASE_SERVICE_ROLE_KEY` — сервисный ключ (используется **только** в `npm run db:seed`, никогда не публикуется).
- `NEXT_PUBLIC_SITE_URL` — канонический URL сайта для SEO/sitemap.
- `NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION` — токен верификации Google Search Console.

---

## Документация

- [ML/NLP архитектура, Model Card и аудит NMT-моделей](docs/ml-architecture-and-model-card.md)
- [Публичный API `/api/v1/*` и MCP-сервер](docs/api-and-mcp.md)
- [Архитектура и схема БД](docs/architecture.md)
- [Руководство по добавлению слов и уроков](docs/content-guide.md)
- [Инженерные соглашения](docs/conventions.md)
- [История изменений](CHANGELOG.md)
