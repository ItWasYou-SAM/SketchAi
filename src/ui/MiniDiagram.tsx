// A small, static picture of a design: each part a tinted box in its own hue, wires as soft curves.
// Used on template and starter cards so a design can be recognised before it is opened.
import { REGISTRY } from '../engine/registry';
import { CATEGORY_HUE } from '../engine/types';
import { partName as nameOf } from './format';
import { kindHue } from './kindColor';

export interface MiniNode {
  id: string;
  type: string;
  x: number;
  y: number;
  label?: string;
}
export interface MiniEdge {
  source: string;
  target: string;
}

const W = 248;
const H = 104;
const PAD = 48;

function hueOf(type: string) {
  const def = REGISTRY[type];
  return def ? kindHue(type, def.category) : CATEGORY_HUE.Saved;
}

export function MiniDiagram({ nodes, edges, className }: { nodes: MiniNode[]; edges: MiniEdge[]; className?: string }) {
  if (!nodes.length) return <div className={`mini-diagram empty ${className ?? ''}`} aria-hidden="true" />;
  const minX = Math.min(...nodes.map((n) => n.x)) - PAD;
  const minY = Math.min(...nodes.map((n) => n.y)) - PAD;
  const maxX = Math.max(...nodes.map((n) => n.x + W)) + PAD;
  const maxY = Math.max(...nodes.map((n) => n.y + H)) + PAD;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const order = [...nodes].sort((a, b) => a.x - b.x || a.y - b.y);
  const label = `Diagram with ${nodes.length} parts: ${order.map(nameOf).join(', ')}`;
  return (
    <svg className={`mini-diagram ${className ?? ''}`} viewBox={`${minX} ${minY} ${maxX - minX} ${maxY - minY}`} preserveAspectRatio="xMidYMid meet" role="img" aria-label={label}>
      <g className="md-wires">
        {edges.map((e, i) => {
          const s = byId.get(e.source);
          const t = byId.get(e.target);
          if (!s || !t) return null;
          const x1 = s.x + W;
          const y1 = s.y + H / 2;
          const x2 = t.x;
          const y2 = t.y + H / 2;
          const dx = Math.max(40, Math.abs(x2 - x1) / 2);
          return <path key={i} d={`M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}`} vectorEffect="non-scaling-stroke" />;
        })}
      </g>
      {nodes.map((n) => {
        const h = hueOf(n.type);
        return (
          <g key={n.id} transform={`translate(${n.x} ${n.y})`} style={{ ['--h' as string]: h }} className="md-node">
            <rect className="md-body" width={W} height={H} rx={14} vectorEffect="non-scaling-stroke" />
            <path className="md-bar" d={`M0,14 a14,14 0 0 1 14,-14 h${W - 28} a14,14 0 0 1 14,14 v20 h-${W} z`} />
            <circle className="md-dot" cx={22} cy={17} r={7} />
            <rect className="md-line" x={20} y={52} width={W * 0.62} height={10} rx={5} />
            <rect className="md-line soft" x={20} y={74} width={W * 0.4} height={10} rx={5} />
          </g>
        );
      })}
    </svg>
  );
}
