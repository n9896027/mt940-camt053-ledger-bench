export function requireThat(condition, code = 'STRUCTURE') {
  if (!condition) throw new Error(code)
}

export function match(value, pattern, code) {
  const result = typeof value === 'string' && value.match(pattern)
  requireThat(result, code)
  return result.slice(1)
}

// Monetary values never pass through a floating-point representation.
export function cents(value) {
  const [sign, units, fraction = ''] = match(value, /^(-?)(\d{1,18})(?:\.(\d{1,2}))?$/, 'AMOUNT')
  const result = BigInt(units) * 100n + BigInt(fraction.padEnd(2, '0'))
  return sign ? -result : result
}

export function decimal(amount) {
  const digits = (amount < 0n ? -amount : amount).toString().padStart(3, '0')
  return (amount < 0n ? '-' : '') + digits.slice(0, -2) + '.' + digits.slice(-2)
}

export function day(value) {
  requireThat(/^\d{4}-\d{2}-\d{2}$/.test(value), 'DATE')
  const date = new Date(value + 'T00:00:00Z')
  requireThat(Number.isFinite(+date) && date.toISOString().startsWith(value), 'DATE')
  return value
}

export function sum(values) {
  return values.reduce((a, b) => a + b, 0n)
}

export const json = value => JSON.stringify(value,
  (_, v) => typeof v === 'bigint' ? v.toString() : v, 2) + '\n'
