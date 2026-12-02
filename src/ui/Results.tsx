'use client';
import { REGISTRY } from '../engine/registry';
import type { RunResult } from '../engine/types';
import { useStore } from '../store';
import { HBars, LatencyHistogram, OutcomeBar, TimelineChart, VIZ } from './Charts';
import { fmtMs, fmtPct, fmtUsd } from './format';

type Tone = 'good' | 'warn' | 'bad' | 'neutral';

function Kpi({ label, value, sub, tone = 'neutral', how }: { label: string; value: string; sub?: string; tone?: Tone; how: string }) {
  const icon = tone === 'good' ? '●' : tone === 'warn' ? '▲' : tone === 'bad' ? '■' : '';
  return (
    <div className={`kpi tone-${tone}`} title={how}>
      <div className="kpi-label">
        {label} <span className="how">ⓘ</span>
      </div>
      <div className="kpi-value">{value}</div>
      {sub && (
        <div className="kpi-sub">
          {icon && <span className="tone-icon">{icon}</span>} {sub}
        </div>
      )}
    </div>
  );
}

const tone = (v: number, good: number, warn: number, higherIsBetter = false): Tone => {
  if (higherIsBetter) return v >= good ? 'good' : v >= warn ? 'warn' : 'bad';
  return v <= good ? 'good' : v <= warn ? 'warn' : 'bad';
};

export function Results() {
  const r = useStore((s) => s.result);
  const open = useStore((s) => s.reportOpen);
  const reporting = useStore((s) => s.reporting);
  const setOpen = useStore((s) => s.setReportOpen);
  const nodes = useStore((s) => s.nodes);
  const select = useStore((s) => s.select);
  if (!open) return null;
  const label = (id: string) => {
    const n = nodes.find((x) => x.id === id);
    return n?.data.label ?? (n ? REGISTRY[n.data.type]?.name : id) ?? id;
  };

  return (
    <section className="float sketch-card report" aria-label="Full report">
      <div className="report-head">
        <div>
          <h2>Full report</h2>
          <p className="muted small">Seeded Monte-Carlo of 3,000+ requests at the current settings — every percentile, cost line and failure cause.</p>
        </div>
        {r && <Summary r={r} />}
        <button className="icon-btn" onClick={() => setOpen(false)} aria-label="Close report">
          ×
        </button>
      </div>
      {reporting || !r ? (
        <div className="viz-empty">Simulating…</div>
      ) : (
        <div className="results-body">
          <KpiGrid r={r} />
          <div className="results-cols">
            <div className="panel insights">
              <h3>Where it breaks &amp; why</h3>
              {r.insights.map((i, k) => (
                <div key={k} className={`insight sev-${i.severity}`} onClick={() => i.nodeId && select(i.nodeId)} role={i.nodeId ? 'button' : undefined}>
                  <span className="sev-icon">{i.severity === 'critical' ? '■' : i.severity === 'warn' ? '▲' : i.severity === 'good' ? '●' : 'ℹ'}</span>
                  <div>
                    <div className="insight-title">{i.title}</div>
                    <div className="insight-detail">{i.detail}</div>
                  </div>
                </div>
              ))}
              {r.warnings.length > 0 && (
                <div className="warnings">
                  {r.warnings.map((w) => (
                    <div key={w}>⚠ {w}</div>
                  ))}
                </div>
              )}
            </div>
            <div className="panel">
              <h3>End-to-end latency distribution</h3>
              <LatencyHistogram
                hist={r.latencyHist}
                marks={[
                  { label: 'p50', v: r.latency.p50 },
                  { label: 'p95', v: r.latency.p95 },
                  { label: 'p99', v: r.latency.p99 },
                ]}
              />
              <h3>Latency over the run</h3>
              <TimelineChart data={r.timeline} windowS={r.windowS} />
            </div>
            <div className="panel">
              <h3>Request outcomes</h3>
              <OutcomeBar
                segments={[
                  { label: 'Answered', value: r.counts.ok, color: VIZ.good, icon: '' },
                  { label: 'Cache hit', value: r.counts.cached, color: VIZ.s1, icon: '' },
                  { label: 'Blocked', value: r.counts.blocked, color: VIZ.serious, icon: '' },
                  { label: 'Error / timeout', value: r.counts.error + r.counts.timeout, color: VIZ.critical, icon: '' },
                ]}
              />
              <h3>Cost by component</h3>
              <HBars
                rows={Object.entries(r.nodeStats)
                  .filter(([, s]) => s.costUsd > 0)
                  .sort((a, b) => b[1].costUsd - a[1].costUsd)
                  .map(([id, s]) => ({ label: label(id), value: (s.costUsd / r.requests) * 1000, sub: fmtPct(s.costShare) + ' of total' }))}
                format={(v) => `${fmtUsd(v)} / 1k`}
              />
              <h3>Latency added by component (avg)</h3>
              <HBars
                rows={Object.entries(r.nodeStats)
                  .filter(([, s]) => s.avgMs >= 0.5)
                  .sort((a, b) => b[1].avgMs - a[1].avgMs)
                  .map(([id, s]) => ({ label: label(id), value: s.avgMs }))}
                format={fmtMs}
              />
            </div>
          </div>
          <div className="panel" style={{ marginTop: 12 }}>
            <h3>
              Production readiness — {Math.round(r.readiness.score * 100)}% <span className="muted small">(operational & governance parts on the canvas; they do not change per-request numbers)</span>
            </h3>
            <div className="readiness">
              {r.readiness.pillars.map((p) => (
                <div key={p.id} className="ready-pillar">
                  <h4>
                    {p.name}
                    <span>
                      {p.have.length}/{p.have.length + p.missing.length}
                    </span>
                  </h4>
                  <ul>
                    {p.have.map((x) => (
                      <li key={x} className="have">
                        ✓ {x}
                      </li>
                    ))}
                    {p.missing.map((x) => (
                      <li key={x} className="miss">
                        ○ {x}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </div>
          <p className="footnote">
            {r.requests.toLocaleString()} requests simulated over {r.windowS.toFixed(0)} s of traffic (seed {r.seed}). Same design + seed ⇒ identical numbers. Hover any metric for how it is measured;
            every component lists what is documented, derived by formula, benchmarked, or estimated.
          </p>
        </div>
      )}
    </section>
  );
}

function Summary({ r }: { r: RunResult }) {
  const failed = (r.counts.error + r.counts.timeout) / r.requests;
  return (
    <span className="summary">
      <span>p95 {fmtMs(r.latency.p95)}</span>
      <span>TTFT p95 {fmtMs(r.ttft.p95)}</span>
      <span>{fmtUsd(r.costPer1k)}/1k req</span>
      <span>{fmtPct(r.quality.accuracy)} accurate</span>
      <span className={failed > 0.01 ? 'bad' : ''}>{fmtPct(failed)} failed</span>
    </span>
  );
}

function KpiGrid({ r }: { r: RunResult }) {
  const failed = (r.counts.error + r.counts.timeout) / r.requests;
  const q = r.quality;
  const s = r.safety;
  return (
    <div className="kpis">
      <Kpi label="Latency p50 / p95 / p99" value={`${fmtMs(r.latency.p50)}`} sub={`p95 ${fmtMs(r.latency.p95)} · p99 ${fmtMs(r.latency.p99)}`} tone={tone(r.latency.p95, 8000, 20000)} how="End-to-end time from request arrival to the last token, over answered + cached requests. Includes queueing, retries/backoff, every component on the path." />
      <Kpi label="Time to first token" value={fmtMs(r.ttft.p50)} sub={`p95 ${fmtMs(r.ttft.p95)} · p99 ${fmtMs(r.ttft.p99)}`} tone={tone(r.ttft.p95, 1500, 4000)} how="When the user sees the first streamed token. Buffered output guardrails push this to full-response latency; agent loops push it to the final call." />
      <Kpi label="Cost per 1k requests" value={fmtUsd(r.costPer1k)} sub={`${fmtUsd(r.monthlyCost)}/month at ${r.offeredRps.toFixed(2)} rps`} how="Token costs at published prices (incl. cache write/read multipliers) + embeddings/guards/rerank + self-hosted GPU-hours amortized over the run. Monthly = 30.4 days at the simulated average rate." />
      <Kpi label="Throughput" value={`${r.goodputRps.toFixed(2)} rps`} sub={`offered ${r.offeredRps.toFixed(2)} rps`} tone={tone(r.goodputRps / Math.max(1e-9, r.offeredRps), 0.95, 0.85, true)} how="Goodput: requests answered (model or cache) per second of simulated time, vs. offered load." />
      <Kpi label="Failure rate" value={fmtPct(failed)} sub={`${r.counts.error} errors · ${r.counts.timeout} timeouts`} tone={tone(failed, 0.005, 0.02)} how="Requests that ended in an error (provider 5xx/429 after retries, OOM, context overflow, queue timeout) or exceeded the client timeout." />
      {q.answered > 0 && <Kpi label="Answer accuracy" value={fmtPct(q.accuracy)} sub={`${fmtPct(q.hallucinationRate)} hallucinated`} tone={tone(q.accuracy, 0.92, 0.8, true)} how="Share of delivered answers that are correct. Driven by model capability on easy/hard queries, whether private knowledge was retrieved and used, lost context, cache false hits, agent task failure, and context rot. Capability indices are illustrative estimates." />}
      <Kpi label="Cache hit rate" value={fmtPct(r.cacheHitRate)} sub={q.cacheFalseHitRate > 0 ? `${fmtPct(q.cacheFalseHitRate)} of hits wrong/stale` : 'response caches'} tone={q.cacheFalseHitRate > 0.02 ? 'warn' : 'neutral'} how="Requests fully answered by an exact or semantic response cache. Prompt (prefix) caching is separate — see the LLM node's cache-read tokens." />
      {q.retrievalFailureRate !== null && <Kpi label="Retrieval failure" value={fmtPct(q.retrievalFailureRate)} sub="relevant chunk not in prompt" tone={tone(q.retrievalFailureRate, 0.04, 0.1)} how="Among requests needing private knowledge that went through a retriever: the relevant chunk was not retrieved (or was dropped by the reranker). Anchored on Anthropic's Contextual Retrieval measurements." />}
      {q.answered > 0 && <Kpi label="Attacks succeeded" value={`${s.attackSuccess} / ${s.attacks}`} sub={`${s.attacksBlocked} blocked by guardrails`} tone={s.attackSuccess === 0 ? 'good' : s.attackSuccess / Math.max(1, s.attacks) < 0.05 ? 'warn' : 'bad'} how="Prompt-injection and jailbreak attempts that reached the model and succeeded, at the model's measured/estimated susceptibility." />}
      <Kpi label="False refusals" value={fmtPct(s.falseRefusalRate)} sub={`${s.piiExposed} PII exposures`} tone={tone(s.falseRefusalRate, 0.01, 0.04)} how="Legitimate requests blocked by guardrails (false positives) or refused by grounding checks. PII exposures = unredacted personal data sent to the model." />
      <Kpi label="Production readiness" value={`${Math.round(r.readiness.score * 100)}%`} sub={`${r.readiness.pillars.filter((p) => p.missing.length === 0).length}/6 pillars complete`} tone={tone(r.readiness.score, 0.7, 0.4, true)} how="Coverage of observability, evaluation, delivery, security, resilience and compliance capabilities placed on the canvas (sidecars and some in-path parts). Not a simulated per-request effect." />
      {s.breaches + s.aclLeaks > 0 && <Kpi label="Breaches & data leaks" value={`${s.breaches + s.aclLeaks}`} sub={`${s.breaches} sandbox · ${s.aclLeaks} cross-tenant docs`} tone="bad" how="Hijacked agents whose code escaped (or had no sandbox) plus answers built on documents the user was not allowed to see (shared index without ACL filtering)." />}
      {q.contextLossRate > 0 && <Kpi label="Context lost" value={fmtPct(q.contextLossRate)} sub="of follow-up turns" tone={tone(q.contextLossRate, 0.03, 0.1)} how="Follow-up turns whose referenced earlier context was dropped by the context-management strategy." />}
    </div>
  );
}
