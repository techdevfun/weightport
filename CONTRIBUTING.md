# Contributing to weightport

Bug reports and small fixes are welcome. Please keep the scope tight:

- Do not add dependencies. The CLI is zero-dependency on purpose.
- Do not add network calls to `evaluate`, `check`, or `diff`. Only the
  live smoke tests in `test/live.test.js` touch the network.
- Do not add a verdict rule without a unit test in the verdict matrix.
- Do not record a claim bound the source does not state. If a paper states
  a bound only asymptotically, keep the numeric bound null and write the
  asymptotic statement in the `*BoundText` field instead.
- Run `npm test`, `npm run lint`, and `node scripts/preflight.js` before
  opening a pull request.
