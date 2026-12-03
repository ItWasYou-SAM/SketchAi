'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';

const LINKS = [
  { href: '/', label: 'Templates', match: (p: string) => p === '/' || p.startsWith('/templates') },
  { href: '/sandbox', label: 'Sandbox', match: (p: string) => p === '/sandbox' },
  { href: '/learn', label: 'Learn', match: (p: string) => p === '/learn' || p.startsWith('/stage') },
  { href: '/lab', label: 'Model Lab', match: (p: string) => p === '/lab' },
  { href: '/library', label: 'Library', match: (p: string) => p === '/library' },
];

export function Logo() {
  return (
    <svg className="logo" viewBox="0 0 40 40" aria-hidden="true">
      <path d="M6 30 L14 10 L22 26 L30 8 L35 30" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="14" cy="10" r="3.4" fill="#ff4d4d" stroke="currentColor" strokeWidth="2" />
      <circle cx="30" cy="8" r="3.4" fill="#2d5da1" stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}

export function Brand() {
  const path = usePathname() ?? '/';
  return (
    <div className="float sketch-card brandbox">
      <Link href="/" className="brand" aria-label="AISD home">
        <Logo />
        <b>AISD</b>
      </Link>
      <nav className="tabs" aria-label="Main">
        {LINKS.map((l) => (
          <Link key={l.href} href={l.href} className={l.match(path) ? 'active' : ''} aria-current={l.match(path) ? 'page' : undefined}>
            {l.label}
          </Link>
        ))}
      </nav>
    </div>
  );
}

/** Static top bar for non-canvas pages. */
export function PageBar({ children }: { children?: ReactNode }) {
  return (
    <header className="pagebar">
      <Brand />
      {children}
    </header>
  );
}
