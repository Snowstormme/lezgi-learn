import {
  getAiDictionaryEntries,
  getPublishedDictionaryWords,
} from '@/features/dictionary/queries';
import { DictionaryExplorer } from '@/features/dictionary/components/dictionary-explorer';
import { buildPageMetadata, getAbsoluteUrl } from '@/lib/seo';

export const metadata = buildPageMetadata({
  title: 'Лезгинско-русский словарь',
  description:
    'Лезгинско-русский и русско-лезгинский словарь с поиском, транскрипцией, грамматическими пометами и примерами предложений.',
  path: '/dictionary',
  noIndex: true,
});

export default async function DictionaryScreenPage() {
  const [words, aiEntries] = await Promise.all([
    getPublishedDictionaryWords(),
    getAiDictionaryEntries(),
  ]);
  const dictionaryJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'DefinedTermSet',
    name: 'Лезгинско-русский словарь Lezgi Learn',
    description:
      'Словарь лезгинского языка с транскрипцией, переводом на русский и примерами употребления.',
    url: getAbsoluteUrl('/dictionary'),
    inLanguage: ['lez', 'ru'],
  };

  return (
    <div className="space-y-4">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(dictionaryJsonLd) }}
      />
      <DictionaryExplorer words={words} aiEntries={aiEntries} />
    </div>
  );
}
