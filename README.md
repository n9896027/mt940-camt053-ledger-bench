# mt940-camt053-ledger-bench

Test a bank import before it reaches an ERP ledger. This offline toolkit gives finance and integration teams 25 synthetic statements, expected amounts in integer cents, and a Node.js command line for comparing bank movements across MT940, camt.053, QIF and IIF.

**Try the one-cent case.** A year-end statement reports EUR 1,156.75. Its entries add up to EUR 1,156.74. The parser returns all four entries. The export command refuses to write a CSV.

![Ledger Bench showing the year-end reversal example](evidence/overview-1440.png)

## Run locally

Use Node.js 22 or later. The recorded run used Node.js 26 on macOS arm64. Other runtimes and platforms have not been verified. This is a source checkout with no package installation, downloads or build tools required for the CLI.

```sh
node bin/ledger-bench.mjs --help
node bin/ledger-bench.mjs parse fixtures/mt940/year-turn.mt940
node bin/ledger-bench.mjs reconcile fixtures/camt053/sepa.xml
node bin/ledger-bench.mjs convert-csv fixtures/iif/invoice.iif --out rows.csv
node bin/ledger-bench.mjs bench
node --test tests/*.test.mjs
```

Open [dist/dashboard.html](dist/dashboard.html) directly from disk. Filter by format or fault, sort the sample list and select a statement. Compare the reported close with the running balance, inspect entries in cents, or preview and download a validated CSV. The dashboard only contains the bundled examples. The [machine-readable results](dist/results.json) include the same rows and CSV strings.

```sh
node bin/ledger-bench.mjs reconcile fixtures/faults/cent.mt940
```

This command exits with status 1 and prints the following result. The difference is calculated close minus reported close, in cents.

```json
{
  "format": "MT940",
  "currency": "EUR",
  "opening": "100000",
  "closing": "115675",
  "ok": false,
  "error": "BALANCE",
  "net": "15674",
  "difference": "-1"
}
```

## What the numbers mean

| Check | Recorded result | Denominator |
| --- | ---: | --- |
| Parsed | 24/25 (96%) | All files, including a broken XML document |
| Reconciled | 20/20 (100%) | Normal statements with all checks satisfied |
| Exported | 20/20 (100%) | Normal statements written to fresh CSV files in tests |
| Blocked | 5/5 (100%) | Deliberately faulty files |
| One-cent changes blocked | 20/20 (100%) | One independently modified close per normal file |

These rates describe this small, fixed corpus only. Four faulty files are structurally readable. Two of them even balance at the account level. A repeated reference or an unbalanced split still blocks export. See the [fixture guide](fixtures/README.md), [test output](evidence/tests.tap) and [browser results](evidence/browser.json).

## Import contract

- **parse** detects content and returns structured rows. A successful parse says nothing about conservation.
- **reconcile** checks currency, unique references, IIF splits and `opening + sum(bank entries) − closing = 0`. Tolerance is zero cents. Amounts are BigInt internally and decimal strings of integer cents in JSON. Mixed currencies have no net or difference.
- **convert-csv** repeats those checks on the input bytes before creating a new file. It never overwrites an existing path. CSV uses UTF-8, CRLF, ISO dates, a blank booking date when absent, integer cents, fixed two-place decimals and quoted text. One row represents one bank movement. IIF offsets and source-specific metadata are available in parsed JSON. Import references as text to preserve leading zeros.
- **bench** checks the [independent truth table](fixtures/truth.json), verifies conversion decisions and rebuilds both files in `dist/`. A mismatch stops the run. An older report can remain on disk after failure. Check the exit code.

Exit status is 0 on success, 1 on rejected input, failed checks or I/O errors, and 2 for invalid command arguments. Structural errors go to stderr. A parsed reconciliation failure returns JSON on stdout. For `EEXIST` choose a new destination. For `CONTROL` check the account description. For `XML` check the narrow [document profile](fixtures/README.md).

## Scope and privacy

This benchmark implements **restricted profiles** for synthetic integration tests. It does not validate a complete SWIFT or ISO schema, provide a general QIF/IIF importer, perform FX conversion, certify a bank feed, or prove that a statement is authentic. Balancing errors can cancel. Only CSV is an export target. No round-trip conversion between proprietary formats is implied.

Core commands use Node built-ins. No telemetry, network client, account or background service is required. Treat JSON, exports, command logs and any regenerated reports as sensitive if you change the inputs. To remove the tool, delete your checkout and any exported files you created. See [security and handling](SECURITY.md) and [contribution and verification](CONTRIBUTING.md).

For a separate offline desktop workflow, see [StatementLocal](https://statementlocal.app/). The benchmark runs independently and makes no compatibility or endorsement claim.

[MIT license](LICENSE) · [Checksums](SHA256SUMS) · Source only, no published binary or hosted service.
