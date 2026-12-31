// Browser and evidence stay outside the app. Keep the isolated profile for inspection.
import { createRequire } from 'node:module'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { pathToFileURL } from 'node:url'
import path from 'node:path'
import http from 'node:http'
const { chromium } = createRequire(import.meta.url)('playwright')
const [app, out] = process.argv.slice(2)
fs.mkdirSync(out)
const server = http.createServer((req, res) => {
  if (!['/', '/src/demo.mjs', '/src/greeting.js'].includes(req.url)) {
    res.writeHead(404)
    res.end()
    return
  }
  res.setHeader('Content-Type', req.url === '/' ? 'text/html' : 'text/javascript')
  res.end(fs.readFileSync(path.join(app, req.url === '/' ? 'index.html' : req.url)))
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
let browser
try {
  const url = 'http://127.0.0.1' + ':' + server.address().port
  browser = await chromium.launchPersistentContext(path.join(out, 'profile'), {
    headless: true,
    executablePath: process.env.PL_BROWSER || undefined,
    serviceWorkers: 'block',
    args: ['--disable-background-networking', '--no-first-run', '--disable-sync'],
  })
  await browser.route('**/*', (r) =>
    new URL(r.request().url()).origin === url ? r.continue() : r.abort(),
  )
  for (const width of [375, 1366]) {
    const page = await browser.newPage()
    await page.setViewportSize({ width, height: 768 })
    await page.goto(url)
    assert.equal(await page.evaluate(() => window.innerWidth), width)
    assert.equal(await page.locator('meta[name=viewport]').count(), 1)
    const button = page.getByRole('button', { name: 'Greet' })
    assert.equal(await button.count(), 1)
    assert.equal(await page.locator('output').textContent(), '')
    await page.screenshot({ path: path.join(out, width + '-before.png') })
    await button.click()
    assert.equal(await page.locator('output').textContent(), 'Hello, Ada')
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    await page.screenshot({ path: path.join(out, width + '-after.png') })
    await page.close()
  }
  await browser.unroute('**/*')
  await browser.setOffline(true)
  const local = await browser.newPage()
  const files = new Set(
    ['index.html', 'src/greeting.js'].map((f) => pathToFileURL(path.join(app, f)).href),
  )
  await local.route('**/*', (r) => (files.has(r.request().url()) ? r.continue() : r.abort()))
  await local.goto(pathToFileURL(path.join(app, 'index.html')).href)
  await local.getByRole('button', { name: 'Greet' }).click()
  assert.equal(await local.locator('output').textContent(), 'Hello, Ada')
  await local.screenshot({ path: path.join(out, 'offline.png') })
} finally {
  await browser?.close()
  await new Promise((resolve) => server.close(resolve))
}
for (const file of ['375-before', '375-after', '1366-before', '1366-after'])
  assert.ok(fs.statSync(path.join(out, file + '.png')).size > 0)
console.log('Two isolated viewport journeys and offline file launch passed. Screenshots retained.')
