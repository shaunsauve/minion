// Drive E15.21's flow: open Apocrypha, read the filename and first heading for a project
// that has files, and the empty statement for a project that has no key.
//
// It records what the UI said. Whether the heading text actually matches the file on disk
// is the shell wrapper's question.
//
// usage: node _shared/console-apocrypha-drive.mjs <base-url> <out-dir> <with-files> <no-files> <no-key>

import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const [base, out, withFiles, noFiles, noKey] = process.argv.slice(2)
if (!base || !out || !withFiles || !noFiles || !noKey) {
  console.error('usage: node _shared/console-apocrypha-drive.mjs <base-url> <out-dir> <with-files> <no-files> <no-key>')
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

const record = {}
const group = (name) => page.locator('.ic-apocrypha-group').filter({ hasText: name }).first()

await page.goto(base, { waitUntil: 'load' })
await page.waitForSelector('.ic-health .ic-health-value')
await page.locator('.ic-nav-item[data-domain="apocrypha"]').click()
await page.waitForSelector('.ic-row[data-file$="::alpha.md"]')
await page.waitForSelector('.ic-row[data-file$="::beta.md"]')
await page.waitForTimeout(400)

record.groupNames = await page.locator('.ic-apocrypha-group .ic-pane-head').allInnerTexts()
record.headingAlpha = await page.locator('.ic-row[data-file$="::alpha.md"] .ic-row-rest').innerText()
record.headingBeta = await page.locator('.ic-row[data-file$="::beta.md"] .ic-row-rest').innerText()
record.noKeyText = await group(noKey).innerText()
record.noFilesText = await group(noFiles).innerText()
await page.screenshot({ path: join(out, '70-apocrypha-grouped.png'), fullPage: true })

await page.locator('.ic-row[data-file$="::alpha.md"]').click()
await page.waitForTimeout(500)
record.openedAlphaContent = await page.locator('.ic-detail textarea[name="content"]').inputValue()
await page.screenshot({ path: join(out, '71-apocrypha-opened.png') })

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
console.log('drove the apocrypha flow; evidence in drive.json')
