'use strict'
const el = id => document.getElementById(id)
const { summary: s, samples } = JSON.parse(el('data').textContent)
const esc = text => String(text).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;').replaceAll("'", '&#39;')
const icon = name => `<svg aria-hidden="true"><use href="#${name}"/></svg>`
const groups = ['All', ...new Set(samples.map(t => t.group))]
let group = 'All'
let selected = samples[0]
const statusLabel = t => t.ok ? 'Balanced' : 'Blocked'
const statusTag = t => `<span class="status ${t.ok ? '' : 'fail'}">${icon(t.ok ? 'check' : 'stop')}${statusLabel(t)}</span>`
const reason = {
  BALANCE: 'The calculated close differs from the reported close by one cent.',
  XML: 'The XML contains an unsupported entity and ends before the entry closes. No rows were accepted.',
  CURRENCY: 'Entry and account currencies differ. No amounts were combined.',
  DUPLICATE: 'A transaction reference appears more than once. The balance alone cannot detect this.',
  SPLIT: 'A bank entry and its offset lines do not sum to zero. Check the split amounts in cents.'
}

function metric(label, count, total) {
  return `<div class="metric"><h3>${label}</h3>
    <div class="row"><b>${Math.round(100 * count / total)}%</b><small>${count} / ${total}</small></div>
    <div class="ticks" aria-hidden="true">${'<i></i>'.repeat(count)}${'<i class="miss"></i>'.repeat(total - count)}</div></div>`
}
el('metrics').innerHTML = metric('Parsed<span class="wide"> statements</span>', s.parsed, s.total)
  + metric('Balanced<span class="wide"> normal samples</span>', s.reconciled, s.normal)
  + metric('Blocked<span class="wide"> faults</span>', s.blocked, s.faults)

function money(raw, plus = false) {
  if (raw == null) return 'N/A'
  const n = BigInt(raw)
  const str = (n < 0n ? -n : n).toString().padStart(3, '0')
  return (n < 0n ? '−' : plus && n > 0n ? '+' : '')
    + str.slice(0, -2).replace(/\B(?=(\d{3})+(?!\d))/g, ',') + '.' + str.slice(-2)
}

function historyChart(t) {
  const values = [BigInt(t.opening)]
  for (const row of t.rows) values.push(values.at(-1) + BigInt(row.amount))
  const min = values.reduce((a, b) => a < b ? a : b)
  const max = values.reduce((a, b) => a > b ? a : b)
  const points = values.map((v, i) => [6 + i * 228 / t.rows.length, 54 - Number(46n * (v - min) / (max - min || 1n))])
  return `<svg viewBox="0 0 240 62" role="img" aria-label="Running balance in cents, ${values.join(', ')}">
    <defs><linearGradient id="fill" x2="0" y2="1"><stop stop-color="#86f4c6" stop-opacity=".28"/><stop offset="1" stop-color="#86f4c6" stop-opacity="0"/></linearGradient></defs>
    <path stroke="#32605e" stroke-width="1" stroke-dasharray="3 5" d="M6 8h228M6 31h228M6 54h228"/>
    <polygon fill="url(#fill)" stroke="none" points="6,61 ${points.join(' ')} 234,61"/>
    <polyline stroke="#9af2ca" stroke-width="2.5" points="${points.join(' ')}"/>
    ${points.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3.6" stroke="#0b403f" fill="#adf9d5"/>`).join('')}</svg>`
}

function balances(t) {
  if (!t.parsed) return ''
  return `<div class="balance">
    <div class="row"><div><small>Reported close · ${esc(t.currency)}</small><b>${money(t.closing)}</b></div>
    ${t.net == null ? '' : historyChart(t)}</div>
    <div class="stats"><div><small>Opening</small>${money(t.opening)}</div>
    <div><small>Net change</small>${money(t.net, true)}</div>
    <div class="${t.difference === '0' ? '' : 'warn'}"><small>Difference</small>${money(t.difference, true)}</div></div></div>`
}

function entries(t) {
  return `<table aria-label="Bank entries in cents"><thead><tr><th>Value date</th><th>Transaction</th><th>Cents</th></tr></thead><tbody>`
    + t.rows.map(r => `<tr><td>${esc(r.date)}${r.booked && r.booked !== r.date ? `<small>Booked<br>${esc(r.booked)}</small>` : ''}</td>
    <td>${esc(r.memo)}<small>${esc(r.ref)}${r.marker ? ' · ' + esc(r.marker) : ''}</small>
    ${r.splits ? `<small>Splits: ${r.splits.map(esc).join(', ')}</small>` : ''}</td>
    <td class="${BigInt(r.amount) > 0n ? 'credit' : ''}">${BigInt(r.amount) > 0n ? '+' : ''}${esc(r.amount)}<small>${esc(r.currency)}</small></td></tr>`).join('')
    + '</tbody></table>'
}

function detail() {
  const t = selected
  el('details').innerHTML = `<div class="row"><h2>${esc(t.title)}</h2>${statusTag(t)}</div>
    <p class="filename">${esc(t.file)}</p>
    ${t.ok ? '' : `<p class="notice"><b>Export blocked.</b> ${esc(reason[t.error])}</p>`}
    ${balances(t)}
    ${t.parsed ? `<div class="tabs"><button id="entries" aria-pressed="true">Entries (${t.rows.length})</button>
    ${t.ok ? `<button id="preview" aria-pressed="false">CSV preview</button>
    <a aria-label="Download CSV" download="sample-${esc(t.id)}.csv" href="data:text/csv;charset=utf-8,${encodeURIComponent(t.csv)}">${icon('save')}<span class="wide">Download CSV</span></a>` : ''}</div>
    <div id="content">${entries(t)}</div>` : ''}
    <button class="back">Back to samples</button>`
  if (t.ok) {
    for (const id of ['entries', 'preview']) {
      el(id).onclick = () => {
        el('entries').setAttribute('aria-pressed', id === 'entries')
        el('preview').setAttribute('aria-pressed', id === 'preview')
        el('content').innerHTML = id === 'entries' ? entries(t) : '<pre>' + esc(t.csv) + '</pre>'
      }
    }
  }
  document.querySelector('.back').onclick = () => {
    document.querySelector('[aria-current=true]').focus({ preventScroll: true })
    el('library').scrollIntoView()
  }
}

function list() {
  const sort = {
    id: (a, b) => a.id.localeCompare(b.id),
    title: (a, b) => a.title.localeCompare(b.title, 'en'),
    rows: (a, b) => b.rows.length - a.rows.length,
    blocked: (a, b) => Number(a.ok) - Number(b.ok)
  }
  const visible = samples.filter(t => group === 'All' || t.group === group).sort(sort[el('order').value])
  selected = visible[0]
  el('count').textContent = visible.length
  el('list').innerHTML = visible.map(t => `<button class="sample" data-id="${esc(t.id)}" aria-current="${t === selected}">
    <span class="index">${esc(t.id)}</span>
    <span><strong>${esc(t.title)}</strong><small>${esc(t.format ?? 'camt.053')} · ${t.parsed ? esc(t.currency) + ' · ' + t.rows.length + ' entries' : 'Invalid XML'}</small></span>
    ${statusTag(t)}${icon('next')}</button>`).join('')
  el('list').scrollTop = 0
  detail()
}
el('filters').innerHTML = groups.map(g => `<button aria-pressed="${g === group}">${esc(g)}</button>`).join('')
el('filters').onclick = event => {
  if (!event.target.matches('button')) return
  group = event.target.textContent
  for (const b of el('filters').children) b.setAttribute('aria-pressed', b.textContent === group)
  list()
}
el('order').onchange = list
el('list').onclick = event => {
  const button = event.target.closest('.sample')
  if (!button) return
  selected = samples.find(t => t.id === button.dataset.id)
  for (const b of el('list').children) b.setAttribute('aria-current', b === button)
  detail()
  el('details').focus({ preventScroll: true })
  if (matchMedia('(max-width:900px)').matches) el('details').scrollIntoView()
}
el('guide').onclick = () => {
  const commands = ['parse', 'reconcile']
  if (selected.ok) commands.push('convert-csv')
  el('commands').innerHTML = commands.map(c => `<pre>node bin/ledger-bench.mjs ${c} fixtures/${esc(selected.file)}${c === 'convert-csv' ? ' --out rows.csv' : ''}</pre>`).join('')
  document.querySelector('dialog').showModal()
}
el('close').onclick = () => document.querySelector('dialog').close()
list()
