# weightport

Can you actually run this open-weights model? A CLI that audits an
open-weights release for real portability: weights, VRAM, license,
and the speed you rent. One command, no model run, no key, no GPU.

![demo](demo/weightport-demo.gif)

## Install (from source)

```sh
git clone https://github.com/techdevfun/weightport.git
cd weightport
npm install
npm run build
node dist/cli.js --help
```

There is no published npm package yet; install from source only.

## Usage

```sh
# Scaffold a policy (maxTier, allowed licenses, max download size)
weightport init

# Audit a release live (public Hugging Face API, no auth, no token)
weightport audit Amazon-FMR/Ergo
weightport audit Qwen/Qwen3-8B --json

# Audit recorded metadata offline (fixtures/ has four real releases)
weightport audit Amazon-FMR/Ergo --from-file fixtures/Amazon-FMR_Ergo.json \
  --config-file fixtures/Amazon-FMR_Ergo-config.json

# CI gate: exit 0 when the release meets weightport.json, exit 1 otherwise
weightport audit Amazon-FMR/Ergo --json > audit-ergo.json
weightport check --audit audit-ergo.json

# Regression check against a saved baseline audit
weightport diff --baseline audit-qwen.json --audit audit-ergo.json

# Explain the math, the license classes, the tiers, or Ergo itself
weightport explain vram
weightport explain license
weightport explain tiers
weightport explain ergo
```

Exit codes: 0 pass, 1 gate fail, 2 input error. Every command
accepts `--json`.

## What it checks

| Check | Source | What "unknown" means |
|---|---|---|
| Parameters (total) | Hugging Face safetensors total | UNKNOWN verdict, no guessing |
| Active parameters | Sourced vendor announcement only | UNKNOWN unless a source is on record |
| Weights VRAM | dtype x params, deterministic | Never estimated from the model name |
| KV cache | 2 x layers x KV heads x head dim x 2 bytes (BF16) | UNKNOWN when the config hides the dims |
| Download size | HF API usedStorage for the whole repo | Can exceed weights VRAM (extra files ship) |
| License | HF license id | CUSTOM means "read the text" |
| Gated / private | HF gated flag | GATED: access first, portability second |
| Vendor speed | Published source only | "No vendor-speed claim on record" otherwise |

## Verdicts

Total VRAM at 8k context (weights + KV cache), 1 GB = 1,000,000,000 bytes:

- LAPTOP: up to 16 GB
- WORKSTATION: up to 48 GB
- SINGLE-SERVER: up to 640 GB (one 8x80GB server)
- DATACENTER-ONLY: over 640 GB
- UNKNOWN: no parameter count reported

The verdict sizes the FULL weights, not the active experts: you
must store all of them to run the model. A 1.1T-parameter MoE is
DATACENTER-ONLY even when only 55B parameters are active per token.

## Worked example

```
$ weightport audit Amazon-FMR/Ergo
Model: Amazon-FMR/Ergo
Parameters: 1,105,550,933,760 total
Active parameters: 55,000,000,000 (Amazon announcement, 2026-12-01)
Weights VRAM: 1133.34 GB (F32 9.13 GB + BF16 41.87 GB + U8 1082.33 GB)
KV cache @ 8k context: 2.15 GB
KV cache @ 1M context: 274.88 GB
Total @ 8k context: 1135.49 GB
Download size: 626.10 GB (HF usedStorage)
License: other -> CUSTOM (commercial use: unknown)
Gated: no | Private: no | Downloads: 41
Vendor speed: Ergo Turbo 2,200 tokens/s on Trainium3SR (limited
  preview); base Ergo over 400 tokens/s on Trainium3.
  Source: Amazon announcement, 2026-12-01
Verdict: DATACENTER-ONLY
```

And the contrast:

```
$ weightport audit Qwen/Qwen3-8B
Weights VRAM: 16.38 GB | KV cache @ 8k: 1.21 GB | Total @ 8k: 17.59 GB
License: apache-2.0 -> PERMISSIVE (commercial use: yes)
Verdict: WORKSTATION
```

## License classes

- PERMISSIVE: Apache-2.0, MIT, BSD-2/3-Clause, CC0-1.0. Commercial
  use: yes (verified license family).
- CUSTOM: anything else, including "other" and Llama Community.
  Commercial use: UNKNOWN. Read the license text before commercial
  use. "Other" does not mean banned, and it does not mean allowed.
- GATED: access must be requested. Commercial use: UNKNOWN, not
  evaluated here.
- UNKNOWN: no license on record. Treat as not cleared.

weightport never claims a model bans commercial use without reading
its license text. The class is a triage signal, not a legal opinion.

## Vendor speed: the speed you rent

Only speed claims with a published source are listed. Today that is
one entry: Ergo Turbo 2,200 tokens/s on Trainium3SR (limited
preview), base Ergo over 400 tokens/s on Trainium3 (Amazon
announcement, 2026-12-01). Every other model reports "no
vendor-speed claim on record". A fast path that exists only on one
vendor's silicon is rented speed, not portable speed.

## Amazon Ergo, in one paragraph

Ergo (Amazon-FMR/Ergo), announced 2026-12-01 at AWS re:Invent, is a
mixture-of-experts model with 1.1 trillion total parameters and 55
billion active per token, a 1-million-token context window, and
downloadable weights on Hugging Face under the Amazon Ergo
Open-Weights License (custom, not Apache/MIT). It scores 74.2% on
DeepSWE (vendor-reported, not independently verified). Its config
is publicly readable (verified 2026-12-02), which lists 256 experts
and 8 active per token. The weights are portable in principle and
the speed is rented in practice. See `weightport explain ergo`
for every fact with its source.

Note: an earlier draft of this README expected Ergo config.json to
return 401. A live check on 2026-12-02 returns HTTP 200 after
redirect, with the full config. The 55B active figure still comes
from the Amazon announcement, not from the config: deriving active
parameters from MoE config dims needs architecture detail the
config does not reliably publish, so the sourced vendor figure is
used and anything without a sourced figure stays UNKNOWN.

## Where rivals beat us

- The Model Openness Framework (Generative AI Commons) goes deeper
  on openness: it scores training data, code, and documentation too.
  weightport only scores what the Hugging Face API and the license
  text show.
- servefit (same author) is more accurate about serving engines on
  a real GPU. weightport only estimates VRAM; it does not pick an
  engine.
- A web VRAM calculator is quicker for a one-off lookup. weightport
  earns its keep when you need a CI gate and a baseline to diff
  against.

## Development

```sh
npm test        # build + unit (43) + e2e (18) tests
npm run test:live  # live smoke tests (soft-skip on 403/429)
npm run lint    # eslint + prettier
npm run preflight  # Rule 7: ASCII-only public content scan
```

## License

MIT. See LICENSE.
