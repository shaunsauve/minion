// Drive E15.16's page flow: see the registered daemon stopped, start it, see it running on
// its port, stop it, see it stopped and still listed.
//
// It records what the UI said. Whether a process exists, where its cwd is and what its
// argv holds are the shell wrapper's questions, asked of `ps`.
//
// usage: node _shared/console-servers-drive.mjs <base-url> <out-dir> <daemon-id>

import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

// TWO PHASES, because the shell asks `ps` its questions and `ps` can only answer them
// while the process is alive. A single pass that started and stopped the daemon left the
// wrapper checking the process table after the drive had already killed it — the check
// then failed for a reason that had nothing to do with what it tests. Phase 1 leaves the
// daemon RUNNING and exits; the wrapper looks; phase 2 stops it and finishes the flow.
const [base, out, daemonId, phase = 'all'] = process.argv.slice(2)
if (!base || !out || !daemonId) {
  console.error('usage: node _shared/console-servers-drive.mjs <base-url> <out-dir> <daemon-id> [start|finish]')
  process.exit(64)
}

let chromium
try { ({ chromium } = await import('playwright')) } catch {
  console.error('playwright is not importable from here — the L0 rung is unavailable, not failed')
  process.exit(3)
}

mkdirSync(out, { recursive: true })
const browser = await chromium.launch({ headless: true })
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })
const page = await ctx.newPage()
const noise = []
page.on('console', (m) => noise.push(`${m.type()}: ${m.text()}`))
page.on('pageerror', (e) => noise.push(`pageerror: ${e.message}`))
page.on('requestfailed', (r) => noise.push(`requestfailed: ${r.url()} ${r.failure()?.errorText}`))

// Phase 2 reads what phase 1 wrote and adds to it, so one drive.json describes the whole
// flow however many processes produced it.
let record = {}
if (phase === 'finish') {
  try {
    const fs = await import('node:fs')
    record = JSON.parse(fs.readFileSync(join(out, 'drive.json'), 'utf8'))
  } catch { record = {} }
}
const row = () => page.locator('.ic-row[data-daemon]').filter({ hasText: daemonId }).first()
const rowState = async () => (await row().getAttribute('data-state'))
const act = async (verb) => {
  await page.locator('[data-form="daemon"] button', { hasText: new RegExp(`^${verb}$`) }).first().click()
  await page.waitForTimeout(1800)
}

await page.goto(base, { waitUntil: 'load' })
await page.waitForSelector('.ic-health .ic-health-value')
await page.locator('.ic-nav-item[data-domain="servers"]').click()
await page.waitForTimeout(900)

if (phase === 'finish') {
  // Pick the row back up where phase 1 left it: running, selected, port allocated.
  await row().click()
  await page.waitForTimeout(400)
}

// 1. registered, listed, and NOT running
if (phase !== 'finish') {
record.registeredRow = (await row().innerText()).replace(/\s+/g, ' ')
record.registeredState = await rowState()
record.portBeforeStart = await row().evaluate((r) => r.children[3].textContent)
await row().click()
await page.waitForTimeout(400)
record.detailBeforeStart = await page.locator('.ic-detail').innerText()
// A link to a port nothing is listening on is an error the operator did not make.
record.openLinkBeforeStart = await page.locator('[data-form="daemon"] a.ic-button').count()
await page.screenshot({ path: join(out, '50-registered-stopped.png') })

// 2. start
await act('start')
record.startStatus = await page.locator('.ic-status').innerText()
record.runningState = await rowState()
record.runningRow = (await row().innerText()).replace(/\s+/g, ' ')
record.portAfterStart = await row().evaluate((r) => r.children[3].textContent)
record.openLinkWhenRunning = await page.locator('[data-form="daemon"] a.ic-button').count()
record.openLinkHref = record.openLinkWhenRunning > 0
  ? await page.locator('[data-form="daemon"] a.ic-button').getAttribute('href') : ''
record.logWhenRunning = await page.locator('[data-form="daemon-log"] pre').innerText()
await page.screenshot({ path: join(out, '51-running.png') })
}

if (phase === 'start') {
  await ctx.close()
  await browser.close()
  writeFileSync(join(out, 'drive.json'), JSON.stringify(record, null, 1) + '\n')
  console.log('phase 1: the daemon is running and left running')
  process.exit(0)
}

// 3. stop — still listed, still carrying its port
await act('stop')
record.stopStatus = await page.locator('.ic-status').innerText()
record.stoppedState = await rowState()
record.stillListed = await row().count()
record.portAfterStop = await row().evaluate((r) => r.children[3].textContent)
record.openLinkAfterStop = await page.locator('[data-form="daemon"] a.ic-button').count()
await page.screenshot({ path: join(out, '52-stopped-again.png') })

// 4. the unparseable recipe keeps its row and says why
const broken = page.locator('.ic-row[data-state="invalid"]')
record.invalidRows = await broken.count()
if (record.invalidRows > 0) {
  await broken.first().click()
  await page.waitForTimeout(300)
  record.invalidDetail = await page.locator('.ic-detail').innerText()
  await page.screenshot({ path: join(out, '53-invalid-recipe.png') })
}

await ctx.close()
await browser.close()
writeFileSync(join(out, 'drive.json'), JSON.stringify(record, null, 1) + '\n')
writeFileSync(join(out, 'console-messages.txt'), noise.join('\n') + '\n')
const errors = noise.filter((n) => n.startsWith('pageerror') || n.startsWith('requestfailed'))
if (errors.length > 0) {
  console.error(`the page reported ${errors.length}:`)
  for (const e of errors) console.error(`  ${e}`)
  process.exit(2)
}
console.log('drove the servers flow; evidence in drive.json')
