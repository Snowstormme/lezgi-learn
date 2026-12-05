import { AiTutorWorkspace } from '@/features/ai/components/ai-tutor-workspace';
import { buildPageMetadata } from '@/lib/seo';

export const metadata = buildPageMetadata({
  title: 'AI Tutor — репетитор лезгинского языка',
  description:
    'Интерактивный AI Tutor по лезгинскому языку: диалоги по темам курса, разбор фраз, чисел 1–1000 и правил грамматики.',
  path: '/ai',
  noIndex: true,
});

export default function AiTutorPage() {
  return <AiTutorWorkspace />;
}
