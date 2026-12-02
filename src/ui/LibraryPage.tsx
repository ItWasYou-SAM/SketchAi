'use client';
import { useMemo, useState } from 'react';
import { CATEGORIES, COMPONENTS, FAMILIES } from '../engine/registry';
import { CATEGORY_COLOR, LAYER_LABEL } from '../engine/types';
import { TypeIcon } from './icons';
import { ComponentDoc } from './Inspector';
import { PageBar } from './TopBar';

export function LibraryPage() {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const parts = useMemo(() => {
    const s = q.trim().toLowerCase();
    return COMPONENTS.filter((c) => !c.stageId && c.category !== 'Traffic' && (!s || `${c.name} ${c.blurb} ${c.family ? FAMILIES[c.family]?.name : ''}`.toLowerCase().includes(s)));
  }, [q]);
  const layers = CATEGORIES.filter((c) => c !== 'Saved' && c !== 'Traffic');

  return (
    <div className="page paper">
      <PageBar />
      <div className="library-page">
        <div className="lp-intro">
          <h1>The AI system parts catalog</h1>
          <p>
            {COMPONENTS.filter((c) => !c.stageId && c.category !== 'Traffic').length} parts across {layers.length} layers, grouped into families of interchangeable variants. Each part states how it is simulated, where it fails, and what its
            numbers rest on: <span className="prov prov-doc">documented</span> <span className="prov prov-formula">exact formula</span> <span className="prov prov-benchmark">published benchmark</span>{' '}
            <span className="prov prov-estimate">estimate</span>. Dashed parts are <b>sidecars</b>: operational capabilities that count toward production readiness rather than changing individual requests.
          </p>
          <input className="lp-search" placeholder="Search the catalog…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search the catalog" />
          <nav className="lp-toc" aria-label="Layers">
            {layers.map((l) => (
              <a key={l} href={`#layer-${l}`} style={{ ['--c' as string]: CATEGORY_COLOR[l] }}>
                {LAYER_LABEL[l]}
              </a>
            ))}
          </nav>
        </div>
        {layers.map((layer) => {
          const inLayer = parts.filter((c) => c.category === layer);
          if (!inLayer.length) return null;
          const fams = [...new Set(inLayer.map((c) => c.family ?? c.type))];
          return (
            <section key={layer} id={`layer-${layer}`} className="lp-layer">
              <h2>
                <span className="marker" style={{ ['--c' as string]: CATEGORY_COLOR[layer] }}>
                  {LAYER_LABEL[layer]}
                </span>{' '}
                <span className="muted small">{inLayer.length} parts</span>
              </h2>
              {fams.map((f) => {
                const items = inLayer.filter((c) => (c.family ?? c.type) === f);
                return (
                  <div key={f} className="lp-family">
                    <h3>
                      {FAMILIES[f]?.name ?? f} <span className="muted small">— {FAMILIES[f]?.blurb}</span>
                    </h3>
                    <div className="lp-variants">
                      {items.map((c) => (
                        <article key={c.type} className={`lp-card ${c.sidecar ? 'is-sidecar' : ''} ${open === c.type ? 'open' : ''}`} style={{ ['--c' as string]: CATEGORY_COLOR[c.category] }}>
                          <button className="lp-card-head" onClick={() => setOpen(open === c.type ? null : c.type)} aria-expanded={open === c.type}>
                            <span className="lib-glyph">
                              <TypeIcon type={c.type} />
                            </span>
                            <span>
                              <b>{c.name}</b>
                              <span className="lp-blurb">{c.blurb}</span>
                            </span>
                          </button>
                          {open === c.type && <ComponentDoc def={c} />}
                        </article>
                      ))}
                    </div>
                  </div>
                );
              })}
            </section>
          );
        })}
      </div>
    </div>
  );
}
