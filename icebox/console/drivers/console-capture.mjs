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
// exit:  0 every shot taken and nothing clipped · 2 the page reported an error, or
//         something was cut off or off screen · 3 no playwright

import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { openPage, openPageIn } from './harness-rung.mjs'

const base = process.argv[2]
const out = process.argv[3]
if (!base || !out) {
  console.error('usage: node _shared/console-capture.mjs <base-url> <out-dir>')
  process.exit(64)
}

mkdirSync(out, { recursive: true })

// THE WIDE SHOT IS THE DECLARED VIEWPORT, so there is no number for it here —
// `session()` with no argument takes `.agents.json` -> harness.viewport. NARROW is this
// file's own subject and so is stated: it has to be under 800, which is the number E15.25
// states, and 760 rather than 799 puts the shot unmistakably on the narrow side.
const NARROW = { width: 760, height: 900 }

const noise = []
let browser = null

// ONE BROWSER, TWO CONTEXTS. The first session opens the browser on the declared rung and the
// second reuses it: two launches would be two processes, and a reader could not tell the wide
// and narrow frames came from one run — the evidence-integrity defect that sank E15.17's first
// verdict.
async function session(viewport) {
  const opts = viewport ? { viewport } : {}
  const opened = browser === null ? await openPage(opts) : await openPageIn(browser, opts)
  browser = opened.browser
  const { ctx, page } = opened
  // One list for both sessions' complaints: the driver writes a single console-messages.txt.
  for (const n of opened.noise) noise.push(n)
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
// Nothing may leave the screen or be cut to fit. This is measured on every capture
// rather than left to the eye, because it is exactly what the eye missed once: at 760
// the nav dropped the Usage domain off the viewport and the health bar truncated its
// last part id to a bare "E15". "They stay in the nav" and "an id is always the full
// string" are both unconditional in docs/DESIGN.md, so a shot taken over a clipped
// page is evidence of nothing.
const clipping = []

async function checkNothingIsCut(page, label) {
  const found = await page.evaluate(() => {
    const overflows = (e) => e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1
    const problems = []
    const vw = window.innerWidth
    const vh = window.innerHeight
    for (const item of document.querySelectorAll('.ic-nav-item')) {
      const r = item.getBoundingClientRect()
      if (r.right > vw + 0.5 || r.bottom > vh + 0.5 || r.width === 0) {
        problems.push(`nav entry off screen: ${item.innerText.trim()}`)
      }
    }
    for (const sel of ['.ic-topbar', '.ic-health', '.ic-nav']) {
      const e = document.querySelector(sel)
      if (e !== null && overflows(e)) problems.push(`${sel} is cut off`)
    }
    return problems
  })
  for (const f of found) clipping.push(`${label}: ${f}`)
}

async function shot(page, name) {
  const file = join(out, name)
  await page.screenshot({ path: file })
  shots.push(name)
}

// 1. Open the console, and read the health pid.
{
  const { ctx, page } = await session()
  await checkNothingIsCut(page, 'wide')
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
    await page.locator(`.ic-nav-item[data-domain="${name.toLowerCase()}"]`).click()
    await page.waitForSelector('.ic-unavailable')
    await shot(page, `03-unavailable-${name.toLowerCase()}.png`)
    reasons.push(`${name}\n${await page.locator('.ic-unavailable').innerText()}\n`)
  }
  writeFileSync(join(out, 'unavailable-reasons.txt'), reasons.join('\n'))

  // Back on Servers for the shot the flow in PROVEN BY names.
  await page.locator('.ic-nav-item[data-domain="servers"]').click()
  await page.waitForSelector('.ic-unavailable')
  await shot(page, '03-servers.png')

  // § Shell's setup rule: with no scanRoots, no managed projects and an empty project
  // list, Board, Sessions, Worktrees, Apocrypha and Schedule show the setup region. The
  // shot is of Board; the sidecar records what the server's own config says, because
  // whether the rule APPLIES is not readable from a picture.
  await page.locator('.ic-nav-item[data-domain="board"]').click()
  await page.waitForTimeout(250)
  await shot(page, '06-setup-region.png')
  const configState = await page.evaluate(async () => {
    const r = await fetch('/config')
    const b = await r.json()
    return { scanRoots: b?.config?.scanRoots ?? null, managed: b?.config?.managed ?? null }
  })
  const projectCount = await page.evaluate(async () => {
    const r = await fetch('/projects')
    const b = await r.json()
    return (b?.projects ?? []).length
  })
  writeFileSync(join(out, 'setup-state.json'),
    JSON.stringify({ ...configState, projects: projectCount,
      body: await page.locator('.ic-domain-body').innerText() }, null, 1) + '\n')

  // A domain that HAS a detail region, open at 1440, so `detail: fixed(420)` is
  // evidenced. Not every domain has one — Home's layout block declares none, and the
  // five § Shell sends to setup have nothing to show the detail of — so the wide shot
  // of Home proves the column widths and nothing about 420. Laya is the one domain that
  // is live, keeps its list, and is not in the setup set.
  await page.locator('.ic-nav-item[data-domain="laya"]').click()
  await page.waitForSelector('.ic-detail')
  await shot(page, '05-detail-wide.png')

  // The nav is a vertical column here, which is the thing the narrow shot changes.
  const navBox = await page.locator('.ic-nav').boundingBox()
  const detailWide = await page.locator('.ic-detail').boundingBox()
  const listWide = await page.locator('.ic-domain').first().boundingBox()
  writeFileSync(join(out, 'nav-wide.json'),
    JSON.stringify({ navBox, listWide, detailWide, domain: 'laya' }, null, 1) + '\n')
  await ctx.close()
}

// 3. Narrow, under 800: the nav is one row and the detail sits under the list.
{
  const { ctx, page } = await session(NARROW)
  await checkNothingIsCut(page, 'narrow')
  // Laya, not Sessions: the stacking to be shown is list-above-detail, and Sessions is
  // one of the five § Shell sends to the setup region on a server with no roots, which
  // has no detail region to stack.
  await page.locator('.ic-nav-item[data-domain="laya"]').click()
  await page.waitForSelector('.ic-detail')
  await checkNothingIsCut(page, 'narrow, Laya open')
  await shot(page, '04-narrow.png')
  const navBox = await page.locator('.ic-nav').boundingBox()
  const listBox = await page.locator('.ic-domain').first().boundingBox()  // eslint-disable-line
  const detailBox = await page.locator('.ic-detail').boundingBox()
  writeFileSync(join(out, 'narrow-boxes.json'), JSON.stringify({ navBox, listBox, detailBox }, null, 1) + '\n')
  await ctx.close()
}

await browser.close()
writeFileSync(join(out, 'console-messages.txt'), noise.join('\n') + '\n')
writeFileSync(join(out, 'clipping.txt'), (clipping.length === 0 ? 'nothing is cut off at either width' : clipping.join('\n')) + '\n')

const errors = noise.filter((n) => n.startsWith('pageerror') || n.startsWith('error') || n.startsWith('requestfailed'))
console.log(`shots: ${shots.join(' ')}`)
if (clipping.length > 0) {
  console.error(`${clipping.length} thing(s) cut off or off screen:`)
  for (const c of clipping) console.error(`  ${c}`)
  process.exit(2)
}
console.log('nothing is cut off at either width')
if (errors.length > 0) {
  console.error(`the page reported ${errors.length}:`)
  for (const e of errors) console.error(`  ${e}`)
  process.exit(2)
}
console.log('no page error, no failed request')
