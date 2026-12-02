/**
 * Sourced data tables. Every entry carries its source and date.
 * Only entries with a published source are listed here; a model
 * with no entry gets "no vendor-speed claim on record" and an
 * UNKNOWN active parameter count, never an invented figure.
 */
import type { VendorSpeed } from "./types.js";

/**
 * Active parameters from a sourced vendor announcement.
 * Never computed from MoE config dims: that derivation needs
 * architecture detail (dense vs MoE blocks, shared experts) that
 * configs do not reliably publish, so guessing would be worse
 * than reporting UNKNOWN.
 */
export const ANNOUNCED_ACTIVE_PARAMS: Record<
  string,
  { active: number; source: string }
> = {
  "Amazon-FMR/Ergo": {
    active: 55_000_000_000,
    source:
      "Amazon announcement, 2026-12-01 (aboutamazon.com/amazon-ergo): 55B active per token",
  },
};

/**
 * Vendor speed paths with a published source. Ergo Turbo is the
 * only entry: 2,200 tokens/s on Trainium3SR (limited preview),
 * base Ergo over 400 tokens/s on Trainium3.
 */
export const VENDOR_SPEED_PATHS: Record<string, VendorSpeed> = {
  "Amazon-FMR/Ergo": {
    claim:
      "Ergo Turbo 2,200 tokens/s on Trainium3SR (limited preview); base Ergo over 400 tokens/s on Trainium3",
    source: "Amazon announcement, 2026-12-01",
    url: "https://www.aboutamazon.com/amazon-ergo",
  },
};

/** Ergo facts for `explain ergo`, each with its source. */
export const ERGO_FACTS: Array<{ fact: string; source: string }> = [
  {
    fact: "1.1 trillion total parameters, 55 billion active per token (MoE, 256 experts, 8 active per token)",
    source: "Amazon announcement, 2026-12-01",
  },
  {
    fact: "1 million token context window, 128k max output tokens, knowledge cutoff June 2026",
    source: "Amazon announcement, 2026-12-01",
  },
  {
    fact: "Weights on Hugging Face under the Amazon Ergo Open-Weights License (custom, not Apache/MIT)",
    source: "Hugging Face model card, Amazon-FMR/Ergo, pulled 2026-12-02",
  },
  {
    fact: "Over 400 tokens/s on Trainium3; Ergo Turbo 2,200 tokens/s on Trainium3SR (limited preview)",
    source: "Amazon announcement, 2026-12-01",
  },
  {
    fact: "Bedrock pricing: $1 per million input tokens, $3 per million output tokens",
    source: "Amazon announcement, 2026-12-01",
  },
  {
    fact: "DeepSWE 74.2% (vendor-reported, not independently verified); Kimi K3.1 Pro 77.9% on the same vendor chart",
    source: "Amazon announcement, 2026-12-01 (vendor-reported benchmark)",
  },
  {
    fact: "Weights VRAM by dtype x params: 1,133.34 GB; download (HF usedStorage): 626.10 GB; verdict DATACENTER-ONLY",
    source: "weightport audit of live Hugging Face metadata, 2026-12-02",
  },
  {
    fact: "config.json is publicly readable (HTTP 200 after redirect, verified 2026-12-02); it lists 256 experts and 8 active per token",
    source: "weightport live check, 2026-12-02",
  },
];
