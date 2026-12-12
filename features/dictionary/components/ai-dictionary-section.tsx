'use client';

import { useMemo, useState } from 'react';
import { Search, Sparkles, X } from 'lucide-react';
import {
  AI_DICTIONARY_POS_LABELS,
  AI_DICTIONARY_THEME_LABELS,
  AI_DICTIONARY_THEME_VALUES,
  type AiDictionaryEntry,
  type AiDictionaryPartOfSpeech,
  type AiDictionaryTheme,
} from '@/content/ai-dictionary/schema';
import {
  groupAiDictionaryEntriesByTheme,
  searchAiDictionaryEntries,
} from '@/content/ai-dictionary/loader';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';

const PAGE_SIZE = 50;

interface AiDictionarySectionProps {
  entries: AiDictionaryEntry[];
}

export function AiDictionarySection({ entries }: AiDictionarySectionProps) {
  const [query, setQuery] = useState('');
  const [themeFilter, setThemeFilter] = useState<AiDictionaryTheme | 'all'>(
    'all'
  );
  const [posFilter, setPosFilter] = useState<AiDictionaryPartOfSpeech | 'all'>(
    'all'
  );
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  const themeCounts = useMemo(() => {
    const grouped = groupAiDictionaryEntriesByTheme(entries);
    const counts: Record<string, number> = { all: entries.length };
    for (const theme of AI_DICTIONARY_THEME_VALUES) {
      counts[theme] = grouped[theme].length;
    }
    return counts;
  }, [entries]);

  const availableThemes = useMemo(
    () =>
      AI_DICTIONARY_THEME_VALUES.filter((theme) => (themeCounts[theme] ?? 0) > 0),
    [themeCounts]
  );

  const filteredEntries = useMemo(
    () =>
      searchAiDictionaryEntries(entries, {
        query,
        theme: themeFilter,
        partOfSpeech: posFilter,
      }),
    [entries, query, themeFilter, posFilter]
  );

  const displayedEntries = useMemo(
    () => filteredEntries.slice(0, visibleCount),
    [filteredEntries, visibleCount]
  );

  const remainingCount = Math.max(
    0,
    filteredEntries.length - displayedEntries.length
  );

  return (
    <div className="space-y-4">
      {/* Info banner */}
      <div className="rounded-xl border border-primary/25 bg-primary/5 px-4 py-3 text-xs text-muted-foreground">
        <div className="flex items-center gap-2 font-semibold text-foreground">
          <Sparkles className="h-4 w-4 text-primary" />
          <span>AI — Новые слова ({entries.length})</span>
        </div>
        <p className="mt-1 leading-relaxed">
          Отдельный раздел новых лексических кандидатов для ручной проверки
          владельцем проекта и носителем лезгинского языка. Слова не добавляются
          в основной словарь автоматически. Источник первой партии: Русский
          Викисловарь (CC BY-SA 4.0).
        </p>
      </div>

      {/* Dedicated AI section search */}
      <div className="relative">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setVisibleCount(PAGE_SIZE);
          }}
          placeholder="Поиск в «AI — Новые слова» по-лезгински или по-русски..."
          className="h-12 pl-10 pr-10 text-sm"
        />
        {query && (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setVisibleCount(PAGE_SIZE);
            }}
            aria-label="Очистить поиск в разделе AI — Новые слова"
            className="absolute right-3.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Thematic group chips */}
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => {
            setThemeFilter('all');
            setVisibleCount(PAGE_SIZE);
          }}
          className={cn(
            'inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors',
            themeFilter === 'all'
              ? 'border-foreground bg-foreground text-background'
              : 'border-border bg-card text-muted-foreground hover:text-foreground'
          )}
        >
          <span>Все темы</span>
          <span className="opacity-70">{themeCounts.all}</span>
        </button>

        {availableThemes.map((theme) => {
          const isActive = themeFilter === theme;
          return (
            <button
              key={theme}
              type="button"
              onClick={() => {
                setThemeFilter(theme);
                setVisibleCount(PAGE_SIZE);
              }}
              className={cn(
                'inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors',
                isActive
                  ? 'border-foreground bg-foreground text-background'
                  : 'border-border bg-card text-muted-foreground hover:text-foreground'
              )}
            >
              <span>{AI_DICTIONARY_THEME_LABELS[theme]}</span>
              <span className="opacity-70">{themeCounts[theme]}</span>
            </button>
          );
        })}
      </div>

      {/* POS secondary filter */}
      <div className="flex flex-wrap items-center gap-1.5">
        {(
          [
            { key: 'all', label: 'Все части речи' },
            { key: 'noun', label: 'Сущ.' },
            { key: 'verb', label: 'Глаголы' },
            { key: 'adjective', label: 'Прил.' },
            { key: 'adverb', label: 'Наречия' },
            { key: 'pronoun', label: 'Мест.' },
            { key: 'phrase', label: 'Фразы' },
          ] as const
        ).map((item) => {
          const active = posFilter === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => {
                setPosFilter(item.key);
                setVisibleCount(PAGE_SIZE);
              }}
              className={cn(
                'inline-flex h-7 items-center rounded-md border px-2.5 text-xs font-medium transition-colors',
                active
                  ? 'border-primary/60 bg-primary/15 text-primary'
                  : 'border-border/80 bg-secondary/40 text-muted-foreground hover:text-foreground'
              )}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {/* Counter */}
      <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground">
        <span>Найдено кандидатов: {filteredEntries.length}</span>
        {displayedEntries.length < filteredEntries.length && (
          <span>
            Показано {displayedEntries.length} из {filteredEntries.length}
          </span>
        )}
      </div>

      {/* Entry cards */}
      {filteredEntries.length === 0 ? (
        <Card>
          <CardContent className="py-8 text-center text-xs font-semibold text-muted-foreground">
            В разделе «AI — Новые слова» по вашему запросу ничего не найдено.
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {displayedEntries.map((entry) => (
            <Card key={entry.id} className="overflow-hidden">
              <CardHeader className="pb-2">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div className="flex flex-wrap items-baseline gap-2">
                    <CardTitle className="text-xl font-extrabold text-primary">
                      {entry.lemma_lez}
                    </CardTitle>
                    <span className="text-xs font-medium text-muted-foreground">
                      · {AI_DICTIONARY_POS_LABELS[entry.part_of_speech]}
                    </span>
                  </div>
                  <span className="rounded-md border border-border/80 bg-secondary/40 px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                    {AI_DICTIONARY_THEME_LABELS[entry.theme]}
                  </span>
                </div>
                <p className="text-sm font-bold text-foreground">
                  {entry.translation_ru}
                </p>
                {entry.alternative_translations_ru.length > 0 && (
                  <p className="text-xs text-muted-foreground">
                    Также: {entry.alternative_translations_ru.join('; ')}
                  </p>
                )}
              </CardHeader>

              <CardContent className="space-y-2.5 text-xs text-muted-foreground">
                {entry.definition_ru && (
                  <p className="leading-relaxed">{entry.definition_ru}</p>
                )}

                {entry.synonyms.length > 0 && (
                  <p>
                    <span className="font-semibold text-foreground">
                      Синонимы:
                    </span>{' '}
                    {entry.synonyms.join(', ')}
                  </p>
                )}

                {entry.dialect && (
                  <p>
                    <span className="font-semibold text-foreground">
                      Диалект:
                    </span>{' '}
                    {entry.dialect}
                  </p>
                )}

                {entry.examples.length > 0 && (
                  <div className="space-y-1.5 rounded-lg border border-border/70 bg-background/60 p-3">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                      Примеры употребления
                    </p>
                    {entry.examples.map((ex, idx) => (
                      <div key={`${entry.id}-ex-${idx}`} className="space-y-0.5">
                        <p className="font-semibold text-foreground">
                          «{ex.sentence_lez}»
                        </p>
                        {ex.translation_ru && <p>{ex.translation_ru}</p>}
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/50 pt-2 text-[11px] text-muted-foreground/80">
                  <span>Ожидает проверки носителем</span>
                  <span>
                    {entry.source.name} · {entry.source.license}
                  </span>
                </div>
              </CardContent>
            </Card>
          ))}

          {remainingCount > 0 && (
            <div className="pt-2 text-center">
              <button
                type="button"
                onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
                className="inline-flex h-10 items-center justify-center rounded-xl border border-border bg-card px-5 text-xs font-semibold text-foreground transition-colors hover:bg-secondary/60"
              >
                Показать ещё {Math.min(PAGE_SIZE, remainingCount)} (осталось{' '}
                {remainingCount})
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
