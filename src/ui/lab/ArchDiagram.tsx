'use client';
import { useId, type ReactNode } from 'react';
import { analyze, type ArchConfig } from '../../lab/analytic';
import { fmtNum } from '../format';
import { bytesFmt, paramsFmt } from './fmt';

type Kind = 'io' | 'emb' | 'attn' | 'ffn' | 'norm' | 'head';
type Item =
  | { t: 'box'; kind: Kind; label: string; subs?: string[]; shape?: string[]; experts?: { n: number; k: number } }
  | { t: 'add'; alpha?: boolean }
  | { t: 'skip' }
  | { t: 'group'; label: string }
  | { t: 'end' };

// geometry (viewBox units)
const W = 500;
const CX = 220; // main line
const BX = 120; // box left
const BW = 200; // box width
const SKIP_X = 78; // residual skip path
const LOOP_X = 26; // autoregressive loop
const NOTE_X = BX + BW + 14;
const GAP = 16;

function boxHeight(it: Extract<Item, { t: 'box' }>) {
  return 22 + (it.subs?.length ?? 0) * 14 + (it.experts ? 18 : 0);
}

/** Every stage of the model, top (text in) to bottom (next token out). */
function itemsFor(c: ArchConfig): Item[] {
  const d = fmtNum(c.dModel);
  const nm = c.norm === 'none' ? null : c.norm === 'rmsnorm' ? 'RMSNorm' : 'LayerNorm';
  const attnName = c.kvHeads === c.heads ? 'Multi-head' : c.kvHeads === 1 ? 'Multi-query' : 'Grouped-query';
  const posSub = c.pos === 'rope' ? 'RoPE rotates Q and K by position' : c.pos === 'alibi' ? 'ALiBi adds a distance penalty' : null;
  const attn: Item = {
    t: 'box',
    kind: 'attn',
    label: `${attnName} self-attention`,
    subs: [`${c.heads} query · ${c.kvHeads} KV heads × ${c.headDim}`, ...(posSub || c.qkNorm ? [[posSub, c.qkNorm ? 'QK-norm' : null].filter(Boolean).join(' · ')] : [])],
    shape: ['KV cache, per layer', `+${bytesFmt(2 * c.kvHeads * c.headDim * c.bytes)} / token`],
  };
  const ffn: Item =
    c.ffnType === 'moe-swiglu'
      ? { t: 'box', kind: 'ffn', label: `Router → top-${c.topK} of ${c.experts} experts`, subs: [`each a SwiGLU, ${d} → ${fmtNum(c.ffnDim)} → ${d}`], experts: { n: c.experts, k: c.topK }, shape: ['only the chosen', 'experts run'] }
      : { t: 'box', kind: 'ffn', label: c.ffnType === 'swiglu' ? 'SwiGLU feed-forward' : 'GELU feed-forward (MLP)', subs: [`${d} → ${fmtNum(c.ffnDim)} → ${d}, per token`], shape: ['most of the', 'weights'] };
  const norm: Item | null = nm ? { t: 'box', kind: 'norm', label: nm } : null;
  const sub = (s: Item): Item[] => {
    if (!norm) return [{ t: 'skip' }, s, { t: 'add' }];
    switch (c.placement) {
      case 'pre':
        return [{ t: 'skip' }, norm, s, { t: 'add' }];
      case 'post':
        return [{ t: 'skip' }, s, { t: 'add' }, norm];
      case 'sandwich':
        return [{ t: 'skip' }, norm, s, norm, { t: 'add' }];
      case 'deepnorm':
        return [{ t: 'skip' }, s, { t: 'add', alpha: true }, norm];
    }
  };
  const finalNorm = nm && (c.placement === 'pre' || c.placement === 'sandwich');
  return [
    { t: 'box', kind: 'io', label: 'Prompt text' },
    { t: 'box', kind: 'emb', label: 'Tokenizer', subs: [`${fmtNum(c.vocab)}-token vocabulary`], shape: ['T token ids'] },
    {
      t: 'box',
      kind: 'emb',
      label: c.pos === 'learned' ? 'Token + position embeddings' : c.pos === 'sinusoidal' ? 'Token embeddings + sine positions' : 'Token embeddings',
      subs: [`table ${fmtNum(c.vocab)} × ${d}`],
      shape: [`T × ${d}`],
    },
    { t: 'group', label: `Transformer block, repeated × ${c.layers}` },
    ...sub(attn),
    ...sub(ffn),
    { t: 'end' },
    ...(finalNorm ? [{ t: 'box', kind: 'norm', label: `Final ${nm}`, shape: [`T × ${d}`] } as Item] : []),
    { t: 'box', kind: 'head', label: c.tied ? 'LM head (tied to embeddings)' : 'LM head', subs: [`${d} → ${fmtNum(c.vocab)} scores`], shape: ['logits for the', 'last position'] },
    { t: 'box', kind: 'head', label: 'Softmax → sample one token' },
    { t: 'box', kind: 'io', label: 'Next token' },
  ];
}

export function ArchDiagram({ cfg }: { cfg: ArchConfig }) {
  const uid = useId().replace(/:/g, '');
  const arrow = `arch-arrow-${uid}`;
  const items = itemsFor(cfg);
  const els: ReactNode[] = [];
  const back: ReactNode[] = [];
  let y = 8;
  let prevBottom: number | null = null;
  let skipY = 0;
  let groupTop = 0;
  let tokenizerMid = 0;
  let lastMid = 0;
  const link = (to: number) => {
    if (prevBottom !== null) els.push(<path key={`l${to}`} d={`M${CX},${prevBottom} V${to - 1}`} className="arch-wire" markerEnd={`url(#${arrow})`} />);
  };

  items.forEach((it, i) => {
    if (it.t === 'group') {
      y += 4;
      groupTop = y;
      els.push(
        <text key={`g${i}`} x={SKIP_X - 26} y={y + 16} className="arch-group-label">
          {it.label}
        </text>,
      );
      if (prevBottom !== null) back.push(<path key={`gl${i}`} d={`M${CX},${prevBottom} V${y + 24}`} className="arch-wire" />);
      prevBottom = y + 24;
      y += 30;
      return;
    }
    if (it.t === 'end') {
      y += 6;
      back.push(<rect key={`gr${i}`} x={SKIP_X - 30} y={groupTop} width={BX + BW + 12 - (SKIP_X - 30)} height={y - groupTop} rx={12} className="arch-group" />);
      y += 10;
      return;
    }
    if (it.t === 'skip') {
      // branch point on the main line: the residual stream forks here
      const by = (prevBottom ?? y) + 8;
      if (prevBottom !== null) els.push(<path key={`s${i}`} d={`M${CX},${prevBottom} V${by}`} className="arch-wire" />);
      els.push(<circle key={`sd${i}`} cx={CX} cy={by} r={3} className="arch-fork" />);
      skipY = by;
      prevBottom = by;
      y = by + 10;
      return;
    }
    if (it.t === 'add') {
      const r = 9;
      const cy = y + r;
      link(cy - r);
      els.push(
        <path key={`sk${i}`} d={`M${CX},${skipY} H${SKIP_X} V${cy} H${CX - r - 1}`} className="arch-skip" markerEnd={`url(#${arrow})`} />,
        <g key={`a${i}`} className="arch-add">
          <circle cx={CX} cy={cy} r={r} />
          <text x={CX} y={cy + 4} textAnchor="middle">
            {it.alpha ? 'α' : '+'}
          </text>
        </g>,
      );
      prevBottom = cy + r;
      y = cy + r + GAP;
      return;
    }
    const h = boxHeight(it);
    link(y);
    const mid = y + h / 2;
    if (it.label === 'Tokenizer') tokenizerMid = mid;
    lastMid = mid;
    els.push(
      <g key={`b${i}`} className={`arch-box ak-${it.kind}`}>
        <rect x={BX} y={y} width={BW} height={h} rx={8} />
        <text x={CX} y={y + 15} textAnchor="middle" className="arch-label">
          {it.label}
        </text>
        {it.subs?.map((s, j) => (
          <text key={j} x={CX} y={y + 29 + j * 14} textAnchor="middle" className="arch-sub">
            {s}
          </text>
        ))}
        {it.experts && (
          <g className="arch-experts">
            {Array.from({ length: Math.min(it.experts.n, 16) }, (_, j) => {
              const n = Math.min(it.experts!.n, 16);
              const size = 9;
              const gap = 3;
              const x0 = CX - (n * size + (n - 1) * gap) / 2;
              return <rect key={j} x={x0 + j * (size + gap)} y={y + h - 16} width={size} height={size} rx={2} className={j < it.experts!.k ? 'on' : ''} />;
            })}
          </g>
        )}
        {it.shape?.map((s, j) => (
          <text key={`n${j}`} x={NOTE_X} y={mid + 4 + (j - (it.shape!.length - 1) / 2) * 13} className="arch-shape">
            {s}
          </text>
        ))}
      </g>,
    );
    prevBottom = y + h;
    y += h + GAP;
  });

  const H = y;
  // autoregressive loop: the sampled token is appended and the model runs again
  back.push(
    <path key="loop" d={`M${BX},${lastMid} H${LOOP_X} V${tokenizerMid} H${BX - 1}`} className="arch-loop" markerEnd={`url(#${arrow})`} />,
    <text key="loopt" x={LOOP_X - 6} y={(lastMid + tokenizerMid) / 2} className="arch-loop-label" transform={`rotate(-90 ${LOOP_X - 6} ${(lastMid + tokenizerMid) / 2})`} textAnchor="middle">
      append the token and run again
    </text>,
  );
  const r = analyze(cfg);
  return (
    <div className="arch-scroll" role="region" tabIndex={0} aria-label="Architecture diagram, scrolls sideways on small screens">
    <svg viewBox={`0 0 ${W} ${H}`} className="arch-diagram" role="img" aria-label={`Model architecture: ${items.filter((x) => x.t === 'box').map((x) => (x as { label: string }).label).join(' → ')}. ${paramsFmt(r.total)} parameters.`}>
      <defs>
        <marker id={arrow} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0,0 L8,4 L0,8 z" className="arch-arrowhead" />
        </marker>
      </defs>
      {back}
      {els}
    </svg>
    </div>
  );
}

/** Key for the colours and lines in ArchDiagram. */
export function ArchLegend() {
  const rows: [string, string][] = [
    ['ak-emb', 'Tokens in, embeddings'],
    ['ak-attn', 'Attention: mixes information across tokens'],
    ['ak-ffn', 'Feed-forward: works on each token alone'],
    ['ak-norm', 'Normalization'],
    ['ak-head', 'Output: scores and sampling'],
  ];
  return (
    <section className="arch-legend" aria-label="Diagram key">
      <h3>Reading the diagram</h3>
      <ul>
        {rows.map(([k, l]) => (
          <li key={k}>
            <i className={`sw ${k}`} />
            {l}
          </li>
        ))}
        <li>
          <i className="ln skip" />
          Residual stream: skips each sublayer and is added back (+)
        </li>
        <li>
          <i className="ln loop" />
          Generation loop: one full pass per new token
        </li>
      </ul>
      <p className="muted small">T is the number of tokens in the sequence. Shapes on the right are what flows between stages.</p>
    </section>
  );
}
