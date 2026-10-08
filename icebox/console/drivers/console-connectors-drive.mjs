// Drive E15.20's flow: open Connectors, establish two logins through the real form (not a
// backdoor route — § Connectors: "Establish ... are the operator's actions, done once, at
// the browser"), read back both labels with their states, open one's detail, and replace
// its secret.
//
// It records what the UI said. Whether the secret the operator typed ever reaches a server
// response is the shell wrapper's question, checked against curl and the raw HTTP bodies
// directly — not something this driver can prove from inside the page.
//
// usage: node _shared/console-connectors-drive.mjs <base-url> <out-dir> <secretA> <secretB>

import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const [base, out, secretA, secretB] = process.argv.slice(2)
if (!base || !out || !secretA || !secretB) {
  console.error('usage: node _shared/console-connectors-drive.mjs <base-url> <out-dir> <secretA> <secretB>')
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
const errors = noise.filter((n) => n.startsWith('pageerror') || n.startsWith('requestfailed'))
if (errors.length > 0) {
  console.error(`the page reported ${errors.length}:`)
  for (const e of errors) console.error(`  ${e}`)
  process.exit(2)
}
console.log('drove the connectors flow; evidence in drive.json')
