# Examples

- `weightport-policy.json` - a sample policy for `weightport check`:
  only WORKSTATION or better, only PERMISSIVE licenses, at most
  50 GB to download. Copy it to `weightport.json` or run
  `weightport init` to generate one.

Run the demo flow from the repo root (after `npm run build`):

```
mkdir demo-run && cd demo-run
node ../dist/cli.js init
node ../dist/cli.js audit Amazon-FMR/Ergo --from-file ../fixtures/Amazon-FMR_Ergo.json --config-file ../fixtures/Amazon-FMR_Ergo-config.json
node ../dist/cli.js audit Qwen/Qwen3-8B --from-file ../fixtures/Qwen_Qwen3-8B.json --config-file ../fixtures/Qwen_Qwen3-8B-config.json
node ../dist/cli.js audit Amazon-FMR/Ergo --from-file ../fixtures/Amazon-FMR_Ergo.json --config-file ../fixtures/Amazon-FMR_Ergo-config.json --json > audit-ergo.json
node ../dist/cli.js check --audit audit-ergo.json
node ../dist/cli.js explain vram
```
