'use client';
// Light / dark switch. Until someone picks, the theme follows the system (the head script sets it before paint).
import { Moon, Sun } from 'lucide-react';
import { useEffect, useState } from 'react';

const KEY = 'akriti-theme';
type Theme = 'light' | 'dark';
const current = (): Theme => (document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light');

export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme | null>(null);
  useEffect(() => {
    setTheme(current());
    // follow system changes while nothing is saved
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => {
      if (localStorage.getItem(KEY)) return;
      document.documentElement.setAttribute('data-theme', mq.matches ? 'dark' : 'light');
      setTheme(current());
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  const next: Theme = theme === 'dark' ? 'light' : 'dark';
  return (
    <button
      className="icon-btn theme-toggle"
      aria-label={`Switch to ${next} theme`}
      title={`Switch to ${next} theme`}
      onClick={() => {
        document.documentElement.setAttribute('data-theme', next);
        try {
          localStorage.setItem(KEY, next);
        } catch {
          /* private mode: the switch still works for this visit */
        }
        setTheme(next);
      }}
    >
      {theme === 'dark' ? <Sun size={18} aria-hidden="true" /> : <Moon size={18} aria-hidden="true" />}
    </button>
  );
}
