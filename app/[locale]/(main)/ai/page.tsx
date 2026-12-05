import { AiTranslatorWorkspace } from '@/features/ai/components/ai-translator-workspace';
import { getMlModelMetadata } from '@/features/ai/ml-engine';
import { buildPageMetadata } from '@/lib/seo';

export const metadata = buildPageMetadata({
  title: 'ML-переводчик по базе курса',
  description:
    'Собственная ML-модель перевода (субсловные эмбеддинги и статистическое выравнивание), обученная исключительно на проверенной базе Lezgi Learn.',
  path: '/ai',
  noIndex: true,
});

export default function AiTranslatorPage() {
  const meta = getMlModelMetadata();
  return <AiTranslatorWorkspace stats={meta.stats} />;
}
