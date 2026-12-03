// Connect models: a voice agent (speech → text → LLM → speech), as a latency waterfall from the moment
// the user stops talking to the moment they hear the first audio.
import { GPUS } from '../engine/catalog';
import type { ArchConfig } from './analytic';
import { runAsr, runLlm, runTts } from './perf';
import type { AsrConfig, TtsConfig } from './speech';

export interface VoicePipelineInput {
  asr: AsrConfig;
  llm: ArchConfig;
  tts: TtsConfig;
  gpu: string;
  /** Length of what the user said. */
  utteranceS: number;
  promptTokens: number;
  /** System 2: hidden reasoning before answering (0 = System 1). */
  thinkingTokens: number;
  /** Tokens the LLM writes before TTS can start speaking (the first sentence). */
  firstSentenceTokens: number;
}

export interface Stage {
  name: string;
  model: 'asr' | 'llm' | 'tts';
  startMs: number;
  ms: number;
}

/** Spoken English ≈ 2.5 words/s ≈ 3.3 tokens/s (estimate). */
export const SPOKEN_TOKENS_PER_S = 3.3;

export function runVoicePipeline(p: VoicePipelineInput): { stages: Stage[]; firstAudioMs: number; memGB: number; fitsOneGpu: boolean } {
  const asr = runAsr(p.asr, p.gpu, { audioSeconds: p.utteranceS, tokensPerSecond: SPOKEN_TOKENS_PER_S });
  const llm = runLlm(p.llm, p.gpu, 1, { promptTokens: p.promptTokens, outputTokens: p.firstSentenceTokens, thinkingTokens: p.thinkingTokens, batch: 1 });
  const tts = runTts(p.tts, p.gpu, { audioSeconds: 5 });
  const parts: Omit<Stage, 'startMs'>[] = [
    { name: 'Speech → text', model: 'asr', ms: asr.totalMs },
    { name: 'LLM reads the prompt', model: 'llm', ms: llm.ttftMs },
    ...(p.thinkingTokens > 0 ? [{ name: `LLM thinks (${p.thinkingTokens} tokens)`, model: 'llm' as const, ms: llm.thinkMs }] : []),
    { name: `LLM writes the first sentence (${p.firstSentenceTokens} tokens)`, model: 'llm', ms: llm.answerMs },
    { name: 'Text → speech: first audio', model: 'tts', ms: tts.firstAudioMs },
  ];
  let t = 0;
  const stages = parts.map((s) => {
    const st = { ...s, startMs: t };
    t += s.ms;
    return st;
  });
  const memGB = asr.memGB + llm.memGB + tts.memGB;
  const gpu = GPUS.find((g) => g.id === p.gpu) ?? GPUS[0];
  return { stages, firstAudioMs: t, memGB, fitsOneGpu: memGB <= gpu.memGB * 0.9 };
}
