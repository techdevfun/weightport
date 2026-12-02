/**
 * License classification with sources.
 *
 * Rules (never guess commercial use):
 * - Gated models are GATED, whatever the license says: access itself
 *   is not public, so the license text is not evaluated here.
 * - Apache-2.0 / MIT / BSD are PERMISSIVE with commercial use verified
 *   from the license text family (SPDX identifiers).
 * - Anything else, including "other" and Llama Community, is CUSTOM:
 *   "read the text". Commercial use stays UNKNOWN unless the license
 *   is in the verified table below.
 * - No license on record is UNKNOWN, never PERMISSIVE by default.
 */
import type { LicenseInfo } from "./types.js";

/** Licenses verified as permissive for commercial use. */
const PERMISSIVE_LICENSES: Record<string, string> = {
  "apache-2.0": "Apache License 2.0 (SPDX Apache-2.0)",
  mit: "MIT License (SPDX MIT)",
  "bsd-2-clause": "BSD 2-Clause License (SPDX BSD-2-Clause)",
  "bsd-3-clause": "BSD 3-Clause License (SPDX BSD-3-Clause)",
  "cc0-1.0": "CC0 1.0 Universal (SPDX CC0-1.0)",
};

export function normalizeLicenseId(
  raw: string | null | undefined,
): string | null {
  if (!raw) return null;
  const id = raw.trim().toLowerCase();
  if (id === "") return null;
  // HF tags arrive as "license:apache-2.0".
  return id.replace(/^license:/, "");
}

export function classifyLicense(
  licenseId: string | null,
  gated: boolean,
  gatedKind: string | null,
): LicenseInfo {
  if (gated) {
    return {
      id: licenseId,
      licenseClass: "GATED",
      commercialUse: "unknown",
      note: `Gated model${gatedKind ? ` (gated: ${gatedKind})` : ""}: access must be requested first, so commercial use is not evaluated here.`,
    };
  }
  if (licenseId === null) {
    return {
      id: null,
      licenseClass: "UNKNOWN",
      commercialUse: "unknown",
      note: "No license on record: treat as not cleared for commercial use until the model card is read.",
    };
  }
  const permissive = PERMISSIVE_LICENSES[licenseId];
  if (permissive) {
    return {
      id: licenseId,
      licenseClass: "PERMISSIVE",
      commercialUse: "yes",
      note: `${permissive}: commercial use allowed.`,
    };
  }
  return {
    id: licenseId,
    licenseClass: "CUSTOM",
    commercialUse: "unknown",
    note: `Custom license ("${licenseId}"): read the license text before commercial use. "Other" does not mean "banned", and it does not mean "allowed".`,
  };
}
