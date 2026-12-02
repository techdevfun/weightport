/**
 * Hugging Face reads: public metadata only, no auth, no token.
 * A gated or private model is reported as exit 2 with guidance;
 * this tool never asks for, stores, or sends an HF token.
 */

export interface HfConfig {
  numHiddenLayers?: number;
  numKeyValueHeads?: number;
  headDim?: number;
  hiddenSize?: number;
  numAttentionHeads?: number;
  numExperts?: number;
  numExpertsPerTok?: number;
  textConfig?: HfConfig;
}

export interface HfMetadata {
  id: string;
  licenseId: string | null;
  gated: boolean;
  gatedKind: string | null;
  isPrivate: boolean;
  downloads: number | null;
  totalParams: number | null;
  dtypeBreakdown: Record<string, number> | null;
  usedStorageBytes: number | null;
  config: HfConfig | null;
  configAvailable: boolean;
  configNote: string | null;
}

export const HF_API_BASE = "https://huggingface.co/api/models";
export const HF_FILE_BASE = "https://huggingface.co";

export class HfError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function licenseFromMetadata(raw: Record<string, unknown>): string | null {
  const cardData = raw["cardData"] as Record<string, unknown> | null;
  if (cardData && typeof cardData["license"] === "string") {
    return cardData["license"];
  }
  const tags = raw["tags"];
  if (Array.isArray(tags)) {
    for (const tag of tags) {
      if (typeof tag === "string" && tag.startsWith("license:")) {
        return tag.slice("license:".length);
      }
    }
  }
  return null;
}

function gatedFromMetadata(raw: Record<string, unknown>): {
  gated: boolean;
  kind: string | null;
} {
  const g = raw["gated"];
  if (g === true) return { gated: true, kind: "gated" };
  if (typeof g === "string" && g !== "" && g !== "false") {
    return { gated: true, kind: g };
  }
  return { gated: false, kind: null };
}

function pickConfigDims(raw: Record<string, unknown>): HfConfig {
  // Some configs nest the transformer dims under text_config.
  const text = raw["text_config"] as Record<string, unknown> | undefined;
  const src = text ?? raw;
  const headDim =
    typeof src["head_dim"] === "number"
      ? (src["head_dim"] as number)
      : undefined;
  const hiddenSize =
    typeof src["hidden_size"] === "number"
      ? (src["hidden_size"] as number)
      : undefined;
  const attnHeads =
    typeof src["num_attention_heads"] === "number"
      ? (src["num_attention_heads"] as number)
      : undefined;
  // Derive head_dim only when it divides evenly; otherwise leave unknown.
  let derivedHeadDim = headDim;
  if (
    derivedHeadDim === undefined &&
    hiddenSize !== undefined &&
    attnHeads !== undefined &&
    attnHeads > 0 &&
    hiddenSize % attnHeads === 0
  ) {
    derivedHeadDim = hiddenSize / attnHeads;
  }
  return {
    numHiddenLayers:
      typeof src["num_hidden_layers"] === "number"
        ? (src["num_hidden_layers"] as number)
        : undefined,
    numKeyValueHeads:
      typeof src["num_key_value_heads"] === "number"
        ? (src["num_key_value_heads"] as number)
        : undefined,
    headDim: derivedHeadDim,
    hiddenSize,
    numAttentionHeads: attnHeads,
    numExperts:
      typeof src["num_experts"] === "number"
        ? (src["num_experts"] as number)
        : undefined,
    numExpertsPerTok:
      typeof src["num_experts_per_tok"] === "number"
        ? (src["num_experts_per_tok"] as number)
        : undefined,
  };
}

/** Parse an already-fetched HF /api/models JSON object into facts. */
export function parseMetadata(
  raw: Record<string, unknown>,
  configRaw: Record<string, unknown> | null,
  configNote: string | null,
): HfMetadata {
  const st = (raw["safetensors"] ?? null) as {
    total?: number;
    parameters?: Record<string, number>;
  } | null;
  const gated = gatedFromMetadata(raw);
  const apiConfig = (raw["config"] ?? null) as Record<string, unknown> | null;
  // The /api/models response embeds a partial config; the full
  // config.json wins when it was readable.
  const configSrc = configRaw ?? apiConfig;
  return {
    id: String(raw["id"] ?? raw["modelId"] ?? "unknown"),
    licenseId: licenseFromMetadata(raw),
    gated: gated.gated,
    gatedKind: gated.kind,
    isPrivate: raw["private"] === true,
    downloads:
      typeof raw["downloads"] === "number"
        ? (raw["downloads"] as number)
        : null,
    totalParams: typeof st?.total === "number" ? st.total : null,
    dtypeBreakdown: st?.parameters ?? null,
    usedStorageBytes:
      typeof raw["usedStorage"] === "number"
        ? (raw["usedStorage"] as number)
        : null,
    config: configSrc ? pickConfigDims(configSrc) : null,
    configAvailable: configSrc !== null,
    configNote,
  };
}

/** Fetch live metadata + config.json for owner/model. Throws HfError. */
export async function fetchMetadata(model: string): Promise<HfMetadata> {
  const res = await fetch(`${HF_API_BASE}/${model}`, {
    headers: { "User-Agent": "weightport/0.1.0" },
  });
  if (!res.ok) {
    if (res.status === 404) {
      throw new HfError(404, `Model not found on Hugging Face: ${model}`);
    }
    if (res.status === 401 || res.status === 403) {
      throw new HfError(
        res.status,
        `Model ${model} is gated or private (HTTP ${res.status}). weightport never uses an access token; check access in your browser and re-run.`,
      );
    }
    if (res.status === 429) {
      throw new HfError(
        429,
        `Hugging Face rate limit (HTTP 429). Wait and re-run; fixtures in fixtures/ work offline.`,
      );
    }
    throw new HfError(res.status, `Hugging Face API error: HTTP ${res.status}`);
  }
  const raw = (await res.json()) as Record<string, unknown>;
  // config.json: public file endpoint; 401/403/404 means unreadable.
  let configRaw: Record<string, unknown> | null = null;
  let configNote: string | null = null;
  try {
    const cfg = await fetch(
      `${HF_FILE_BASE}/${model}/resolve/main/config.json`,
      { headers: { "User-Agent": "weightport/0.1.0" } },
    );
    if (cfg.ok) {
      const text = await cfg.text();
      configRaw = JSON.parse(text) as Record<string, unknown>;
    } else {
      configNote = `config.json not publicly readable (HTTP ${cfg.status}); KV cache and MoE detail are UNKNOWN.`;
    }
  } catch {
    configNote = "config.json fetch failed (network); KV cache is UNKNOWN.";
  }
  return parseMetadata(raw, configRaw, configNote);
}
