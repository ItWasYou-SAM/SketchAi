'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { ThemeToggle } from './ThemeToggle';

const LINKS = [
  { href: '/', label: 'Templates', match: (p: string) => p === '/' || p.startsWith('/templates') },
  { href: '/sandbox', label: 'Sandbox', match: (p: string) => p === '/sandbox' },
  { href: '/learn', label: 'Learn', match: (p: string) => p === '/learn' || p.startsWith('/stage') },
  { href: '/lab', label: 'Model Lab', match: (p: string) => p === '/lab' },
  { href: '/library', label: 'Library', match: (p: string) => p === '/library' },
];

export function Logo() {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- a small static mark; next/image adds nothing here
    <img src="/brand/akriti-mark.png" className="logo" width={40} height={40} alt="" aria-hidden="true" />
  );
}

export function Brand() {
  const path = usePathname() ?? '/';
  return (
    <div className="float sketch-card brandbox">
      <Link href="/" className="brand" aria-label="Akriti home">
        <Logo />
        <b>Akriti</b>
      </Link>
      <nav className="tabs" aria-label="Main">
        {LINKS.map((l) => (
          <Link key={l.href} href={l.href} className={l.match(path) ? 'active' : ''} aria-current={l.match(path) ? 'page' : undefined}>
            {l.label}
          </Link>
        ))}
      </nav>
      <ThemeToggle />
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
