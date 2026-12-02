/**
 * Baseline diff: a regression is a worse verdict, a license class
 * change, a parameter increase over the threshold, or a gated
 * status change. Anything else is not a regression.
 */
import type { AuditResult, DiffFinding } from "./types.js";
import { TIER_ORDER } from "./types.js";

export const PARAM_INCREASE_THRESHOLD = 0.1; // 10%

export function diffAudits(
  baseline: AuditResult,
  current: AuditResult,
): { regressions: DiffFinding[]; notes: string[] } {
  const regressions: DiffFinding[] = [];
  const notes: string[] = [];
  if (baseline.model !== current.model) {
    notes.push(
      `Baseline is for ${baseline.model}, current audit is for ${current.model}: comparing anyway.`,
    );
  }
  const baseRank = TIER_ORDER.indexOf(baseline.verdict);
  const curRank = TIER_ORDER.indexOf(current.verdict);
  if (curRank > baseRank) {
    regressions.push({
      kind: "verdict",
      message: `Verdict got worse: ${baseline.verdict} -> ${current.verdict}.`,
    });
  } else if (curRank < baseRank) {
    notes.push(`Verdict improved: ${baseline.verdict} -> ${current.verdict}.`);
  }
  if (baseline.license.licenseClass !== current.license.licenseClass) {
    regressions.push({
      kind: "license",
      message: `License class changed: ${baseline.license.licenseClass} -> ${current.license.licenseClass}.`,
    });
  }
  if (
    baseline.parameters.total !== null &&
    current.parameters.total !== null &&
    baseline.parameters.total > 0
  ) {
    const change =
      (current.parameters.total - baseline.parameters.total) /
      baseline.parameters.total;
    if (change > PARAM_INCREASE_THRESHOLD) {
      regressions.push({
        kind: "params",
        message: `Parameters grew ${(change * 100).toFixed(1)}% (over the 10% threshold): ${baseline.parameters.total} -> ${current.parameters.total}.`,
      });
    } else if (change < 0) {
      notes.push(
        `Parameters shrank ${(-change * 100).toFixed(1)}%: ${baseline.parameters.total} -> ${current.parameters.total}.`,
      );
    }
  }
  if (baseline.gated !== current.gated) {
    regressions.push({
      kind: "gated",
      message: `Gated status changed: ${baseline.gated ? "gated" : "open"} -> ${current.gated ? "gated" : "open"}.`,
    });
  }
  return { regressions, notes };
}
