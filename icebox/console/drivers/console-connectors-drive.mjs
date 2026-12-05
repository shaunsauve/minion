// Drive E15.20's flow: open Connectors, establish two logins through the real form (not a
// backdoor route — § Connectors: "Establish ... are the operator's actions, done once, at
// the browser"), read back both labels with their states, open one's detail, and replace
// its secret.
//
// It records what the UI said. Whether the secret the operator typed ever reaches a server
// response is the shell wrapper's question, checked against curl and the raw HTTP bodies
// directly — not something this driver can prove from inside the page.
//
// usage: node minion-watch/console/drivers/console-connectors-drive.mjs <base-url> <out-dir> <secretA> <secretB>

import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { openPage, pageErrors } from '../../../_shared/harness-rung.mjs'

const [base, out, secretA, secretB] = process.argv.slice(2)
if (!base || !out || !secretA || !secretB) {
  console.error('usage: node minion-watch/console/drivers/console-connectors-drive.mjs <base-url> <out-dir> <secretA> <secretB>')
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
  detailAfterReplace: 'page',
  detailBeforeReplace: 'page',
  labels: 'page',
  pageText: 'page',
  pageTextAfterReplace: 'page',
  platforms: 'page',
  rowCount: 'page',
  states: 'page',
}

async function establish(platform, label, secret) {
  await page.locator('[data-form="connector-establish"] input[name="platform"]').fill(platform)
  await page.locator('[data-form="connector-establish"] input[name="label"]').fill(label)
  await page.locator('[data-form="connector-establish"] input[name="secret"]').fill(secret)
  await page.locator('[data-form="connector-establish"] button').click()
  await page.locator('.ic-row.ic-connector').filter({ hasText: label }).first().waitFor()
}

await page.goto(base, { waitUntil: 'load' })
await page.waitForSelector('.ic-health .ic-health-value')
await page.locator('.ic-nav-item[data-domain="connectors"]').click()

await establish('facebook', 'work', secretA)
await establish('facebook', 'personal', secretB)
await page.waitForTimeout(300)

record.rowCount = await page.locator('.ic-row.ic-connector').count()
record.labels = await page.locator('.ic-row.ic-connector .ic-id').allInnerTexts()
record.platforms = await page.locator('.ic-row.ic-connector .ic-row-meta').allInnerTexts()
record.states = await page.locator('.ic-row.ic-connector .ic-connector-state').allInnerTexts()
// The whole page's rendered text, scanned for either secret — the one on-screen check that
// does not depend on knowing which element it would land in if the bug actually shipped.
record.pageText = await page.locator('body').innerText()
await page.screenshot({ path: join(out, '80-connectors-list.png'), fullPage: true })

// Open the 'work' row and read its detail.
await page.locator('.ic-row.ic-connector').filter({ hasText: 'work' }).first().click()
await page.waitForTimeout(300)
record.detailBeforeReplace = await page.locator('.ic-detail').innerText()

// Replace its secret through the form, same as establish — never a direct call.
const newSecret = secretA + '-REPLACED'
await page.locator('[data-form="connector-replace"] input[name="secret"]').fill(newSecret)
await page.locator('[data-form="connector-replace"] button').click()
await page.waitForTimeout(300)
record.detailAfterReplace = await page.locator('.ic-detail').innerText()
record.pageTextAfterReplace = await page.locator('body').innerText()
await page.screenshot({ path: join(out, '81-connectors-detail.png'), fullPage: true })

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
console.log('drove the connectors flow; evidence in drive.json')
