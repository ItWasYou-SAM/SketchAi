'use client';
// A live connection: a thin line, small dots flowing toward the target at a speed set by the traffic,
// an arrowhead into whichever side it lands on, and the rate. Straight when the ends line up, otherwise right angles
// with rounded corners.
import { BaseEdge, getSmoothStepPath, getStraightPath, Position, type EdgeProps } from '@xyflow/react';
import { memo, useLayoutEffect, useRef } from 'react';
import { useStore } from '../store';
import { ATTACH } from '../engine/ports';

const fmtRate = (r: number) => (r >= 1000 ? `${(r / 1000).toFixed(1)}k/s` : r >= 10 ? `${r.toFixed(0)}/s` : `${r.toFixed(1)}/s`);
/** Rate at the precision the label shows: the edge re-renders only when what you see changes. */
const shown = (r: number) => (r >= 1000 ? Math.round(r / 100) * 100 : r >= 10 ? Math.round(r) : Math.round(r * 10) / 10);
const ARROW = 10; // arrowhead length
const GAP = 4; // keeps the tip off the handle ring

/** An SVG path through the points with rounded corners. */
function roundedPath(pts: [number, number][], r = 14): string {
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const [px, py] = pts[i - 1];
    const [x, y] = pts[i];
    const [nx, ny] = pts[i + 1];
    const a = Math.min(r, Math.hypot(x - px, y - py) / 2, Math.hypot(nx - x, ny - y) / 2);
    const ux = Math.sign(x - px), uy = Math.sign(y - py), vx = Math.sign(nx - x), vy = Math.sign(ny - y);
    d += ` L${x - ux * a},${y - uy * a} Q${x},${y} ${x + vx * a},${y + vy * a}`;
  }
  const [lx, ly] = pts[pts.length - 1];
  return `${d} L${lx},${ly}`;
}

function FlowEdgeImpl(props: EdgeProps) {
  const { id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, selected, sourceHandleId, targetHandleId } = props;
  // a tool or prompt cache plugged into its host: a dashed link with no direction (the host calls it and gets the
  // result back), not a step the request moves on to
  const plugged = targetHandleId === ATTACH;
  const rate = useStore((s) => shown(s.snapshot?.edges[id]?.rate ?? 0));
  const tone = useStore((s) => s.snapshot?.edges[id]?.tone ?? 'idle');
  const playing = useStore((s) => s.playing);
  // the way the line travels into the target: a part entered from its top is reached heading down
  const [dx, dy] = targetPosition === Position.Right ? [-1, 0] : targetPosition === Position.Top ? [0, 1] : targetPosition === Position.Bottom ? [0, -1] : [1, 0];
  const tipX = targetX - dx * GAP;
  const tipY = targetY - dy * GAP;
  const endX = plugged ? targetX : tipX - dx * (ARROW - 1);
  const endY = plugged ? targetY : tipY - dy * (ARROW - 1);
  // straight when the ends face each other on one line (right to left on a row, bottom to top in a column...)
  const across = dx !== 0 && Math.abs(sourceY - targetY) < 4 && sourcePosition === (dx > 0 ? Position.Right : Position.Left);
  const down = dy !== 0 && Math.abs(sourceX - targetX) < 4 && sourcePosition === (dy > 0 ? Position.Bottom : Position.Top);
  // a cache's hit branch into the bottom of a part further along the row: dip under the row instead of crossing the
  // parts the hit skips
  const under = sourceHandleId === 'hit' && targetPosition === Position.Bottom && targetX > sourceX + 40;
  const low = Math.max(sourceY, targetY) + 110;
  const [path, lx, ly] = under
    ? [roundedPath([[sourceX, sourceY], [sourceX + 28, sourceY], [sourceX + 28, low], [targetX, low], [targetX, endY]]), (sourceX + targetX) / 2, low]
    : across || down
      ? getStraightPath({ sourceX, sourceY, targetX: across ? endX : sourceX, targetY: down ? endY : sourceY })
      : getSmoothStepPath({ sourceX, sourceY, sourcePosition, targetX: endX, targetY: endY, targetPosition, borderRadius: 14 });
  const ax = across ? tipX : down ? sourceX : tipX;
  const ay = across ? sourceY : tipY;
  // arrowhead: tip, then the two back corners either side of the line
  const bx = ax - dx * ARROW;
  const by = ay - dy * ARROW;
  const arrow = `M${ax},${ay} L${bx - dy * 5},${by - dx * 5} L${bx + dy * 5},${by + dx * 5} Z`;

  // speed follows log(rate): visible at 0.1/s, busy at 1000/s. updatePlaybackRate keeps each dot where it is;
  // swapping animation-duration would make them jump
  const dots = useRef<SVGPathElement>(null);
  useLayoutEffect(() => {
    if (rate <= 0) return;
    const period = Math.max(0.25, 2.2 - Math.log10(rate + 1) * 0.55);
    dots.current?.getAnimations()[0]?.updatePlaybackRate(1 / period);
  }, [rate]);

  return (
    <>
      <BaseEdge id={id} path={path} className={`flow-edge ${plugged ? 'attach-edge' : ''} ${selected ? 'selected' : ''}`} />
      {rate > 0 && <path ref={dots} d={path} className={`flow-dots fd-${tone}`} style={{ animationPlayState: playing ? 'running' : 'paused' }} />}
      {!plugged && <path d={arrow} className={`flow-arrow ${selected ? 'selected' : ''}`} />}
      {rate > 0 && (
        <g transform={`translate(${lx}, ${ly - 10})`} className={`edge-rate er-${tone}`}>
          <text textAnchor="middle">{fmtRate(rate)}</text>
        </g>
      )}
    </>
  );
}

export const FlowEdge = memo(FlowEdgeImpl);
