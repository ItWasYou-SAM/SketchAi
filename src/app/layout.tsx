import { Analytics } from '@vercel/analytics/next';
import type { Metadata, Viewport } from 'next';
import { Kalam, Patrick_Hand } from 'next/font/google';
import type { ReactNode } from 'react';
import '@xyflow/react/dist/style.css';
import './globals.css';

const heading = Kalam({ subsets: ['latin'], weight: ['400', '700'], variable: '--font-heading', display: 'swap' });
const body = Patrick_Hand({ subsets: ['latin'], weight: '400', variable: '--font-body', display: 'swap' });

// Link previews need absolute image URLs: set NEXT_PUBLIC_SITE_URL to the production address (Vercel's is used when present)
const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : 'http://localhost:3000');
const TITLE = 'Akriti — learn AI system design from scratch to production';
const DESCRIPTION = 'Wire retrieval, context, RAG, harnesses and multi-model systems from real parts, run them against live traffic, and save what you build — with numbers grounded in docs, formulas and published benchmarks.';

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title: TITLE,
  description: DESCRIPTION,
  openGraph: { title: TITLE, description: DESCRIPTION, siteName: 'Akriti', type: 'website' },
  twitter: { card: 'summary_large_image', title: TITLE, description: DESCRIPTION },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#fdfbf7' },
    { media: '(prefers-color-scheme: dark)', color: '#1b1a18' },
  ],
};

const THEME_SCRIPT = `(function(){try{var s=localStorage.getItem('${'akriti-theme'}');var t=s==='dark'||s==='light'?s:(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light');document.documentElement.setAttribute('data-theme',t)}catch(e){}})()`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" data-theme="light" className={`${heading.variable} ${body.variable}`} suppressHydrationWarning>
      <head>
        {/* the saved theme, else the system's, set before the first paint so dark mode never flashes light */}
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>
        <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true" focusable="false">
          <filter id="sketchy">
            <feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="2" seed="3" result="n" />
            <feDisplacementMap in="SourceGraphic" in2="n" scale="2.6" xChannelSelector="R" yChannelSelector="G" />
          </filter>
        </svg>
        {children}
        {/* page views via Vercel Analytics: no cookies; turn it on in the Vercel project's Analytics tab */}
        <Analytics />
      </body>
    </html>
  );
}
