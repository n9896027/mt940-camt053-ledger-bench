# Contributing

Use a fresh local branch and keep tests synthetic. For an import mismatch, include the Node version, profile, smallest invented input, exact command, expected cents, observed error code and a test. Keep discussions specific and respectful. Never attach a real statement or a screenshot of one. For confidential reports follow [SECURITY.md](SECURITY.md).

1. Start with the [profile contract](fixtures/README.md). Work out signs, balances, dates and expected rejection separately from parser code. A new dialect needs a clear scope and a negative example.
2. Keep the CLI, tests and report dependency-free. Input decoding lives in `lib/io.mjs`, profile grammars in `lib/formats.mjs` and `lib/camt.mjs`, reconciliation and CSV in `lib/ledger.mjs`. Never use Number for monetary calculations.
3. Run the commands below. Review the machine results, both layouts and every changed fixture. Tests must be nonempty with zero failures and skips. The benchmark intentionally checks the 25-case inventory. Change that contract explicitly if extending the corpus.
4. Submit a focused patch with evidence of behavior before and after the change. Ask a maintainer to review any new parsing, file-writing or spreadsheet behavior. Do not include unrelated artifacts.

```sh
node bin/ledger-bench.mjs bench
node --test --test-reporter=tap tests/*.test.mjs
git diff --check
```

To verify an unchanged checkout on macOS run `shasum -a 256 -c SHA256SUMS`. On Linux use `sha256sum -c SHA256SUMS`. The manifest covers tracked files except itself. Verify it before refreshing any evidence. Checksums detect byte changes but do not authenticate a publisher.

## Optional browser reproduction

Only this development check needs a separately installed Playwright and its matching Chromium. They are not distributed with this project. Use a local installation visible to Node, for example by setting NODE_PATH to the directory containing Playwright. The harness uses one headless session, a brief loopback-only HTTP smoke check and offline file navigation. It replaces browser evidence, checks actual CSV downloads and verifies shutdown. Node's test runner does not invoke this harness.

```sh
node tools/browser-check.cjs
```

The recorded viewport sizes emulate layout in Chromium. Check physical devices, assistive technology and target ERP imports separately before relying on a change. Review the generated HTML and JSON alongside source. To refresh the manifest from reviewed, staged paths run `git ls-files -z -- . ':!SHA256SUMS' | xargs -0 shasum -a 256 > SHA256SUMS`.
