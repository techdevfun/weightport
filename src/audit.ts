/**
 * Build an AuditResult from Hugging Face facts.
 * Verdict is by full-weights VRAM (conservative): you must hold all
 * weights to run the model, even when only a few experts are active.
 */
import { ANNOUNCED_ACTIVE_PARAMS, VENDOR_SPEED_PATHS } from "./data.js";
import { classifyLicense, normalizeLicenseId } from "./license.js";
import type { HfMetadata } from "./hf.js";
import type { AuditResult, Tier, TierLimits } from "./types.js";
import { DEFAULT_TIER_LIMITS } from "./types.js";
import { buildVram, formatParams, GB, round2, tierForGB } from "./vram.js";

export function buildAudit(
  facts: HfMetadata,
  source: "live" | "fixture",
  pulledAt: string,
  version: string,
  limits: TierLimits = DEFAULT_TIER_LIMITS,
): AuditResult {
  const license = classifyLicense(
    normalizeLicenseId(facts.licenseId),
    facts.gated,
    facts.gatedKind,
  );
  const vram = buildVram(
    facts.dtypeBreakdown,
    facts.totalParams,
    facts.config?.numHiddenLayers,
    facts.config?.numKeyValueHeads,
    facts.config?.headDim,
  );
  const announced = ANNOUNCED_ACTIVE_PARAMS[facts.id];
  const active = announced ? announced.active : null;
  const activeSource = announced ? announced.source : null;
  const vendorSpeed = VENDOR_SPEED_PATHS[facts.id] ?? null;

  const reasons: string[] = [];
  let verdict: Tier;
  if (facts.totalParams === null) {
    verdict = "UNKNOWN";
    reasons.push(
      "No parameter count reported by Hugging Face: cannot size the weights, so no verdict.",
    );
  } else {
    verdict = tierForGB(vram.totalAt8kGB, limits);
    if (verdict === "DATACENTER-ONLY") {
      reasons.push(
        `Full weights need ${vram.weightsGB} GB, over the ${limits.singleServer} GB single-server limit.`,
      );
    } else if (verdict === "SINGLE-SERVER") {
      reasons.push(
        `Full weights need ${vram.weightsGB} GB: more than one high-end GPU, within one server (${limits.singleServer} GB limit).`,
      );
    } else if (verdict === "WORKSTATION") {
      reasons.push(
        `Full weights need ${vram.weightsGB} GB: fits one workstation GPU (${limits.workstation} GB limit).`,
      );
    } else {
      reasons.push(
        `Full weights need ${vram.weightsGB} GB: fits a laptop (${limits.laptop} GB limit).`,
      );
    }
    if (vram.kvAt8kGB === null) {
      reasons.push(
        "KV cache is UNKNOWN (config does not publish the attention dims), so this verdict sizes weights only and may understate the total.",
      );
    } else if (vram.kvAt1mGB !== null && vram.kvAt1mGB > limits.singleServer) {
      reasons.push(
        `KV cache at 1M context adds ${vram.kvAt1mGB} GB on top of the weights.`,
      );
    }
  }
  if (facts.configNote) reasons.push(facts.configNote);
  if (active !== null && facts.totalParams !== null) {
    reasons.push(
      `Active parameters ${formatParams(active)} (sourced announcement) vs ${formatParams(facts.totalParams)} total: the verdict still sizes the full weights, because all of them must be stored.`,
    );
  } else if (facts.totalParams !== null) {
    reasons.push(
      "Active parameters UNKNOWN (no sourced vendor announcement): the verdict sizes the full weights.",
    );
  }
  if (license.licenseClass === "CUSTOM") {
    reasons.push(
      "License is CUSTOM: read the license text before commercial use; it is not part of the VRAM verdict.",
    );
  } else if (license.licenseClass === "GATED") {
    reasons.push(
      "Model is GATED: access must be requested first; portability is moot until access is granted.",
    );
  }
  if (vendorSpeed) {
    reasons.push(
      `Vendor speed path on record: ${vendorSpeed.claim}. Speed above this is rented, not portable.`,
    );
  }

  return {
    tool: "weightport",
    version,
    model: facts.id,
    source,
    pulledAt,
    parameters: {
      total: facts.totalParams,
      active,
      activeSource,
    },
    vram,
    downloadGB:
      facts.usedStorageBytes !== null
        ? round2(facts.usedStorageBytes / GB)
        : null,
    license,
    gated: facts.gated,
    gatedKind: facts.gatedKind,
    private: facts.isPrivate,
    downloads: facts.downloads,
    vendorSpeed,
    verdict,
    reasons,
  };
}
