import { cents, day, match, requireThat } from './values.mjs'

const namespace = 'urn:iso:std:iso:20022:tech:xsd:camt.053.001.08'
const entities = { amp: '&', apos: "'", quot: '"', lt: '<', gt: '>' }

// A closed, ordered XML grammar for one statement. Every input byte must be
// consumed. There is no entity resolution, schema fetching or recovery mode.
export function camt(source) {
  requireThat(!/<!|]]>|&(?!(?:amp|apos|quot|lt|gt);)/.test(source), 'XML')
  let cursor = 0
  const skip = () => {
    while (cursor < source.length && /[ \t\n]/.test(source[cursor])) cursor++
  }
  function eat(literal) {
    skip()
    requireThat(source.startsWith(literal, cursor), 'XML')
    cursor += literal.length
  }
  function text(name) {
    eat('<' + name + '>')
    const end = source.indexOf('<', cursor)
    requireThat(end > cursor, 'XML')
    const value = source.slice(cursor, end)
    requireThat(value.trim() === value && !/[\t\n]/.test(value), 'XML')
    cursor = end
    eat('</' + name + '>')
    return value.replace(/&(\w+);/g, (_, key) => entities[key])
  }
  function container(name, read) {
    eat('<' + name + '>')
    const result = read()
    eat('</' + name + '>')
    return result
  }
  function amount() {
    eat('<Amt Ccy="')
    const currency = source.slice(cursor, cursor + 3)
    requireThat(/^[A-Z]{3}$/.test(currency), 'XML')
    cursor += 3
    const field = /^">(\d{1,18}(?:\.\d{1,2})?)<\/Amt>/.exec(source.slice(cursor, cursor + 32))
    requireThat(field, 'XML')
    cursor += field[0].length
    const marker = text('CdtDbtInd')
    requireThat(['CRDT', 'DBIT'].includes(marker), 'XML')
    return { currency, amount: cents(field[1]) * (marker === 'DBIT' ? -1n : 1n), marker }
  }
  function timestamp() {
    const [date] = match(text('CreDtTm'), /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\dZ$/, 'XML')
    day(date)
  }
  function balance(type) {
    return container('Bal', () => {
      const code = container('Tp', () => container('CdOrPrtry', () => text('Cd')))
      requireThat(code === type, 'XML')
      const value = amount()
      container('Dt', () => day(text('Dt')))
      return value
    })
  }
  function entry() {
    const ref = text('NtryRef')
    const value = amount()
    requireThat(container('Sts', () => text('Cd')) === 'BOOK', 'STATUS')
    const booked = container('BookgDt', () => day(text('Dt')))
    const date = container('ValDt', () => day(text('Dt')))
    container('BkTxCd', () => container('Prtry', () => text('Cd')))
    return { date, booked, ref, ...value, memo: text('AddtlNtryInf') }
  }

  if (source.startsWith('<?xml')) eat('<?xml version="1.0" encoding="UTF-8"?>')
  eat('<Document xmlns="' + namespace + '">')
  eat('<BkToCstmrStmt>')
  container('GrpHdr', () => {
    text('MsgId')
    timestamp()
  })
  eat('<Stmt>')
  text('Id')
  timestamp()
  const currency = container('Acct', () => {
    container('Id', () => container('Othr', () => text('Id')))
    return text('Ccy')
  })
  const open = balance('OPBD')
  const close = balance('CLBD')
  const rows = []
  skip()
  while (source.startsWith('<Ntry>', cursor)) {
    rows.push(container('Ntry', entry))
    skip()
  }
  eat('</Stmt>')
  eat('</BkToCstmrStmt>')
  eat('</Document>')
  requireThat(cursor === source.length, 'XML')
  return { format: 'camt.053', currency, opening: open.amount, closing: close.amount,
    balanceCurrencies: [open.currency, close.currency], rows }
}
