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
record.platformRows = await page.locator('[data-form="usage-platforms"] .ic-row').evaluateAll(
  (rows) => rows.map((r) => ({
    platform: r.dataset.platform,
    text: r.innerText.replace(/\s+/g, ' '),
    sends: Number((r.innerText.match(/counted here: (\d+) send/) ?? [])[1] ?? -1),
    reported: r.querySelector('.ic-reported')?.textContent ?? '',
  })))
record.partsShown = await page.locator('[data-form="usage-parts"]').innerText()
record.readsBefore = Number((record.bodyText.match(/total\s+(\d+)/) ?? [])[1] ?? -1)
await page.screenshot({ path: join(out, '40-usage.png') })

// Use the page some more, then re-read. A counter that is present but constant is not a
// counter, and nothing here would have noticed.
for (const domain of ['sessions', 'board', 'worktrees', 'home']) {
  await page.locator(`.ic-nav-item[data-domain="${domain}"]`).click()
  await page.waitForTimeout(400)
}
await openUsage()
record.bodyAfter = await page.locator('.ic-domain-body').innerText()
record.readsAfter = Number((record.bodyAfter.match(/total\s+(\d+)/) ?? [])[1] ?? -1)
record.partsAfter = await page.locator('[data-form="usage-parts"]').innerText()
await page.screenshot({ path: join(out, '41-usage-after-use.png') })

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
