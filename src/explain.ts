/**
 * `weightport explain` topics. Every claim carries its source.
 * No em dashes, no non-ASCII: this text ships in the public repo.
 */
import { ERGO_FACTS } from "./data.js";

export const EXPLAIN_TOPICS = ["vram", "license", "tiers", "ergo"] as const;
export type ExplainTopic = (typeof EXPLAIN_TOPICS)[number];

export function explainText(topic: ExplainTopic): string {
  switch (topic) {
    case "vram":
      return [
        "VRAM math (all sizes in GB, 1 GB = 1,000,000,000 bytes):",
        "",
        "  weights = sum over the safetensors dtype breakdown of",
        "            params x bytes-per-dtype",
        "            (F32 4, F16/BF16 2, U8/I8 1, F64 8)",
        "  KV/token = 2 x layers x KV heads x head dim x 2 bytes (BF16)",
        "  total at 8k = weights + KV at 8,192 tokens",
        "",
        "Assumptions, stated on every audit:",
        "  - Weights VRAM sizes the FULL weights, not the active experts.",
        "    You must store all of them to run the model.",
        "  - KV cache assumes BF16 activations. If the config does not",
        "    publish layers, KV heads and head dim, KV is UNKNOWN,",
        "    never guessed from the model name.",
        "  - If no dtype breakdown is reported, weights assume BF16.",
        "  - Download size is the Hugging Face API usedStorage for the",
        "    whole repo, which can exceed weights VRAM when a repo",
        "    ships extra files (tokenizers, alternate precisions).",
        "",
        "Example (Qwen/Qwen3-8B, recorded 2026-12-02):",
        "  8,190,735,360 BF16 params x 2 bytes = 16.38 GB weights",
        "  KV/token = 2 x 36 layers x 8 heads x 128 dim x 2 = 147,456 B",
        "  KV at 8k = 1.21 GB, total at 8k = 17.59 GB -> WORKSTATION",
      ].join("\n");
    case "license":
      return [
        "License classes (from the Hugging Face license id):",
        "",
        "  PERMISSIVE  Apache-2.0, MIT, BSD-2/3-Clause, CC0-1.0.",
        "              Commercial use: yes (verified license family).",
        '  CUSTOM      Anything else, including "other" and Llama',
        "              Community. Commercial use: UNKNOWN.",
        "              Read the license text before commercial use.",
        '              "Other" does not mean banned, and it does not',
        "              mean allowed.",
        "  GATED       Access must be requested (gated or private).",
        "              Commercial use: UNKNOWN, not evaluated here.",
        "  UNKNOWN     No license on record. Treat as not cleared.",
        "",
        "weightport never claims a model bans commercial use without",
        "reading its license text. The class is a triage signal,",
        "not a legal opinion; read the text before you ship.",
      ].join("\n");
    case "tiers":
      return [
        "Portability tiers (total VRAM at 8k context, weights + KV):",
        "",
        "  LAPTOP          <= 16 GB: fits a laptop.",
        "  WORKSTATION     <= 48 GB: fits one workstation GPU.",
        "  SINGLE-SERVER   <= 640 GB: fits one 8x80GB server.",
        "  DATACENTER-ONLY > 640 GB: needs datacenter hardware.",
        "  UNKNOWN         no parameter count reported, no verdict.",
        "",
        "The verdict sizes the FULL weights, so a 1.1T-parameter MoE",
        "is DATACENTER-ONLY even when only 55B parameters are active",
        "per token. Limits live in weightport.config.json and can",
        "be tuned; the defaults above are what `check` enforces.",
      ].join("\n");
    case "ergo":
      return [
        "Amazon Ergo (Amazon-FMR/Ergo), announced 2026-12-01:",
        "",
        ...ERGO_FACTS.map((f) => `  - ${f.fact}\n    Source: ${f.source}`),
        "",
        "Bottom line: the weights are portable in principle and the",
        "speed is rented in practice, on Amazon silicon through",
        "Amazon cloud. Judge it as a deal, not as a slogan.",
      ].join("\n");
  }
}

export function listTopics(): string {
  return `Topics: ${EXPLAIN_TOPICS.join(", ")}`;
}
