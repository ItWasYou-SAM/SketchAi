import { Analytics } from '@vercel/analytics/next';
import type { Metadata, Viewport } from 'next';
import { Inter, JetBrains_Mono, Kalam } from 'next/font/google';
import type { ReactNode } from 'react';
import '@xyflow/react/dist/style.css';
import './globals.css';

// Inter for the interface, JetBrains Mono for numbers, Kalam only for handwritten canvas notes
const sans = Inter({ subsets: ['latin'], variable: '--font-sans', display: 'swap' });
const mono = JetBrains_Mono({ subsets: ['latin'], weight: ['400', '500', '600'], variable: '--font-mono-face', display: 'swap' });
const hand = Kalam({ subsets: ['latin'], weight: ['400', '700'], variable: '--font-hand', display: 'swap' });

// Link previews need absolute image URLs on a domain that serves them. On Vercel they always point at the public
// domain: Vercel's own production URL for the project can be a stale alias that 404s. NEXT_PUBLIC_SITE_URL overrides.
const PUBLIC_SITE = 'https://sketch-ai-sys.vercel.app';
const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? (process.env.VERCEL ? PUBLIC_SITE : 'http://localhost:3000');
const TITLE = 'Sketch-AI — learn AI system design from scratch to production';
const DESCRIPTION = 'Wire retrieval, context, RAG, harnesses and multi-model systems from real parts, run them against live traffic, and save what you build — with numbers grounded in docs, formulas and published benchmarks.';

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title: TITLE,
  description: DESCRIPTION,
  openGraph: { title: TITLE, description: DESCRIPTION, siteName: 'Sketch-AI', type: 'website' },
  twitter: { card: 'summary_large_image', title: TITLE, description: DESCRIPTION },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#f6f3ee',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable} ${hand.variable}`}>
      <body>
        {children}
        {/* page views via Vercel Analytics: no cookies; turn it on in the Vercel project's Analytics tab */}
        <Analytics />
      </body>
    </html>
  );
}
