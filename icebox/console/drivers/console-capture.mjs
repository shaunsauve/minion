// Still captures of the console flow, for the L0 verdict E15.25 and every later
// console part close on.
//
// WHY A SCRIPT IN THE REPO RATHER THAN A ONE-OFF: the verdict is re-read, and a
// capture nobody can reproduce byte-for-byte cannot be re-judged. The viewport, the
// scale factor and the wait are the measurement regime; they live here so a later
// pass is comparing the same thing.
//
// The browser is the `testing` class in _shared/browser.md: anonymous by
// construction — no profile, no storage state, headless. It never attaches to the
// operator's own session, so what is on screen is the product rather than somebody's
// logged-in state. Nothing is installed: this uses the playwright already present,
// and exits 3 saying so when it is absent, because an absent rung is data.
//
// usage: node _shared/console-capture.mjs <base-url> <out-dir>
// exit:  0 every shot taken · 2 the page reported an error · 3 no playwright

import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const base = process.argv[2]
const out = process.argv[3]
if (!base || !out) {
  console.error('usage: node _shared/console-capture.mjs <base-url> <out-dir>')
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

const WIDE = { width: 1440, height: 900 }
// Under 800, which is the number E15.25 states. 760 rather than 799 so the shot is
// unmistakably on the narrow side of the boundary.
const NARROW = { width: 760, height: 900 }

const browser = await chromium.launch({ headless: true })
const noise = []

async function session(viewport) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2 })
  const page = await ctx.newPage()
  page.on('console', (m) => noise.push(`${m.type()}: ${m.text()}`))
  page.on('pageerror', (e) => noise.push(`pageerror: ${e.message}`))
  page.on('requestfailed', (r) => noise.push(`requestfailed: ${r.url()} ${r.failure()?.errorText}`))
  await page.goto(base, { waitUntil: 'load' })
  // The shell's first paint is after /health and /projects answer. Waiting on the
  // health readout rather than a timeout is what keeps the shot deterministic.
  await page.waitForSelector('.ic-health .ic-health-value', { timeout: 10000 })
  return { ctx, page }
}

const shots = []

async function shot(page, name) {
  const file = join(out, name)
  await page.screenshot({ path: file })
  shots.push(name)
}

// 1. Open the console, and read the health pid.
{
  const { ctx, page } = await session(WIDE)
  await shot(page, '01-open.png')
  const health = await page.locator('.ic-health').innerText()
  writeFileSync(join(out, 'health.txt'), health + '\n')
  await page.locator('.ic-topbar').screenshot({ path: join(out, '02-health.png') })
  shots.push('02-health.png')

  // 2. Open each domain the part says is unavailable and read its reason. All four,
  // not just Servers: the DONE line names four, and a verdict read off one example is
  // a claim about the other three that nothing measured.
  const reasons = []
  for (const name of ['Servers', 'Schedule', 'Connectors', 'Usage']) {
    await page.getByRole('button', { name, exact: true }).click()
    await page.waitForSelector('.ic-unavailable')
    await shot(page, `03-unavailable-${name.toLowerCase()}.png`)
    reasons.push(`${name}\n${await page.locator('.ic-unavailable').innerText()}\n`)
  }
  writeFileSync(join(out, 'unavailable-reasons.txt'), reasons.join('\n'))

  // Back on Servers for the shot the flow in PROVEN BY names.
  await page.getByRole('button', { name: 'Servers', exact: true }).click()
  await page.waitForSelector('.ic-unavailable')
  await shot(page, '03-servers.png')

  // The nav is a vertical column here, which is the thing the narrow shot changes.
  const navBox = await page.locator('.ic-nav').boundingBox()
  writeFileSync(join(out, 'nav-wide.json'), JSON.stringify(navBox) + '\n')
  await ctx.close()
}

// 3. Narrow, under 800: the nav is one row and the detail sits under the list.
{
  const { ctx, page } = await session(NARROW)
  await page.getByRole('button', { name: 'Sessions' }).click()
  await page.waitForTimeout(250)
  await shot(page, '04-narrow.png')
  const navBox = await page.locator('.ic-nav').boundingBox()
  const listBox = await page.locator('.ic-domain').first().boundingBox()
  const detailBox = await page.locator('.ic-detail').boundingBox()
  writeFileSync(join(out, 'narrow-boxes.json'), JSON.stringify({ navBox, listBox, detailBox }, null, 1) + '\n')
  await ctx.close()
}

await browser.close()
writeFileSync(join(out, 'console-messages.txt'), noise.join('\n') + '\n')

const errors = noise.filter((n) => n.startsWith('pageerror') || n.startsWith('error') || n.startsWith('requestfailed'))
console.log(`shots: ${shots.join(' ')}`)
if (errors.length > 0) {
  console.error(`the page reported ${errors.length}:`)
  for (const e of errors) console.error(`  ${e}`)
  process.exit(2)
}
console.log('no page error, no failed request')
