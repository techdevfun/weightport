/**
 * End-to-end tests: run the built CLI in a scratch directory.
 * Fixture audits use recorded Hugging Face metadata, so no
 * network is needed here. Live behaviour is in live.test.js.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const CLI = join(ROOT, "dist", "cli.js");
const FIX = join(ROOT, "fixtures");

function run(args, cwd) {
  return spawnSync("node", [CLI, ...args], { cwd, encoding: "utf8" });
}

function scratch() {
  return mkdtempSync(join(tmpdir(), "weightport-e2e-"));
}

function auditJson(model, config) {
  const dir = scratch();
  const args = [
    "audit",
    model,
    "--from-file",
    join(FIX, `${model.replace("/", "_")}.json`),
    "--json",
  ];
  if (config) args.push("--config-file", join(FIX, config));
  const r = run(args, dir);
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}

test("init scaffolds policy + config and refuses to overwrite", () => {
  const dir = scratch();
  const r = run(["init"], dir);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(existsSync(join(dir, "weightport.json")));
  assert.ok(existsSync(join(dir, "weightport.config.json")));
  const policy = JSON.parse(readFileSync(join(dir, "weightport.json"), "utf8"));
  assert.equal(policy.maxTier, "WORKSTATION");
  assert.deepEqual(policy.allowedLicenses, ["PERMISSIVE"]);
  assert.equal(policy.maxDownloadGB, 50);
  const again = run(["init"], dir);
  assert.equal(again.status, 2);
  assert.match(again.stderr, /refusing to overwrite/);
});

test("init into a named directory", () => {
  const dir = scratch();
  const r = run(["init", "proj"], dir);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(existsSync(join(dir, "proj", "weightport.json")));
});

test("audit --from-file Ergo exits 0 with DATACENTER-ONLY", () => {
  const dir = scratch();
  const r = run(
    [
      "audit",
      "Amazon-FMR/Ergo",
      "--from-file",
      join(FIX, "Amazon-FMR_Ergo.json"),
      "--config-file",
      join(FIX, "Amazon-FMR_Ergo-config.json"),
    ],
    dir,
  );
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Verdict: DATACENTER-ONLY/);
  assert.match(r.stdout, /1133\.34 GB/);
  assert.match(r.stdout, /CUSTOM/);
  assert.match(r.stdout, /2,200 tokens\/s on Trainium3SR/);
  assert.match(r.stdout, /55,000,000,000/);
  assert.doesNotMatch(r.stdout, /\/home\//);
});

test("audit --from-file Qwen3-8B exits 0 with WORKSTATION", () => {
  const dir = scratch();
  const r = run(
    [
      "audit",
      "Qwen/Qwen3-8B",
      "--from-file",
      join(FIX, "Qwen_Qwen3-8B.json"),
      "--config-file",
      join(FIX, "Qwen_Qwen3-8B-config.json"),
    ],
    dir,
  );
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Verdict: WORKSTATION/);
  assert.match(r.stdout, /PERMISSIVE/);
  assert.match(r.stdout, /no vendor-speed claim on record/);
});

test("audit --from-file Llama exits 0, GATED, KV unknown", () => {
  const dir = scratch();
  const r = run(
    [
      "audit",
      "meta-llama/Llama-3.1-8B",
      "--from-file",
      join(FIX, "meta-llama_Llama-3.1-8B.json"),
    ],
    dir,
  );
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Verdict: WORKSTATION/);
  assert.match(r.stdout, /GATED/);
  assert.match(r.stdout, /KV cache @ 8k context: UNKNOWN/);
});

test("audit --json outputs valid JSON with the verdict", () => {
  const a = auditJson("Qwen/Qwen3-8B", "Qwen_Qwen3-8B-config.json");
  assert.equal(a.tool, "weightport");
  assert.equal(a.version, "0.1.0");
  assert.equal(a.model, "Qwen/Qwen3-8B");
  assert.equal(a.verdict, "WORKSTATION");
  assert.equal(a.source, "fixture");
});

test("audit --from-file with a missing file exits 2", () => {
  const dir = scratch();
  const r = run(
    ["audit", "Qwen/Qwen3-8B", "--from-file", join(dir, "nope.json")],
    dir,
  );
  assert.equal(r.status, 2);
  assert.match(r.stderr, /Cannot read metadata/);
});

test("audit without a model exits 2", () => {
  const r = run(["audit"], scratch());
  assert.equal(r.status, 2);
});

test("check passes for Qwen and fails for Ergo (exit 1)", () => {
  const dir = scratch();
  run(["init"], dir);
  const qwen = auditJson("Qwen/Qwen3-8B", "Qwen_Qwen3-8B-config.json");
  const qPath = join(dir, "qwen.json");
  writeFileSync(qPath, JSON.stringify(qwen));
  const pass = run(["check", "--audit", qPath], dir);
  assert.equal(pass.status, 0, pass.stdout + pass.stderr);
  assert.match(pass.stdout, /GATE PASS/);

  const ergo = auditJson("Amazon-FMR/Ergo", "Amazon-FMR_Ergo-config.json");
  const ePath = join(dir, "ergo.json");
  writeFileSync(ePath, JSON.stringify(ergo));
  const failRun = run(["check", "--audit", ePath], dir);
  assert.equal(failRun.status, 1);
  assert.match(failRun.stdout, /GATE FAIL/);
  assert.match(failRun.stdout, /DATACENTER-ONLY/);
  assert.match(failRun.stdout, /CUSTOM/);
});

test("check without a policy file exits 2", () => {
  const dir = scratch();
  const qwen = auditJson("Qwen/Qwen3-8B", "Qwen_Qwen3-8B-config.json");
  const qPath = join(dir, "qwen.json");
  writeFileSync(qPath, JSON.stringify(qwen));
  const r = run(["check", "--audit", qPath], dir);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /Policy file not found/);
});

test("check --json reports pass and failures as JSON", () => {
  const dir = scratch();
  run(["init"], dir);
  const ergo = auditJson("Amazon-FMR/Ergo", "Amazon-FMR_Ergo-config.json");
  const ePath = join(dir, "ergo.json");
  writeFileSync(ePath, JSON.stringify(ergo));
  const r = run(["check", "--audit", ePath, "--json"], dir);
  assert.equal(r.status, 1);
  const out = JSON.parse(r.stdout);
  assert.equal(out.pass, false);
  assert.equal(out.failures.length, 3);
});

test("diff with the same audit exits 0, Qwen vs Ergo exits 1", () => {
  const dir = scratch();
  const qwen = auditJson("Qwen/Qwen3-8B", "Qwen_Qwen3-8B-config.json");
  const ergo = auditJson("Amazon-FMR/Ergo", "Amazon-FMR_Ergo-config.json");
  const qPath = join(dir, "qwen.json");
  const ePath = join(dir, "ergo.json");
  writeFileSync(qPath, JSON.stringify(qwen));
  writeFileSync(ePath, JSON.stringify(ergo));
  const same = run(["diff", "--baseline", qPath, "--audit", qPath], dir);
  assert.equal(same.status, 0, same.stdout + same.stderr);
  assert.match(same.stdout, /NO REGRESSION/);
  const worse = run(["diff", "--baseline", qPath, "--audit", ePath], dir);
  assert.equal(worse.status, 1);
  assert.match(worse.stdout, /REGRESSION/);
  assert.match(worse.stdout, /verdict/);
});

test("diff without baseline or audit exits 2", () => {
  const dir = scratch();
  assert.equal(run(["diff"], dir).status, 2);
  const qwen = auditJson("Qwen/Qwen3-8B", "Qwen_Qwen3-8B-config.json");
  const qPath = join(dir, "qwen.json");
  writeFileSync(qPath, JSON.stringify(qwen));
  assert.equal(run(["diff", "--baseline", qPath], dir).status, 2);
});

test("explain lists topics, explains each, rejects unknown topics", () => {
  const dir = scratch();
  const list = run(["explain"], dir);
  assert.equal(list.status, 0);
  assert.match(list.stdout, /vram, license, tiers, ergo/);
  for (const topic of ["vram", "license", "tiers", "ergo"]) {
    const r = run(["explain", topic], dir);
    assert.equal(r.status, 0, topic);
    assert.ok(r.stdout.length > 100);
  }
  const bad = run(["explain", "speed"], dir);
  assert.equal(bad.status, 2);
  const json = run(["explain", "tiers", "--json"], dir);
  assert.equal(json.status, 0);
  assert.equal(JSON.parse(json.stdout).topic, "tiers");
});

test("help: global, per-command and version", () => {
  const dir = scratch();
  assert.equal(run(["--help"], dir).status, 0);
  assert.match(run(["--help"], dir).stdout, /weightport audit/);
  for (const cmd of ["init", "audit", "check", "diff", "explain"]) {
    const r = run([cmd, "--help"], dir);
    assert.equal(r.status, 0, cmd);
    assert.ok(r.stdout.length > 20);
  }
  assert.match(run(["--version"], dir).stdout, /weightport 0\.1\.0/);
  assert.equal(run(["--version"], dir).status, 0);
});

test("no arguments exits 2, unknown command exits 2", () => {
  const dir = scratch();
  assert.equal(run([], dir).status, 2);
  const bad = run(["frobnicate"], dir);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /Unknown command/);
});

test("unknown option exits 2", () => {
  const dir = scratch();
  const r = run(["audit", "Qwen/Qwen3-8B", "--wat"], dir);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /Unknown option/);
});

test("audit output is ASCII only", () => {
  const dir = scratch();
  for (const model of ["Amazon-FMR/Ergo", "Qwen/Qwen3-8B"]) {
    const r = run(
      [
        "audit",
        model,
        "--from-file",
        join(FIX, `${model.replace("/", "_")}.json`),
      ],
      dir,
    );
    assert.equal(r.status, 0, r.stderr);
    for (const ch of r.stdout) assert.ok(ch.charCodeAt(0) < 128, model);
  }
});
