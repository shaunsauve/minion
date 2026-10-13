// console-ui-suite — E20.2's five assertions, driven through the RENDERED PAGE.
//
// WHY THIS IS NOT console-contract.py. That gate asks whether every call the bundle makes
// names a route the server has. It cannot see a count that lies, a body that renders nothing,
// a refusal nobody can read, a sentence clipped away, or a detail pane that never fills — all
// five are properties of the frame, and all five have shipped. This driver answers them in the
// only unit that can: pixels.
//
// THE ORDER IS THE POINT. This file existed and asserted nothing for one commit, then got its
// assertions added against an already-fixed defect — which is `baseline § A Guard You Cannot
// Demonstrate Failing Is Not a Guard` in miniature. So every assertion here has a named
// mutation in `MUTATIONS` below that reverts the real product behaviour it grades, and the
// shell harness runs the suite once clean and once per mutation, requiring the mutation to
// turn its own assertion red and the others green. A mutation that cannot be applied REFUSES
// rather than passing silently: "the defect is gone" and "my mutation did not land" are
// different facts and only one of them is green.
//
// usage: node _shared/console-ui-suite.mjs <base-url> <out-dir> <oracle.json> [--mutate=<id>]
// exit:  0 every assertion passed · 1 an assertion failed · 2 the harness could not run
//        (3 comes from harness-rung.mjs: the pixel rung is unavailable, not failed)

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { openPage, pageErrors } from './harness-rung.mjs'
import { decodePng, inkFraction } from './png-ink.mjs'

const [base, out, oraclePath, ...flags] = process.argv.slice(2)
const mutateFlag = flags.find((f) => f.startsWith('--mutate='))
const MUTATION = mutateFlag ? mutateFlag.slice('--mutate='.length) : null
const onlyFlag = flags.find((f) => f.startsWith('--only='))
const ONLY = onlyFlag ? onlyFlag.slice('--only='.length).split(',') : null
if (!base || !out || !oraclePath) {
  console.error('usage: node _shared/console-ui-suite.mjs <base-url> <out-dir> <oracle.json> [--mutate=<id>] [--only=A1,A2]')
  process.exit(64)
}
const oracle = JSON.parse(readFileSync(oraclePath, 'utf8'))

// ---------------------------------------------------------------------------
// THE MUTATIONS. Each one reverts ONE real product behaviour to a state this project has
// actually shipped, by rewriting the product's OWN bytes on their way to the browser — never
// by changing what the assertions look at. The stylesheet is intercepted and extended; the
// count's attribution is rewritten back to the path-prefix rule that rendered `0 seats` over a
// live seat holding a linked worktree.
//
// WHICH ASSERTION EACH ONE MUST BREAK is not recorded here. The shell harness that runs these
// owns that mapping, so there is one list of it rather than two that can disagree about which
// mutation belongs to which assertion.
// ---------------------------------------------------------------------------
const MUTATIONS = {
  // A1. The body renders, the DOM is intact, and NOTHING IS PAINTED — which is what
  // "no rows" and "the fetch failed" look like on a page and not at all on a route.
  //
  // `opacity: 0` and NOT `visibility: hidden`, deliberately: the first keeps `innerText` and
  // the node count exactly as they were, so the only thing that changes is the frame. A
  // `visibility: hidden` mutation is caught by half a dozen incidental reads, and a red-proof
  // that fires for the wrong reason is a red-proof that proves the wrong thing. Scoped to ONE
  // domain so the other four assertions stay drivable and the red run shows the assertion saw
  // it rather than that the run collapsed: a page-wide blank takes every later assertion down
  // with it, and then "everything failed" is not evidence that A1 can see.
  'blank-body': {
    kind: 'css',
    applies: 'every rule in the shipped stylesheet',
    css: '.ic-domain[data-domain="usage"] .ic-domain-body > * { opacity: 0 !important; }',
  },
  // A3. The refusal is in the DOM with the server's sentence in it, the state word beside it
  // reads `refused`, and NEITHER PAINTS: the page renders a refusal identically to an empty
  // state, which is the defect E20.4 counted five of. Scoped to the one control A3 drives.
  'silent-refusal': {
    kind: 'css',
    applies: 'every rule in the shipped stylesheet',
    css: '.ic-detail [data-form="priority"] .ic-inline-refusal, .ic-detail [data-form="priority"] .ic-state { opacity: 0 !important; }',
  },
  // A2. The count is computed by PATH PREFIX again — the shipped defect, restored exactly:
  // a linked worktree's path does not start with its repo's, so a live seat renders `0`.
  'count-lies': {
    kind: 'js',
    url: '/app/panels/home.js',
    applies: 'the attribution expression in the served bundle',
    // Matched, not replaced blind: if the product is not in the shape this mutation reverts,
    // the mutation REFUSES. A mutation that silently does nothing is a red-proof that proves
    // nothing while reporting that it proved something.
    from: /const seats = state\.sessions\.filter\([^;]*\);/,
    to: "const seats = state.sessions.filter((s) => s.cwd === p.path || s.cwd.startsWith(p.path.replace(/\\/+$/, '') + '/'));",
  },
  // A4. `32f498b`'s own pre-fix declarations for this control, restored: the container goes
  // back to `inline-flex`, the label loses the basis the fix gave it to wrap against and the
  // `overflow-wrap: anywhere` under it. That is the state the commit's own comment records as
  // losing 55 characters of this sentence mid-word on the library's only deleting verb.
  'clip-apply-reason': {
    kind: 'css',
    applies: 'every rule in the shipped stylesheet',
    css: `.ic-unavailable-control { display: inline-flex !important; }
.ic-unavailable-control > .ic-button, .ic-unavailable-control > .ic-state { flex: initial !important; }
.ic-unavailable-control > .ic-field-label { flex: 0 0 auto !important; min-width: 7ch !important; flex-shrink: 0 !important; overflow-wrap: normal !important; white-space: nowrap !important; }`,
  },
  // A5. The selection is made, every field is in the pane, the pane paints nothing. `opacity: 0`
  // for the same reason as the two above — the DOM reads exactly as it did. Scoped to the
  // WORKTREES screen with `:has()` on the nav's own `aria-current`, so the board's detail —
  // which A3 drives through — stays drivable and a red run isolates A5.
  'no-detail-fill': {
    kind: 'css',
    applies: 'every rule in the shipped stylesheet',
    css: 'body:has(.ic-nav-item[data-domain="worktrees"][aria-current="true"]) .ic-detail { opacity: 0 !important; }',
  },
}

if (MUTATION !== null && !(MUTATION in MUTATIONS)) {
  console.error(`console-ui-suite: no mutation named "${MUTATION}" — ${Object.keys(MUTATIONS).join(', ')}`)
  process.exit(64)
}

mkdirSync(out, { recursive: true })
const { browser, ctx, page, noise } = await openPage()

// ---- the mutation rides in on the network, so the page loads it like any other bytes ----
let mutationApplied = false
if (MUTATION !== null) {
  const m = MUTATIONS[MUTATION]
  if (m.kind === 'css') {
    await page.route('**/*.css', async (route) => {
      const res = await route.fetch()
      const body = await res.text()
      await route.fulfill({ response: res, body: `${body}\n/* --- test mutation: ${MUTATION} --- */\n${m.css}\n` })
    })
    // Prove the stylesheet was really intercepted rather than trusting the registration.
    let seen = false
    await page.route('**/*.css', (route) => { seen = true; return route.fallback() })
    await page.goto(base, { waitUntil: 'load' })
    if (!seen) {
      console.error(`console-ui-suite: the css mutation ${MUTATION} was never applied — the page loaded no stylesheet through this route`)
      process.exit(2)
    }
    await page.unroute('**/*.css')
    mutationApplied = true
  } else {
    let seen = false
    await page.route(`**${m.url}`, async (route) => {
      const res = await route.fetch()
      const body = await res.text()
      if (!m.from.test(body)) {
        await route.fulfill({ response: res, body })
        return
      }
      await route.fulfill({ response: res, body: body.replace(m.from, m.to) })
      seen = true
    })
    await page.goto(base, { waitUntil: 'load' })
    if (!seen) {
      console.error(`console-ui-suite: REFUSING to report — the mutation "${MUTATION}" did not apply to ${m.url}.`)
      console.error('  The product is not in the shape this mutation reverts, so a red run against it')
      console.error('  would be measuring the mutation rather than the assertion.')
      process.exit(2)
    }
    mutationApplied = true
  }
} else {
  await page.goto(base, { waitUntil: 'load' })
}

await page.waitForSelector('.ic-health .ic-health-value', { timeout: 20000 })
// A control that cannot be clicked in eight seconds is a finding about the page, not a reason
// to wait thirty. The default was the 30s that turns one broken mutation into a minute of
// silence, and a suite nobody waits for is a suite nobody runs.
page.setDefaultTimeout(8000)

// ---------------------------------------------------------------------------
// Waiting. A fixed sleep reads whatever happened to arrive, and `T-CONSOLE-LANDING-RACE` is
// the record of what that costs: a harness that asserted four rows and got zero, on a page
// that was about to have four. Everything below waits for the page to stop changing.
// ---------------------------------------------------------------------------
async function settledText(locator, ms = 12000) {
  const t0 = Date.now()
  let last = -1
  let stable = 0
  while (Date.now() - t0 < ms) {
    const n = (await locator.innerText().catch(() => '')).length
    if (n === last && n > 0) {
      if (++stable >= 2) return n
    } else {
      stable = 0
    }
    last = n
    await page.waitForTimeout(120)
  }
  return last
}

/** Open a domain by its nav entry and wait for its body to carry content. */
async function openDomain(id) {
  await page.locator(`.ic-nav-item[data-domain="${id}"]`).click()
  const body = page.locator(`.ic-domain[data-domain="${id}"] .ic-domain-body`)
  await body.waitFor({ state: 'visible', timeout: 20000 })
  await settledText(body)
  return body
}

async function selectProject(name) {
  await page.locator('.ic-switcher-current').click()
  await page.locator('.ic-switcher-row', { hasText: name }).first().click()
  await page.waitForTimeout(400)
}

// ---------------------------------------------------------------------------
// PIXELS. `ink()` is the only instrument that can tell a painted box from an unpainted one;
// `getComputedStyle` is pre-composite and cannot, and has hidden a 25%-darker band here.
// ---------------------------------------------------------------------------
async function ink(locator) {
  const png = decodePng(await locator.screenshot())
  return inkFraction(png)
}

/** The union of a container's children's boxes — the area the CONTENT actually occupies.
 *
 *  Why not the container's own box: a domain body fills the viewport, so a screen with one
 *  short sentence measures ~0.2% ink and a screen with a wall of rows measures ~5%, and a
 *  threshold between them is a threshold on how full the window is. Cropping to what was
 *  drawn puts every domain on the same scale, and it still reports exactly 0 for content that
 *  is laid out and not painted — `visibility: hidden` keeps every box, which is the whole
 *  reason a DOM assertion cannot see that case. */
async function contentInk(page_, containerSelector) {
  const box = await page_.evaluate((sel) => {
    const c = document.querySelector(sel)
    if (c === null) return null
    const cb = c.getBoundingClientRect()
    let top = Infinity, left = Infinity, right = -Infinity, bottom = -Infinity
    for (const child of c.children) {
      const r = child.getBoundingClientRect()
      if (r.width === 0 || r.height === 0) continue
      top = Math.min(top, r.top); left = Math.min(left, r.left)
      right = Math.max(right, r.right); bottom = Math.max(bottom, r.bottom)
    }
    if (!isFinite(top)) return { clip: { x: cb.x, y: cb.y, width: cb.width, height: cb.height } }
    const vp = { w: window.innerWidth, h: window.innerHeight }
    const x = Math.max(0, left, cb.x)
    const y = Math.max(0, top, cb.y)
    const r2 = Math.min(vp.w, right, cb.x + cb.width)
    const b2 = Math.min(vp.h, bottom, cb.y + cb.height)
    return { clip: { x, y, width: Math.max(0, r2 - x), height: Math.max(0, b2 - y) } }
  }, containerSelector)
  if (box === null) return { fraction: 0, pixels: 0, total: 0, background: 'no container', clipped: true }
  if (box.clip.width <= 0 || box.clip.height <= 0) return { fraction: 0, pixels: 0, total: 0, background: 'no box', clipped: true }
  const png = decodePng(await page_.screenshot({ clip: box.clip }))
  return { ...inkFraction(png), clip: box.clip, clipped: false }
}

async function inkIn(pageRect, clipTo) {
  // A region of the FRAME, clipped to the container that is allowed to paint it — so "the
  // tail of this sentence is painted where the operator can see it" is a question about the
  // composited frame, not about where the layout engine put a box.
  const x = Math.max(pageRect.x, clipTo.x)
  const y = Math.max(pageRect.y, clipTo.y)
  const right = Math.min(pageRect.x + pageRect.width, clipTo.x + clipTo.width)
  const bottom = Math.min(pageRect.y + pageRect.height, clipTo.y + clipTo.height)
  if (right <= x || bottom <= y) return { fraction: 0, pixels: 0, total: 0, background: 'clipped away', clipped: true }
  const png = decodePng(await page.screenshot({ clip: { x, y, width: right - x, height: bottom - y } }))
  return { ...inkFraction(png), clipped: false }
}

const assertions = []
let lastT0 = Date.now()
function record(id, ok, why, data = {}) {
  assertions.push({ id, ok, why, data, ms: Date.now() - lastT0 })
  console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${id} — ${why}  [${Date.now() - lastT0}ms]`)
  lastT0 = Date.now()
  // THE FRAME, ON A FAILURE ONLY. The numbers say how wrong a thing is; only the picture
  // says what it looks like, and a judge handed an assertion's ink fraction has nothing to
  // look at. Cheap when it is green (never taken) and the whole point when it is not.
  if (!ok) {
    page.screenshot({ path: join(out, `fail-${id}.png`), fullPage: false })
      .catch(() => { /* a capture that fails must not change the verdict */ })
  }
}

/** Run one assertion so that a page too broken to complete it FAILS the assertion.
 *
 *  Without this the first mutation that made a control unclickable killed the driver with a
 *  30-second timeout, and the harness read the missing report as "the mutation broke
 *  nothing" — the exact inversion `baseline § A Mechanism That Reports Success and Does
 *  Nothing` names. A page that cannot be driven to the state an assertion grades has failed
 *  that assertion, and saying so is the honest reading. */
async function graded(id, fn) {
  if (ONLY !== null && !ONLY.includes(id)) return
  try {
    await fn()
  } catch (e) {
    record(id, false, `the page could not be driven to the state this grades: ${String(e.message).split('\n')[0]}`)
  }
}

// The project every assertion runs against, chosen BEFORE anything is measured: repo-3 is the
// one with a live seat in a linked worktree, so it is the only project whose Sessions list and
// Home counts have a row in them. Measuring the first project alphabetically would grade an
// empty half of the product.
await selectProject(oracle.boardProject)

// ===========================================================================
// A1 — EVERY DOMAIN RENDERS NON-EMPTY WITH REAL STATE. Asserted on pixels.
//
// "No rows" and "the fetch failed" both leave a body present, and on a route they look
// identical. What separates them is ink.
// ===========================================================================
await graded('A1', async () => {
  const DOMAINS = ['home', 'setup', 'board', 'sessions', 'servers', 'worktrees',
                   'apocrypha', 'schedule', 'connectors', 'laya', 'usage']
  const rows = []
  for (const d of DOMAINS) {
    const body = await openDomain(d)
    const chars = (await body.innerText()).replace(/\s+/g, ' ').trim().length
    const nodes = await page.evaluate(() => document.querySelectorAll('*').length)
    const m = await contentInk(page, `.ic-domain[data-domain="${d}"] .ic-domain-body`)
    rows.push({ domain: d, chars, nodes, ink: +m.fraction.toFixed(5), pixels: m.pixels, total: m.total })
  }
  // MEASURED, NOT CHOSEN. Every healthy domain above lands between 4% and 20% of its own
  // content box; an unpainted one is exactly 0, because `visibility: hidden` keeps every box.
  // 1% is an order of magnitude below the lowest healthy reading and an order above nothing.
  const FLOOR = 0.01
  const blank = rows.filter((r) => r.ink < FLOOR)
  writeFileSync(join(out, `a1-domains${MUTATION ? '-' + MUTATION : ''}.json`), JSON.stringify(rows, null, 1))
  record('A1', blank.length === 0,
    blank.length === 0
      ? `${rows.length} domain(s) painted; lowest ink ${Math.min(...rows.map((r) => r.ink)).toFixed(4)} of a ${FLOOR} floor`
      : `blank body area on: ${blank.map((r) => `${r.domain} (ink ${r.ink}, ${r.chars} chars of DOM text)`).join(', ')}`,
    { rows, floor: FLOOR })
})

// ===========================================================================
// A2 — A COUNT THAT LIES FAILS.
//
// The expected numbers come from the FIXTURE'S OWN CONSTRUCTION (oracle.json, written by the
// harness before the page was opened), not from the server and not from the page: repo-3 got
// a linked worktree and a live tmux seat holding it, repos 1 and 2 got neither. The server's
// own `checkouts` row rides along as the fact the page is contradicting.
// ===========================================================================
await graded('A2', async () => {
  await openDomain('home')
  await page.waitForFunction(
    () => ![...document.querySelectorAll('.ic-home-count')].some((b) => b.dataset.pending === 'true'),
    null, { timeout: 15000 })
  await page.waitForTimeout(400)
  const cards = await page.evaluate(() => [...document.querySelectorAll('.ic-home-card')].map((c) => ({
    project: c.dataset.project,
    name: c.querySelector('.ic-home-card-head .ic-id')?.textContent ?? '',
    counts: [...c.querySelectorAll('.ic-home-count')].map((b) => ({
      label: (b.querySelector('.ic-field-label')?.textContent ?? '').trim(),
      n: b.querySelector('.ic-home-count-n')?.textContent ?? '',
    })),
  })))
  const seatsOf = (c) => c.counts.find((x) => x.label === 'seats')?.n ?? '(absent)'
  const wrong = cards
    .map((c) => ({ name: c.name, rendered: seatsOf(c), expected: oracle.projects[c.name]?.seats }))
    .filter((r) => String(r.expected) !== String(r.rendered))
  const server = await page.evaluate(async (base) => {
    const r = await fetch(`${base}/projects`)
    const b = await r.json()
    return (b.projects ?? []).map((p) => ({ name: p.name, checkouts: p.checkouts }))
  }, base)
  record('A2', wrong.length === 0 && cards.length > 0,
    wrong.length === 0 && cards.length > 0
      ? `seats on every card equal the fixture: ${cards.map((c) => `${c.name}=${seatsOf(c)}`).join(' ')} (server checkouts: ${server.map((s) => `${s.name}=${s.checkouts}`).join(' ')})`
      : `a seat count contradicts the fixture: ${wrong.map((w) => `${w.name} rendered ${w.rendered}, the fixture holds ${w.expected}`).join('; ')}`,
    { cards, server })
})

// ===========================================================================
// A3 — A REFUSED CONTROL IS VISIBLY REFUSED.
//
// Real refusal, real sentence: kb refuses to set a priority on a task, the server relays it as
// an ordinary 200 whose message begins REFUSED, and § Board requires the sentence to stay ON
// THE CARD. What must not happen is a control greyed out with nothing written on it — which is
// why this measures ink in the refusal's own box and in the state word's own box, not merely
// that the text exists.
// ===========================================================================
await graded('A3', async () => {
  const board = await openDomain('board')
  await page.locator(`.ic-row[data-card="${oracle.card}"]`).first().click()
  await page.waitForTimeout(300)
  await page.locator('.ic-detail [data-form="priority"] input[name="priority"]').fill('9')
  await page.locator('.ic-detail [data-form="priority"] button').click()
  // ATTACHED, not visible: the point of this assertion is that a refusal nobody can SEE is a
  // failure, so waiting for visibility would let Playwright's own gate report it — as a
  // timeout, which says nothing about ink. Attached, then measured.
  await page.waitForSelector('.ic-detail [data-form="priority"] .ic-inline-refusal',
    { state: 'attached', timeout: 20000 })
  await page.waitForTimeout(300)
  const refusal = page.locator('.ic-detail [data-form="priority"] .ic-inline-refusal')
  const stateWord = page.locator('.ic-detail [data-form="priority"] .ic-state')
  const text = (await refusal.innerText().catch(() => '')).replace(/\s+/g, ' ').trim()
  const word = (await stateWord.innerText().catch(() => '')).trim()
  const refusalInk = await ink(refusal).catch(() => ({ fraction: 0 }))
  const wordInk = await ink(stateWord).catch(() => ({ fraction: 0 }))
  // The server's own sentence, and the state word § Capability writes on the control.
  const ok = /REFUSED/.test(text) && word === 'refused'
  const painted = refusalInk.fraction > 0.005 && wordInk.fraction > 0.005
  record('A3', ok && painted,
    ok && painted
      ? `the refusal is on the card and painted: "${text.slice(0, 60)}…" state word "${word}", ink ${refusalInk.fraction.toFixed(4)}/${wordInk.fraction.toFixed(4)}`
      : !ok
        ? `the control is not visibly refused: text="${text}" state word="${word}"`
        : `the refusal is in the DOM but not painted: ink ${refusalInk.fraction.toFixed(5)} on the sentence, ${wordInk.fraction.toFixed(5)} on the state word`,
    { text, word, refusalInk, wordInk })
})

// ===========================================================================
// A4 — THE DELETING SCREEN SAYS WHY. Apply's reason must be FULLY rendered.
//
// It was losing 55 characters mid-word on the library's only deleting verb, and no assertion
// could see it: the text node was complete the whole time. So this grades (a) the DOM carries
// the whole sentence, (b) the element FITS inside the pane it lives in, and (c) the tail of
// the sentence has ink in the frame. (c) is the one that fails when the text is cut.
// ===========================================================================
await graded('A4', async () => {
  const APPLY_ZERO = 'Nothing on this screen is reapable, so there is nothing here to apply. '
    + 'The server can apply where there is; this page does not send it yet — '
    + 'the confirmation step is undecided.'
  const APPLY_SOME = 'The server can apply; this page does not send it yet — the confirmation step is undecided.'
  // The project whose preview holds nothing reapable, so the LONG sentence is the one on
  // screen. `oracle.reapProject` is the project the harness gave unlanded work to; grading
  // the 90-character form instead would be grading a sentence that fits on one line.
  await selectProject(oracle.reapProject)
  await openDomain('worktrees')
  const body = page.locator('.ic-domain[data-domain="worktrees"] .ic-domain-body')
  await page.waitForTimeout(1500)
  await settledText(body)
  const reason = page.locator('.ic-unavailable-control .ic-field-label').last()
  await reason.scrollIntoViewIfNeeded().catch(() => {})
  await page.waitForTimeout(200)
  const rendered = (await reason.innerText()).replace(/\s+/g, ' ').trim()
  const completeInDom = rendered === APPLY_ZERO || rendered === APPLY_SOME

  const geo = await reason.evaluate((el) => {
    const r = el.getBoundingClientRect()
    const pane = el.closest('.ic-domain-body')
    const p = pane === null ? null : pane.getBoundingClientRect()
    const node = el.firstChild
    let tail = null
    if (node !== null && node.nodeType === 3 && node.textContent.length > 11) {
      const range = document.createRange()
      range.setStart(node, Math.max(0, node.textContent.length - 11))
      range.setEnd(node, node.textContent.length)
      const t = range.getBoundingClientRect()
      tail = { x: t.x, y: t.y, width: t.width, height: t.height }
    }
    return {
      rect: { x: r.x, y: r.y, width: r.width, height: r.height },
      pane: p === null ? null : { x: p.x, y: p.y, width: p.width, height: p.height },
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
      tail,
      chars: node === null ? 0 : node.textContent.trim().length,
    }
  })
  const fits = geo.pane !== null && geo.rect.x + geo.rect.width <= geo.pane.x + geo.pane.width + 1
  const tailInk = geo.tail === null
    ? { fraction: 0, pixels: 0, total: 0 }
    : await inkIn(geo.tail, geo.pane ?? geo.rect)
  const paintedTail = tailInk.fraction > 0.01
  const ok = completeInDom && fits && paintedTail
  record('A4', ok,
    ok
      ? `the whole reason is on screen: ${rendered.length} chars, ends "${rendered.slice(-28)}", tail ink ${tailInk.fraction.toFixed(4)}`
      : !completeInDom
        ? `the reason element does not carry the whole sentence: ${rendered.length} chars, "${rendered.slice(-40)}"`
        : !fits
          ? `the reason box runs past its pane: right edge ${(geo.rect.x + geo.rect.width).toFixed(0)} vs pane ${(geo.pane.x + geo.pane.width).toFixed(0)}`
          : `the reason is laid out but its last words are not painted: tail ink ${tailInk.fraction.toFixed(5)}${tailInk.clipped ? ' (clipped away)' : ''}`,
    { rendered, geo, tailInk })
})

// ===========================================================================
// A5 — A SELECTION FILLS THE DETAIL PANE, and empty-pane is a NAMED state.
//
// Both halves. With nothing selected the pane must say which state it is in — a named
// sentence, not a blank and not a spinner — and after a click it must carry fields and paint
// them.
// ===========================================================================
await graded('A5', async () => {
  const before = (await page.locator('.ic-detail').innerText()).replace(/\s+/g, ' ').trim()
  const NAMED_EMPTY = /^(Detail\s+)?(no row is selected|no seat is selected|no card is selected|no daemon is selected|no connector is selected|no schedule is selected|nothing is selected|no file is open)/
  const namedBefore = NAMED_EMPTY.test(before)
  const beforeInk = await contentInk(page, '.ic-detail')
  const rows = page.locator('.ic-domain[data-domain="worktrees"] .ic-row[data-branch]')
  const rowCount = await rows.count()
  let after = { fields: 0, ink: 0, marked: 0 }
  if (rowCount > 0) {
    await rows.first().click()
    await page.waitForTimeout(500)
    after = {
      fields: await page.locator('.ic-detail .ic-field').count(),
      ink: +(await contentInk(page, '.ic-detail')).fraction.toFixed(5),
      marked: await page.locator('.ic-domain[data-domain="worktrees"] .ic-row[aria-current="true"]').count(),
    }
  }
  const filled = rowCount > 0 && after.fields >= 3 && after.ink > 0.01 && after.marked === 1
  const ok = namedBefore && beforeInk.fraction > 0.01 && filled
  record('A5', ok,
    ok
      ? `empty pane names its state ("${before.replace(/^Detail\s+/, '')}"), then the selection fills it: ${after.fields} field(s), ink ${after.ink}`
      : !namedBefore
        ? `the empty pane does not name its state — it reads "${before.slice(0, 80)}"`
        : !filled
          ? `a selection did not fill the detail pane: ${rowCount} row(s) to click, ${after.fields} field(s) after, ink ${after.ink}, ${after.marked} row(s) marked selected`
          : 'the empty pane is painted as blank',
    { before, beforeInk, rowCount, after })
})

// ---------------------------------------------------------------------------
const pageErrs = pageErrors(noise)
const report = {
  base,
  at: new Date().toISOString(),
  mutation: MUTATION,
  mutationApplied,
  assertions: assertions.map((a) => ({ id: a.id, ok: a.ok, why: a.why, ms: a.ms })),
  passed: assertions.filter((a) => a.ok).length,
  failed: assertions.filter((a) => !a.ok).length,
  pageErrors: pageErrs,
}
writeFileSync(join(out, 'ui-suite.json'), JSON.stringify(report, null, 1) + '\n')
writeFileSync(join(out, 'console-messages.txt'), noise.join('\n') + '\n')

await ctx?.close?.().catch(() => {})
await browser?.close?.().catch(() => {})

if (pageErrs.length > 0) {
  console.error(`console-ui-suite: the page reported ${pageErrs.length} error(s) while driven:`)
  for (const e of pageErrs.slice(0, 5)) console.error(`  ${e}`)
}
console.log(`console-ui-suite${MUTATION ? ` [mutated: ${MUTATION}]` : ''}: ${report.passed} passed, ${report.failed} failed`)
process.exit(report.failed === 0 && pageErrs.length === 0 ? 0 : 1)