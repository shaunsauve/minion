// Drive E15.24's flow: open Usage, read the counted numbers, and read them again after
// more use so the counter is shown to MOVE rather than merely to exist.
//
// usage: node minion-watch/console/drivers/console-usage-drive.mjs <base-url> <out-dir>

import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { openPage, pageErrors } from '../../../_shared/harness-rung.mjs'

const [base, out] = process.argv.slice(2)
if (!base || !out) {
  console.error('usage: node minion-watch/console/drivers/console-usage-drive.mjs <base-url> <out-dir>')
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
  bodyAfter: 'page',
  bodyText: 'page',
  headAligned: 'page',
  headGlyphEdges: 'page',
  navState: 'page',
  nonPlatform: 'page',
  orphanLine: 'page',
  partRows: 'page',
  partSources: 'page',
  partsAfter: 'page',
  partsPanelInFrame: 'page',
  partsPanelRect: 'page',
  partsPanelScrollAtCapture: 'page',
  partsShown: 'page',
  platformRows: 'page',
  readsAfter: 'page',
  readsBefore: 'page',
  rowHasReads: 'page',
}

const openUsage = async () => {
  await page.locator('.ic-nav-item[data-domain="usage"]').click()
  await page.waitForTimeout(800)
}

await page.goto(base, { waitUntil: 'load' })
await page.waitForSelector('.ic-health .ic-health-value')
await openUsage()

record.navState = await page.locator('.ic-nav-item[data-domain="usage"]').innerText()
record.bodyText = await page.locator('.ic-domain-body').innerText()
// Read from DATA ATTRIBUTES, not from rendered text. The first version matched a regex
// against innerText; the layout gained column heads and every number read -1, which is a
// harness that fails when the page changes wording rather than when it changes behaviour.
record.platformRows = await page.locator('[data-form="usage-platforms"] .ic-row[data-platform]').evaluateAll(
  (rows) => rows.map((r) => ({
    platform: r.dataset.platform,
    sends: Number(r.dataset.sent),
    delivered: Number(r.dataset.delivered),
    fires: Number(r.dataset.fires),
    // A STRING: the cell says `n/a` now, and Number('n/a') is NaN, which serialises to
    // null and reads as "the harness could not see it" rather than "the page said n/a".
    reads: r.dataset.reads,
    readsServerWide: Number(r.dataset.readsServerWide),
    reported: r.dataset.reported,
  })))
record.partsShown = await page.locator('[data-form="usage-parts"]').innerText()
record.orphanLine = await page.locator('[data-form="usage-platforms"] p', { hasText: 'in no row above' }).count() > 0
  ? await page.locator('[data-form="usage-platforms"] p', { hasText: 'in no row above' }).innerText()
  : ''
// The header must sit over its own columns. Measured, because the first fix put the grid
// on the data rows only and `ch` meant two different widths at two font sizes.
record.headAligned = await page.evaluate(() => {
  const head = document.querySelector('[data-form="usage-platforms"] .ic-usage-head')
  const row = document.querySelector('[data-form="usage-platforms"] .ic-row[data-platform]')
  if (head === null || row === null) return null
  // THE GLYPHS, not the track. Measuring the cell's own box says the GRID lines up, which
  // it does by construction the moment both rows share a template — so that assertion
  // could never fail and therefore proved nothing about what a reader sees. A Range over
  // the cell's contents gives the box of the rendered text, which is the thing that
  // drifted. The judge spotted this from a screenshot while the box measurement read
  // flush, which is the whole argument for measuring the subject rather than its
  // container.
  // Compare the edge the column's own alignment makes meaningful. A right-aligned column
  // agrees on its right edge; a left-aligned one agrees on its left. Comparing rights
  // everywhere called `platform`/`claude` misaligned when they were correctly flush left
  // — an assertion that fails on correct output is as useless as one that passes on
  // broken output, and costs more.
  const edge = (cell) => {
    const range = document.createRange()
    range.selectNodeContents(cell)
    const r = range.getBoundingClientRect()
    const align = getComputedStyle(cell).textAlign
    return { value: Math.round(align === 'right' ? r.right : r.left), align }
  }
  const a = [...head.children].map(edge)
  const b = [...row.children].map(edge)
  return a.length === b.length
    && a.every((h, i) => h.align === b[i].align && Math.abs(h.value - b[i].value) <= 2)
})
record.headGlyphEdges = await page.evaluate(() => {
  const box = (sel) => [...document.querySelectorAll(sel)].map((cell) => {
    const range = document.createRange()
    range.selectNodeContents(cell)
    return `${cell.textContent}:${Math.round(range.getBoundingClientRect().right)}`
  })
  return {
    head: box('[data-form="usage-platforms"] .ic-usage-head > *'),
    row: box('[data-form="usage-platforms"] .ic-row[data-platform] > *').slice(0, 6),
  }
})
record.partRows = await page.locator('[data-form="usage-parts"] .ic-row[data-part]').evaluateAll(
  (rows) => rows.map((r) => ({ part: r.dataset.part, total: r.dataset.total })))
record.partSources = record.partsShown
// The "what was counted" panel, which carries both senses of not-attributed.
record.nonPlatform = await page.locator('[data-form="usage-reads"]').innerText()
record.rowHasReads = await page.locator('[data-form="usage-platforms"] .ic-row[data-platform] .ic-usage-cell').count() >= 4
record.readsBefore = await page.locator('[data-form="usage-reads"] [data-reads]').evaluate(
  (e) => Number(e.dataset.reads))
// FULL PAGE: the screen as a whole. The per-part panel gets its own frame below, because
// the perceptual channel judges pixels and this one does not fit in this frame.
await page.screenshot({ path: join(out, '40-usage.png'), fullPage: true })
// A dedicated frame with the panel scrolled into view: the question is whether a capture
// exists that shows it, not whether it happens to fit above the fold on first paint. A
// fullPage shot does not answer it — this panel sits inside an `overflow: auto` region, and
// fullPage expands the document rather than that region, so its lower half stays clipped.
//
// SCROLL AND MEASURE IN ONE EVALUATE, then capture at once. Measuring in a later call
// read the panel back at its unscrolled position every time — the container's scrollTop
// does not survive between calls here — so the numbers and the frame have to be taken in
// the same breath as the scroll, and the scrollTop is re-read afterwards to prove the
// capture was taken scrolled rather than back at the top.
//
// AND THE PAIR IS RETRIED WHEN THE SCROLL IS LOST. The read-back after the capture did
// not always agree with the measurement: sometimes the container was back at 0 by the time
// the frame was taken, so the PNG photographed the panel unscrolled while the record
// claimed a scrolled frame. It was intermittent — it passed alone and failed in a full
// run — so something between the scroll and the capture can move the container, and the
// honest instrument is one that does not report a frame it cannot prove.
//
// So: scroll, measure, capture, read back, and if the read-back disagrees, do the whole
// thing again. The frame that is left on disk is the one the record describes, because the
// loop only stops when they agree — and if they never agree, the loop exhausts and the
// suite's assertion fails on the LAST pair, which is the truth rather than a shrug.
record.partsPanelRect = null
record.partsPanelScrollAtCapture = null
for (let attempt = 0; attempt < 5; attempt++) {
  record.partsPanelRect = await page.locator('[data-form="usage-parts"]').evaluate((el) => {
    el.scrollIntoView({ block: 'center' })
    const r = el.getBoundingClientRect()
    const body = el.closest('.ic-domain-body')
    return { top: Math.round(r.top), bottom: Math.round(r.bottom), height: Math.round(r.height),
      viewport: window.innerHeight, scrollTop: body ? body.scrollTop : null }
  })
  record.partsPanelInFrame = record.partsPanelRect.top >= -1
    && record.partsPanelRect.bottom <= record.partsPanelRect.viewport + 1
  await page.screenshot({ path: join(out, '40b-usage-parts.png') })
  record.partsPanelScrollAtCapture = await page.evaluate(() => {
    const b = document.querySelector('.ic-domain-body'); return b ? b.scrollTop : null })
  if (record.partsPanelScrollAtCapture === record.partsPanelRect.scrollTop) break
}

// Use the page some more, then re-read. A counter that is present but constant is not a
// counter, and nothing here would have noticed.
for (const domain of ['sessions', 'board', 'worktrees', 'home']) {
  await page.locator(`.ic-nav-item[data-domain="${domain}"]`).click()
  await page.waitForTimeout(400)
}
await openUsage()
record.bodyAfter = await page.locator('.ic-domain-body').innerText()
record.readsAfter = await page.locator('[data-form="usage-reads"] [data-reads]').evaluate(
  (e) => Number(e.dataset.reads))
record.partsAfter = await page.locator('[data-form="usage-parts"]').innerText()
await page.screenshot({ path: join(out, '41-usage-after-use.png'), fullPage: true })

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
console.log('drove the usage flow; evidence in drive.json')
