'use client';
// Motion helpers for the Learn page: scroll reveals, a cursor spotlight, a scroll-driven rail and confetti.
import { useCallback, useEffect, useState } from 'react';

export const STAGE_HUE: Record<string, number> = { retrieval: 188, context: 322, rag: 68, harness: 12, gateway: 268, production: 145 };

export function reducedMotion() {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

/* ------------------------------------------------------------------ scroll reveal, spotlight, rail fill */
/** Adds `.in` to every [data-reveal] inside the root as it scrolls into view. Content is visible until this runs. */
export function useReveal(root: React.RefObject<HTMLElement | null>, deps: unknown[] = []) {
  useEffect(() => {
    const el = root.current;
    if (!el || reducedMotion() || !('IntersectionObserver' in window)) return;
    el.classList.add('reveal-ready');
    const io = new IntersectionObserver(
      (entries) =>
        entries.forEach((e) => {
          if (e.isIntersecting) {
            e.target.classList.add('in');
            io.unobserve(e.target);
          }
        }),
      { rootMargin: '0px 0px -8% 0px', threshold: 0.08 },
    );
    el.querySelectorAll('[data-reveal]').forEach((n) => io.observe(n));
    return () => io.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

/** Moves a soft light under the cursor on any `.spot` element inside the root. */
export function useSpotlight(root: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = root.current;
    if (!el || reducedMotion()) return;
    const onMove = (e: PointerEvent) => {
      const card = (e.target as HTMLElement).closest<HTMLElement>('.spot');
      if (!card) return;
      const r = card.getBoundingClientRect();
      card.style.setProperty('--mx', `${e.clientX - r.left}px`);
      card.style.setProperty('--my', `${e.clientY - r.top}px`);
    };
    el.addEventListener('pointermove', onMove);
    return () => el.removeEventListener('pointermove', onMove);
  }, [root]);
}

/** 0..1: how far the list has scrolled past the middle of the viewport. */
export function useScrollFill(ref: React.RefObject<HTMLElement | null>) {
  const [fill, setFill] = useState(0);
  useEffect(() => {
    let raf = 0;
    const update = () => {
      raf = 0;
      const el = ref.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const mid = window.innerHeight * 0.55;
      setFill(Math.max(0, Math.min(1, (mid - r.top) / r.height)));
    };
    const on = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', on, { passive: true });
    window.addEventListener('resize', on);
    return () => {
      window.removeEventListener('scroll', on);
      window.removeEventListener('resize', on);
      cancelAnimationFrame(raf);
    };
  }, [ref]);
  return fill;
}

/* ------------------------------------------------------------------ confetti */
const CONFETTI_HUES = [12, 68, 145, 188, 268, 322];
export function useConfetti() {
  const [bursts, setBursts] = useState<{ id: number; x: number; y: number }[]>([]);
  const fire = useCallback((x = window.innerWidth / 2, y = window.innerHeight / 3) => {
    if (reducedMotion()) return;
    const id = Date.now() + Math.random();
    setBursts((b) => [...b, { id, x, y }]);
    setTimeout(() => setBursts((b) => b.filter((q) => q.id !== id)), 1600);
  }, []);
  const node = (
    <div className="confetti-layer" aria-hidden="true">
      {bursts.map((b) => (
        <span key={b.id} className="confetti-burst" style={{ left: b.x, top: b.y }}>
          {Array.from({ length: 28 }, (_, i) => {
            const a = (i / 28) * Math.PI * 2;
            const d = 80 + ((i * 37) % 90);
            return (
              <i
                key={i}
                style={{
                  ['--dx' as string]: `${Math.cos(a) * d}px`,
                  ['--dy' as string]: `${Math.sin(a) * d - 40}px`,
                  ['--r' as string]: `${(i * 47) % 360}deg`,
                  ['--h' as string]: CONFETTI_HUES[i % CONFETTI_HUES.length],
                  animationDelay: `${(i % 5) * 18}ms`,
                }}
              />
            );
          })}
        </span>
      ))}
    </div>
  );
  return { fire, node };
}

