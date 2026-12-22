import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parse } from '../lib/formats.mjs'
import { convert, reconcile } from '../lib/ledger.mjs'
import { benchmark, render } from '../lib/bench.mjs'
import { json } from '../lib/values.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const inputs = path.join(root, 'fixtures')
const truth = JSON.parse(fs.readFileSync(path.join(inputs, 'truth.json')))
const cli = (...args) => spawnSync(process.execPath, ['bin/ledger-bench.mjs', ...args], { cwd: root, encoding: 'utf8' })

function sandbox(t) {
  const dir = fs.mkdtempSync(path.join(root, '.scratch-test-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  return dir
}

function tamper(source, format) {
  // Edit only the externally supplied closing balance, never a parsed result.
  const expression = {
    MT940: /(:62F:[CD]\d{6}[A-Z]{3}\d+,)(\d\d)/,
    'camt.053': /(<Cd>CLBD<\/Cd>[^]*?<Amt Ccy="[A-Z]{3}">\d+\.)(\d\d)/,
    QIF: /(DControl [A-Z]{3} -?[\d.]+ -?\d+\.)(\d\d)/,
    IIF: /(\tControl [A-Z]{3} -?[\d.]+ -?\d+\.)(\d\d)/
  }[format]
  const changed = source.replace(expression, (_, prefix, tail) =>
    prefix + String(Number(tail) + (tail === '99' ? -1 : 1)).padStart(2, '0'))
  assert.notEqual(changed, source)
  return changed
}

test('the independent oracle covers every sample, exactly five per category', () => {
  assert.equal(truth.length, 25)
  assert.equal(truth.filter(t => !t.error).length, 20)
  for (const family of ['mt940', 'camt053', 'qif', 'iif', 'faults']) {
    const expected = truth.filter(t => t.file.startsWith(family + '/')).map(t => t.file.split('/')[1])
    assert.equal(expected.length, 5)
    assert.deepEqual(fs.readdirSync(path.join(inputs, family)).sort(), expected.sort())
  }
})

for (const item of truth) {
  const file = path.join(inputs, item.file)
  const source = fs.readFileSync(file, 'utf8')
  test(item.file + ' | parse and reconcile against independent cents', () => {
    if (item.error === 'XML') {
      assert.throws(() => parse(source), { message: 'XML' })
      assert.equal(cli('parse', file).status, 1)
      return
    }
    const statement = parse(source)
    const result = reconcile(statement)
    assert.equal(result.error, item.error)
    assert.equal(result.ok, !item.error)
    assert.equal(result.net, item.net === null ? null : BigInt(item.net))
    assert.equal(statement.opening, BigInt(item.opening))
    assert.equal(statement.closing, BigInt(item.closing))
    assert.equal(statement.currency, item.currency)
    assert.deepEqual(statement.rows.map(r => r.amount), item.amounts.map(BigInt))
    assert.deepEqual(statement.rows.map(r => r.date), item.dates)
    assert.deepEqual(statement.rows.map(r => r.ref), item.refs)
    if (item.splits) assert.deepEqual(statement.rows.map(r => r.splits.map(String)), item.splits)
    if (!item.error) assert.equal(result.difference, 0n)
    const cmd = cli('reconcile', file)
    assert.equal(cmd.status, item.error ? 1 : 0)
    assert.equal(JSON.parse(cmd.stdout).error, item.error)
  })

  test(item.file + ' | ' + (item.error ? 'reject CSV without output' : 'export exact bank rows'), t => {
    const out = path.join(sandbox(t), 'rows.csv')
    const result = cli('convert-csv', file, '--out', out)
    if (item.error) {
      assert.equal(result.status, 1)
      assert.equal(JSON.parse(result.stderr).error, item.error)
      assert.equal(fs.existsSync(out), false)
      return
    }
    assert.equal(result.status, 0, result.stderr)
    const csv = fs.readFileSync(out, 'utf8')
    assert.equal(csv, convert(source))
    assert.equal(fs.statSync(out).mode & 0o077, 0)
    const lines = csv.split('\r\n')
    assert.equal(lines.shift(), 'value_date,booking_date,reference,currency,amount_cents,amount,memo')
    assert.equal(lines.pop(), '')
    assert.equal(lines.length, item.amounts.length)
    lines.forEach((line, i) => {
      const fields = line.split(',')
      assert.equal(fields[0], item.dates[i])
      assert.equal(fields[2], '"' + item.refs[i] + '"')
      assert.equal(fields[3], item.currency)
      assert.equal(fields[4], item.amounts[i])
      assert.equal(BigInt(fields[5].replace('.', '')), BigInt(item.amounts[i]))
    })
  })

  if (!item.error) test(item.file + ' | one-cent mutation rejected', t => {
    const dir = sandbox(t)
    const out = path.join(dir, 'forbidden.csv')
    const changed = tamper(source, parse(source).format)
    const check = reconcile(parse(changed))
    assert.equal(check.error, 'BALANCE')
    assert([1n, -1n].includes(check.difference))
    const fake = path.join(dir, 'renamed.data')
    fs.writeFileSync(fake, changed)
    const result = cli('convert-csv', fake, '--out', out)
    assert.equal(result.status, 1)
    assert.equal(JSON.parse(result.stderr).error, 'BALANCE')
    assert(!fs.existsSync(out))
  })
}

test('CLI usage, file bounds, symlinks and non-overwrite guarantees', t => {
  const dir = sandbox(t)
  const target = path.join(dir, 'keep')
  const link = path.join(dir, 'alias')
  fs.writeFileSync(target, 'existing data')
  fs.symlinkSync(target, link)
  assert.equal(cli('--help').status, 0)
  assert.equal(cli('convert-csv', target).status, 2)
  const sample = path.join(inputs, truth[0].file)
  assert.equal(JSON.parse(cli('parse', sample).stdout).rows[1].booked, '2026-01-01')
  for (const out of [link, target]) {
    assert.equal(cli('convert-csv', sample, '--out', out).status, 1)
    assert.equal(fs.readFileSync(target, 'utf8'), 'existing data')
  }
  for (const f of [dir, link]) assert.equal(cli('parse', f).status, 1)
  fs.writeFileSync(target, Buffer.alloc(1048577))
  assert.equal(JSON.parse(cli('parse', target).stderr).error, 'SIZE')
  fs.writeFileSync(target, Buffer.from([0xc1, 0x80]))
  assert.equal(cli('parse', target).status, 1)
})

test('bench, JSON and self-contained dashboard agree with the corpus', () => {
  const result = benchmark()
  assert.deepEqual(result.summary, { total: 25, parsed: 24, normal: 20, reconciled: 20, exported: 20, faults: 5, blocked: 5 })
  assert.equal(fs.readFileSync(path.join(root, 'dist/results.json'), 'utf8'), json(result))
  const html = render(result)
  assert.equal(fs.readFileSync(path.join(root, 'dist/dashboard.html'), 'utf8'), html)
  assert.doesNotMatch(html, /[\p{Script=Han}]|<script[^>]+src=|@import|%%\w+%%/u)
  result.samples[0].title = '</script><script>oops'
  assert(!render(result).includes(result.samples[0].title))
})
