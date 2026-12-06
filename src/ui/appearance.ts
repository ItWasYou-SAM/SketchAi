// Theme and background colour: stored in localStorage, applied to <html> (the head script in layout.tsx does the
// same before the first paint, so keep the two in step).

export type Theme = 'light' | 'dark';
export const THEME_KEY = 'akriti-theme';
export const BG_KEY = 'akriti-bg';

/** Background presets per theme; the first is the default. */
export const BACKGROUNDS: Record<Theme, { id: string; name: string; color: string }[]> = {
  light: [
    { id: 'paper', name: 'Paper', color: '#f6f3ee' },
    { id: 'white', name: 'White', color: '#ffffff' },
    { id: 'sand', name: 'Sand', color: '#efe9de' },
    { id: 'mist', name: 'Mist', color: '#f1f5f9' },
    { id: 'mint', name: 'Mint', color: '#effaf3' },
    { id: 'blush', name: 'Blush', color: '#fdf2f4' },
  ],
  dark: [
    { id: 'slate', name: 'Slate', color: '#111827' },
    { id: 'charcoal', name: 'Charcoal', color: '#1b1a18' },
    { id: 'midnight', name: 'Midnight', color: '#0b1220' },
    { id: 'black', name: 'Black', color: '#0a0a0a' },
    { id: 'forest', name: 'Forest', color: '#0f1a15' },
    { id: 'plum', name: 'Plum', color: '#1a1220' },
  ],
};

export const currentTheme = (): Theme => (document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light');

/** The saved background per theme (preset ids). */
export function savedBackgrounds(): Partial<Record<Theme, string>> {
  try {
    const v = JSON.parse(localStorage.getItem(BG_KEY) ?? '{}');
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
}

/** Set data-theme and the chosen background on <html>. */
export function applyAppearance(theme: Theme = currentTheme()) {
  const html = document.documentElement;
  html.setAttribute('data-theme', theme);
  const id = savedBackgrounds()[theme];
  const preset = BACKGROUNDS[theme].find((b) => b.id === id);
  if (preset && preset !== BACKGROUNDS[theme][0]) {
    html.style.setProperty('--paper', preset.color);
    // a slightly deeper shade for wells and hovers
    html.style.setProperty('--paper-2', `color-mix(in srgb, ${preset.color} 92%, ${theme === 'dark' ? '#ffffff' : '#2d2d2d'})`);
  } else {
    html.style.removeProperty('--paper');
    html.style.removeProperty('--paper-2');
  }
}

/** Choose 'light', 'dark' or 'system' (follow the device). */
export function setThemeChoice(choice: Theme | 'system') {
  try {
    if (choice === 'system') localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, choice);
  } catch {
    /* private mode: applies for this visit */
  }
  applyAppearance(choice === 'system' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : choice);
}

export function themeChoice(): Theme | 'system' {
  try {
    const v = localStorage.getItem(THEME_KEY);
    return v === 'light' || v === 'dark' ? v : 'system';
  } catch {
    return 'system';
  }
}

export function setBackground(theme: Theme, id: string) {
  try {
    localStorage.setItem(BG_KEY, JSON.stringify({ ...savedBackgrounds(), [theme]: id }));
  } catch {
    /* private mode */
  }
  applyAppearance();
}

/** The same logic as a string for the head script (runs before React). */
export const HEAD_SCRIPT = `(function(){try{var d=document.documentElement,s=localStorage.getItem('${THEME_KEY}');var t=s==='dark'||s==='light'?s:(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light');d.setAttribute('data-theme',t);var P=${JSON.stringify(Object.fromEntries(Object.entries(BACKGROUNDS).map(([k, v]) => [k, Object.fromEntries(v.slice(1).map((b) => [b.id, b.color]))])))};var b=JSON.parse(localStorage.getItem('${BG_KEY}')||'{}')[t];var c=P[t]&&P[t][b];if(c){d.style.setProperty('--paper',c);d.style.setProperty('--paper-2','color-mix(in srgb, '+c+' 92%, '+(t==='dark'?'#ffffff':'#2d2d2d')+')')}}catch(e){}})()`;
