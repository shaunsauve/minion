// fleet-probe — measure the PAGE at a given fleet size. Not the route: the route answers
// whether a URL exists, and every defect this project has actually shipped is invisible to it.
//
// WHAT IT MEASURES, per domain:
//   - time to first paint: goto → the domain body carrying content
//   - round trips: every network request the page made getting there
//   - DOM nodes: what the reader's browser is holding
//   - what's findable: the counts and rows a person would read
//
// WHY IT EXISTS SEPARATELY FROM console-capture.mjs. That one photographs; this one MEASURES,
// and it is what makes a scale defect visible before anyone looks at a picture. A page can be
// fast, correct-looking and unreadable at 40 projects, and a screenshot says nothing about the
// first two.
//
// usage: node _shared/fleet-probe.mjs <base-url> [out-json]

import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { openPage, pageErrors } from './harness-rung.mjs'

const [base, outPath] = process.argv.slice(2)
if (!base) {
  console.error('usage: node _shared/fleet-probe.mjs <base-url> [out-json]')
  process.exit(64)
}

const DOMAINS = ['home', 'setup', 'board', 'sessions', 'servers', 'worktrees',
                 'apocrypha', 'schedule', 'connectors', 'laya', 'usage']

const { browser, ctx, page, noise } = await openPage()

// The round-trip counter is the part that matters most and is easiest to get wrong: it must be
// installed BEFORE the first goto, and it counts only what the PAGE asked for — not the
// document itself, which is not a round trip the reader experiences.
let trips = []
await page.route('**/*', (route) => {
  const r = route.request()
  if (r.resourceType() !== 'document') {
    trips.push({ url: r.url().replace(base, ''), t: Date.now(), type: r.resourceType() })
  }
  return route.continue()
})

const rows = []
await page.goto(base, { waitUntil: 'load' })
await page.waitForSelector('.ic-health .ic-health-value', { timeout: 15000 })

// HOW MANY PROJECTS DID THE PAGE LEARN ABOUT — and the wait is the whole point.
//
// The first version of this probe reported ZERO project cards against a server that had
// twelve registered, and it was the PROBE that was wrong: it counted before the page's poll
// landed. **A measuring instrument that reports a fleet defect where none exists is worse
// than none**, because it fills the findings list with fiction. So this waits for the card
// count to stop moving, and says so when it never does — which IS a real defect, and a
// different one from "empty".
async function settled(locator, ms = 8000) {
  const t0 = Date.now()
  let last = -1
  while (Date.now() - t0 < ms) {
    const n = await locator.count()
    if (n === last && n > 0) return { n, settled: true }
    last = n
    await page.waitForTimeout(150)
  }
  return { n: await locator.count(), settled: false }
}
const cards = await settled(page.locator('.ic-home-card'))
const projectCount = cards.n
// The switcher renders its rows only while it is OPEN — counting them closed reports zero for
// a fleet that is fully present, which is the second half of the same false positive.
await page.locator('.ic-project-switcher, .ic-switcher, [class*="switcher"]').first().click().catch(() => {})
await page.waitForTimeout(300)
const switcherRows = (await settled(page.locator('.ic-switcher-row'), 2000)).n
await page.keyboard.press('Escape').catch(() => {})

for (const d of DOMAINS) {
  trips = []
  const t0 = Date.now()
  try {
    await page.locator(`.ic-nav-item[data-domain="${d}"]`).click()
    // FIRST PAINT = the body carrying content, not merely existing. "no rows" and "the fetch
    // failed" both leave a body present, and conflating them is how an empty page reads as
    // a working one.
    await page.waitForSelector('.ic-domain-body', { timeout: 15000 })
    const nodes = await page.evaluate(() => document.querySelectorAll('*').length)
    const text = (await page.locator('.ic-domain-body').innerText().catch(() => '')).trim()
    rows.push({
      domain: d,
      ms: Date.now() - t0,
      trips: trips.length,
      nodes,
      chars: text.length,
      rows: await page.locator('.ic-board-list .ic-row, .ic-ledger tr, .ic-detail dl dt').count(),
      head: (await page.locator('.ic-domain-head').innerText().catch(() => '')).replace(/\s+/g, ' ').trim(),
      empty: text.length < 40,
    })
  } catch (e) {
    rows.push({ domain: d, ms: Date.now() - t0, error: e.message.split('\n')[0] })
  }
}

const report = {
  base,
  at: new Date().toISOString(),
  projectCount,
  cardsSettled: cards.settled,
  switcherRows,
  viewport: page.viewportSize(),
  rows,
  pageErrors: pageErrors(noise),
}
if (outPath) writeFileSync(outPath, JSON.stringify(report, null, 2))

console.log(`fleet-probe: ${projectCount} project card(s) on Home (settled: ${cards.settled}), ${switcherRows} switcher row(s)`)
for (const r of rows) {
  if (r.error) { console.log(`  ${r.domain.padEnd(12)} ERROR ${r.error}`); continue }
  console.log(`  ${r.domain.padEnd(12)} ${String(r.ms).padStart(5)}ms  ${String(r.trips).padStart(3)} trips  ` +
    `${String(r.nodes).padStart(5)} nodes  ${String(r.chars).padStart(5)} chars  ${r.head.slice(0, 34)}`)
}

await ctx?.close?.().catch(() => {})
await browser?.close?.().catch(() => {})
process.exit(0)