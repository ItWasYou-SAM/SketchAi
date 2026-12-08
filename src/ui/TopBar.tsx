'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { BookOpen, Boxes, Cpu, LayoutTemplate, Library as LibraryIcon, type LucideIcon } from 'lucide-react';

const LINKS: { href: string; label: string; Icon: LucideIcon; match: (p: string) => boolean }[] = [
  { href: '/templates', label: 'Templates', Icon: LayoutTemplate, match: (p) => p.startsWith('/templates') },
  { href: '/sandbox', label: 'Sandbox', Icon: Boxes, match: (p) => p === '/sandbox' },
  { href: '/learn', label: 'Learn', Icon: BookOpen, match: (p) => p === '/learn' || p.startsWith('/learn/') || p.startsWith('/stage') },
  { href: '/lab', label: 'Model Lab', Icon: Cpu, match: (p) => p === '/lab' },
  { href: '/library', label: 'Library', Icon: LibraryIcon, match: (p) => p === '/library' },
];

export function Logo() {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- a small static mark; next/image adds nothing here
    <img src="/brand/sketch-ai-mark.png" className="logo" width={40} height={40} alt="" aria-hidden="true" />
  );
}

export function Brand() {
  const path = usePathname() ?? '/';
  return (
    <div className="float sketch-card brandbox">
      <Link href="/sandbox" className="brand" aria-label="Sketch-AI home">
        <Logo />
        <b>Sketch-AI</b>
      </Link>
      <nav className="tabs" aria-label="Main">
        {LINKS.map((l) => (
          <Link key={l.href} href={l.href} className={l.match(path) ? 'active' : ''} aria-current={l.match(path) ? 'page' : undefined}>
            <l.Icon size={16} aria-hidden="true" />
            {l.label}
          </Link>
        ))}
      </nav>
    </div>
  );
}

/** Full-width bar across the top of every page: brand and tabs. */
export function AppBar({ children }: { children?: ReactNode }) {
  return (
    <header className="appbar">
      <Brand />
      {children}
    </header>
  );
}

/** Top bar for pages without a canvas. */
export function PageBar({ children }: { children?: ReactNode }) {
  return <AppBar>{children}</AppBar>;
}
