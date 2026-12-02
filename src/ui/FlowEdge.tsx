'use client';
import { BaseEdge, getBezierPath, type EdgeProps } from '@xyflow/react';
import { memo } from 'react';
import { useStore } from '../store';

const fmtRate = (r: number) => (r >= 1000 ? `${(r / 1000).toFixed(1)}k/s` : r >= 10 ? `${r.toFixed(0)}/s` : `${r.toFixed(1)}/s`);

function FlowEdgeImpl(props: EdgeProps) {
  const { id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, selected } = props;
  const [path, lx, ly] = getBezierPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition });
  const live = useStore((s) => s.snapshot?.edges[id]);
  const playing = useStore((s) => s.playing);
  const rate = live?.rate ?? 0;
  const tone = live?.tone ?? 'idle';
  // dot speed grows with log(rate): visible at 0.1/s, frantic at 1000/s
  const dur = rate > 0 ? Math.max(0.25, 2.2 - Math.log10(rate + 1) * 0.55) : 0;
  return (
    <>
      <BaseEdge id={id} path={path} className={`flow-edge ${selected ? 'selected' : ''}`} />
      {rate > 0 && (
        <path
          d={path}
          className={`flow-dots fd-${tone}`}
          style={{ animationDuration: `${dur}s`, animationPlayState: playing ? 'running' : 'paused' }}
        />
      )}
      {rate > 0 && (
        <g transform={`translate(${lx}, ${ly - 12})`} className={`edge-rate er-${tone}`}>
          <text textAnchor="middle">{fmtRate(rate)}</text>
        </g>
      )}
    </>
  );
}

export const FlowEdge = memo(FlowEdgeImpl);
