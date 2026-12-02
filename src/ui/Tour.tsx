'use client';
import { TEMPLATES } from '../engine/templates';
import { useStore } from '../store';
import { fmtMs, fmtUsd } from './format';

export function Tour() {
  const { templateId, tourStep, setTourStep, applyTour } = useStore();
  const sys = useStore((s) => s.snapshot?.system);
  const tpl = TEMPLATES.find((t) => t.id === templateId);
  if (!tpl?.tour || tourStep === null) return null;
  const step = tpl.tour[tourStep];
  if (!step) return null;
  const n = tpl.tour.length;
  const watch: Record<string, [string, string]> = sys
    ? {
        p99: [fmtMs(sys.p99), 'p99'],
        ttft: [fmtMs(sys.ttftP99), 'TTFT p99'],
        goodput: [`${sys.goodput.toFixed(1)}/s`, 'goodput'],
        failing: [`${(sys.failing * 100).toFixed(0)}%`, 'failing'],
        spend: [`${fmtUsd(sys.spendPerHr)}/h`, 'spend'],
        accuracy: [`${(sys.accuracy * 100).toFixed(0)}%`, 'accurate'],
        cacheHit: [`${(sys.cacheHit * 100).toFixed(0)}%`, 'cache hit'],
      }
    : {};
  return (
    <div className="float sketch-card tour" key={`${templateId}-${tourStep}`}>
      <div className="tour-top">
        <span className="tour-dots">
          {tpl.tour.map((_, i) => (
            <i key={i} className={i === tourStep ? 'on' : i < tourStep ? 'done' : ''} />
          ))}
          <em>
            {tourStep + 1}/{n}
          </em>
        </span>
        <button className="link" onClick={() => setTourStep(null)}>
          Close
        </button>
      </div>
      <h4>{step.title}</h4>
      <p>{step.body}</p>
      {step.watch && sys && (
        <div className="tour-watch">
          {step.watch.map((k) => (
            <div key={k}>
              <b>{watch[k]?.[0]}</b>
              <span>{watch[k]?.[1]}</span>
            </div>
          ))}
        </div>
      )}
      <div className="tour-actions">
        {step.action && (
          <button className="primary" onClick={() => applyTour(step)}>
            {step.action.label}
          </button>
        )}
        {tourStep < n - 1 ? (
          <button className="ghost" onClick={() => setTourStep(tourStep + 1)}>
            Next →
          </button>
        ) : (
          <button className="ghost" onClick={() => setTourStep(null)}>
            Done
          </button>
        )}
      </div>
    </div>
  );
}
