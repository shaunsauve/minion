// Drive E15.24's flow: open Usage, read the counted numbers, and read them again after
// more use so the counter is shown to MOVE rather than merely to exist.
//
// usage: node _shared/console-usage-drive.mjs <base-url> <out-dir>

import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const [base, out] = process.argv.slice(2)
if (!base || !out) {
  console.error('usage: node _shared/console-usage-drive.mjs <base-url> <out-dir>')
  process.exit(64)
}

let chromium
try {
  ({ chromium } = await import('playwright'))
} catch {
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

const record = {}
const openUsage = async () => {
  await page.locator('.ic-nav-item[data-domain="usage"]').click()
  await page.waitForTimeout(800)
}

await page.goto(base, { waitUntil: 'load' })
await page.waitForSelector('.ic-health .ic-health-value')
await openUsage()

record.navState = await page.locator('.ic-nav-item[data-domain="usage"]').innerText()
record.bodyText = await page.locator('.ic-domain-body').innerText()
// Read from DATA ATTRIBUTES, not from rendered text. The first version matched a regex
// against innerText; the layout gained column heads and every number read -1, which is a
// harness that fails when the page changes wording rather than when it changes behaviour.
record.platformRows = await page.locator('[data-form="usage-platforms"] .ic-row[data-platform]').evaluateAll(
  (rows) => rows.map((r) => ({
    platform: r.dataset.platform,
    sends: Number(r.dataset.sent),
    delivered: Number(r.dataset.delivered),
    fires: Number(r.dataset.fires),
    // A STRING: the cell says `n/a` now, and Number('n/a') is NaN, which serialises to
    // null and reads as "the harness could not see it" rather than "the page said n/a".
    reads: r.dataset.reads,
    readsServerWide: Number(r.dataset.readsServerWide),
    reported: r.dataset.reported,
  })))
record.partsShown = await page.locator('[data-form="usage-parts"]').innerText()
record.orphanLine = await page.locator('[data-form="usage-platforms"] p', { hasText: 'in no row above' }).count() > 0
  ? await page.locator('[data-form="usage-platforms"] p', { hasText: 'in no row above' }).innerText()
  : ''
// The header must sit over its own columns. Measured, because the first fix put the grid
// on the data rows only and `ch` meant two different widths at two font sizes.
record.headAligned = await page.evaluate(() => {
  const head = document.querySelector('[data-form="usage-platforms"] .ic-usage-head')
  const row = document.querySelector('[data-form="usage-platforms"] .ic-row[data-platform]')
  if (head === null || row === null) return null
  const rights = (el) => [...el.children].map((c) => Math.round(c.getBoundingClientRect().right))
  const a = rights(head); const b = rights(row)
  return a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) <= 1)
})
record.partRows = await page.locator('[data-form="usage-parts"] .ic-row[data-part]').evaluateAll(
  (rows) => rows.map((r) => ({ part: r.dataset.part, total: r.dataset.total })))
record.partSources = record.partsShown
// The "what was counted" panel, which carries both senses of not-attributed.
record.nonPlatform = await page.locator('[data-form="usage-reads"]').innerText()
record.rowHasReads = await page.locator('[data-form="usage-platforms"] .ic-row[data-platform] .ic-usage-cell').count() >= 4
record.readsBefore = await page.locator('[data-form="usage-reads"] [data-reads]').evaluate(
  (e) => Number(e.dataset.reads))
// FULL PAGE, and the per-part panel measured as in-frame. The viewport shot cut the panel
// off at the fold, so the fix to the gate's own table was unphotographed — and the
// perceptual channel judges pixels, not sidecars.
await page.screenshot({ path: join(out, '40-usage.png'), fullPage: true })
// A dedicated frame with the panel scrolled into view, and the measurement taken AFTER
// the scroll — the question is whether a capture exists that shows it, not whether it
// happens to fit above the fold on first paint.
await page.locator('[data-form="usage-parts"]').scrollIntoViewIfNeeded()
await page.waitForTimeout(250)
record.partsPanelInFrame = await page.locator('[data-form="usage-parts"]').evaluate((el) => {
  const r = el.getBoundingClientRect()
  return r.top >= -1 && r.bottom <= window.innerHeight + 1
})
await page.screenshot({ path: join(out, '40b-usage-parts.png') })

// Use the page some more, then re-read. A counter that is present but constant is not a
// counter, and nothing here would have noticed.
for (const domain of ['sessions', 'board', 'worktrees', 'home']) {
  await page.locator(`.ic-nav-item[data-domain="${domain}"]`).click()
  await page.waitForTimeout(400)
}
await openUsage()
record.bodyAfter = await page.locator('.ic-domain-body').innerText()
record.readsAfter = await page.locator('[data-form="usage-reads"] [data-reads]').evaluate(
  (e) => Number(e.dataset.reads))
record.partsAfter = await page.locator('[data-form="usage-parts"]').innerText()
await page.screenshot({ path: join(out, '41-usage-after-use.png'), fullPage: true })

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
console.log('drove the usage flow; evidence in drive.json')
