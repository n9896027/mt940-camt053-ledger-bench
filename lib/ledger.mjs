import { parse } from './formats.mjs'
import { decimal, requireThat, sum } from './values.mjs'

export function reconcile(s) {
  const currencies = [...(s.balanceCurrencies ?? []), ...s.rows.map(r => r.currency)]
  if (!['EUR', 'GBP', 'USD', 'CAD', 'CHF', 'SEK', 'NOK', 'DKK', 'PLN'].includes(s.currency)
    || currencies.some(c => c !== s.currency)) {
    return { ok: false, error: 'CURRENCY', net: null, difference: null }
  }
  const net = sum(s.rows.map(r => r.amount))
  const difference = s.opening + net - s.closing
  const refs = new Set()
  const bankRefs = new Set()
  let error = null
  for (const row of s.rows) {
    if (refs.has(row.ref) || (row.bankRef && bankRefs.has(row.bankRef))) error ??= 'DUPLICATE'
    refs.add(row.ref)
    if (row.bankRef) bankRefs.add(row.bankRef)
    if (row.splits && row.amount + sum(row.splits) !== 0n) error ??= 'SPLIT'
  }
  if (difference !== 0n) error ??= 'BALANCE'
  return { ok: !error, error, net, difference }
}

function cell(text) {
  // Do not trust CSV quoting alone to neutralize spreadsheet formulas.
  const safe = /^[\s\p{Cf}]*[=+@\-＝＋＠－]/u.test(text) ? "'" + text : text
  return '"' + safe.replaceAll('"', '""') + '"'
}

export function convert(source) {
  const s = parse(source)
  const result = reconcile(s)
  requireThat(result.ok, result.error)
  const lines = ['value_date,booking_date,reference,currency,amount_cents,amount,memo']
  for (const r of s.rows) {
    lines.push([r.date, r.booked ?? '', cell(r.ref), r.currency, r.amount, decimal(r.amount), cell(r.memo)].join(','))
  }
  return lines.join('\r\n') + '\r\n'
}
