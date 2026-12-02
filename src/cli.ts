#!/usr/bin/env node
/**
 * weightport CLI: audit an open-weights release for real portability.
 * Commands: init / audit / check / diff / explain.
 * Exit codes: 0 pass, 1 gate fail, 2 input error. --json everywhere.
 * Only `audit` without --from-file uses the network (public HF API,
 * no auth, no token). Everything else is local.
 */
import {
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { buildAudit } from "./audit.js";
import { diffAudits } from "./diff.js";
import { explainText, listTopics, EXPLAIN_TOPICS } from "./explain.js";
import { fetchMetadata, HfError, parseMetadata } from "./hf.js";
import { checkGate, loadPolicy } from "./policy.js";
import type { AuditResult, Policy } from "./types.js";
import { DEFAULT_POLICY, DEFAULT_TIER_LIMITS } from "./types.js";

const VERSION = "0.1.0";

const USAGE = `weightport ${VERSION} - can you actually run this open-weights model?

Usage:
  weightport init [dir]                 scaffold weightport.json + weightport.config.json
  weightport audit <owner/model> [--from-file <metadata.json>] [--config-file <config.json>] [--json]
  weightport check --audit <audit.json> [--policy <weightport.json>] [--json]
  weightport diff --baseline <audit.json> [--audit <audit.json>] [<owner/model>] [--json]
  weightport explain [vram|license|tiers|ergo] [--json]

Exit codes: 0 pass, 1 gate fail, 2 input error.`;

const COMMAND_HELP: Record<string, string> = {
  init: `weightport init [dir]

Scaffold weightport.json (policy: maxTier, allowedLicenses,
maxDownloadGB) and weightport.config.json (KV contexts and tier
limits) in [dir] (default: current directory). Refuses to
overwrite existing files.`,
  audit: `weightport audit <owner/model> [--from-file <metadata.json>] [--config-file <config.json>] [--json]

Audit one Hugging Face release. Live by default (public HF API,
no auth, no token). --from-file audits recorded metadata offline;
--config-file supplies a recorded config.json for KV math.
Prints the verdict and the reason for every line. --json prints
the full audit object.`,
  check: `weightport check --audit <audit.json> [--policy <weightport.json>] [--json]

CI gate: exit 0 when the audit passes the policy (verdict tier,
license allowlist, download size), exit 1 with the failing
reasons otherwise. Policy defaults to weightport.json.`,
  diff: `weightport diff --baseline <audit.json> [--audit <audit.json>] [<owner/model>] [--json]

Regression check against a saved baseline audit: worse verdict,
license class change, parameter growth over 10%, or a gated
status change is a regression (exit 1). --audit supplies the
current audit offline; a positional model audits live instead.`,
  explain: `weightport explain [vram|license|tiers|ergo] [--json]

Explain one topic. No argument lists the topics. Sources are
printed with every claim.`,
};

function fail(message: string): never {
  console.error(`Error: ${message}`);
  process.exit(2);
}

function printJson(value: unknown): void {
  console.log(JSON.stringify(value, null, 2));
}

interface Flags {
  json: boolean;
  fromFile: string | null;
  configFile: string | null;
  audit: string | null;
  baseline: string | null;
  policy: string | null;
  positional: string[];
}

function parseArgs(args: string[]): Flags {
  const flags: Flags = {
    json: false,
    fromFile: null,
    configFile: null,
    audit: null,
    baseline: null,
    policy: null,
    positional: [],
  };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] as string;
    if (arg === "--json") flags.json = true;
    else if (arg === "--from-file")
      flags.fromFile = args[++i] ?? fail("--from-file needs a file");
    else if (arg === "--config-file")
      flags.configFile = args[++i] ?? fail("--config-file needs a file");
    else if (arg === "--audit")
      flags.audit = args[++i] ?? fail("--audit needs a file");
    else if (arg === "--baseline")
      flags.baseline = args[++i] ?? fail("--baseline needs a file");
    else if (arg === "--policy")
      flags.policy = args[++i] ?? fail("--policy needs a file");
    else if (arg === "--help" || arg === "-h")
      flags.positional.push("__help__");
    else if (arg.startsWith("-")) fail(`Unknown option: ${arg}`);
    else flags.positional.push(arg);
  }
  return flags;
}

function readJsonFile(path: string, what: string): Record<string, unknown> {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch {
    fail(`Cannot read ${what} file: ${path}`);
  }
  try {
    return JSON.parse(text as string) as Record<string, unknown>;
  } catch {
    fail(`${what} file is not valid JSON: ${path}`);
  }
}

function readAuditFile(path: string): AuditResult {
  const obj = readJsonFile(path, "audit");
  if (obj["tool"] !== "weightport" || typeof obj["model"] !== "string") {
    fail(`Not a weightport audit file: ${path}`);
  }
  return obj as unknown as AuditResult;
}

function auditFromFile(
  metadataPath: string,
  configPath: string | null,
): AuditResult {
  const raw = readJsonFile(metadataPath, "metadata");
  let configRaw: Record<string, unknown> | null = null;
  let configNote: string | null = null;
  if (configPath) {
    try {
      const text = readFileSync(configPath, "utf8");
      configRaw = JSON.parse(text) as Record<string, unknown>;
    } catch {
      configNote = `config file ${configPath} is not readable JSON; KV cache is UNKNOWN.`;
    }
  } else {
    configNote =
      "No config file given; KV cache uses the config embedded in the metadata, if any.";
  }
  const facts = parseMetadata(raw, configRaw, configNote);
  const mtime = statSync(metadataPath).mtime.toISOString();
  return buildAudit(facts, "fixture", mtime, VERSION, DEFAULT_TIER_LIMITS);
}

function printAudit(audit: AuditResult, asJson: boolean): void {
  if (asJson) {
    printJson(audit);
    return;
  }
  const p = audit.parameters;
  const v = audit.vram;
  const lines: string[] = [
    `Model: ${audit.model}`,
    `Source: ${audit.source} (pulled ${audit.pulledAt})`,
    `Parameters: ${p.total === null ? "UNKNOWN" : p.total.toLocaleString("en-US")} total`,
    `Active parameters: ${p.active === null ? "UNKNOWN" : `${p.active.toLocaleString("en-US")} (${p.activeSource ?? "no source"})`}`,
    `Weights VRAM: ${v.weightsGB} GB (${Object.entries(v.byDtypeGB)
      .map(([d, gb]) => `${d} ${gb} GB`)
      .join(" + ")})`,
    `KV cache @ 8k context: ${v.kvAt8kGB === null ? "UNKNOWN" : `${v.kvAt8kGB} GB`}`,
    `KV cache @ 1M context: ${v.kvAt1mGB === null ? "UNKNOWN" : `${v.kvAt1mGB} GB`}`,
    `Total @ 8k context: ${v.totalAt8kGB} GB`,
    `Download size: ${audit.downloadGB === null ? "UNKNOWN" : `${audit.downloadGB} GB (HF usedStorage)`}`,
    `License: ${audit.license.id ?? "none"} -> ${audit.license.licenseClass} (commercial use: ${audit.license.commercialUse})`,
    `  ${audit.license.note}`,
    `Gated: ${audit.gated ? `yes${audit.gatedKind ? ` (${audit.gatedKind})` : ""}` : "no"} | Private: ${audit.private ? "yes" : "no"} | Downloads: ${audit.downloads === null ? "UNKNOWN" : audit.downloads.toLocaleString("en-US")}`,
  ];
  if (audit.vendorSpeed) {
    lines.push(
      `Vendor speed: ${audit.vendorSpeed.claim}`,
      `  Source: ${audit.vendorSpeed.source} (${audit.vendorSpeed.url})`,
    );
  } else {
    lines.push("Vendor speed: no vendor-speed claim on record for this model.");
  }
  if (v.assumptions.length > 0) {
    lines.push("Assumptions:");
    for (const a of v.assumptions) lines.push(`  - ${a}`);
  }
  lines.push(`Verdict: ${audit.verdict}`);
  lines.push("Reasons:");
  for (const r of audit.reasons) lines.push(`  - ${r}`);
  console.log(lines.join("\n"));
}

function cmdInit(flags: Flags): void {
  const dir = flags.positional[0] ?? ".";
  const policyPath = join(dir, "weightport.json");
  const configPath = join(dir, "weightport.config.json");
  if (existsSync(policyPath) || existsSync(configPath)) {
    fail(
      "weightport.json or weightport.config.json already exists here; refusing to overwrite.",
    );
  }
  mkdirSync(dir, { recursive: true });
  const policy: Policy = DEFAULT_POLICY;
  writeFileSync(policyPath, JSON.stringify(policy, null, 2) + "\n");
  const config = {
    kvContexts: [8192, 1048576],
    tierLimitsGB: DEFAULT_TIER_LIMITS,
    note: "Tier limits in GB (1 GB = 1,000,000,000 bytes). Tune them to your hardware; check enforces the policy file, audit reports against these limits.",
  };
  writeFileSync(configPath, JSON.stringify(config, null, 2) + "\n");
  console.log(`Created ${policyPath}`);
  console.log(`Created ${configPath}`);
  console.log(
    "Policy: maxTier WORKSTATION, allowedLicenses [PERMISSIVE], maxDownloadGB 50.",
  );
  console.log("Next: weightport audit <owner/model>");
}

async function cmdAudit(model: string, flags: Flags): Promise<number> {
  let audit: AuditResult;
  if (flags.fromFile) {
    audit = auditFromFile(flags.fromFile, flags.configFile);
    if (audit.model !== model) {
      console.error(
        `Warning: fixture is for ${audit.model}, you asked for ${model}; auditing the fixture.`,
      );
    }
  } else {
    try {
      const facts = await fetchMetadata(model);
      audit = buildAudit(facts, "live", new Date().toISOString(), VERSION);
    } catch (err) {
      if (err instanceof HfError) {
        console.error(`Error: ${err.message}`);
        process.exit(2);
      }
      throw err;
    }
  }
  printAudit(audit, flags.json);
  return 0;
}

function cmdCheck(flags: Flags): number {
  if (!flags.audit) fail("check needs --audit <audit.json>");
  const audit = readAuditFile(flags.audit);
  const policyPath = flags.policy ?? "weightport.json";
  if (!existsSync(policyPath)) {
    fail(`Policy file not found: ${policyPath} (run weightport init first)`);
  }
  const policy = loadPolicy(policyPath);
  const result = checkGate(audit, policy);
  if (flags.json) {
    printJson({
      model: audit.model,
      verdict: audit.verdict,
      pass: result.pass,
      failures: result.failures,
    });
    return result.pass ? 0 : 1;
  }
  console.log(`Model: ${audit.model}`);
  console.log(
    `Verdict: ${audit.verdict} | Policy maxTier: ${policy.maxTier} | Licenses: ${policy.allowedLicenses.join(", ")}`,
  );
  if (result.pass) {
    console.log("GATE PASS: this release meets the policy.");
    return 0;
  }
  console.log("GATE FAIL:");
  for (const f of result.failures) console.log(`  - ${f}`);
  return 1;
}

async function cmdDiff(flags: Flags): Promise<number> {
  if (!flags.baseline) fail("diff needs --baseline <audit.json>");
  const baseline = readAuditFile(flags.baseline);
  let current: AuditResult;
  if (flags.audit) {
    current = readAuditFile(flags.audit);
  } else if (flags.positional[0]) {
    const model = flags.positional[0];
    try {
      const facts = await fetchMetadata(model);
      current = buildAudit(facts, "live", new Date().toISOString(), VERSION);
    } catch (err) {
      if (err instanceof HfError) {
        console.error(`Error: ${err.message}`);
        process.exit(2);
      }
      throw err;
    }
  } else {
    fail("diff needs --audit <audit.json> or a live <owner/model>");
  }
  const { regressions, notes } = diffAudits(baseline, current);
  if (flags.json) {
    printJson({
      baseline: baseline.model,
      current: current.model,
      regressions,
      notes,
    });
    return regressions.length === 0 ? 0 : 1;
  }
  console.log(
    `Baseline: ${baseline.model} (${baseline.verdict}) -> Current: ${current.model} (${current.verdict})`,
  );
  for (const n of notes) console.log(`Note: ${n}`);
  if (regressions.length === 0) {
    console.log("NO REGRESSION: baseline holds.");
    return 0;
  }
  console.log("REGRESSION:");
  for (const r of regressions) console.log(`  - [${r.kind}] ${r.message}`);
  return 1;
}

function cmdExplain(flags: Flags): number {
  const topic = flags.positional[0];
  if (flags.json) {
    if (!topic) {
      printJson({ topics: EXPLAIN_TOPICS });
      return 0;
    }
    if (!(EXPLAIN_TOPICS as readonly string[]).includes(topic)) {
      fail(`Unknown topic: ${topic}. ${listTopics()}.`);
    }
    printJson({
      topic,
      text: explainText(topic as (typeof EXPLAIN_TOPICS)[number]),
    });
    return 0;
  }
  if (!topic) {
    console.log(listTopics());
    console.log("Usage: weightport explain [vram|license|tiers|ergo]");
    return 0;
  }
  if (!(EXPLAIN_TOPICS as readonly string[]).includes(topic)) {
    fail(`Unknown topic: ${topic}. ${listTopics()}.`);
  }
  console.log(explainText(topic as (typeof EXPLAIN_TOPICS)[number]));
  return 0;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.length === 0 || args[0] === "--help" || args[0] === "-h") {
    console.log(USAGE);
    process.exit(args.length === 0 ? 2 : 0);
  }
  const command = args[0] as string;
  if (command === "--version" || command === "-v") {
    console.log(`weightport ${VERSION}`);
    return;
  }
  const flags = parseArgs(args.slice(1));
  if (flags.positional.includes("__help__")) {
    if (command in COMMAND_HELP) {
      console.log(COMMAND_HELP[command] as string);
      return;
    }
    console.log(USAGE);
    return;
  }
  switch (command) {
    case "init":
      cmdInit(flags);
      break;
    case "audit": {
      const model = flags.positional[0];
      if (!model) fail("audit needs <owner/model>");
      process.exitCode = await cmdAudit(model, flags);
      break;
    }
    case "check":
      process.exitCode = cmdCheck(flags);
      break;
    case "diff":
      process.exitCode = await cmdDiff(flags);
      break;
    case "explain":
      process.exitCode = cmdExplain(flags);
      break;
    default:
      console.error(`Unknown command: ${command}`);
      console.log(USAGE);
      process.exit(2);
  }
}

main().catch((err: unknown) => {
  console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(2);
});
