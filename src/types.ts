/**
 * Shared types for weightport.
 * All sizes are in bytes unless a field name says GB. One GB is
 * 1,000,000,000 bytes everywhere in this tool, and that is stated
 * wherever a GB number is printed.
 */

export type Tier =
  "LAPTOP" | "WORKSTATION" | "SINGLE-SERVER" | "DATACENTER-ONLY" | "UNKNOWN";

export type LicenseClass = "PERMISSIVE" | "CUSTOM" | "GATED" | "UNKNOWN";

/** Tier limits in GB, from weightport.config.json (tunable) or defaults. */
export interface TierLimits {
  laptop: number;
  workstation: number;
  singleServer: number;
}

export const DEFAULT_TIER_LIMITS: TierLimits = {
  laptop: 16,
  workstation: 48,
  singleServer: 640,
};

export const TIER_ORDER: Tier[] = [
  "LAPTOP",
  "WORKSTATION",
  "SINGLE-SERVER",
  "DATACENTER-ONLY",
  "UNKNOWN",
];

export interface LicenseInfo {
  id: string | null;
  licenseClass: LicenseClass;
  /** "yes" | "no" | "unknown". Never "no" unless the license text was read. */
  commercialUse: "yes" | "no" | "unknown";
  note: string;
}

export interface VendorSpeed {
  claim: string;
  source: string;
  url: string;
}

export interface VramEstimate {
  /** Weights VRAM in GB (dtype x params, deterministic). */
  weightsGB: number;
  /** KV cache in GB at the two reference contexts, or null when unknown. */
  kvAt8kGB: number | null;
  kvAt1mGB: number | null;
  /** weights + KV at 8k, or weights only when KV is unknown. */
  totalAt8kGB: number;
  formula: string;
  assumptions: string[];
  /** Per-dtype weight contribution in GB, e.g. { BF16: 41.87 }. */
  byDtypeGB: Record<string, number>;
}

export interface AuditResult {
  tool: "weightport";
  version: string;
  model: string;
  source: "live" | "fixture";
  pulledAt: string;
  parameters: {
    total: number | null;
    active: number | null;
    activeSource: string | null;
  };
  vram: VramEstimate;
  /** HF API usedStorage in GB, or null when the API did not report it. */
  downloadGB: number | null;
  license: LicenseInfo;
  gated: boolean;
  gatedKind: string | null;
  private: boolean;
  downloads: number | null;
  vendorSpeed: VendorSpeed | null;
  verdict: Tier;
  reasons: string[];
}

export interface Policy {
  maxTier: Tier;
  allowedLicenses: LicenseClass[];
  /** Max download size in GB, or null for no limit. */
  maxDownloadGB: number | null;
}

export const DEFAULT_POLICY: Policy = {
  maxTier: "WORKSTATION",
  allowedLicenses: ["PERMISSIVE"],
  maxDownloadGB: 50,
};

export interface GateCheck {
  pass: boolean;
  failures: string[];
}

export interface DiffFinding {
  kind: string;
  message: string;
}
