import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Lezgi Learn — Изучение лезгинского языка',
    short_name: 'Lezgi Learn',
    description:
      'Изучение лезгинского языка с русского: 10 модулей, 80 уроков, словарь и переводчик.',
    start_url: '/learn',
    display: 'standalone',
    background_color: '#0B132B',
    theme_color: '#F04E37',
    lang: 'ru',
    icons: [
      {
        src: '/icon-192.png',
        sizes: '192x192',
        type: 'image/png',
      },
      {
        src: '/icon-512.png',
        sizes: '512x512',
        type: 'image/png',
      },
      {
        src: '/icon.svg',
        sizes: 'any',
        type: 'image/svg+xml',
      },
    ],
  };
}
