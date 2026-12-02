/**
 * Live smoke tests: real network, soft-skip on 403/429 or any
 * transport failure, so CI stays green when a provider blocks
 * the runner. npm `weightport` is asserted 404 (strict) and the
 * org repo 404-or-200, so both stay green after the flip.
 */
import test from "node:test";
import assert from "node:assert/strict";

async function get(url, t) {
  let res;
  try {
    res = await fetch(url, {
      headers: { "User-Agent": "weightport/0.1.0" },
      signal: AbortSignal.timeout(20000),
    });
  } catch {
    t.skip("network unavailable");
    return null;
  }
  if (res.status === 403 || res.status === 429) {
    t.skip(`provider returned HTTP ${res.status}`);
    return null;
  }
  return res;
}

test("live: npm package weightport is 404 (name free)", async (t) => {
  const res = await get("https://registry.npmjs.org/weightport", t);
  if (!res) return;
  assert.equal(res.status, 404);
});

test("live: org repo weightport is 404 or 200", async (t) => {
  const res = await get(
    "https://api.github.com/repos/techdevfun/weightport",
    t,
  );
  if (!res) return;
  assert.ok(
    res.status === 404 || res.status === 200,
    `unexpected status ${res.status}`,
  );
});

test("live: HF API reports Ergo 1,105,550,933,760 total params", async (t) => {
  const res = await get("https://huggingface.co/api/models/Amazon-FMR/Ergo", t);
  if (!res) return;
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.safetensors.total, 1105550933760);
  assert.equal(data.gated, false);
});

test("live: HF API reports Qwen3-8B license apache-2.0", async (t) => {
  const res = await get("https://huggingface.co/api/models/Qwen/Qwen3-8B", t);
  if (!res) return;
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.cardData.license, "apache-2.0");
  assert.equal(data.safetensors.total, 8190735360);
});
