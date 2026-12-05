'use client';
// A live connection: a thin line, small dots flowing toward the target at a speed set by the traffic,
// an arrowhead, and the rate. Straight when the ends are level, otherwise right angles with rounded corners.
import { BaseEdge, getSmoothStepPath, getStraightPath, type EdgeProps } from '@xyflow/react';
import { memo, useLayoutEffect, useRef } from 'react';
import { useStore } from '../store';

const fmtRate = (r: number) => (r >= 1000 ? `${(r / 1000).toFixed(1)}k/s` : r >= 10 ? `${r.toFixed(0)}/s` : `${r.toFixed(1)}/s`);
/** Rate at the precision the label shows: the edge re-renders only when what you see changes. */
const shown = (r: number) => (r >= 1000 ? Math.round(r / 100) * 100 : r >= 10 ? Math.round(r) : Math.round(r * 10) / 10);
const ARROW = 10; // arrowhead length
const GAP = 4; // keeps the tip off the handle ring

function FlowEdgeImpl(props: EdgeProps) {
  const { id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, selected } = props;
  const rate = useStore((s) => shown(s.snapshot?.edges[id]?.rate ?? 0));
  const tone = useStore((s) => s.snapshot?.edges[id]?.tone ?? 'idle');
  const playing = useStore((s) => s.playing);
  const tip = targetX - GAP;
  const end = tip - ARROW + 1;
  const level = Math.abs(sourceY - targetY) < 4;
  const [path, lx, ly] = level
    ? getStraightPath({ sourceX, sourceY, targetX: end, targetY: sourceY })
    : getSmoothStepPath({ sourceX, sourceY, sourcePosition, targetX: end, targetY, targetPosition, borderRadius: 14 });
  const ty = level ? sourceY : targetY;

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
      <BaseEdge id={id} path={path} className={`flow-edge ${selected ? 'selected' : ''}`} />
      {rate > 0 && <path ref={dots} d={path} className={`flow-dots fd-${tone}`} style={{ animationPlayState: playing ? 'running' : 'paused' }} />}
      <path d={`M${tip},${ty} L${tip - ARROW},${ty - 5} L${tip - ARROW},${ty + 5} Z`} className={`flow-arrow ${selected ? 'selected' : ''}`} />
      {rate > 0 && (
        <g transform={`translate(${lx}, ${ly - 10})`} className={`edge-rate er-${tone}`}>
          <text textAnchor="middle">{fmtRate(rate)}</text>
        </g>
      )}
    </>
  );
}

export const FlowEdge = memo(FlowEdgeImpl);
