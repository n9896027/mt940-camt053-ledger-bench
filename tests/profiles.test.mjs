import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { cents, decimal } from '../lib/values.mjs'
import { parse } from '../lib/formats.mjs'
import { convert, reconcile } from '../lib/ledger.mjs'

const read = name => fs.readFileSync(new URL('../fixtures/' + name, import.meta.url), 'utf8')
const swift = read('mt940/year-turn.mt940')
const xml = read('camt053/sepa.xml')
const qif = read('qif/travel.qif')
const iif = read('iif/invoice.iif')

test('signed integer round-trips include large values and cent boundaries', () => {
  for (const base of [0n, 9007199254740993n, -9007199254740993n]) {
    for (let d = -150n; d <= 150n; d++) assert.equal(cents(decimal(base + d)), base + d)
  }
  for (const bad of ['0.001', '1e3', '+10', '12.', '.5', 'NaN', '--5', '1,00']) {
    assert.throws(() => cents(bad), { message: 'AMOUNT' })
  }
})

test('MT940 reversals, cross-year booking dates and original bank IDs', () => {
  const rows = parse(swift).rows
  assert.deepEqual(rows.map(r => r.marker), ['C', 'D', 'RD', 'RC'])
  assert.deepEqual(rows.map(r => r.amount), [25000n, -9100n, 125n, -351n])
  assert.equal(rows[1].booked, '2026-01-01')
  assert.equal(parse(swift.replace('2601010101', '2601011231')).rows[2].booked, '2025-12-31')
  assert.throws(() => convert(swift.replace('BANK012', 'BANK011')), { message: 'DUPLICATE' })
  assert.throws(() => convert(swift.replace('EUR1156', 'GBP1156')), { message: 'CURRENCY' })
  assert.throws(() => convert(swift.replace('2512301230', '2502301230')))
  assert.throws(() => convert(swift.replace(':86:Port charges\n', '')))
})

test('XML consumes the full document and only known entities, structures and currency scales', () => {
  assert.equal(parse(xml).rows[0].memo, 'Parts & service')
  for (const bad of [
    xml.replace('&amp;', '&bogus;'), xml.replace('&amp;', '&'), xml.slice(0, -17),
    xml.replace('<Document', '<!DOCTYPE Document><Document'), xml + '<X/>',
    xml.replace('</Ntry>', '</Other>'), xml.replace('.001.08', '.001.02'),
    xml.replace('BOOK', 'PDNG'), xml.replace('DBIT', 'DEBIT'), xml.replace('CLBD', 'OPBD'),
    xml.replace('300.00', '300.000'), xml.replace('300.00', '-300.00'),
    xml.replace('Ccy="EUR"', 'Ccy="GBP"'), xml.replaceAll('EUR', 'JPY'),
    xml.replace('<Amt ', '<Amt Ccy="EUR" '), xml.replace('<Stmt>', '<Stmt><Stmt>'),
    xml.replace('</NtryRef>', '</NtryRef><NtryRef>repeat</NtryRef>')
  ]) assert.throws(() => convert(bad))
  for (let i = 0; i < xml.indexOf('</Document>') + 11; i += 17) {
    assert.throws(() => convert(xml.slice(0, i)))
  }
  assert.equal(reconcile(parse(read('faults/mixed.xml'))).net, null)
})

test('QIF strict grouping, dates, delimiters, quotes and spreadsheet protection', () => {
  for (const bad of ['-12.000', '-1,2', '0.0001', '-12,00', '12e0', ' 12']) {
    assert.throws(() => convert(qif.replace('T-12', 'T' + bad)))
  }
  assert.throws(() => convert(qif.replace('10/01/2026', '02/29/2026')))
  assert.throws(() => convert(qif.replace('DControl', 'MControl')))
  assert.throws(() => convert(qif.trimEnd().slice(0, -1)))
  assert(convert(qif).includes('"Metro, West"'))
  assert(convert(read('qif/consulting.qif')).includes('"Consulting ""A"""'))
  for (const memo of ['=1+2', '  +3', '-45', '@calc', '\uFEFF＝2']) {
    assert(convert(qif.replace('Night train', memo)).includes('"\'' + memo + '"'))
  }
})

test('IIF validates each offset group even if two errors cancel globally', () => {
  const netZero = iif.replace('-20.00', '-19.99').replace('\t15.00\t', '\t14.99\t')
  assert.throws(() => convert(netZero), { message: 'SPLIT' })
  for (const bad of [iif.replace('Offset 1', 'Bank'), iif.replace('DEPOSIT', 'CHECK'),
    iif.replace('ENDTRNS\nTRNS', 'TRNS'), iif.replace('REF161', 'OTHER'), iif.replace('!SPL', 'SPL')]) {
    assert.throws(() => convert(bad))
  }
})

test('content detection, CRLF and UTF-8 BOM never bypass complete input checks', () => {
  for (const source of [swift, xml, qif, iif]) {
    assert.equal(convert('\uFEFF' + source.replaceAll('\n', '\r\n')), convert(source))
    assert.throws(() => convert(source + 'junk'))
    assert.throws(() => convert(source + '\0'))
    assert.throws(() => convert(''))
  }
})
