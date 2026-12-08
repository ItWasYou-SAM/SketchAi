'use client';
import { ArrowRightLeft, Pin, X } from 'lucide-react';
import { analyze, type ArchConfig } from '../../lab/analytic';
import { configDiff, explainChoices, type ChoiceNote, type MeasureUnit } from '../../lab/explain';
import { fmtNum } from '../format';
import { bytesFmt, gflopFmt, kd, paramsFmt, type Design } from './fmt';

const unitFmt: Record<MeasureUnit, (n: number) => string> = { bytes: bytesFmt, params: paramsFmt, flops: (f) => (f >= 1e9 ? gflopFmt(f) : `${fmtNum(Math.round(f))} FLOP`), count: (n) => fmtNum(n) };

// ---------------------------------------------------------------- why each choice

export function ChoiceNotes({ cfg, base, onTry }: { cfg: ArchConfig; base?: ArchConfig; onTry: (patch: Partial<ArchConfig>, label: string) => void }) {
  const notes = explainChoices(cfg);
  const r = analyze(cfg);
  const b = base ? analyze(base) : undefined;
  const strip = b
    ? [
        { k: 'Parameters', d: kd(r.total, b.total, null, paramsFmt) },
        { k: 'FLOPs / token', d: kd(r.flopsPerToken, b.flopsPerToken, true, gflopFmt) },
        { k: 'KV cache', d: kd(r.kvBytesAtCtx, b.kvBytesAtCtx, true, bytesFmt) },
        { k: 'Weights', d: kd(r.weightsBytes, b.weightsBytes, true, bytesFmt) },
      ]
    : [];
  return (
    <section className="choice-notes" aria-labelledby="why-h">
      <h3 id="why-h">Why these choices</h3>
      <p className="muted small">Each card explains one decision in this design and measures it against an alternative. “Try” applies the alternative and pins the current design as the baseline, so the numbers above show the difference.</p>
      {strip.length > 0 && (
        <div className="cn-strip" aria-live="polite">
          <span className="cb-label">Against the baseline</span>
          {strip.map(({ k, d }) => (
            <span key={k} className={`cn-chip d-${d!.tone}`}>
              {k} <b>{d!.text}</b>
            </span>
          ))}
        </div>
      )}
      <div className="cn-grid">
        {notes.map((n) => (
          <Note key={n.id} n={n} onTry={onTry} />
        ))}
      </div>
    </section>
  );
}

function Note({ n, onTry }: { n: ChoiceNote; onTry: (patch: Partial<ArchConfig>, label: string) => void }) {
  const m = n.measure;
  const max = m ? Math.max(m.mine, m.alt, 1e-12) : 1;
  const f = m ? unitFmt[m.unit] : null;
  return (
    <article className={`cn-card cn-${n.id}`}>
      <header>
        <span className="cn-topic">{n.topic}</span>
        <span className="cn-choice">{n.choice}</span>
      </header>
      <p>{n.why}</p>
      <p className="cn-trade">{n.tradeoff}</p>
      {m && f && (
        <div className="cn-measure" role="img" aria-label={`${m.what}: this design ${f(m.mine)}, ${m.altLabel} ${f(m.alt)}`}>
          <div className="cn-what">{m.what}</div>
          <div className="cn-row">
            <span>This design</span>
            <i>
              <s style={{ width: `${Math.max(2, (m.mine / max) * 100)}%` }} />
            </i>
            <b>{f(m.mine)}</b>
          </div>
          <div className="cn-row alt">
            <span>{m.altLabel}</span>
            <i>
              <s style={{ width: `${Math.max(2, (m.alt / max) * 100)}%` }} />
            </i>
            <b>{f(m.alt)}</b>
          </div>
        </div>
      )}
      {n.alt && (
        <button className="btn cn-try" onClick={() => onTry(n.alt!.patch, n.alt!.label)}>
          <ArrowRightLeft size={14} aria-hidden="true" /> Try {n.alt.label}
        </button>
      )}
    </article>
  );
}

// ---------------------------------------------------------------- baseline bar

const LABELS: Record<string, string> = {
  dModel: 'd_model', layers: 'Layers', heads: 'Query heads', kvHeads: 'KV heads', headDim: 'Head dim', vocab: 'Vocab', ctx: 'Context', bytes: 'Weight bytes',
  ffnType: 'FFN', ffnDim: 'FFN hidden', experts: 'Experts', topK: 'Top-k', norm: 'Norm', placement: 'Placement', pos: 'Positions', qkNorm: 'QK-norm', tied: 'Tied', bias: 'Biases',
  melBins: 'Mel bins', audioCtx: 'Audio positions', encLayers: 'Encoder layers', decLayers: 'Decoder layers', textCtx: 'Text context',
  frameRate: 'Frames/s', codebooks: 'Codebooks', codebookSize: 'Codebook size', flattened: 'Flattened', vocoderParams: 'Vocoder', textVocab: 'Text vocab',
};
const show = (v: unknown) => (typeof v === 'number' ? fmtNum(v) : String(v));

export function CompareBar({
  design,
  baseline,
  options,
  setBaseline,
}: {
  design: Design;
  baseline: Design | null;
  options: { key: string; label: string; d: Design }[];
  setBaseline: (d: Design | null) => void;
}) {
  const diff = baseline && baseline.kind === design.kind ? configDiff(baseline.cfg as object, design.cfg as object) : [];
  return (
    <div className={`compare-bar ${baseline ? 'on' : ''}`} role="group" aria-label="Compare against a baseline">
      <div className="cb-main">
        <span className="cb-label">{baseline ? 'Comparing with' : 'Compare'}</span>
        {baseline && <b className="cb-name">{baseline.source}</b>}
        <button className="btn" onClick={() => setBaseline({ ...design, source: `${design.source} (pinned)` } as Design)} title="Freeze this design as the baseline, then change anything">
          <Pin size={14} aria-hidden="true" /> {baseline ? 'Re-pin current' : 'Pin current as baseline'}
        </button>
        <select
          aria-label="Compare against a preset"
          value=""
          onChange={(e) => {
            const o = options.find((x) => x.key === e.target.value);
            if (o) setBaseline(o.d);
          }}
        >
          <option value="" disabled>
            …or a preset
          </option>
          {options.map((o) => (
            <option key={o.key} value={o.key}>
              {o.label}
            </option>
          ))}
        </select>
        {baseline && (
          <button className="icon-btn" aria-label="Stop comparing" title="Stop comparing" onClick={() => setBaseline(null)}>
            <X size={15} />
          </button>
        )}
      </div>
      {baseline && (
        <p className="cb-diff">
          {diff.length === 0
            ? 'Identical to the baseline. Change a setting or press “Try” on a card below.'
            : diff.map((d, i) => (
                <span key={String(d.key)}>
                  {i > 0 && ' · '}
                  {LABELS[String(d.key)] ?? String(d.key)} <s>{show(d.from)}</s> → <b>{show(d.to)}</b>
                </span>
              ))}
        </p>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- one block, under the diagram

/** What one transformer block holds, split by sublayer, and what decoding reads from it per token. */
export function BlockAnatomy({ cfg }: { cfg: ArchConfig }) {
  const r = analyze(cfg);
  const moe = cfg.ffnType === 'moe-swiglu';
  const parts = [
    { k: 'attn', label: 'Attention', v: r.attnPerLayer },
    { k: 'ffn', label: moe ? `FFN, ${cfg.topK} active experts` : 'Feed-forward', v: r.ffnActivePerLayer },
    ...(moe ? [{ k: 'idle', label: `${cfg.experts - cfg.topK} idle experts`, v: r.ffnPerLayer - r.ffnActivePerLayer }] : []),
    { k: 'norm', label: 'Norms', v: r.normPerLayer },
  ];
  const block = parts.reduce((a, p) => a + p.v, 0);
  const readPerToken = (r.attnPerLayer + r.ffnActivePerLayer + r.normPerLayer) * cfg.bytes;
  return (
    <section className="anatomy" aria-labelledby="anat-h">
      <h3 id="anat-h">
        One block <span className="muted">× {cfg.layers}</span>
      </h3>
      <div className="an-bar" role="img" aria-label={parts.map((p) => `${p.label} ${paramsFmt(p.v)}`).join(', ')}>
        {parts.map((p) => (
          <span key={p.k} className={`an-${p.k}`} style={{ flexGrow: p.v }} />
        ))}
      </div>
      <dl className="an-list">
        {parts.map((p) => (
          <div key={p.k}>
            <dt>
              <i className={`an-${p.k}`} />
              {p.label}
            </dt>
            <dd>
              {paramsFmt(p.v)} <span>{((p.v / block) * 100).toFixed(p.v / block < 0.01 ? 2 : 0)}%</span>
            </dd>
          </div>
        ))}
      </dl>
      <p className="muted small">
        Each block holds {paramsFmt(block)} parameters; all {cfg.layers} blocks are {((block * cfg.layers) / r.total * 100).toFixed(0)}% of the model, the rest is embeddings. Writing one token reads {bytesFmt(readPerToken)} of weights from each block,{' '}
        {bytesFmt(readPerToken * cfg.layers)} in all, which is why decoding is limited by memory bandwidth.
      </p>
    </section>
  );
}
