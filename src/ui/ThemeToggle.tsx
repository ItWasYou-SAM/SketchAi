'use client';
// Light / dark switch and the Appearance menu (theme and background colour). Until someone picks, the theme
// follows the system; the head script applies the saved choice before paint.
import { Check, Moon, Palette, Sun } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { BACKGROUNDS, applyAppearance, currentTheme, savedBackgrounds, setBackground, setThemeChoice, themeChoice, type Theme } from './appearance';

/** Keeps a React copy of the theme, and follows the system while nothing is chosen. */
function useTheme(): [Theme | null, () => void] {
  const [theme, setTheme] = useState<Theme | null>(null);
  useEffect(() => {
    const sync = () => setTheme(currentTheme());
    sync();
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => {
      if (themeChoice() !== 'system') return;
      applyAppearance(mq.matches ? 'dark' : 'light');
      sync();
    };
    mq.addEventListener('change', onChange);
    window.addEventListener('akriti-appearance', sync);
    return () => {
      mq.removeEventListener('change', onChange);
      window.removeEventListener('akriti-appearance', sync);
    };
  }, []);
  return [theme, () => window.dispatchEvent(new Event('akriti-appearance'))];
}

export function ThemeToggle() {
  const [theme, changed] = useTheme();
  const next: Theme = theme === 'dark' ? 'light' : 'dark';
  return (
    <button
      className="icon-btn theme-toggle"
      aria-label={`Switch to ${next} theme`}
      title={`Switch to ${next} theme`}
      onClick={() => {
        setThemeChoice(next);
        changed();
      }}
    >
      {theme === 'dark' ? <Sun size={18} aria-hidden="true" /> : <Moon size={18} aria-hidden="true" />}
    </button>
  );
}

/** Theme (light / dark / system) and a background colour for each theme. */
export function AppearanceMenu() {
  const [theme, changed] = useTheme();
  const [open, setOpen] = useState(false);
  const [, bump] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('pointerdown', away);
    window.addEventListener('keydown', esc);
    return () => {
      window.removeEventListener('pointerdown', away);
      window.removeEventListener('keydown', esc);
    };
  }, [open]);
  const t = theme ?? 'light';
  const chosen = savedBackgrounds()[t] ?? BACKGROUNDS[t][0].id;
  const choice = open ? themeChoice() : 'system';
  return (
    <div className="appearance" ref={box}>
      <button className="icon-btn" aria-label="Appearance" title="Appearance: theme and background" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Palette size={18} aria-hidden="true" />
      </button>
      {open && (
        <div className="appearance-pop sketch-card" role="dialog" aria-label="Appearance">
          <div className="ap-label">Theme</div>
          <div className="ap-seg" role="radiogroup" aria-label="Theme">
            {(['light', 'dark', 'system'] as const).map((c) => (
              <button
                key={c}
                role="radio"
                aria-checked={choice === c}
                className={choice === c ? 'on' : ''}
                onClick={() => {
                  setThemeChoice(c);
                  changed();
                  bump((x) => x + 1);
                }}
              >
                {c[0].toUpperCase() + c.slice(1)}
              </button>
            ))}
          </div>
          <div className="ap-label">Background · {t}</div>
          <div className="ap-swatches" role="radiogroup" aria-label={`Background for the ${t} theme`}>
            {BACKGROUNDS[t].map((b) => (
              <button
                key={b.id}
                role="radio"
                aria-checked={chosen === b.id}
                aria-label={b.name}
                title={b.name}
                className="ap-swatch"
                style={{ background: b.color }}
                onClick={() => {
                  setBackground(t, b.id);
                  bump((x) => x + 1);
                }}
              >
                {chosen === b.id && <Check size={14} aria-hidden="true" />}
              </button>
            ))}
          </div>
          <p className="ap-note">Saved in this browser. Each theme keeps its own background.</p>
        </div>
      )}
    </div>
  );
}
