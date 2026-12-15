import { AiTutorWorkspace } from '@/features/ai/components/ai-tutor-workspace';
import { buildPageMetadata } from '@/lib/seo';

export const metadata = buildPageMetadata({
  title: 'Репетитор лезгинского языка',
  description:
    'Репетитор лезгинского языка: диалоги по темам курса, разбор фраз, чисел 1–1000 и правил грамматики.',
  path: '/ai',
  noIndex: true,
});

export default function AiTutorPage() {
  return <AiTutorWorkspace />;
}
