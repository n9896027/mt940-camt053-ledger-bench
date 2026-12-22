#!/usr/bin/env node
import fs from 'node:fs'
import { parse } from '../lib/formats.mjs'
import { reconcile, convert } from '../lib/ledger.mjs'
import { readInput } from '../lib/io.mjs'
import { build } from '../lib/bench.mjs'
import { json, requireThat } from '../lib/values.mjs'

const help = `Ledger Bench | Single-statement profiles, UTF-8, offline
  ledger-bench parse <file>                     Print parsed rows without reconciliation
  ledger-bench reconcile <file>                 Require a zero difference and all checks
  ledger-bench convert-csv <file> --out <path>  Create a new CSV only after validation
  ledger-bench bench                            Check the corpus and rebuild dist/
All JSON monetary values are integer cents encoded as strings.
Exit 0 on success, 1 on rejection or I/O failure, 2 on invalid arguments.`

function run(args) {
  const [verb, file, flag, out] = args
  if (args.length === 1 && ['--help', '-h'].includes(verb)) return console.log(help)
  if (verb === 'bench' && args.length === 1) return build()
  if (verb === 'convert-csv' && args.length === 4 && flag === '--out' && out) {
    const csv = convert(readInput(file))
    fs.writeFileSync(out, csv, { flag: 'wx', mode: 0o600 })
    return { ok: true, rows: csv.split('\r\n').length - 2 }
  }
  requireThat(args.length === 2 && ['parse', 'reconcile'].includes(verb), 'USAGE')
  const statement = parse(readInput(file))
  if (verb === 'parse') return statement
  const result = reconcile(statement)
  if (!result.ok) process.exitCode = 1
  return { format: statement.format, currency: statement.currency, opening: statement.opening,
    closing: statement.closing, ...result }
}

try {
  const result = run(process.argv.slice(2))
  if (result) process.stdout.write(json(result))
} catch (error) {
  const reason = error.code ?? (/^[A-Z_]+$/.test(error.message) ? error.message : 'INVALID_INPUT')
  process.exitCode = reason === 'USAGE' ? 2 : 1
  process.stderr.write(json({ ok: false, error: reason }))
  if (process.exitCode === 2) console.error(help)
}
