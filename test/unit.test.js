/**
 * Unit tests: VRAM math, license classes, verdicts, policy gate,
 * diff, explain. All numbers come from the recorded fixtures
 * (Hugging Face metadata pulled 2026-12-02).
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  bytesPerDtype,
  weightsVramGB,
  kvBytesPerToken,
  kvCacheGB,
  tierForGB,
  buildVram,
} from "../dist/vram.js";
import { classifyLicense, normalizeLicenseId } from "../dist/license.js";
import { parseMetadata } from "../dist/hf.js";
import { buildAudit } from "../dist/audit.js";
import { checkGate, loadPolicy } from "../dist/policy.js";
import { diffAudits } from "../dist/diff.js";
import { explainText, EXPLAIN_TOPICS } from "../dist/explain.js";
import { ANNOUNCED_ACTIVE_PARAMS, VENDOR_SPEED_PATHS } from "../dist/data.js";
import { DEFAULT_TIER_LIMITS } from "../dist/types.js";

const ROOT = dirname(fileURLToPath(import.meta.url));
const FIX = join(ROOT, "..", "fixtures");

function fixture(name) {
  return JSON.parse(readFileSync(join(FIX, name), "utf8"));
}

function auditFor(metaName, configName) {
  const raw = fixture(metaName);
  const configRaw = configName ? fixture(configName) : null;
  const facts = parseMetadata(
    raw,
    configRaw,
    configName ? null : "no config file",
  );
  return buildAudit(facts, "fixture", "2026-12-02T00:00:00.000Z", "0.1.0");
}

// --- VRAM math ---

test("bytesPerDtype: known dtypes", () => {
  assert.equal(bytesPerDtype("F32"), 4);
  assert.equal(bytesPerDtype("BF16"), 2);
  assert.equal(bytesPerDtype("F16"), 2);
  assert.equal(bytesPerDtype("U8"), 1);
  assert.equal(bytesPerDtype("F64"), 8);
  assert.equal(bytesPerDtype("bf16"), 2);
});

test("bytesPerDtype: unknown dtype returns null", () => {
  assert.equal(bytesPerDtype("MXFP4"), null);
  assert.equal(bytesPerDtype("NOPE"), null);
});

test("weightsVramGB: Qwen3-8B breakdown is 16.38 GB", () => {
  const w = weightsVramGB({ BF16: 8190735360 });
  assert.equal(w.totalGB, 16.38);
  assert.deepEqual(w.byDtypeGB, { BF16: 16.38 });
  assert.deepEqual(w.unknown, []);
});

test("weightsVramGB: Ergo breakdown is 1133.34 GB", () => {
  const w = weightsVramGB({
    F32: 2283306752,
    BF16: 20935868416,
    U8: 1082331758592,
  });
  assert.equal(w.totalGB, 1133.34);
  assert.equal(w.byDtypeGB.F32, 9.13);
  assert.equal(w.byDtypeGB.BF16, 41.87);
  assert.equal(w.byDtypeGB.U8, 1082.33);
});

test("weightsVramGB: Kimi breakdown is 2837.50 GB", () => {
  const w = weightsVramGB({
    F32: 11122432,
    BF16: 57358410752,
    U8: 2722740830208,
  });
  assert.equal(w.totalGB, 2837.5);
});

test("weightsVramGB: unknown dtype excluded and reported", () => {
  const w = weightsVramGB({ BF16: 1000000000, MXFP4: 5000000000 });
  assert.equal(w.totalGB, 2);
  assert.deepEqual(w.unknown, ["MXFP4"]);
});

test("kvBytesPerToken: Qwen3-8B is 147,456 bytes", () => {
  assert.equal(kvBytesPerToken(36, 8, 128), 147456);
});

test("kvBytesPerToken: Ergo is 262,144 bytes", () => {
  assert.equal(kvBytesPerToken(64, 8, 128), 262144);
});

test("kvBytesPerToken: missing input returns null, never guessed", () => {
  assert.equal(kvBytesPerToken(null, 8, 128), null);
  assert.equal(kvBytesPerToken(36, null, 128), null);
  assert.equal(kvBytesPerToken(36, 8, null), null);
});

test("kvCacheGB: Qwen 8k is 1.21 GB and 1M is 154.62 GB", () => {
  assert.equal(kvCacheGB(36, 8, 128, 8192), 1.21);
  assert.equal(kvCacheGB(36, 8, 128, 1048576), 154.62);
});

test("kvCacheGB: Ergo 1M context is 274.88 GB", () => {
  assert.equal(kvCacheGB(64, 8, 128, 1048576), 274.88);
});

test("tierForGB: boundaries 16 / 48 / 640", () => {
  const l = DEFAULT_TIER_LIMITS;
  assert.equal(tierForGB(16, l), "LAPTOP");
  assert.equal(tierForGB(16.01, l), "WORKSTATION");
  assert.equal(tierForGB(48, l), "WORKSTATION");
  assert.equal(tierForGB(48.01, l), "SINGLE-SERVER");
  assert.equal(tierForGB(640, l), "SINGLE-SERVER");
  assert.equal(tierForGB(640.01, l), "DATACENTER-ONLY");
});

test("buildVram: Qwen total at 8k is 17.59 GB", () => {
  const v = buildVram({ BF16: 8190735360 }, 8190735360, 36, 8, 128);
  assert.equal(v.weightsGB, 16.38);
  assert.equal(v.kvAt8kGB, 1.21);
  assert.equal(v.totalAt8kGB, 17.59);
});

test("buildVram: no dtype breakdown assumes BF16 and says so", () => {
  const v = buildVram(null, 8000000000, 32, 8, 128);
  assert.equal(v.weightsGB, 16);
  assert.match(v.assumptions.join(" "), /assumes BF16/);
});

test("buildVram: missing KV dims leaves KV null with an assumption", () => {
  const v = buildVram({ BF16: 8030261248 }, 8030261248, null, null, null);
  assert.equal(v.kvAt8kGB, null);
  assert.match(v.assumptions.join(" "), /KV cache unknown/);
});

// --- License classes ---

test("normalizeLicenseId: strips license: prefix, lowercases", () => {
  assert.equal(normalizeLicenseId("license:Apache-2.0"), "apache-2.0");
  assert.equal(normalizeLicenseId("MIT"), "mit");
  assert.equal(normalizeLicenseId(null), null);
  assert.equal(normalizeLicenseId(""), null);
});

test("classifyLicense: apache-2.0 is PERMISSIVE, commercial yes", () => {
  const l = classifyLicense("apache-2.0", false, null);
  assert.equal(l.licenseClass, "PERMISSIVE");
  assert.equal(l.commercialUse, "yes");
});

test("classifyLicense: MIT is PERMISSIVE", () => {
  assert.equal(classifyLicense("mit", false, null).licenseClass, "PERMISSIVE");
});

test("classifyLicense: other is CUSTOM, commercial unknown", () => {
  const l = classifyLicense("other", false, null);
  assert.equal(l.licenseClass, "CUSTOM");
  assert.equal(l.commercialUse, "unknown");
});

test("classifyLicense: llama3.1 is CUSTOM, never a commercial ban claim", () => {
  const l = classifyLicense("llama3.1", false, null);
  assert.equal(l.licenseClass, "CUSTOM");
  assert.equal(l.commercialUse, "unknown");
  assert.doesNotMatch(l.note, /bans commercial use/i);
  assert.equal(l.commercialUse, "unknown");
});

test("classifyLicense: gated beats permissive license", () => {
  const l = classifyLicense("apache-2.0", true, "manual");
  assert.equal(l.licenseClass, "GATED");
  assert.equal(l.commercialUse, "unknown");
});

test("classifyLicense: no license is UNKNOWN, never permissive by default", () => {
  const l = classifyLicense(null, false, null);
  assert.equal(l.licenseClass, "UNKNOWN");
  assert.equal(l.commercialUse, "unknown");
});

// --- Sourced data tables ---

test("data: Ergo active params 55B from the sourced announcement", () => {
  assert.equal(ANNOUNCED_ACTIVE_PARAMS["Amazon-FMR/Ergo"].active, 55000000000);
  assert.match(ANNOUNCED_ACTIVE_PARAMS["Amazon-FMR/Ergo"].source, /2026-12-01/);
});

test("data: no announced active params for Qwen or Kimi", () => {
  assert.equal(ANNOUNCED_ACTIVE_PARAMS["Qwen/Qwen3-8B"], undefined);
  assert.equal(ANNOUNCED_ACTIVE_PARAMS["moonshotai/Kimi-K3.1-Pro"], undefined);
});

test("data: vendor speed path exists only for Ergo", () => {
  assert.match(VENDOR_SPEED_PATHS["Amazon-FMR/Ergo"].claim, /2,200 tokens\/s/);
  assert.match(VENDOR_SPEED_PATHS["Amazon-FMR/Ergo"].claim, /Trainium3SR/);
  assert.equal(VENDOR_SPEED_PATHS["Qwen/Qwen3-8B"], undefined);
});

// --- Audits from recorded fixtures ---

test("audit: Ergo fixture is DATACENTER-ONLY with 55B active", () => {
  const a = auditFor("Amazon-FMR_Ergo.json", "Amazon-FMR_Ergo-config.json");
  assert.equal(a.verdict, "DATACENTER-ONLY");
  assert.equal(a.parameters.total, 1105550933760);
  assert.equal(a.parameters.active, 55000000000);
  assert.equal(a.vram.weightsGB, 1133.34);
  assert.equal(a.vram.kvAt8kGB, 2.15);
  assert.equal(a.vram.kvAt1mGB, 274.88);
  assert.equal(a.license.licenseClass, "CUSTOM");
  assert.equal(a.downloadGB, 626.1);
  assert.equal(a.gated, false);
  assert.ok(a.vendorSpeed);
  assert.match(a.reasons.join(" "), /single-server limit/);
});

test("audit: Kimi fixture is DATACENTER-ONLY with KV unknown", () => {
  const a = auditFor(
    "moonshotai_Kimi-K3.1-Pro.json",
    "moonshotai_Kimi-K3.1-Pro-config.json",
  );
  assert.equal(a.verdict, "DATACENTER-ONLY");
  assert.equal(a.parameters.total, 2780110363392);
  assert.equal(a.parameters.active, null);
  assert.equal(a.vram.weightsGB, 2837.5);
  assert.equal(a.vram.kvAt8kGB, null);
  assert.equal(a.license.licenseClass, "CUSTOM");
});

test("audit: Qwen3-8B fixture is WORKSTATION, PERMISSIVE", () => {
  const a = auditFor("Qwen_Qwen3-8B.json", "Qwen_Qwen3-8B-config.json");
  assert.equal(a.verdict, "WORKSTATION");
  assert.equal(a.parameters.total, 8190735360);
  assert.equal(a.parameters.active, null);
  assert.equal(a.vram.weightsGB, 16.38);
  assert.equal(a.vram.totalAt8kGB, 17.59);
  assert.equal(a.license.licenseClass, "PERMISSIVE");
  assert.equal(a.license.commercialUse, "yes");
  assert.equal(a.vendorSpeed, null);
  assert.equal(a.downloadGB, 45.45);
});

test("audit: Llama-3.1-8B fixture is WORKSTATION and GATED", () => {
  const a = auditFor("meta-llama_Llama-3.1-8B.json", null);
  assert.equal(a.verdict, "WORKSTATION");
  assert.equal(a.vram.weightsGB, 16.06);
  assert.equal(a.vram.kvAt8kGB, null);
  assert.equal(a.license.licenseClass, "GATED");
  assert.equal(a.gated, true);
  assert.equal(a.gatedKind, "manual");
});

test("audit: missing params gives UNKNOWN verdict", () => {
  const facts = parseMetadata(
    { id: "x/y", tags: [], gated: false, private: false },
    null,
    null,
  );
  const a = buildAudit(facts, "fixture", "2026-12-02T00:00:00.000Z", "0.1.0");
  assert.equal(a.verdict, "UNKNOWN");
  assert.equal(a.parameters.total, null);
});

// --- Policy gate ---

test("checkGate: Qwen passes the default policy", () => {
  const a = auditFor("Qwen_Qwen3-8B.json", "Qwen_Qwen3-8B-config.json");
  const policy = {
    maxTier: "WORKSTATION",
    allowedLicenses: ["PERMISSIVE"],
    maxDownloadGB: 50,
  };
  assert.deepEqual(checkGate(a, policy), { pass: true, failures: [] });
});

test("checkGate: Ergo fails tier, license and download", () => {
  const a = auditFor("Amazon-FMR_Ergo.json", "Amazon-FMR_Ergo-config.json");
  const policy = {
    maxTier: "WORKSTATION",
    allowedLicenses: ["PERMISSIVE"],
    maxDownloadGB: 50,
  };
  const r = checkGate(a, policy);
  assert.equal(r.pass, false);
  assert.equal(r.failures.length, 3);
  assert.match(r.failures.join(" "), /DATACENTER-ONLY/);
  assert.match(r.failures.join(" "), /CUSTOM/);
  assert.match(r.failures.join(" "), /626.1 GB/);
});

test("checkGate: UNKNOWN verdict always fails", () => {
  const facts = parseMetadata(
    { id: "x/y", tags: [], gated: false, private: false },
    null,
    null,
  );
  const a = buildAudit(facts, "fixture", "2026-12-02T00:00:00.000Z", "0.1.0");
  const r = checkGate(a, {
    maxTier: "DATACENTER-ONLY",
    allowedLicenses: ["PERMISSIVE", "CUSTOM", "GATED", "UNKNOWN"],
    maxDownloadGB: null,
  });
  assert.equal(r.pass, false);
  assert.match(r.failures.join(" "), /UNKNOWN/);
});

test("loadPolicy: reads a policy file, falls back to defaults", () => {
  const p = loadPolicy(join(ROOT, "..", "examples", "weightport-policy.json"));
  assert.equal(p.maxTier, "WORKSTATION");
  assert.deepEqual(p.allowedLicenses, ["PERMISSIVE"]);
  assert.equal(p.maxDownloadGB, 50);
});

test("loadPolicy: missing file throws", () => {
  assert.throws(
    () => loadPolicy(join(ROOT, "nope.json")),
    /Cannot read policy/,
  );
});

// --- Diff ---

test("diff: same audit has no regression", () => {
  const a = auditFor("Qwen_Qwen3-8B.json", "Qwen_Qwen3-8B-config.json");
  const { regressions } = diffAudits(a, a);
  assert.deepEqual(regressions, []);
});

test("diff: worse verdict is a regression", () => {
  const q = auditFor("Qwen_Qwen3-8B.json", "Qwen_Qwen3-8B-config.json");
  const e = auditFor("Amazon-FMR_Ergo.json", "Amazon-FMR_Ergo-config.json");
  const { regressions } = diffAudits(q, e);
  assert.ok(regressions.some((r) => r.kind === "verdict"));
  assert.ok(regressions.some((r) => r.kind === "license"));
  assert.ok(regressions.some((r) => r.kind === "params"));
});

test("diff: license change alone is a regression", () => {
  const q = auditFor("Qwen_Qwen3-8B.json", "Qwen_Qwen3-8B-config.json");
  const changed = { ...q, license: { ...q.license, licenseClass: "CUSTOM" } };
  const { regressions } = diffAudits(q, changed);
  assert.equal(regressions.length, 1);
  assert.equal(regressions[0].kind, "license");
});

test("diff: parameter growth under 10 percent is not a regression", () => {
  const q = auditFor("Qwen_Qwen3-8B.json", "Qwen_Qwen3-8B-config.json");
  const grown = {
    ...q,
    parameters: { ...q.parameters, total: Math.round(8190735360 * 1.05) },
  };
  const { regressions } = diffAudits(q, grown);
  assert.deepEqual(regressions, []);
});

test("diff: gated status change is a regression", () => {
  const q = auditFor("Qwen_Qwen3-8B.json", "Qwen_Qwen3-8B-config.json");
  const gated = { ...q, gated: true };
  const { regressions } = diffAudits(q, gated);
  assert.ok(regressions.some((r) => r.kind === "gated"));
});

// --- Explain ---

test("explain: all four topics render, ASCII only, no em dash", () => {
  for (const topic of EXPLAIN_TOPICS) {
    const text = explainText(topic);
    assert.ok(text.length > 100, topic);
    for (const ch of text)
      assert.ok(ch.charCodeAt(0) < 128, `${topic}: non-ASCII`);
    assert.doesNotMatch(text, /\u2014/, topic);
  }
});

test("explain: ergo topic cites the vendor announcement and the 74.2% figure as vendor-reported", () => {
  const text = explainText("ergo");
  assert.match(text, /74\.2%/);
  assert.match(text, /vendor-reported, not independently verified/);
  assert.match(text, /2026-12-01/);
});

test("explain: vram topic states the formula and the full-weights rule", () => {
  const text = explainText("vram");
  assert.match(text, /KV\/token/);
  assert.match(text, /FULL weights/);
});
