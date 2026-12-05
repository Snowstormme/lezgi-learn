import { getPublishedDictionaryWords } from '@/features/dictionary/queries';
import { getPublishedPhrases } from '@/features/phrasebook/queries';
import { TranslatorWorkspace } from '@/features/translation/components/translator-workspace';
import { buildPageMetadata } from '@/lib/seo';

export const metadata = buildPageMetadata({
  title: 'Лезгинский переводчик онлайн — с русского на лезгинский',
  description:
    'Онлайн-переводчик с русского на лезгинский и с лезгинского на русский по словарю и разговорным фразам с транскрипцией и примерами.',
  path: '/translate',
  keywords: [
    'лезгинский переводчик',
    'переводчик с русского на лезгинский',
    'перевод с лезгинского на русский',
    'лезгинские фразы перевод',
  ],
});

export default async function TranslatePage() {
  const [words, phrases] = await Promise.all([
    getPublishedDictionaryWords(),
    getPublishedPhrases(),
  ]);

  return <TranslatorWorkspace words={words} phrases={phrases} />;
}
