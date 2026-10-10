// Drive E15.21's flow: open Apocrypha, read the filename and first heading for a project
// that has files, and the empty statement for a project that has no key.
//
// It records what the UI said. Whether the heading text actually matches the file on disk
// is the shell wrapper's question.
//
// usage: node _shared/console-apocrypha-drive.mjs <base-url> <out-dir> <with-files> <no-files> <no-key>

import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { openPage, pageErrors } from './harness-rung.mjs'

const [base, out, withFiles, noFiles, noKey] = process.argv.slice(2)
if (!base || !out || !withFiles || !noFiles || !noKey) {
  console.error('usage: node _shared/console-apocrypha-drive.mjs <base-url> <out-dir> <with-files> <no-files> <no-key>')
  process.exit(64)
}

// THE CAPTURE RUNG IS DECLARED, NOT TYPED HERE: engine, headless, viewport and the page's
// own complaint log all come from `.agents.json` -> harness, and the rung is probed on every
// run (`_shared/harness-rung.mjs`). A missing engine exits 3 from there — unavailable, not
// failed.
mkdirSync(out, { recursive: true })
const { browser, ctx, page, noise } = await openPage()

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
const errors = pageErrors(noise)
if (errors.length > 0) {
  console.error(`the page reported ${errors.length}:`)
  for (const e of errors) console.error(`  ${e}`)
  process.exit(2)
}
console.log('drove the apocrypha flow; evidence in drive.json')
