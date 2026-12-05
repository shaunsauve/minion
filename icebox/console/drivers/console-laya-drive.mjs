// Drive E15.22's flow: open Laya, read activity/config/behavior, save `propose` on one
// ticked decision type, and confirm the locked controls are still locked after the save.
//
// It records what the UI said. Whether the saved behavior actually changes the next
// recorded decision is the shell wrapper's question, checked directly against the server.
//
// usage: node minion-watch/console/drivers/console-laya-drive.mjs <base-url> <out-dir> <type-to-tick>

import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { openPage, pageErrors } from '../../../_shared/harness-rung.mjs'

const [base, out, typeToTick] = process.argv.slice(2)
if (!base || !out || !typeToTick) {
  console.error('usage: node minion-watch/console/drivers/console-laya-drive.mjs <base-url> <out-dir> <type-to-tick>')
  process.exit(64)
}

// THE CAPTURE RUNG IS DECLARED, NOT TYPED HERE: engine, headless, viewport and the page's
// own complaint log all come from `.agents.json` -> harness, and the rung is probed on every
// run (`_shared/harness-rung.mjs`). A missing engine exits 3 from there — unavailable, not
// failed.
mkdirSync(out, { recursive: true })
const { browser, ctx, page, noise } = await openPage()

const record = {}

// THE SETTLEMENT OF EVERY READING THIS DRIVER TAKES, declared once, here.
//   world — the reading was taken from OUTSIDE the console: the server's own answer, a file
//           on disk, the machine, a real process.
//   page  — the reading is the console's own word or its pixels.
//   self  — the driver INVENTED it: a prompt it sent, a name it chose. It is an input to a
//           check, not evidence, and it is neither the world's nor the page's.
//
// This suite's WRAPPER turns these readings into claims, and the wrapper is outside the
// population `minion-watch/console/drivers/console-claim-settlement.py` reads — so the check REPORTS these
// readings rather than judging the suite on them. A suite whose wrapper settles its claim
// against tmux, git or the file on disk is NOT a suite that rests on the page's word; it is
// a suite whose DRIVER brings the page's word and whose WRAPPER brings the witness.
const READING_KINDS = {
  afterSave: 'page',
  beforeSave: 'page',
}

await page.goto(base, { waitUntil: 'load' })
await page.waitForSelector('.ic-health .ic-health-value')
await page.locator('.ic-nav-item[data-domain="laya"]').click()
await page.waitForTimeout(300)

record.beforeSave = await page.locator('.ic-domain-body').innerText()
await page.screenshot({ path: join(out, '100-laya-before.png'), fullPage: true })

await page.locator('[data-form="laya-behavior"] select[name="mode"]').selectOption('propose')
const cb = page.locator('[data-form="laya-behavior"] label.ic-field').filter({ hasText: typeToTick }).locator('input[type="checkbox"]')
await cb.check()
const [resp] = await Promise.all([
  page.waitForResponse((r) => r.url().endsWith('/laya') && r.request().method() === 'POST', { timeout: 10000 }),
  page.locator('[data-form="laya-behavior"] button').filter({ hasText: 'save behavior' }).click(),
])
if (!resp.ok()) console.error(`save behavior got HTTP ${resp.status()}: ${await resp.text()}`)
await page.waitForTimeout(300)

record.afterSave = await page.locator('.ic-domain-body').innerText()
await page.screenshot({ path: join(out, '101-laya-after.png'), fullPage: true })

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
console.log('drove the laya flow; evidence in drive.json')
