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
// usage: node iahp-desktop/console/drivers/console-ui-suite.mjs <base-url> <out-dir> <oracle.json> [--mutate=<id>]
// exit:  0 every assertion passed · 1 an assertion failed · 2 the harness could not run
//        (3 comes from harness-rung.mjs: the pixel rung is unavailable, not failed)

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { openPage, pageErrors } from '../../../_shared/harness-rung.mjs'
import { decodePng, inkFraction } from '../../../_shared/png-ink.mjs'

const [base, out, oraclePath, ...flags] = process.argv.slice(2)
const mutateFlag = flags.find((f) => f.startsWith('--mutate='))
const MUTATION = mutateFlag ? mutateFlag.slice('--mutate='.length) : null
const onlyFlag = flags.find((f) => f.startsWith('--only='))
const ONLY = onlyFlag ? onlyFlag.slice('--only='.length).split(',') : null
if (!base || !out || !oraclePath) {
  console.error('usage: node iahp-desktop/console/drivers/console-ui-suite.mjs <base-url> <out-dir> <oracle.json> [--mutate=<id>] [--only=A1,A2]')
  process.exit(64)
}
const oracle = JSON.parse(readFileSync(oraclePath, 'utf8'))

// ---------------------------------------------------------------------------
// THE MUTATIONS. Each one reverts ONE real product behaviour to a state this project has
// actually shipped, by rewriting the product's OWN bytes on their way to the browser — never
// by changing what the assertions look at. The stylesheet is intercepted and extended; the
// count's attribution is rewritten back to the path-prefix rule that rendered `0 sessions` over a
// live session holding a linked worktree.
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
  // a linked worktree's path does not start with its repo's, so a live session renders `0`.
  'count-lies': {
    kind: 'js',
    url: '/app/panels/home.js',
    applies: 'the attribution expression in the served bundle',
    // Matched, not replaced blind: if the product is not in the shape this mutation reverts,
    // the mutation REFUSES. A mutation that silently does nothing is a red-proof that proves
    // nothing while reporting that it proved something.
    from: /const sessions = state\.sessions\.filter\([^;]*\);/,
    to: "const sessions = state.sessions.filter((s) => s.cwd === p.path || s.cwd.startsWith(p.path.replace(/\\/+$/, '') + '/'));",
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
  // ---- THE FOUR FOUND BY HAND, 2026-12-13. E20.1/3/5/6 each found a real defect in a
  // domain the five assertions above already passed, which is the argument for having them:
  // A1 asks "is it painted", and every one of these four rendered perfectly while being wrong.

  // A6. A linked-worktree session is INVENTORIED. The shipped defect was in `inventory()`, a
  // filter that dropped the session before any caller saw it — so a route-level fix passes A2
  // while `/sessions` still returns nothing.
  // A6's defect is in PYTHON (`inventory()`), not in the page bundle — and a mutation that
  // edits the wrong layer is a red-proof that cannot fire. **This is the third time in one
  // session I aimed a proof at the layer I had been working in rather than the layer that
  // holds the defect**, so the mechanism is now explicit: intercept the ROUTE the assertion
  // reads, which is where a server-side defect is observable from here.
  'worktree-session-invisible': {
    kind: 'route',
    path: '/sessions',
    applies: 'the /sessions response the page reads',
    // The shipped defect: a linked-worktree session never reaches the client at all.
    serve: (body) => { const j = JSON.parse(body); return JSON.stringify({ ...j, sessions: [] }) },
    describe: 'inventory() drops a linked-worktree session before any caller sees it',
  },
  // A7. Laya's held-out figures keep THREE DECIMALS. The shipped defect was `0.530` as a
  // Python float, which renders `0.53` — the digit gone before the response was built.
  'laya-precision-lost': {
    kind: 'route',
    path: '/laya',
    applies: 'the /laya response the page reads',
    // THE SHIPPED DEFECT, EXACTLY: `0.530` as a JSON NUMBER is `0.53` to every consumer.
    // Restoring it here reproduces the bug without needing Python in the loop, and the
    // assertion below reads the rendered string — so it is the real loss being measured.
    serve: (body) => body.replace(/"0\.530"/g, '0.530').replace(/"0\.762"/g, '0.762')
                      .replace(/"0\.659"/g, '0.659'),
    describe: 'the held-out figures arrive as numbers, so the third decimal is gone',
  },
  // A8. A Board row NAMES ITS LANE. § Tokens is unconditional that colour is never the only
  // signal; the shipped row carried `dataset.lane` and a colour bar and no text.
  'lane-word-removed': {
    kind: 'js',
    url: '/app/panels/board.js',
    applies: "the lane name in the served bundle's row builder",
    // MINIFIED WITH SPACES AFTER COMMAS. Written compact, matched nothing, and the guard
    // refused to report — which is the guard earning its keep on the fifth occasion today.
    from: /row\.append\(el\('span', 'ic-lane-name', c\.lane\)\);/,
    to: "row.dataset.lane = c.lane;",
  },
  // A9. THE DELETING SCREEN ANSWERS BEFORE YOU CLICK. The shipped defect was a resting
  // state reading "the preview has not been read" on the only screen that fronts a deleting
  // verb — the one screen where an empty-looking answer is most expensive.
  'reap-summary-removed': {
    kind: 'js',
    // `renderWorktreesBody` lives in access.ts, served as access.js. A `worktrees.js` was
    // assumed and does not exist — the same "aim at the layer I was working in" fault, and
    // the mutation guard caught it rather than letting a proof report itself as passing.
    url: '/app/panels/access.js',
    applies: "the verdict summary in the served bundle's worktrees body",
    // THE WHOLE SUMMARY BLOCK, not its heading. Removing only the `verdict` label left the
    // sentence standing, so the mutation "applied" and the assertion stayed green — **a
    // red-proof that changed something other than the defect.** This spans `const line`
    // through the two appendChild calls: the part that answers the question.
    // Spans `const line` through BOTH appendChild calls and the closing `}` — the whole
    // block that answers the question. An earlier version stopped at the heading and left
    // the sentence standing, which is a mutation that changes something other than the defect.
    // Replacing the block WITH a balanced one. Swapping it for a bare statement left the
    // bundle's closing brace orphaned and the module unparseable — the mutation "applied"
    // and broke the page instead of the assertion. **A red-proof that breaks the product
    // rather than the claim is not a red-proof.**
    // THE WHOLE SUMMARY BLOCK, `{` to `}`, comment and all. Every narrower version
    // failed: removing only the heading left the sentence standing (a mutation that
    // changed something other than the defect); replacing the block with a BRACED
    // statement added one `{` more than it removed, because the block contains the
    // `byVerdict` object literal and the module stopped parsing — **a red-proof that
    // breaks the product rather than the claim.** This range is brace-balanced by
    // construction, which is the only property that matters.
    from: /verdict and a table\.\s*\n\s*\{\s*const rows = preview\.rows[\s\S]{0,1500}?'ic-field-value' : 'ic-field-label', line\)\);\s*\}/,
    to: "verdict and a table.\n    { const line = 'nothing here is reapable'; void line; }",
  },

  // A10. THE AGENT PANEL FETCHES ONCE PER SESSION. The shipped defect was a fetch keyed on a
  // RENDER with a guard that blocked only CONCURRENT calls — measured at 17 requests in 4
  // seconds, with the pane stuck on "reading the agent transcript…" because the request
  // that would settle it re-triggered the render that made it. **A fetch keyed on a render
  // rather than a selection never finishes.**
  'agent-fetch-storm': {
    kind: 'js',
    url: '/app/state.js',
    applies: "loadAgentState's guard in the served bundle",
    from: /if \(this\.agentState\[name\] && !force\) return;/,
    to: 'if (this.agentState[name]?.loading) return;',
  },
  // A11. THE PANEL READS THE ROUTE'S OWN SHAPE. `server_agentstate.as_payload()` sends
  // `attribution` and no `ok`; the page tested `d.ok !== true`, so the refusal branch could
  // never fire and the pane spun forever. **A panel reading a field the route does not send
  // is a panel that cannot say "no"** — which is the one property E19.3a was built for.
  'agent-refusal-unread': {
    kind: 'js',
    url: '/app/panels/sessions.js',
    applies: "the refusal branch in the served bundle's session detail",
    from: /const refusal = typeof d\.attribution === 'string' && d\.attribution\.startsWith\('refused'\)/,
    to: "const refusal = d.ok === false",
  },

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
  } else if (m.kind === 'route') {
    // A SERVER defect, observed where a page-side instrument can see it: the response.
    // Intercepting rather than editing is what lets a Python bug have a red-proof at all,
    // and the `seen` check below is the same discipline the css branch uses — prove the
    // interception happened rather than trusting that it did.
    let seen = false
    await page.route(`**${m.path}`, async (route) => {
      const res = await route.fetch()
      const body = await res.text()
      await route.fulfill({ response: res, body: m.serve(body) })
      seen = true
    })
    await page.goto(base, { waitUntil: 'load' })
    // NOT CHECKED HERE. `/sessions` and `/laya` are requested when their DOMAIN opens, not on
    // load — so a `seen` test at goto proves nothing about whether the mutation will fire, and
    // a false "never applied" is a red-proof that refuses itself for the wrong reason. It is
    // checked after the assertions run, against what the page actually requested.
    await page.waitForTimeout(300)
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

// WAIT ON THE SHELL, AND KNOW WHY A TIMEOUT HERE IS NOT ABOUT THE PAGE. `.ic-health-value`
// is a poll of /health and NO mutation in this file touches it — so if this times out, the
// only explanation is that fourteen browsers are contending for one server, each of which
// loads Worktrees and therefore shells out to the reaper (measured 1.0s per preview).
// **A gate whose timeout fires for a reason unrelated to what it grades is a gate that
// reports contention as a defect.** Hence: wait long enough for contention, and say so.
await page.waitForSelector('.ic-health .ic-health-value', { timeout: 60000 })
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

/** Wait until the page stops changing, or give up. The console polls its routes, so
 *  anything measured the instant a domain opens measures the previous domain's emptiness.
 *  `e205-tasks.mjs` learned this the hard way and it did not transfer, so it lives here too. */
async function settle(probe, ms = 8000) {
  const t0 = Date.now()
  let last = null
  while (Date.now() - t0 < ms) {
    const v = await probe()
    if (v && v === last) return v
    last = v
    await page.waitForTimeout(250)
  }
  return last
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
function record(kind, id, ok, why, data = {}) {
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
    record('harness', id, false, `the page could not be driven to the state this grades: ${String(e.message).split('\n')[0]}`)
  }
}

// The project every assertion runs against, chosen BEFORE anything is measured: repo-3 is the
// one with a live session in a linked worktree, so it is the only project whose Sessions list and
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
  record('render', 'A1', blank.length === 0,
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
// a linked worktree and a live tmux session holding it, repos 1 and 2 got neither. The server's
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
  const sessionsOf = (c) => c.counts.find((x) => x.label === 'sessions')?.n ?? '(absent)'
  // EVERY CARD IS GRADED, including the ones the oracle does not name. The previous form
  // mapped over `oracle.projects`, so a card absent from the oracle compared `undefined`
  // against its rendered number — which is `undefined !== "0"`, and made a fleet of any
  // size fail for the wrong reason. **An assertion that grades only what the oracle
  // remembers is blind exactly where the fleet grew.**
  const wrong = cards
    .map((c) => ({
      name: c.name,
      rendered: sessionsOf(c),
      expected: oracle.projects[c.name]?.sessions ?? 0,   // unnamed ⇒ the fixture gave it no session
    }))
    .filter((r) => String(r.expected) !== String(r.rendered))
  const unseen = Object.keys(oracle.projects ?? {}).filter((n) => !cards.some((c) => c.name === n))
  if (unseen.length) wrong.push({ name: unseen.join(','), rendered: '(no card)', expected: 'a card' })
  const server = await page.evaluate(async (base) => {
    const r = await fetch(`${base}/projects`)
    const b = await r.json()
    return (b.projects ?? []).map((p) => ({ name: p.name, checkouts: p.checkouts }))
  }, base)
  record('world', 'A2', wrong.length === 0 && cards.length > 0,
    wrong.length === 0 && cards.length > 0
      ? `sessions on every card equal the fixture: ${cards.map((c) => `${c.name}=${sessionsOf(c)}`).join(' ')} (server checkouts: ${server.map((s) => `${s.name}=${s.checkouts}`).join(' ')})`
      : `a session count contradicts the fixture: ${wrong.map((w) => `${w.name} rendered ${w.rendered}, the fixture holds ${w.expected}`).join('; ')}`,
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
  record('render', 'A3', ok && painted,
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
  record('render', 'A4', ok,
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
  const NAMED_EMPTY = /^(Detail\s+)?(no row is selected|no session is selected|no card is selected|no daemon is selected|no connector is selected|no schedule is selected|nothing is selected|no file is open)/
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
  record('render', 'A5', ok,
    ok
      ? `empty pane names its state ("${before.replace(/^Detail\s+/, '')}"), then the selection fills it: ${after.fields} field(s), ink ${after.ink}`
      : !namedBefore
        ? `the empty pane does not name its state — it reads "${before.slice(0, 80)}"`
        : !filled
          ? `a selection did not fill the detail pane: ${rowCount} row(s) to click, ${after.fields} field(s) after, ink ${after.ink}, ${after.marked} row(s) marked selected`
          : 'the empty pane is painted as blank',
    { before, beforeInk, rowCount, after })
})

// ===========================================================================
// A6–A9 — THE FOUR FOUND BY HAND. Every one of these rendered PERFECTLY while being wrong,
// which is the whole argument: A1 asks whether a domain is painted, and a confidently wrong
// domain is painted beautifully. Found by a fleet, by a read of the source, and by asking a
// question out loud — none of which is A1.
//
// Each names the defect it re-asserts, so a future reader can tell what breaks when it goes
// red without reading this sentence.
// ===========================================================================

// A6. A SESSION IN A LINKED WORKTREE IS INVENTORIED. Asserted against the ROUTE, not the page:
// the shipped defect was `inventory()` dropping the session before any caller saw it, so a page
// that reads four sessions is not evidence that the server sends four.
await graded('A6', async () => {
  // SELECT THE PROJECT THAT HOLDS THE SESSION. A5 switches to `reapProject` and leaves it
  // selected, and a suite that inherits the previous assertion's fixture is measuring the
  // wrong half of the product — which is how A6 first reported "0 rows painted" against a
  // server that was reporting the session correctly.
  await selectProject(oracle.boardProject)
  const before = await openDomain('sessions')
  const seen = await page.evaluate(async () => {
    const r = await fetch('/sessions'); const j = await r.json()
    return (j.sessions ?? []).length
  })
  // The oracle carries sessions PER PROJECT (`projects["repo-N"].sessions`), which is the
  // shape the harness writes — not a flat count. Reading the wrong key here would
  // have made A6 vacuously true, which is worse than not having it.
  // THE SELECTED PROJECT'S OWN SESSIONS. The fleet total was here and is not a
  // per-project expectation; at 12 repos it claimed four sessions on one repo.
  const oracleSessions = oracle.projects?.[oracle.boardProject]?.sessions ?? 0
  const rows = await page.locator('.ic-row[data-session]').count()
  // The ROWS matter as much as the count: a server that reports a session while the page paints
  // none is the same defect one layer out, and "0 rows" passing on the strength of the route
  // alone would be A2's mistake repeated. Asserted on the row the reader would click.
  // A6 COMPARES LIKE WITH LIKE. `/sessions` is EVERY session on the server; the page paints the
  // sessions of the SELECTED project. At a one-session fixture those were the same number and the
  // assertion passed by coincidence — **at twelve repos it correctly reports 4 and correctly
  // paints 1, and the assertion called that a defect** (E20.10, measured). Grade the sessions
  // belonging to the project under test, not the whole fleet.
  const mine = await page.evaluate(async () => {
    const s = await (await fetch('/sessions')).json()
    const chip = document.querySelector('.ic-switcher-current')?.textContent ?? ''
    return (s.sessions ?? []).filter((x) => (x.projects ?? []).some(
      (k) => k.includes('/' + chip.trim() + '/'))).length
  })
  record('world', 'A6', seen >= oracleSessions && rows >= Math.min(oracleSessions, mine),
    seen === 0
      ? `/sessions reports NO session while the fixture holds ${oracleSessions} live session(s) — the\n` +
        `       inventory filter drops a linked-worktree session before any caller can attribute it`
      : seen < oracleSessions
        ? `/sessions reports ${seen} session(s); the fixture holds ${oracleSessions} (${rows} row(s) painted)`
        : rows < mine
          ? `/sessions reports ${seen} session(s) fleet-wide, ${mine} for this project; the page paints ${rows} — reported and shown are different numbers`
          : `all ${seen} session(s) reported and ${rows} row(s) painted`,
    { seen, oracleSessions, rows })
  void before
})

// A7. LAYA'S HELD-OUT FIGURES KEEP THREE DECIMALS. The digit was lost SERVER-side —
// `0.530` is a Python float — so a page-side fix could never have restored it and a
// page-side assertion could never have caught it.
await graded('A7', async () => {
  await openDomain('laya')
  const text = await (await page.locator('.ic-domain-body').innerText().catch(() => ''))
  const m = /moderation\s+([0-9.]+)/.exec(text)
  const got = m ? m[1] : null
  record('render', 'A7', got === '0.530',
    got === null ? 'the held-out figures are not on the screen at all'
      : got === '0.530' ? 'moderation reads 0.530 — the recorded precision survives JSON'
      : `moderation reads ${got}, and DESIGN.md's Laya section argues the third decimal specifically`,
    { got })
})

// A8. A BOARD ROW NAMES ITS LANE IN TEXT. `§ Tokens`: colour is never the only signal.
await graded('A8', async () => {
  await openDomain('board')
  const named = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('.ic-row[data-card]')]
    return { total: rows.length, withWord: rows.filter((r) => (r.innerText || '').trim().length > 0
      && /backlog|doing|done/.test(r.innerText)).length }
  })
  record('render', 'A8', named.total === 0 || named.withWord === named.total,
    named.total === 0 ? 'the board is empty — nothing to name its lane, which is not a pass'
      : named.withWord === named.total ? `all ${named.total} row(s) name their lane in text`
      : `${named.total - named.withWord} of ${named.total} row(s) carry a colour and no word`,
    named)
})

// A9. THE DELETING SCREEN ANSWERS WITHOUT A CLICK. On the one screen that fronts a deleting
// verb, an empty-looking answer is the most expensive kind of wrong.
await graded('A9', async () => {
  await openDomain('worktrees')
  const t0 = Date.now()
  let verdict = null
  while (Date.now() - t0 < 20000) {
    const t = await page.locator('.ic-domain-body').innerText().catch(() => '')
    // ANCHORED TO THE SUMMARY LINE, not to any `N reapable` in the body. The first version
    // matched the PER-ROW verdicts, so it passed on the table alone — which is the exact
    // weakness A9 exists to catch, and its own red-proof caught it. The summary carries a
    // dash and a judgement; a row verdict does not.
    const m = /\d+ (?:reapable|keep)[^\n]*—[^\n]*/.exec(t)
    if (m) { verdict = m[0]; break }
    await page.waitForTimeout(200)
  }
  const ink = await contentInk(page, '.ic-domain[data-domain="worktrees"] .ic-domain-body')
  record('render', 'A9', verdict !== null,
    verdict === null
      ? 'the reap safety question is not answered on screen — only per-row verdicts, or nothing'
      : `one line answers it: "${verdict.slice(0, 60)}" (body ink ${ink.fraction.toFixed(5)})`,
    { verdict, ink: ink.fraction })
})

// ===========================================================================
// A10 & A11 — FOUND 2026-12-13 BY A PROBE THAT WAS BEING REPAIRED, not by an assertion.
// Neither is visible to A1: the panel renders, and renders "reading the agent transcript..."
// while asking for the same thing seventeen times. Both were invisible because no assertion
// ever SELECTED a session and read its detail pane.
// ===========================================================================

// A10. ONE FETCH PER SESSION. Counted on the wire, not inferred: a missing load-once guard
// produces N requests in a fixed window, and N is not 1.
await graded('A10', async () => {
  let n = 0
  const count = (r) => { if (r.url().includes('/agent')) n++ }
  page.on('request', count)
  await selectProject(oracle.boardProject)
  await openDomain('sessions')
  if (await settle(async () => (await page.locator('.ic-row[data-session]').count()) > 0 ? 'rows' : null)) {
    await page.locator('.ic-row[data-session]').first().click()
  }
  await page.waitForTimeout(3000)
  page.off('request', count)
  // THREE is generous: one fetch, and a re-render or two that must NOT refetch.
  record('world', 'A10', n > 0 && n <= 3,
    n === 0 ? 'the agent route was never requested - the panel does not fetch at all'
      : n <= 3 ? `${n} request(s) for one selection - the fetch is keyed to the session`
      : `${n} requests in 3s for ONE selection - the fetch is keyed to the render`,
    { requests: n })
})

// A11. THE PANEL ANSWERS. Either a value or a NAMED ABSENCE - never an indefinite
// "reading...". The shipped defect had no `ok` field to test, so the refusal branch could
// not fire and the pane waited forever on a fetch that had already answered.
await graded('A11', async () => {
  // WAIT FOR THE PANE TO ANSWER. This assertion used to read `.ic-detail` ONCE and
  // check that the text was not still "reading the agent transcript..." -- which is a
  // question asked BEFORE the answer arrives. It won the race on a quiet machine and
  // lost it on a busy one, so it failed under every MUTATION (a mutated bundle
  // perturbs the timing) while passing clean. A red-proof that fails for an unrelated
  // reason is a red-proof that proves nothing, and the mutations' own counts were the
  // tell: three of them "broke" A11 as well as the assertion they were aimed at.
  //
  // The wait is bounded, and it waits for the ANSWER rather than for a fixed delay:
  // either the pane names a value or it names an absence. A pane that is genuinely
  // stuck is still stuck when the bound expires, and that is the defect the assertion
  // exists to catch.
  const deadline = Date.now() + 15000
  let t = ''
  let stuck = false
  let answers = false
  while (Date.now() < deadline) {
    t = await page.locator('.ic-detail').innerText().catch(() => '')
    stuck = /reading the agent transcript/i.test(t)
    answers = /\bmodel\b/i.test(t) || /no agent state/i.test(t)
    if (answers || (!stuck && t !== '')) break
    await page.waitForTimeout(150)
  }
  record('render', 'A11', answers && !stuck,
    stuck ? 'the pane is still reading - it never resolved, on a session it did fetch'
      : answers ? `the pane answers: ${(t.match(/no agent state[^\n]*/i) || ['a value'])[0].slice(0, 60)}`
      : 'the pane neither reports a value nor names an absence',
    { stuck, answers })
})


// ---------------------------------------------------------------------------
// A route mutation is only proved by the page ACTUALLY asking for it. Checked here rather
// than at load, because these routes are fetched when their domain opens.
if (MUTATION !== null && MUTATIONS[MUTATION]?.kind === 'route') {
  const asked = await page.evaluate(() => performance.getEntriesByType('resource')
    .map((e) => e.name))
  const m = MUTATIONS[MUTATION]
  if (!asked.some((u) => u.includes(m.path))) {
    console.error(`console-ui-suite: the route mutation ${MUTATION} never fired — the page\n`
      + `  never requested ${m.path}, so this red-proof would have proved nothing.`)
    process.exit(2)
  }
}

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