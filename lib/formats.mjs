import { cents, day, match, requireThat } from './values.mjs'
import { camt } from './camt.mjs'

function swiftDate(s) {
  return day('20' + s.slice(0, 2) + '-' + s.slice(2, 4) + '-' + s.slice(4))
}

function bookingDate(value, md) {
  // Resolve MMDD to the nearest valid calendar date around the value date.
  if (!md) return value
  const year = Number(value.slice(0, 4))
  const choices = [year, year - 1, year + 1].map(y => y + '-' + md.slice(0, 2) + '-' + md.slice(2))
    .filter(d => Number.isFinite(Date.parse(d)) && new Date(d).toISOString().startsWith(d))
  const distance = d => Math.abs(Date.parse(d) - Date.parse(value))
  requireThat(choices.length, 'DATE')
  return choices.sort((a, b) => distance(a) - distance(b))[0]
}

function swiftAmount(marker, value) {
  return (marker === 'C' || marker === 'RD' ? 1n : -1n) * cents(value.replace(/,$/, '').replace(',', '.'))
}

function mt940(lines) {
  match(lines[0], /^:20:[A-Z0-9/-]{1,16}$/)
  match(lines[1], /^:25:[A-Z0-9/-]{1,35}$/)
  match(lines[2], /^:28C:\d{1,5}(?:\/\d{1,5})?$/)
  function balance(line, tag) {
    const [id, mark, date, currency, value] = match(line, /^:(60F|62F):([CD])(\d{6})([A-Z]{3})(\d{1,15},\d{0,2})$/)
    requireThat(id === tag)
    swiftDate(date)
    return [currency, swiftAmount(mark, value)]
  }
  const [currency, opening] = balance(lines[3], '60F')
  const [endCurrency, closing] = balance(lines.at(-1), '62F')
  const rows = []
  for (let i = 4; i < lines.length - 1; i += 2) {
    const [raw, md, marker, value, ref, bankRef] = match(lines[i],
      /^:61:(\d{6})(\d{4})?(RC|RD|D|C)(\d{1,15},\d{0,2})N[A-Z0-9]{3}([A-Za-z0-9._-]{1,16})(?:\/\/([A-Za-z0-9._-]{1,16}))?$/)
    const [memo] = match(lines[i + 1], /^:86:(.+)$/)
    const date = swiftDate(raw)
    rows.push({ date, booked: bookingDate(date, md), ref, bankRef, marker, currency,
      amount: swiftAmount(marker, value), memo })
  }
  return { format: 'MT940', currency, opening, closing, balanceCurrencies: [currency, endCurrency], rows }
}

function controls(text) {
  const [currency, open, close] = match(text, /^Control ([A-Z]{3}) (-?\d+\.\d\d) (-?\d+\.\d\d)$/, 'CONTROL')
  return { currency, opening: cents(open), closing: cents(close) }
}

function usDate(s) {
  const [m, d, y] = match(s, /^(\d\d)\/(\d\d)\/(\d{4})$/, 'DATE')
  return day(y + '-' + m + '-' + d)
}

function qif(lines) {
  requireThat(lines[0] === '!Account' && /^N.+/.test(lines[1]) && lines[2] === 'TBank'
    && lines[4] === '^' && lines[5] === '!Type:Bank')
  const control = controls(match(lines[3], /^D(.+)$/, 'CONTROL')[0])
  const rows = []
  for (let i = 6; i < lines.length; i += 5) {
    const date = usDate(match(lines[i], /^D(.+)$/)[0])
    const [value] = match(lines[i + 1], /^T(-?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?)$/, 'AMOUNT')
    const [ref] = match(lines[i + 2], /^N(.+)$/)
    const [memo] = match(lines[i + 3], /^P(.+)$/)
    requireThat(lines[i + 4] === '^')
    rows.push({ date, ref, amount: cents(value.replaceAll(',', '')), currency: control.currency, memo })
  }
  return { format: 'QIF', ...control, rows }
}

function iif(lines) {
  const fields = '\tTRNSTYPE\tDATE\tACCNT\tAMOUNT\tDOCNUM\tMEMO'
  requireThat(lines[0] === '!ACCNT\tNAME\tACCNTTYPE\tDESC' && lines[2] === '!TRNS' + fields
    && lines[3] === '!SPL' + fields && lines[4] === '!ENDTRNS')
  const control = controls(match(lines[1], /^ACCNT\tBank\tBANK\t(.+)$/, 'CONTROL')[0])
  let i = 5
  function line(kind) {
    const parts = lines[i++]?.split('\t')
    requireThat(parts?.length === 7 && parts[0] === kind)
    const [, marker, raw, account, value, ref, memo] = parts
    requireThat(account.trim() && memo.trim())
    return { date: usDate(raw), marker, account, amount: cents(value), ref, memo }
  }
  const rows = []
  while (i < lines.length) {
    const row = line('TRNS')
    requireThat(row.account === 'Bank' && row.marker === (row.amount < 0n ? 'CHECK' : 'DEPOSIT'))
    const splits = []
    while (lines[i]?.startsWith('SPL\t')) {
      const part = line('SPL')
      requireThat(part.account.trim().toLowerCase() !== 'bank' && part.ref === row.ref
        && part.date === row.date && part.marker === row.marker, 'SPLIT_FIELDS')
      splits.push(part.amount)
    }
    requireThat(splits.length && lines[i++] === 'ENDTRNS')
    rows.push({ ...row, currency: control.currency, splits })
  }
  return { format: 'IIF', ...control, rows }
}

export function parse(source) {
  requireThat(typeof source === 'string' && Buffer.byteLength(source) <= 1048576, 'SIZE')
  const s = source.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\n$/, '')
  requireThat(!/[\x00-\x08\x0b-\x1f\x7f-\x9f\u2028\u2029\ufffe\uffff]/.test(s), 'ENCODING')
  let statement
  if (s.startsWith('<')) statement = camt(s)
  else if (s.startsWith(':20:')) statement = mt940(s.split('\n'))
  else if (s.startsWith('!Account\n')) statement = qif(s.split('\n'))
  else if (s.startsWith('!ACCNT\t')) statement = iif(s.split('\n'))
  else throw new Error('FORMAT')
  requireThat(statement.rows.length > 0, 'EMPTY')
  requireThat(/^[A-Z]{3}$/.test(statement.currency), 'CURRENCY')
  for (const row of statement.rows) {
    requireThat(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,34}$/.test(row.ref), 'REFERENCE')
    requireThat(row.memo.trim() && !row.memo.includes('\t'), 'MEMO')
  }
  return statement
}
