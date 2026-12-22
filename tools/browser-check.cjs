// Optional verification harness. Playwright is not used by the CLI or report.
const { chromium } = require('playwright')
const fs = require('node:fs')
const path = require('node:path')
const http = require('node:http')
const net = require('node:net')
const assert = require('node:assert/strict')
const { pathToFileURL } = require('node:url')
const { once } = require('node:events')
const { execFileSync } = require('node:child_process')

const root = path.resolve(__dirname, '..')
const session = 'ledger-bench-w2-s7'
const html = path.join(root, 'dist/dashboard.html')
const evidence = name => path.join(root, 'evidence', name)
const { samples } = JSON.parse(fs.readFileSync(path.join(root, 'dist/results.json')))
const record = { session, viewports: [], outside: [], errors: [], console: [], offlineRequests: [] }

async function capture(page, log, name) {
  const file = name + '-' + log.width + '.png'
  const bytes = await page.screenshot({ path: evidence(file), animations: 'disabled' })
  const scan = await page.evaluate(async data => {
    const png = await createImageBitmap(new Blob([Uint8Array.from(atob(data), c => c.charCodeAt(0))], { type: 'image/png' }))
    const canvas = new OffscreenCanvas(png.width, png.height)
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    ctx.drawImage(png, 0, 0)
    const pixels = ctx.getImageData(0, 0, png.width, png.height).data
    let purple = 0
    for (let i = 0; i < pixels.length; i += 4) {
      const [r, g, b] = [pixels[i], pixels[i + 1], pixels[i + 2]]
      if (r - g >= 12 && b - g >= 12 && Math.max(r, b) >= 48) purple++
    }
    return { width: png.width, height: png.height, purple }
  }, bytes.toString('base64'))
  log.images.push({ file, ...scan })
  assert.equal(scan.purple, 0)
  assert.equal(scan.width, log.width)
  assert.equal(scan.height, log.height)
}

async function measure(page, log) {
  const v = await page.evaluate(() => {
    const controls = Array.from(document.querySelectorAll('button,select,a')).map(e => e.getBoundingClientRect()).filter(b => b.width)
    const clip = Array.from(document.querySelectorAll('button,td,th,pre,.panel,.tabs,nav,.stats,.metric,.balance,.filename'))
      .filter(el => el.clientWidth && el.scrollWidth > el.clientWidth + 1).map(e => e.tagName + '.' + e.className)
    return {
      overflow: document.documentElement.scrollWidth - innerWidth,
      min: Math.min(...controls.map(b => Math.min(b.width, b.height))),
      han: (document.documentElement.outerHTML.match(/\p{Script=Han}/gu) ?? []).length, clip
    }
  })
  assert.deepEqual(v.clip, [], JSON.stringify(v))
  assert.equal(v.overflow, 0)
  assert(v.min >= 44, JSON.stringify(v))
  assert.equal(v.han, 0)
  log.states++
  log.minTarget = Math.min(log.minTarget, v.min)
  log.maxOverflow = Math.max(log.maxOverflow, v.overflow)
  log.han += v.han
}

async function verify(page, width, height) {
  const log = { width, height, states: 0, minTarget: Infinity, maxOverflow: 0, han: 0,
    filters: [], sorts: [], details: 0, previews: 0, blocked: 0, downloads: 0, images: [] }
  record.viewports.push(log)
  await page.setViewportSize({ width, height })
  await page.goto(pathToFileURL(html).href)
  const find = s => page.locator(s)
  const count = async n => assert.equal(await find('.sample').count(), n)
  const first = async id => assert.equal(await find('.sample').first().getAttribute('data-id'), id)
  const filter = name => page.getByRole('navigation').getByRole('button', { name, exact: true }).click()
  await count(25)
  await first('01')
  assert.deepEqual(await find('.metric b').allTextContents(), ['96%', '100%', '100%'])
  await measure(page, log)
  await capture(page, log, 'overview')
  await find('#guide').click()
  assert(await find('dialog').isVisible())
  assert((await find('#commands').textContent()).includes('year-turn.mt940'))
  await measure(page, log)
  await page.keyboard.press('Escape')
  assert(!(await find('dialog').isVisible()))
  for (const [key, id] of [['blocked', '21'], ['title', '23'], ['rows', '01'], ['id', '01']]) {
    await find('#order').selectOption(key)
    if (key === 'title') {
      const expected = [...samples].sort((a, b) => a.title.localeCompare(b.title, 'en'))
      assert.deepEqual(await find('.sample strong').allTextContents(), expected.map(t => t.title))
    } else await first(id)
    await measure(page, log)
    log.sorts.push(key)
  }
  for (const group of ['MT940', 'camt.053', 'QIF', 'IIF', 'Faults']) {
    await filter(group)
    await count(5)
    log.filters.push(group)
    for (const t of samples.filter(item => item.group === group)) {
      await find(`.sample[data-id="${t.id}"]`).click()
      assert.equal(await find('#details h2').textContent(), t.title)
      assert.equal(await find('#details tbody tr').count(), t.rows.length)
      assert.deepEqual(await find('td:last-child').evaluateAll(nodes => nodes.map(n => n.firstChild.data.replace(/^\+/, ''))),
        t.rows.map(r => r.amount))
      await measure(page, log)
      log.details++
      if (t.id === '01' || t.id === '25') await capture(page, log, t.ok ? 'detail' : 'blocked')
      if (t.ok) {
        await find('#preview').click()
        assert.equal((await find('#content pre').textContent()).replaceAll('\r\n', '\n'), t.csv.replaceAll('\r\n', '\n'))
        assert.equal(decodeURIComponent((await find('[download]').getAttribute('href')).split(',')[1]), t.csv)
        log.previews++
        await measure(page, log)
        if (t.id === '16') {
          await capture(page, log, 'preview')
          const pending = page.waitForEvent('download')
          await find('[download]').click()
          const download = await pending
          assert.equal(fs.readFileSync(await download.path(), 'utf8'), t.csv)
          await download.delete()
          log.downloads++
        }
        await find('#entries').click()
        assert.equal(await find('tbody tr').count(), t.rows.length)
      } else {
        assert.equal(await find('#preview,[download]').count(), 0)
        assert(await find('.notice').isVisible())
        log.blocked++
      }
      if (width < 900) await find('.back').click()
    }
  }
  await filter('All')
  await count(25)
  assert.deepEqual([log.details, log.previews, log.blocked, log.downloads], [25, 20, 5, 1])
}

async function run() {
  const active = execFileSync('ps', ['-ax', '-o', 'command='], { encoding: 'utf8' })
  const flag = '--bench-session=' + session
  assert(!active.split('\n').some(line => /[Cc]hrom/.test(line) && line.includes(flag)), 'Session already exists')
  const server = http.createServer((req, res) => {
    if (req.url !== '/dashboard.html') return res.writeHead(404).end()
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end(fs.readFileSync(html))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const port = server.address().port
  const local = 'http://127.0.0.1:' + port + '/dashboard.html'
  let browser, context
  try {
    const args = [flag, '--disable-background-networking']
    if (process.platform === 'darwin') args.push('--use-angle=metal')
    browser = await chromium.launch({ headless: true, args })
    record.chromium = browser.version()
    context = await browser.newContext({ locale: 'en-US', deviceScaleFactor: 1, serviceWorkers: 'block' })
    context.setDefaultTimeout(5000)
    await context.route('**/*', route => {
      const url = route.request().url()
      if (url === local || url === pathToFileURL(html).href) return route.continue()
      record.outside.push(new URL(url).protocol)
      return route.abort()
    })
    const page = await context.newPage()
    page.on('console', m => record.console.push(m.type()))
    page.on('pageerror', e => record.errors.push(e.message))
    assert.equal((await page.goto(local)).status(), 200)
    assert.equal(await page.locator('.sample').count(), 25)
    await context.setOffline(true)
    page.on('request', r => {
      if (!r.url().startsWith('file:')) record.offlineRequests.push(new URL(r.url()).protocol)
    })
    await verify(page, 375, 812)
    await verify(page, 1440, 900)
    for (const key of ['outside', 'errors', 'console', 'offlineRequests']) assert.deepEqual(record[key], [])
  } finally {
    try {
      try { await context?.close() } finally { await browser?.close() }
    } finally {
      await new Promise(resolve => server.close(resolve))
      const socket = net.connect(port, '127.0.0.1')
      record.afterClose = await new Promise(resolve => {
        socket.once('error', e => resolve(e.code))
        socket.once('connect', () => resolve('CONNECTED'))
      })
      socket.destroy()
      record.port = port
      record.browserClosed = browser ? !browser.isConnected() : null
      console.log(JSON.stringify(record))
      assert.equal(record.afterClose, 'ECONNREFUSED')
      assert(record.browserClosed)
    }
  }
  fs.writeFileSync(evidence('browser.json'), JSON.stringify(record, null, 2) + '\n')
}

run().catch(e => { console.error(e); process.exitCode = 1 })
