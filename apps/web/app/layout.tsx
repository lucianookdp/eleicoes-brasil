import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import type { ReactNode } from 'react';
import './globals.css';
import { ARCHIVE } from '@/lib/archive';
import { Providers } from './providers';

// Fonts ship with the site (Fontsource packages of the same Google fonts): builds and first paint
// never depend on fonts.googleapis.com.
const archivo = localFont({
  src: '../node_modules/@fontsource-variable/archivo/files/archivo-latin-standard-normal.woff2',
  variable: '--font-archivo',
  display: 'swap',
  weight: '100 900',
  declarations: [{ prop: 'font-stretch', value: '62% 125%' }],
});
const mono = localFont({
  src: [
    {
      path: '../node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff2',
      weight: '400',
    },
    {
      path: '../node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-500-normal.woff2',
      weight: '500',
    },
  ],
  variable: '--font-jetbrains',
  display: 'swap',
});

const base = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

export const metadata: Metadata = {
  title: { default: 'Eleições Brasil', template: '%s · Eleições Brasil' },
  description:
    'Apuração das eleições 2026 em tempo real, com os dados oficiais do Tribunal Superior Eleitoral (TSE).',
  applicationName: 'Eleições Brasil',
  // Who made it, for search engines (nothing on screen): searches for the author lead here.
  authors: [{ name: 'lucianookdp', url: 'https://lucianookdp.dev' }],
  creator: 'lucianookdp',
  publisher: 'lucianookdp',
  // Link previews (WhatsApp, X, Telegram) need absolute URLs.
  metadataBase: new URL('https://eleicoes.lucianookdp.dev'),
  openGraph: {
    type: 'website',
    locale: 'pt_BR',
    siteName: 'Eleições Brasil',
    title: 'Eleições 2026 · Apuração em tempo real',
    description: 'Dados oficiais do TSE, atualizados a cada parcial. 2º turno em 25 de outubro.',
    url: `${base}/`,
    images: [
      { url: `${base}/og.png?v=7`, width: 1200, height: 630, alt: 'Eleições 2026 · Apuração em tempo real' },
    ],
  },
  twitter: { card: 'summary_large_image' },
  icons: {
    icon: `${base}/icon-32.png`,
    apple: `${base}/apple-touch-icon.png`,
  },
  manifest: `${base}/manifest.webmanifest`,
  appleWebApp: { capable: true, title: 'Eleições', statusBarStyle: 'black-translucent' },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: dark)', color: '#0e1013' },
    { media: '(prefers-color-scheme: light)', color: '#f4f5f7' },
  ],
};

const api = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';
// Static hosting cannot send headers, so the policy travels as a meta tag. Read-only app:
// scripts and styles from our origin, data only from our API.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${process.env.NODE_ENV === 'development' ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  // Candidate photos on the Polymarket page come from Polymarket's own image host.
  `img-src 'self' data: blob: ${api} https://polymarket-upload.s3.us-east-2.amazonaws.com`,
  "font-src 'self'",
  // Our API, plus Polymarket's public API for the separate "Mercado de apostas" page only.
  `connect-src 'self' ${api} https://gamma-api.polymarket.com https://clob.polymarket.com`,
  "manifest-src 'self'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

// Applies the saved or system theme before first paint (no flash).
const themeScript = `try{var t=localStorage.getItem('eleicoes:theme');if(!t)t=matchMedia('(prefers-color-scheme: light)').matches?'light':'dark';document.documentElement.dataset.theme=t}catch(e){}`;

/**
 * Asks the API for the first data (which elections exist; the overview, when the address names
 * the round) as soon as the HTML arrives, while the scripts are still downloading. The app picks
 * the answers up once (lib/api.ts, takeEarly) instead of asking after it boots: on a slow phone
 * that is the difference of a full round trip or two before the first number. Any failure here
 * just means the app asks by itself, as before.
 */
const earlyScript = `try{(function(){var a=${JSON.stringify(api)},w=window,g=function(u){var p=fetch(a+u).then(function(r){if(!r.ok)throw 0;return r.json()});p.catch(function(){});return p};w.__early={'/api/elections':g('/api/elections')};var q=new URLSearchParams(location.search),e=q.get('e'),t=q.get('t');if(/^[a-z0-9-]{1,30}$/.test(e||'')&&/^[12]$/.test(t||'')&&/^\\/(eleicao\\/)?$/.test(location.pathname)){var u='/api/elections/'+e+'-'+t+'/overview';w.__early[u]=g(u)}})()}catch(e){}`;

const SITE_JSON_LD = {
  '@context': 'https://schema.org',
  '@type': 'WebSite',
  name: 'Eleições Brasil',
  url: 'https://eleicoes.lucianookdp.dev/',
  inLanguage: 'pt-BR',
  creator: { '@type': 'Person', name: 'lucianookdp', url: 'https://lucianookdp.dev' },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-BR" className={`${archivo.variable} ${mono.variable}`} suppressHydrationWarning>
      <head>
        <meta httpEquiv="Content-Security-Policy" content={csp} />
        {/* Every number comes from the API: open that connection (DNS, TLS) right away. */}
        {!ARCHIVE && <link rel="preconnect" href={api} crossOrigin="anonymous" />}
        <meta name="referrer" content="strict-origin-when-cross-origin" />
        {/* biome-ignore lint/security/noDangerouslySetInnerHtml: static theme bootstrap, no user input */}
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
        {/* biome-ignore lint/security/noDangerouslySetInnerHtml: static first-data bootstrap, built from constants */}
        {!ARCHIVE && <script dangerouslySetInnerHTML={{ __html: earlyScript }} />}
      </head>
      <body>
        {/* The same, as structured data (JSON-LD): the site and its author. Not executed. */}
        <script
          type="application/ld+json"
          // biome-ignore lint/security/noDangerouslySetInnerHtml: static JSON from constants
          dangerouslySetInnerHTML={{ __html: JSON.stringify(SITE_JSON_LD) }}
        />
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
