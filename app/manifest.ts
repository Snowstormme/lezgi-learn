import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Lezgica — Экосистема лезгинского языка',
    short_name: 'Lezgica',
    description:
      'Единая платформа лезгинского языка: 11 модулей, 88 уроков, словарь на 2 188 слов, ML-переводчик и AI-репетитор.',
    start_url: '/learn',
    display: 'standalone',
    background_color: '#111113',
    theme_color: '#F04E37',
    lang: 'ru',
    icons: [
      {
        src: '/icon-192.png?v=3',
        sizes: '192x192',
        type: 'image/png',
      },
      {
        src: '/icon-512.png?v=3',
        sizes: '512x512',
        type: 'image/png',
      },
    ],
  };
}
