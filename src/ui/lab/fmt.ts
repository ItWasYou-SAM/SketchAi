import type { ArchConfig } from '../../lab/analytic';
import { delta } from '../../lab/explain';
import type { AsrConfig, TtsConfig } from '../../lab/speech';
import { fmtNum } from '../format';
import type { KpiDelta } from './shared';

export const bytesFmt = (b: number) => (!Number.isFinite(b) ? '—' : b >= 1e12 ? `${(b / 1e12).toFixed(2)} TB` : b >= 1e9 ? `${(b / 1e9).toFixed(2)} GB` : b >= 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${(b / 1e3).toFixed(1)} KB`);
export const paramsFmt = (n: number) => (!Number.isFinite(n) ? '—' : n >= 1e9 ? `${(n / 1e9).toFixed(2)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : fmtNum(n));
export const msFmt = (x: number) => (!Number.isFinite(x) ? '—' : x >= 60000 ? `${(x / 60000).toFixed(1)} min` : x >= 1000 ? `${(x / 1000).toFixed(2)} s` : `${x.toFixed(x < 10 ? 1 : 0)} ms`);
export const gflopFmt = (f: number) => (f >= 1e12 ? `${(f / 1e12).toFixed(2)} TFLOP` : `${(f / 1e9).toFixed(2)} GFLOP`);

/** A model design open in the Lab. */
export type Design = { source: string } & ({ kind: 'llm'; cfg: ArchConfig } | { kind: 'asr'; cfg: AsrConfig } | { kind: 'tts'; cfg: TtsConfig });
export const KIND_LABEL: Record<Design['kind'], string> = { llm: 'Language model', asr: 'Speech → text (ASR / STT)', tts: 'Text → speech (TTS)' };

/** A KPI's change against the baseline, or nothing when there is no baseline. */
export function kd(cur: number, base: number | undefined, lowerIsBetter: boolean | null, fmt: (n: number) => string): KpiDelta | undefined {
  if (base === undefined) return undefined;
  return { ...delta(cur, base, lowerIsBetter), base: fmt(base) };
}
