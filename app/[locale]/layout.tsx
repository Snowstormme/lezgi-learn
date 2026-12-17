import type { Metadata, Viewport } from 'next';
import { Inter } from 'next/font/google';
import { NextIntlClientProvider } from 'next-intl';
import { getMessages } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { routing } from '@/lib/i18n/routing';
import { getSiteUrl } from '@/lib/seo';
import { ThemeProvider } from '@/components/theme/theme-provider';
import '@/app/globals.css';
import '@/app/path-decor.css';

const inter = Inter({
  subsets: ['cyrillic', 'cyrillic-ext', 'latin'],
  weight: ['400', '500', '600', '700', '800'],
  variable: '--font-sans',
  display: 'swap',
});

const googleVerification =
  process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION?.trim();

export const metadata: Metadata = {
  metadataBase: new URL(getSiteUrl()),
  title: {
    default: 'Lezgica — Экосистема лезгинского языка',
    template: '%s | Lezgica',
  },
  description:
    'Единая платформа лезгинского языка: 11 модулей, 88 уроков, словарь на 2 188 слов, 45-буквенный алфавит, повторение слов, переводчик и репетитор.',
  keywords: [
    'лезгинский язык',
    'изучение лезгинского языка',
    'лезги чӀал',
    'лезгинско-русский словарь',
    'лезгинский переводчик',
    'уроки лезгинского языка',
    'выучить лезгинский онлайн',
  ],
  applicationName: 'Lezgica',
  openGraph: {
    type: 'website',
    locale: 'ru_RU',
    siteName: 'Lezgica',
    title: 'Lezgica — Экосистема лезгинского языка',
    description:
      'Единая платформа лезгинского языка: 11 модулей, 88 уроков, словарь на 2 188 слов, алфавит, повторение слов, переводчик и репетитор.',
    images: [
      {
        url: '/og-image.png?v=3',
        width: 1200,
        height: 630,
        alt: 'Lezgica — Экосистема лезгинского языка',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Lezgica — Экосистема лезгинского языка',
    description:
      'Единая платформа лезгинского языка: 11 модулей, 88 уроков, словарь на 2 188 слов, алфавит, переводчик и репетитор.',
    images: ['/og-image.png?v=3'],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      'max-snippet': -1,
      'max-image-preview': 'large',
    },
  },
  ...(googleVerification
    ? {
        verification: {
          google: googleVerification,
        },
      }
    : {}),
  icons: {
    icon: [
      { url: '/favicon.ico?v=3', sizes: '48x48 32x32' },
      { url: '/favicon-48.png?v=3', sizes: '48x48', type: 'image/png' },
      { url: '/icon-192.png?v=3', sizes: '192x192', type: 'image/png' },
      { url: '/icon-512.png?v=3', sizes: '512x512', type: 'image/png' },
    ],
    shortcut: '/favicon.ico?v=3',
    apple: [{ url: '/apple-touch-icon.png?v=3', sizes: '180x180', type: 'image/png' }],
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#F5F7FA' },
    { media: '(prefers-color-scheme: dark)', color: '#111113' },
  ],
  width: 'device-width',
  initialScale: 1,
};

const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem('lezgi-theme');if(t==='dark'){document.documentElement.classList.add('dark');}else{document.documentElement.classList.remove('dark');}var s=localStorage.getItem('lezgi-ui-style');if(s==='liquid-glass'){document.documentElement.classList.add('liquid-glass');}else{document.documentElement.classList.remove('liquid-glass');}}catch(e){}})();`;

export default async function LocaleLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;

  if (!routing.locales.includes(locale as 'ru')) {
    notFound();
  }

  const messages = await getMessages();

  return (
    <html
      lang={locale}
      className={inter.variable}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-dvh bg-background font-sans text-foreground transition-colors duration-200">
        <ThemeProvider>
          <NextIntlClientProvider messages={messages}>
            {children}
          </NextIntlClientProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
