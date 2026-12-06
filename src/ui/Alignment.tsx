'use client';
// Snapping guides drawn on the canvas while a part is dragged, and the align bar for a selection of parts.
import { ViewportPortal, useViewport } from '@xyflow/react';
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalDistributeCenter,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalDistributeCenter,
  type LucideIcon,
} from 'lucide-react';
import { useEffect } from 'react';
import { dragMods, useStore } from '../store';

/** Inside <ReactFlow>: guide lines in flow coordinates, kept 1 screen px wide at any zoom. */
export function Guides() {
  const guides = useStore((s) => s.guides);
  const { zoom } = useViewport();
  if (!guides.length) return null;
  const w = 1 / zoom;
  const pad = 16 / zoom;
  return (
    <ViewportPortal>
      {guides.map((g, i) =>
        g.axis === 'x' ? (
          <div key={i} className="snap-guide" style={{ left: g.at - w / 2, top: g.from - pad, width: w, height: g.to - g.from + 2 * pad }} />
        ) : (
          <div key={i} className="snap-guide" style={{ top: g.at - w / 2, left: g.from - pad, height: w, width: g.to - g.from + 2 * pad }} />
        ),
      )}
    </ViewportPortal>
  );
}

const ACTIONS: { how: Parameters<ReturnType<typeof useStore.getState>['arrange']>[0]; label: string; Icon: LucideIcon; min: number }[] = [
  { how: 'left', label: 'Align left edges', Icon: AlignStartVertical, min: 2 },
  { how: 'center', label: 'Align centres (vertical line)', Icon: AlignCenterVertical, min: 2 },
  { how: 'right', label: 'Align right edges', Icon: AlignEndVertical, min: 2 },
  { how: 'top', label: 'Align tops: connections run straight', Icon: AlignStartHorizontal, min: 2 },
  { how: 'middle', label: 'Align middles (horizontal line)', Icon: AlignCenterHorizontal, min: 2 },
  { how: 'bottom', label: 'Align bottom edges', Icon: AlignEndHorizontal, min: 2 },
  { how: 'spread-x', label: 'Space evenly across', Icon: AlignHorizontalDistributeCenter, min: 3 },
  { how: 'spread-y', label: 'Space evenly down', Icon: AlignVerticalDistributeCenter, min: 3 },
];

/** Shown while two or more parts are selected. */
export function AlignBar() {
  const count = useStore((s) => s.nodes.reduce((c, n) => c + (n.selected && n.type === 'component' ? 1 : 0), 0));
  const arrange = useStore((s) => s.arrange);
  if (count < 2) return null;
  return (
    <div className="float sketch-card align-bar" role="toolbar" aria-label="Arrange selected parts">
      <span className="align-count">{count} parts</span>
      {ACTIONS.map(({ how, label, Icon, min }, i) => (
        <span key={how} className={i === 3 || i === 6 ? 'align-group' : undefined}>
          <button className="icon-btn" title={label} aria-label={label} disabled={count < min} onClick={() => arrange(how)}>
            <Icon size={18} aria-hidden="true" />
          </button>
        </span>
      ))}
    </div>
  );
}

/** Tracks Alt so a drag can skip snapping. */
export function useAltToPlaceFreely() {
  useEffect(() => {
    const on = (e: KeyboardEvent) => (dragMods.free = e.altKey);
    const off = () => (dragMods.free = false);
    window.addEventListener('keydown', on);
    window.addEventListener('keyup', on);
    window.addEventListener('blur', off);
    return () => {
      window.removeEventListener('keydown', on);
      window.removeEventListener('keyup', on);
      window.removeEventListener('blur', off);
    };
  }, []);
}
