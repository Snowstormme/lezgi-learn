import { AiTranslatorWorkspace } from '@/features/ai/components/ai-translator-workspace';
import { getMlModelMetadata } from '@/features/ai/ml-engine';
import { buildPageMetadata } from '@/lib/seo';

export const metadata = buildPageMetadata({
  title: 'Лезгинский переводчик онлайн — с русского на лезгинский',
  description:
    'Онлайн-переводчик с русского на лезгинский и с лезгинского на русский на базе собственной ML-модели: словарь, числа 1–1000, транскрипция и примеры.',
  path: '/translate',
  keywords: [
    'лезгинский переводчик',
    'переводчик с русского на лезгинский',
    'перевод с лезгинского на русский',
    'лезгинские фразы перевод',
  ],
});

export default function TranslatePage() {
  const meta = getMlModelMetadata();
  return <AiTranslatorWorkspace stats={meta.stats} />;
}
