/**
 * Policy loading and the CI gate.
 * A gate fails when the verdict tier is worse than maxTier, when the
 * license class is not in the allowlist, or when the download size
 * exceeds maxDownloadGB. UNKNOWN verdict or license always fails:
 * an unauditable release is not adoptable by default.
 */
import { readFileSync } from "node:fs";
import type {
  AuditResult,
  GateCheck,
  LicenseClass,
  Policy,
  Tier,
} from "./types.js";
import { DEFAULT_POLICY, TIER_ORDER } from "./types.js";

export function loadPolicy(path: string): Policy {
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, "utf8")) as unknown;
  } catch {
    throw new Error(`Cannot read policy file: ${path}`);
  }
  if (typeof raw !== "object" || raw === null) {
    throw new Error(`Policy file is not a JSON object: ${path}`);
  }
  const obj = raw as Record<string, unknown>;
  const maxTier =
    typeof obj["maxTier"] === "string" &&
    (TIER_ORDER as string[]).includes(obj["maxTier"])
      ? (obj["maxTier"] as Tier)
      : DEFAULT_POLICY.maxTier;
  const allowedLicenses = Array.isArray(obj["allowedLicenses"])
    ? (obj["allowedLicenses"].filter((l) =>
        ["PERMISSIVE", "CUSTOM", "GATED", "UNKNOWN"].includes(String(l)),
      ) as LicenseClass[])
    : DEFAULT_POLICY.allowedLicenses;
  const maxDownloadGB =
    typeof obj["maxDownloadGB"] === "number" ? obj["maxDownloadGB"] : null;
  return { maxTier, allowedLicenses, maxDownloadGB };
}

export function checkGate(audit: AuditResult, policy: Policy): GateCheck {
  const failures: string[] = [];
  const tierRank = TIER_ORDER.indexOf(audit.verdict);
  const maxRank = TIER_ORDER.indexOf(policy.maxTier);
  if (audit.verdict === "UNKNOWN") {
    failures.push(`Verdict is UNKNOWN: cannot prove this release is portable.`);
  } else if (tierRank > maxRank) {
    failures.push(
      `Verdict ${audit.verdict} is worse than policy maxTier ${policy.maxTier}.`,
    );
  }
  if (!policy.allowedLicenses.includes(audit.license.licenseClass)) {
    failures.push(
      `License class ${audit.license.licenseClass} is not in allowedLicenses [${policy.allowedLicenses.join(", ")}].`,
    );
  }
  if (
    policy.maxDownloadGB !== null &&
    audit.downloadGB !== null &&
    audit.downloadGB > policy.maxDownloadGB
  ) {
    failures.push(
      `Download size ${audit.downloadGB} GB exceeds policy maxDownloadGB ${policy.maxDownloadGB} GB.`,
    );
  }
  return { pass: failures.length === 0, failures };
}
