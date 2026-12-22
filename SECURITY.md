# Security and data handling

This source snapshot is for synthetic reconciliation tests. No release line or support SLA exists. Contact the maintainer privately through the channel that supplied the checkout. Use a private vulnerability report on a hosting platform only if the maintainer has enabled it. Never post customer records, credentials or real transaction references. Include the affected revision, a synthetic demonstration, the expected guard and the observed behavior.

## Data boundaries

- Treat input as untrusted. The CLI accepts bounded, regular UTF-8 files and rejects final-component input symlinks. Use private, trusted parent directories and stable snapshots. The tool cannot prevent concurrent writers from replacing data in a shared directory.
- Parsers reject unsupported structures. The XML reader does not resolve entities or load external resources. Signed cents are checked before conversion. Controls carried inside a statement cannot establish its origin. Changes that preserve all invariants, including coordinated changes to a balance and a transaction, can pass.
- CSV export uses exclusive creation with requested mode 0600. Unexpected storage failures can leave partial files. Discard incomplete output after any nonzero exit. Text cells are quoted, embedded quotes are doubled and formula-like prefixes receive an apostrophe. Import text fields as text and verify spreadsheet behavior in your environment.
- The benchmark trusts its local code, templates and oracle. It writes two named files in dist. The generated dashboard embeds the entire sample data and CSV previews. The CLI prints parsed records to stdout. Protect shell logs and delete local copies when finished. Never use private data to regenerate a shareable report.
- No third-party code is bundled. The optional UI check uses separately obtained Playwright (Apache-2.0) and Chromium (BSD-style and component licenses). The core does not install, update or launch them.

If results appear incorrect, suspend affected imports, retain a private copy for comparison, and revert to a previously reviewed checkout. Re-run the synthetic suite and compare against an independent statement before resuming. A checksum from the same checkout provides no independent trust anchor.
