// Physics of self-hosted LLM serving. All formulas are standard:
//  - weights:   params × bytes/param
//  - KV/token:  2 × layers × kvHeads × headDim × bytes  (MLA: layers × latentDim × bytes)
//  - decode:    roofline — max(bytes moved / bandwidth, FLOPs / compute) per step
//  - prefill:   2 × activeParams × tokens  +  attention 4 × L × T² × d   FLOPs
//  - queueing:  Little's law fixed point + Erlang-C (M/M/c) waiting time
import { GPUS, OPEN_MODELS, PRECISION, kvBytesPerToken, type Gpu, type OpenModel, type Precision } from './catalog';

export const BW_EFF = 0.8; // achievable fraction of peak HBM bandwidth (estimate, typical 70–85%)
export const MFU_PREFILL = 0.55; // achievable fraction of peak FLOPs in prefill (estimate)
export const MFU_DECODE = 0.45;
const GiB = 1024 ** 3;

export interface EngineConfig {
  /** Relative engine efficiency (kernels, scheduling). 1 = vLLM baseline. */
  engineSpeed?: number;
  modelId: string;
  gpuId: string;
  precision: Precision;
  tp: number;
  replicas: number;
  continuousBatching: boolean;
  pagedAttention: boolean;
  prefixCaching: boolean;
  specDecoding: 'off' | 'draft' | 'eagle';
  maxNumSeqs: number;
  maxModelLen: number;
}

export interface EngineStatic {
  model: OpenModel;
  gpu: Gpu;
  weightsGB: number;
  perGpuWeightsGB: number;
  fits: boolean;
  kvBytesPerToken: number;
  kvBudgetGB: number;
  totalGpus: number;
  costPerHr: number;
  flops: number; // effective peak FLOP/s per replica
  bw: number; // effective bytes/s per replica
}

export function engineStatic(c: EngineConfig): EngineStatic {
  const model = OPEN_MODELS.find((m) => m.id === c.modelId) ?? OPEN_MODELS[0];
  const gpu = GPUS.find((g) => g.id === c.gpuId) ?? GPUS[2];
  const prec = PRECISION[c.precision];
  const weightsGB = (model.paramsB * 1e9 * prec.bytes) / GiB;
  const perGpuWeightsGB = weightsGB / c.tp;
  const overheadGB = 2.0; // CUDA context + activations + graphs per GPU (estimate)
  const usable = gpu.memGB * 0.9; // gpu_memory_utilization=0.9 (vLLM default)
  const kvBudgetGB = Math.max(0, (usable - perGpuWeightsGB - overheadGB) * c.tp);
  const fp8Compute = c.precision === 'fp8' && gpu.fp8;
  return {
    model,
    gpu,
    weightsGB,
    perGpuWeightsGB,
    fits: perGpuWeightsGB + overheadGB < usable && kvBudgetGB > 0.5,
    kvBytesPerToken: kvBytesPerToken(model, prec.kvBytes),
    kvBudgetGB,
    totalGpus: c.tp * c.replicas,
    costPerHr: c.tp * c.replicas * gpu.pricePerHr,
    flops: gpu.tflops16 * 1e12 * (fp8Compute ? 2 : 1) * c.tp,
    bw: gpu.bwTBs * 1e12 * c.tp,
  };
}

/** Seconds to prefill `tokens` new tokens on top of `cached` existing context (one replica). */
export function prefillSeconds(s: EngineStatic, tokens: number, cached = 0): number {
  if (tokens <= 0) return 0;
  const m = s.model;
  const linear = 2 * m.activeB * 1e9 * tokens;
  const d = m.heads * m.headDim;
  // causal attention over new tokens attending to cached + new
  const attn = 4 * m.layers * d * tokens * (cached + tokens / 2);
  return (linear + attn) / (s.flops * MFU_PREFILL);
}

/** Seconds per decode step for the whole batch (one replica). */
export function decodeStepSeconds(s: EngineStatic, c: EngineConfig, batch: number, avgCtx: number): number {
  const m = s.model;
  const prec = PRECISION[c.precision];
  const b = Math.max(1, batch);
  // MoE: weights touched per step grow with batch as more experts are activated.
  const totalBytes = m.paramsB * 1e9 * prec.bytes;
  const activeBytes = m.activeB * 1e9 * prec.bytes;
  const weightBytes =
    m.activeB < m.paramsB ? Math.min(totalBytes, activeBytes * (1 + (b - 1) * 0.35)) : totalBytes;
  const kvBytes = b * avgCtx * s.kvBytesPerToken;
  const memT = (weightBytes + kvBytes) / (s.bw * BW_EFF);
  const compT = (2 * m.activeB * 1e9 * b + 4 * m.layers * m.heads * m.headDim * avgCtx * b) / (s.flops * MFU_DECODE);
  const tpComm = c.tp > 1 ? m.layers * 2 * 9e-6 : 0; // 2 all-reduces/layer over NVLink (estimate)
  let t = (Math.max(memT, compT) + tpComm + 0.0015) / (c.engineSpeed ?? 1); // + scheduler/sampling overhead
  if (c.specDecoding !== 'off') {
    const peak = c.specDecoding === 'eagle' ? 2.8 : 2.0;
    const speed = 1 + (peak - 1) * Math.max(0, 1 - b / 32); // gains vanish once compute-bound
    t /= speed;
  }
  return t;
}

export interface EngineState {
  maxConcurrent: number;
  concurrency: number; // per replica
  tpot: number; // s/token at that concurrency
  prefillS: number; // avg prefill per call
  serviceS: number; // avg per-call service time
  capacityRps: number; // calls/s across replicas
  utilization: number;
  kvUsedFrac: number;
  overloaded: boolean;
  waitProb: number;
  waitMeanS: number; // mean wait given wait
  tokensPerS: number;
}

export interface LoadShape {
  callsPerS: number; // across all replicas
  avgPrefillTokens: number;
  avgCachedTokens: number;
  avgOutTokens: number;
  avgCtxTokens: number;
}

export function engineSteadyState(s: EngineStatic, c: EngineConfig, load: LoadShape): EngineState {
  const reservePerSeq = c.pagedAttention
    ? (load.avgCtxTokens + load.avgOutTokens / 2) * 1.04 // <4% waste (vLLM paper)
    : c.maxModelLen; // contiguous allocation reserves max length
  const kvCap = Math.floor((s.kvBudgetGB * GiB) / (reservePerSeq * s.kvBytesPerToken));
  const maxConcurrent = Math.max(1, Math.min(c.maxNumSeqs, kvCap));
  const lambda = load.callsPerS / c.replicas;
  const prefillS = prefillSeconds(s, load.avgPrefillTokens, load.avgCachedTokens);
  const ctxAvg = load.avgCtxTokens + load.avgOutTokens / 2;

  const serviceAt = (n: number) => {
    const step = decodeStepSeconds(s, c, n, ctxAvg);
    // prefill of newly-arriving requests steals GPU time from decode (chunked prefill interleave)
    const prefillFrac = Math.min(0.9, lambda * prefillS);
    const tpot = step / (1 - prefillFrac);
    if (!c.continuousBatching) {
      // static batching: whole batch waits for the longest sequence (~E[max] of n exp. draws ≈ H_n × mean)
      let h = 0;
      for (let i = 1; i <= Math.max(1, Math.round(n)); i++) h += 1 / i;
      return { tpot, svc: prefillS * Math.max(1, n / 2) + load.avgOutTokens * h * tpot };
    }
    return { tpot, svc: prefillS + load.avgOutTokens * tpot };
  };

  // Little's law fixed point: N = λ · T(N)
  let n = 1;
  for (let i = 0; i < 60; i++) {
    const { svc } = serviceAt(n);
    const next = Math.min(maxConcurrent, Math.max(1, lambda * svc));
    if (Math.abs(next - n) < 1e-3) break;
    n = 0.5 * n + 0.5 * next;
  }
  const atCap = serviceAt(maxConcurrent);
  const capacityPerReplica = maxConcurrent / atCap.svc;
  const { tpot, svc } = serviceAt(n);
  const utilization = lambda / capacityPerReplica;
  const overloaded = utilization >= 1;

  // Erlang-C with c = maxConcurrent servers, service rate 1/svc_at_cap
  let waitProb = 0;
  let waitMeanS = 0;
  if (!overloaded && lambda > 0) {
    const cs = maxConcurrent;
    const mu = 1 / atCap.svc;
    const a = lambda / mu;
    const rho = a / cs;
    // log-space Erlang C to stay stable for large c
    let logTerm = 0;
    let sum = 1;
    for (let k = 1; k < cs; k++) {
      logTerm += Math.log(a / k);
      sum += Math.exp(logTerm);
      if (sum > 1e300) break;
    }
    logTerm += Math.log(a / cs);
    const top = Math.exp(logTerm) / (1 - rho);
    waitProb = top / (sum + top);
    waitMeanS = 1 / (cs * mu - lambda);
  }
  return {
    maxConcurrent,
    concurrency: n,
    tpot: overloaded ? atCap.tpot : tpot,
    prefillS,
    serviceS: overloaded ? atCap.svc : svc,
    capacityRps: capacityPerReplica * c.replicas,
    utilization,
    kvUsedFrac: Math.min(1, (n * reservePerSeq * s.kvBytesPerToken) / Math.max(1, s.kvBudgetGB * GiB)),
    overloaded,
    waitProb,
    waitMeanS,
    tokensPerS: (overloaded ? capacityPerReplica : lambda) * load.avgOutTokens * c.replicas,
  };
}
