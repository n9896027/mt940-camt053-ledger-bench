import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import { parse } from './formats.mjs'
import { reconcile, convert } from './ledger.mjs'
import { readInput } from './io.mjs'
import { json, requireThat } from './values.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const formats = { mt940: 'MT940', camt053: 'camt.053', qif: 'QIF', iif: 'IIF', faults: 'Faults' }

function runCase(t, index) {
  const group = formats[t.file.split('/')[0]]
  const source = readInput(path.join(root, 'fixtures', t.file))
  const id = String(index + 1).padStart(2, '0')
  const meta = { id, file: t.file, title: t.title, group }
  let statement
  let check
  try {
    statement = parse(source)
  } catch (e) {
    assert.equal(e.message, t.error, t.file)
    assert.equal(t.error, 'XML')
  }
  if (statement) {
    check = reconcile(statement)
    const { rows, currency, opening, closing } = statement
    if (group !== 'Faults') assert.equal(statement.format, group)
    assert.equal(currency, t.currency)
    assert.equal(String(opening), t.opening)
    assert.equal(String(closing), t.closing)
    assert.equal(check.net?.toString() ?? null, t.net)
    assert.deepEqual(rows.map(r => String(r.amount)), t.amounts)
    assert.deepEqual(rows.map(r => r.date), t.dates)
    assert.deepEqual(rows.map(r => r.ref), t.refs)
    assert.deepEqual(rows.map(r => r.currency), t.currencies ?? t.refs.map(() => t.currency))
    if (t.splits) assert.deepEqual(rows.map(r => r.splits.map(String)), t.splits)
    assert.equal(check.error, t.error, t.file)
  }
  let csv = null
  if (t.error) {
    assert.throws(() => convert(source), { message: t.error })
  } else {
    csv = convert(source)
    assert.equal(csv.split('\r\n').length, t.amounts.length + 2)
  }
  return { ...meta, parsed: Boolean(statement), ...statement,
    ...(check ?? { ok: false, error: t.error, rows: [] }), csv }
}

export function benchmark() {
  const truth = JSON.parse(readInput(path.join(root, 'fixtures/truth.json')))
  assert.equal(truth.length, 25)
  assert.equal(new Set(truth.map(t => t.file)).size, 25)
  for (const key of Object.keys(formats)) {
    const cases = truth.filter(t => t.file.startsWith(key + '/'))
    assert.equal(cases.length, 5)
    assert(cases.every(t => /^[a-z0-9]+\/[a-z0-9-]+\.[a-z0-9]+$/.test(t.file)
      && (key === 'faults' ? Boolean(t.error) : t.error === null)))
  }
  const samples = truth.map(runCase)
  const normal = samples.filter(t => t.group !== 'Faults')
  const faults = samples.filter(t => t.group === 'Faults')
  const summary = {
    total: samples.length, parsed: samples.filter(t => t.parsed).length,
    normal: normal.length, reconciled: normal.filter(t => t.ok && t.difference === 0n).length,
    exported: normal.filter(t => t.csv).length, faults: faults.length,
    blocked: faults.filter(t => !t.ok && !t.csv).length
  }
  return { summary, samples }
}

function template(name) {
  return fs.readFileSync(path.join(root, 'dashboard', name), 'utf8')
}

export function render(report) {
  const slots = { DATA: json(report).replaceAll('<', '\\u003c'), CSS: template('style.css'), JS: template('app.js') }
  return template('index.html').replace(/%%(DATA|CSS|JS)%%/g, (_, key) => slots[key])
}

export function build() {
  const report = benchmark()
  const outputs = { 'results.json': json(report), 'dashboard.html': render(report) }
  const dir = path.join(root, 'dist')
  if (!fs.existsSync(dir)) fs.mkdirSync(dir)
  requireThat(fs.lstatSync(dir).isDirectory(), 'OUTPUT_TYPE')
  for (const [name, body] of Object.entries(outputs)) {
    const temp = path.join(dir, randomUUID())
    fs.writeFileSync(temp, body, { flag: 'wx' })
    try {
      fs.renameSync(temp, path.join(dir, name))
    } finally {
      if (fs.existsSync(temp)) fs.unlinkSync(temp)
    }
  }
  return report.summary
}
