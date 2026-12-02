#!/usr/bin/env bash
# Capture the demo transcript from the REAL CLI (no hand-edited output).
# Runs from inside a scratch dir with relative paths, so the transcript
# never contains the builder's absolute paths. Fixtures are local files.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SCRATCH=/tmp/weightport-demo
BIN="$SCRATCH/bin"
rm -rf "$SCRATCH"
mkdir -p "$BIN" "$ROOT/demo" "$SCRATCH/fixtures"
ln -sf "$ROOT/dist/cli.js" "$BIN/weightport"
chmod +x "$ROOT/dist/cli.js"
cp "$ROOT/fixtures/Amazon-FMR_Ergo.json" "$ROOT/fixtures/Amazon-FMR_Ergo-config.json" "$ROOT/fixtures/Qwen_Qwen3-8B.json" "$ROOT/fixtures/Qwen_Qwen3-8B-config.json" "$SCRATCH/fixtures/"
export PATH="$BIN:$PATH"

OUT="$ROOT/demo/transcript.txt"
cd "$SCRATCH"
{
  echo "# weightport demo - real CLI output"
  echo "# (recorded Hugging Face metadata, pulled 2026-12-02;"
  echo "#  audit Ergo -> audit Qwen3-8B -> check gate fail -> explain vram)"
  echo ""
  echo "$ weightport init demo-port"
  weightport init demo-port
  echo ""
  echo "$ cd demo-port"
  cd demo-port
  echo ""
  echo "$ weightport audit Amazon-FMR/Ergo --from-file ../fixtures/Amazon-FMR_Ergo.json --config-file ../fixtures/Amazon-FMR_Ergo-config.json"
  weightport audit Amazon-FMR/Ergo --from-file ../fixtures/Amazon-FMR_Ergo.json --config-file ../fixtures/Amazon-FMR_Ergo-config.json
  echo ""
  echo "$ weightport audit Qwen/Qwen3-8B --from-file ../fixtures/Qwen_Qwen3-8B.json --config-file ../fixtures/Qwen_Qwen3-8B-config.json"
  weightport audit Qwen/Qwen3-8B --from-file ../fixtures/Qwen_Qwen3-8B.json --config-file ../fixtures/Qwen_Qwen3-8B-config.json
  echo ""
  echo "$ weightport audit Amazon-FMR/Ergo --from-file ../fixtures/Amazon-FMR_Ergo.json --config-file ../fixtures/Amazon-FMR_Ergo-config.json --json > audit-ergo.json"
  weightport audit Amazon-FMR/Ergo --from-file ../fixtures/Amazon-FMR_Ergo.json --config-file ../fixtures/Amazon-FMR_Ergo-config.json --json > audit-ergo.json
  echo ""
  echo "$ weightport check --audit audit-ergo.json"
  weightport check --audit audit-ergo.json || echo "exit: $?"
  echo ""
  echo "$ weightport explain vram"
  weightport explain vram
} > "$OUT" 2>&1

echo "transcript written: $OUT ($(wc -l < "$OUT") lines)"
