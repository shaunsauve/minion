// Drive E18.1's Setup flow: the state five domains fall back to when the server has nothing
// registered, and the Setup domain itself.
//
// WHY ALL FIVE AND NOT ONE. `showsSetup()` covers board, sessions, worktrees, apocrypha and
// schedule — `docs/DESIGN.md` § Shell's own set, with servers deliberately excluded because a
// daemon a skill registered needs no project. E15.25's L0 verdict captured two of the five and
// recorded the other three as unjudged. Five domains sharing one fallback either say the same
// thing or they do not, and that is only answerable by looking at all five.
//
// usage: node _shared/console-setup-drive.mjs <base-url> <out-dir>

import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const [base, out] = process.argv.slice(2)
if (!base || !out) {
  console.error('usage: node _shared/console-setup-drive.mjs <base-url> <out-dir>')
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
page.on('requestfailed', (r) => noise.push(`requestfailed: ${r.url()}`))

const record = { fallback: {} }

// The setup fallback is rendered synchronously from state the shell already holds — there is no
// per-domain read to wait on, which is why this waits for the body to carry text rather than for
// a response. A fixed sleep would be a guess about a render that has already happened.
async function bodyText() {
  await page.waitForFunction(
    () => (document.querySelector('.ic-pane, .ic-domain, main')?.textContent || '').trim().length > 0,
    null, { timeout: 15000 }).catch(() => {})
  return await page.evaluate(() => {
    const el = document.querySelector('.ic-domain') || document.querySelector('main') || document.body
    return (el.textContent || '').replace(/\s+/g, ' ').trim()
  })
}

await page.goto(base, { waitUntil: 'domcontentloaded' })
await page.waitForTimeout(700)
record.navEntries = await page.locator('.ic-nav-item').allInnerTexts()

// 1. The Setup domain itself: the explanation, the roots field, and managed as its OWN list.
await page.locator('.ic-nav-item[data-domain="setup"]').click()
record.setupText = await bodyText()
record.setupFields = await page.locator('input, textarea').evaluateAll(
  (els) => els.map((e) => ({ name: e.getAttribute('name'), placeholder: e.getAttribute('placeholder') })))
record.setupLabels = await page.locator('.ic-pane-head, .ic-field-label').allInnerTexts()
await page.screenshot({ path: join(out, '95-setup.png'), fullPage: true })

// 2. All five domains that fall back to it. Captured in § Shell's own order so the frames can be
//    compared against each other: five screens claiming one condition must claim it identically.
for (const d of ['board', 'sessions', 'worktrees', 'apocrypha', 'schedule']) {
  await page.locator(`.ic-nav-item[data-domain="${d}"]`).click()
  const text = await bodyText()
  record.fallback[d] = text
  await page.screenshot({ path: join(out, `96-fallback-${d}.png`), fullPage: true })
}

// 3. Sessions specifically: § Setup says an empty managed list is named ON the Sessions screen as
//    the reason its list is empty. That is a different sentence from the generic fallback, and
//    the only way to tell them apart is to read the screen.
await page.locator('.ic-nav-item[data-domain="sessions"]').click()
record.sessionsText = await bodyText()
await page.screenshot({ path: join(out, '97-sessions-empty-managed.png'), fullPage: true })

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
console.log('drove the setup flow across all five fallback domains; evidence in drive.json')
