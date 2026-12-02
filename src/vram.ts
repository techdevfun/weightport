/**
 * Deterministic VRAM math.
 *
 * Weights: sum over the safetensors dtype breakdown of
 * params x bytes-per-element. KV cache: 2 (K and V) x layers
 * x KV heads x head dim x 2 bytes (BF16), per token.
 * No number here is estimated from a model name.
 */
import type { Tier, TierLimits, VramEstimate } from "./types.js";

export const GB = 1_000_000_000;

/** Bytes per element for the dtypes Hugging Face reports. */
export const BYTES_PER_DTYPE: Record<string, number> = {
  F64: 8,
  F32: 4,
  F16: 2,
  BF16: 2,
  U8: 1,
  I8: 1,
  U4: 0.5,
  I4: 0.5,
};

export function bytesPerDtype(dtype: string): number | null {
  return BYTES_PER_DTYPE[dtype.toUpperCase()] ?? null;
}

/** Weights VRAM in GB from a safetensors dtype breakdown. */
export function weightsVramGB(breakdown: Record<string, number>): {
  totalGB: number;
  byDtypeGB: Record<string, number>;
  unknown: string[];
} {
  const byDtypeGB: Record<string, number> = {};
  const unknown: string[] = [];
  let totalBytes = 0;
  for (const [dtype, params] of Object.entries(breakdown)) {
    const bpe = bytesPerDtype(dtype);
    if (bpe === null) {
      unknown.push(dtype);
      continue;
    }
    const gb = (params * bpe) / GB;
    byDtypeGB[dtype.toUpperCase()] = round2(gb);
    totalBytes += params * bpe;
  }
  return { totalGB: round2(totalBytes / GB), byDtypeGB, unknown };
}

/**
 * KV cache bytes per token. Returns null when any input is missing,
 * which is the honest answer: no guessing from the model name.
 * headDim may be derived by the caller as hiddenSize / attentionHeads
 * only when it divides evenly; otherwise pass null.
 */
export function kvBytesPerToken(
  layers: number | null | undefined,
  kvHeads: number | null | undefined,
  headDim: number | null | undefined,
  bytesPerElement = 2,
): number | null {
  if (!layers || !kvHeads || !headDim) return null;
  return 2 * layers * kvHeads * headDim * bytesPerElement;
}

export function kvCacheGB(
  layers: number | null | undefined,
  kvHeads: number | null | undefined,
  headDim: number | null | undefined,
  contextTokens: number,
): number | null {
  const perToken = kvBytesPerToken(layers, kvHeads, headDim);
  if (perToken === null) return null;
  return round2((perToken * contextTokens) / GB);
}

export function tierForGB(totalGB: number, limits: TierLimits): Tier {
  if (totalGB <= limits.laptop) return "LAPTOP";
  if (totalGB <= limits.workstation) return "WORKSTATION";
  if (totalGB <= limits.singleServer) return "SINGLE-SERVER";
  return "DATACENTER-ONLY";
}

export function buildVram(
  breakdown: Record<string, number> | null,
  totalParams: number | null,
  layers: number | null | undefined,
  kvHeads: number | null | undefined,
  headDim: number | null | undefined,
): VramEstimate {
  const assumptions: string[] = [];
  let weightsGB = 0;
  let byDtypeGB: Record<string, number> = {};
  if (breakdown && Object.keys(breakdown).length > 0) {
    const w = weightsVramGB(breakdown);
    weightsGB = w.totalGB;
    byDtypeGB = w.byDtypeGB;
    if (w.unknown.length > 0) {
      assumptions.push(
        `Unknown dtype(s) excluded from weights VRAM: ${w.unknown.join(", ")}.`,
      );
    }
  } else if (totalParams !== null) {
    // No dtype breakdown: assume BF16 (2 bytes) and say so.
    weightsGB = round2((totalParams * 2) / GB);
    byDtypeGB = { BF16: weightsGB };
    assumptions.push(
      "No dtype breakdown reported; weights VRAM assumes BF16 (2 bytes per parameter).",
    );
  }
  const kvAt8kGB = kvCacheGB(layers, kvHeads, headDim, 8192);
  const kvAt1mGB = kvCacheGB(layers, kvHeads, headDim, 1_048_576);
  if (kvAt8kGB === null) {
    assumptions.push(
      "KV cache unknown: config does not publish layers, KV heads and head dim.",
    );
  }
  const formula =
    "weights = sum(params x bytes-per-dtype); KV/token = 2 x layers x KV heads x head dim x 2 bytes (BF16)";
  return {
    weightsGB,
    kvAt8kGB,
    kvAt1mGB,
    totalAt8kGB: round2(weightsGB + (kvAt8kGB ?? 0)),
    formula,
    assumptions,
    byDtypeGB,
  };
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Human-readable parameter count, e.g. 1,105,550,933,760. */
export function formatParams(n: number): string {
  return n.toLocaleString("en-US");
}
