// JOURNEY: a board card's title is readable. The real console, the real split, the
// shipped stylesheet, and a sweep of viewport widths that crosses the band where the
// horizontal arrangement stops being able to hold seven columns.
//
// WHY A BROWSER AND NOT A PARSE OF console.css. `coder` § Never assert source text: a
// check that greps `grid-template-columns` out of the sheet proves someone edited the
// file and nothing whatever about the page. `.ic-card` declared SIX tracks, the row
// builder appends SEVEN children, and the title fell into an implicit track that
// resolved to its min-content width — 3px — and wrapped one word per line. Nothing in
// the file was syntactically wrong and no assertion reading the file would have caught
// it; only a laid-out box has the width.
//
// WHY THE WHOLE SHELL AND NOT `renderBoardBody` ALONE. THIS IS THE SECOND VERSION OF
// THIS GUARD, and the first one was green over a broken surface for a reason that was
// not the assertion's fault. It mounted `renderBoardBody` straight into a `<div>`, so
// every card got the FULL viewport width — and the defect T-SWEEP-11 is not in the row
// at all, it is in the SPLIT: `ConsoleShell.tree` puts the detail pane at a fixed 420px
// and stacks only under `ConsoleShell.NARROW_MAX` (800), so between 800 and ~1000 the
// list was asked to hold seven columns in `100vw - 420`. Measured on the live console,
// the title's column went 635 · 295 · 219 · 195 · 155 · 95 · 45 · **0** across
// 1440→800 and the median card stood 1615px tall. A fixture that never builds the split
// cannot see any of that, and the guard it drove passed at 1440/1024/800/420 while the
// product collapsed. **The fixture has to contain the thing the defect is in.**
//
// So this mounts the PRODUCT'S OWN `console/dist/ConsoleShell.js` against a stub server
// that answers the five reads a boot makes, and opens the board with a click on the nav
// item — the same gesture an operator makes. The layout tree, the `data-width` flag and
// the 420 are the shipped ones. If `ConsoleShell.tree` changes, this follows it; it
// does not restate it.
//
// THE FLEET IS BUILT SO THE WORST CARD IS PROVABLY WORST. The first version measured
// the FIRST TWO cards and reported green while a third collapsed to 0px. A guard that
// samples by position measures whichever cards the author happened to write first. Here
// the assertions run against EVERY card at EVERY width, the per-width verdict is the
// MINIMUM over the fleet, and the card the detail lines are printed for is the one that
// measured worst — not the one that came first.
//
// THE WIDTHS CROSS THE CLIFF, NOT FOUR CLEAN PLACES. 380/560/700/799/800/860/920/980/
// 1040/1120/1280/1440: the band either side of the 800 stacking breakpoint and either
// side of the width at which the remainder stops holding a row. Four samples at 1440 /
// 1024 / 800 / 420 each sat on one side of that band and the guard passed all four
// times.
//
// THE MUTATIONS ARE THE POINT, AND THERE ARE THREE BECAUSE THE PRODUCT HAD TWO DEFECTS.
// `--mutate=implicit-track` re-asserts `5f170d2`'s own pre-fix declarations — the six
// tracks, and `grid-column: auto` on every child the fix named — on the way to the
// browser, never by changing what the assertions look at. `--mutate=container-blind`
// takes the card's `@container` decision away, which is how T-SWEEP-11 reached every
// width at once, and `--mutate=split-too-early` puts the split's threshold back to the
// chrome's 800, which is the disagreement the shell had. A mutation that cannot be applied
// REFUSES with exit 2 rather than passing silently: "the defect is gone" and "my
// mutation did not land" are different facts and only one is green.
//
// usage:  node iahp-desktop/console/tests/board-row-columns.mjs [--mutate=implicit-track|container-blind|split-too-early]
// exit:   0 every assertion passed at every width
//         1 an assertion failed
//         2 the check could not run (stale bundle, mutation would not apply)
//         3 the pixel rung is absent — an unavailable instrument, not a failed check

import { createServer } from 'node:http'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const CONSOLE = dirname(dirname(fileURLToPath(import.meta.url)))
const DIST = join(CONSOLE, 'dist')
const MUTATE = (process.argv.slice(2).find((a) => a.startsWith('--mutate=')) ?? '').slice(9)
const ALLOWED_MUTATIONS = ['implicit-track', 'container-blind', 'split-too-early']

const WIDTHS = [380, 560, 700, 799, 800, 860, 920, 980, 1040, 1120, 1280, 1440]

let pass = 0
let fail = 0
const ok = (kind, name, detail = '') => { pass++; console.log(`  ok    ${name}${detail ? '  — ' + detail : ''}`) }
const bad = (kind, name, why) => { fail++; console.log(`  FAIL  ${name} — ${why}`) }

// --- the rung, and the refusal that is not a failure -------------------------
let chromium
try {
  const pw = await import('playwright')
  chromium = pw.chromium ?? pw.default?.chromium
} catch {
  console.log('board-row-columns: playwright is not importable here — the pixel rung is absent')
  process.exit(3)
}
if (chromium === undefined) { console.log('board-row-columns: no chromium in the rung'); process.exit(3) }

// --- console/dist IS THE PAGE UNDER TEST --------------------------------------
// Driving iahp-desktop/console/src, or last build's console/dist, is how ten harnesses in this repo
// reported green on a change that was never loaded. Compare src against the newest FILE
// inside dist — a directory's mtime does not move when a rebuild overwrites the same
// filenames, so a `-newer dist` test refuses forever once src is touched.
const newestUnder = (dir) => {
  let newest = 0
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name)
      if (e.isDirectory()) walk(p)
      else newest = Math.max(newest, statSync(p).mtimeMs)
    }
  }
  walk(dir)
  return newest
}
const newestDist = newestUnder(DIST)
if (newestDist === 0) { console.log('board-row-columns: console/dist is empty — build first'); process.exit(2) }
if (newestUnder(join(CONSOLE, 'src')) > newestDist) {
  console.log('board-row-columns: iahp-desktop/console/src is newer than console/dist — rebuild (`npm run build`) first')
  process.exit(2)
}

// --- the assets, with the two mutations applied on the way to the browser ------
const INDEX_HTML = readFileSync(join(CONSOLE, 'index.html'), 'utf8')
let css = readFileSync(join(CONSOLE, 'public/console.css'), 'utf8')
let shellJs = readFileSync(join(DIST, 'ConsoleShell.js'), 'utf8')

// `5f170d2`'s own pre-fix declarations, restored on the way to the browser. `!important`
// because the narrow arrangement's rules are more specific than `.ic-card`, and an
// important declaration beats a normal one whatever its specificity — which is the point:
// the mutation has to reach the narrow layout too, or it proves the wide one and calls
// that coverage.
const SHIPPED_DEFECT = `
.ic-card { grid-template-columns: 3px 1ch max-content max-content max-content 1fr !important; }
.ic-card .ic-lane-bar { grid-column: 1 !important; grid-row: auto !important; }
.ic-card .ic-lane-name { grid-column: auto !important; grid-row: auto !important; }
.ic-card .ic-row-mark { grid-column: auto !important; grid-row: auto !important; }
.ic-card .ic-held { grid-column: auto !important; grid-row: auto !important; }
.ic-card .ic-badge { grid-column: auto !important; grid-row: auto !important; }
.ic-card .ic-id { grid-column: auto !important; grid-row: auto !important; }
.ic-card .ic-row-rest { grid-column: auto !important; grid-row: auto !important; }
`

// T-SWEEP-11's defect, restored IN THE PRODUCT, in the two halves it had.
//
// HALF ONE — the card. `container-blind` takes the `@container` block out of the decision
// by re-asserting the wide row's declarations `!important` on every card, which is exactly
// what `body[data-width="narrow"] .ic-card` used to do when `data-width` said "wide": one
// shape for the whole page, chosen by the window instead of by the box the card is in.
// Written as CSS because the card's arrangement IS CSS, and a mutation that has to be
// translated into another language stops being the thing it restores.
const CONTAINER_BLIND = `
.ic-card {
  grid-template-columns:
    3px max-content max-content max-content max-content max-content minmax(0, 1fr) !important;
}
.ic-card .ic-lane-bar { grid-column: 1 !important; grid-row: 1 !important; }
.ic-card .ic-lane-name { grid-column: 2 !important; grid-row: 1 !important; }
.ic-card .ic-row-mark { grid-column: 3 !important; grid-row: 1 !important; }
.ic-card .ic-held { grid-column: 4 !important; grid-row: 1 !important; }
.ic-card .ic-badge { grid-column: 5 !important; grid-row: 1 !important; }
.ic-card .ic-id { grid-column: 6 !important; grid-row: 1 !important; }
.ic-card .ic-row-rest { grid-column: 7 !important; grid-row: 1 !important; }
`

// HALF TWO — the shell. `split-too-early` puts the split's threshold back to the chrome's
// 800, which is the disagreement itself: the pane appears beside the list while the leaf
// still has the nav's 169px taken out of it, so at 800px the list is handed 211px and
// neither row shape fits in it. Rewritten onto the COMPILED shell rather than onto the
// fixture, because the fixture builds the split by asking the shell for it.
const restoreSplitAt800 = () => {
  const before = shellJs
  shellJs = shellJs.replace(/const WIDE_MIN = [^;]+;/, 'const WIDE_MIN = 800;')
  return shellJs !== before
}

if (MUTATE === 'implicit-track') {
  css += SHIPPED_DEFECT
} else if (MUTATE === 'container-blind') {
  css += CONTAINER_BLIND
} else if (MUTATE === 'split-too-early') {
  if (!restoreSplitAt800()) {
    console.log('board-row-columns: --mutate=split-too-early did not match the shipped WIDE_MIN — refusing to report green')
    process.exit(2)
  }
} else if (MUTATE !== '') {
  console.log(`board-row-columns: no mutation named "${MUTATE}" (${ALLOWED_MUTATIONS.join(' | ')}) — refusing to report green`)
  process.exit(2)
}

// @tswb/core is resolved the way the real server resolves it — dist/ then the package
// root — so the split under test is the engine's own, not a stand-in for it.
const PKG = join(CONSOLE, 'node_modules/@tswb/core')
if (!existsSync(join(PKG, 'dist', 'index.js'))) {
  console.log(`board-row-columns: ${PKG} has no dist/index.js — the layout engine is not installed here`)
  process.exit(2)
}
const readAsset = (url) => {
  if (url === '/' || url.startsWith('/?')) return INDEX_HTML
  // The two MUTATED copies are served from the variables, not from disk. Reading the files
  // here instead made `--mutate=implicit-track` report green on the unmutated page — a
  // red-proof that proves nothing is worse than none, and this one reported PASSING.
  if (url === '/app/ConsoleShell.js') return shellJs
  if (url === '/console/console.css') return css
  if (url.startsWith('/app/')) return readFileSync(join(DIST, url.slice(5)), 'utf8')
  if (url.startsWith('/console/')) return readFileSync(join(CONSOLE, 'public', url.slice(9)), 'utf8')
  if (url.startsWith('/@tswb/core/')) {
    const rest = url.slice('/@tswb/core/'.length)
    for (const dir of [join(PKG, 'dist'), PKG]) {
      try { return readFileSync(join(dir, rest), 'utf8') } catch { /* try the next mount */ }
    }
    return null
  }
  return null
}

// --- the stub server: the five reads a boot makes ------------------------------
// NOT A MOCK OF THE SHELL. Every field below is the shape the page reads, and every
// card is the shape the server sends; what is stubbed is the server, which is the only
// thing this guard has no business standing up (a real one needs a real registry, real
// worktrees and a live tmux session — `iahp-desktop/tests/test-console-ui.sh` is the harness for that).
const PROJECT = { key: '/tmp/sweep-fixture/repo', name: 'repo', path: '/tmp/sweep-fixture/repo', reachable: true }

// THE FLEET, sized off the REAL board rather than invented. The widths and lengths are
// read off `GET /projects/<key>/board` from a live console: real ids run to 41
// characters (`E20.10-a-long-epic-part-identifier-0007`) and real card lines to ~190
// characters of title. The third card carries BOTH, plus a holder, because ids and
// titles are independent fields — the row with the least room on it is the one that has
// the most in every column at once, and a fixture that only ever pairs a long id with a
// short title (or the reverse) is a fixture that never builds the worst row.
//
// Measuring cards 1 and 2 measured neither. That is not a coincidence: they were written
// first and the third card was added later, and the guard that sampled by POSITION never
// saw it. The per-width verdict here is the MINIMUM over the whole fleet.
//
// `raw_id` AND `collides_with` ARE ON EVERY CARD, and they were MISSING here until T-SWEEP-13
// put the collision on the row. `renderBoardBody` reads `c.collides_with.length`, this fleet
// sent neither field, and the guard's own board therefore threw inside the render: every width
// timed out at `waitForFunction` with the driver dead before printing a tally. A green suite's
// fixture describing a card the server stopped sending is the same defect as a green suite
// driving last build's code, and the guard caught it on the first run after the change.
const CARDS = [
  { id: 'T-EVIDENCE.2', raw_id: 'T-EVIDENCE.2', collides_with: [], lane: 'backlog', priority: 'P2', holder: 'reviewer', kind: 'part', path: 'docs/TODO.md', line: 4,
    text: '**T-EVIDENCE.2** — make a rung availability verified at point of use, never trusted from the file, because a harness that trusted it drove a page that never opened' },
  { id: 'E20.10-a-long-epic-part-identifier-0007', raw_id: 'E20.10', collides_with: [], lane: 'backlog', priority: 'P1', holder: '', kind: 'task', path: 'docs/TODO.md', line: 9,
    text: '**E20.10** — a deliberately long identifier beside a short sentence' },
  { id: 'E15.25-console-locked-layout-does-not-fit', raw_id: 'E15.25', collides_with: [], lane: 'backlog', priority: 'P0', holder: 'sweeper', kind: 'part', path: 'docs/TODO.md', line: 17,
    text: '**E15.25** — the locked console draws the nav as one column beside a detail pane that is fixed at 420, so the list is handed whatever is left over, and the board row is asked to lay seven columns out of it' },
  // AND THE FIFTH IS A COLLIDING CARD, because a duplicate id puts a sentence in the title cell
  // and the row with the most in every column at once is the row this guard exists to grade.
  // It carries a long id AND a long title AND a sibling id long enough to name, so its title
  // cell is the fullest one the board can draw. Its `id` is the shape `_identify()` actually
  // mints — `<raw_id>@<BASENAME>:<line + 1>` — which is why the path says `docs/TODO.md` and
  // the id says `TODO.md`.
  { id: 'T001@TODO.md:12', raw_id: 'T001', collides_with: ['T001@TODO.md:54'], lane: 'backlog', priority: 'P1', holder: 'sweeper', kind: 'task', path: 'docs/TODO.md', line: 11,
    text: '**T001** — a written id that two lines of this file both carry, so the board mints a positional id for each of them and the operator has to be told which one this row is' },
  { id: 'T-SWEEP-11', raw_id: 'T-SWEEP-11', collides_with: [], lane: 'backlog', priority: 'P1', holder: '', kind: 'task', path: 'docs/TODO.md', line: 22,
    text: '**T-SWEEP-11** — the board row collapses across a viewport band' },
]

const json = (res, body) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)) }

const server = createServer((req, res) => {
  const url = req.url ?? '/'
  if (url.startsWith('/health')) {
    return json(res, { ok: true, pid: 4242, started_at: 0, uptime_s: 12, config_mtime_ns: 0, registry_taken_at: 0,
      parts: ['E15.1', 'E15.2', 'E15.4', 'E15.6', 'E15.7', 'E15.10', 'E15.16', 'E15.18', 'E15.20', 'E15.24'] })
  }
  if (url.startsWith('/config')) return json(res, { config: { scanRoots: ['/tmp/sweep-fixture'], managed: ['/tmp/sweep-fixture'] }, digest: 'd1' })
  if (url.startsWith('/projects/') && url.includes('/board')) {
    return json(res, { repo: PROJECT.key, view: 'combined', lanes: { backlog: CARDS, doing: [], done: [] }, unparsed: 0 })
  }
  if (url === '/projects' || url === '/projects?') return json(res, { projects: [PROJECT] })
  const body = readAsset(url)
  if (body === null) { res.writeHead(404); return res.end('no route') }
  const type = url.endsWith('.css') ? 'text/css' : url.endsWith('.js') ? 'text/javascript' : 'text/html'
  res.writeHead(200, { 'content-type': type })
  res.end(body)
}).listen(0, '127.0.0.1')
await new Promise((r) => server.once('listening', r))
const base = `http://127.0.0.1:${server.address().port}/`

const browser = await chromium.launch({ headless: true })
console.log(`board-row-columns: ${MUTATE ? `mutation "${MUTATE}" (a shipped defect, restored)` : 'shipped stylesheet and shipped shell'} — ${WIDTHS.length} widths, ${CARDS.length} cards`)

// --- one page, resized. A resize is a real gesture and it is what an operator does;
//     reloading per width would cost a boot (four reads) for the same boxes. ---------
const ctx = await browser.newContext({ viewport: { width: WIDTHS[0], height: 900 } })
const page = await ctx.newPage()
const noise = []
page.on('pageerror', (e) => noise.push(String(e)))
await page.goto(base)
await page.waitForFunction(() => document.querySelector('[data-domain="board"]') !== null)
// THE GESTURE. The nav press, not a state poke — the board only mounts on a click, and a
// fixture that mounted it directly would skip the layout application this guard is about.
await page.click('[data-domain="board"]')
await page.waitForFunction((n) => document.querySelectorAll('.ic-card').length === n, CARDS.length)

// Everything measured, in one pass, per card.
const MEASURE = () => [...document.querySelectorAll('.ic-card')].map((card) => {
  const cs = getComputedStyle(card)
  const box = card.getBoundingClientRect()
  const padRight = parseFloat(cs.paddingRight)

  // THE WIDTH A CHILD'S OWN TEXT CANNOT GO BELOW. Measured, not guessed: an off-screen
  // probe carrying the same font and the same `white-space` as the child, sized to
  // `min-content`. For a `nowrap` child that is the whole string, which is exactly what
  // `nowrap` means; for a wrapping child it is its longest word, which is the width at
  // which it stops being one word per line. This is the question the defect turns on and
  // it cannot be answered by reading the stylesheet, by counting tracks, or by looking at
  // boxes — in the shipped layout the title's column was 3px for a longest word of 60px,
  // and the LANE NAME's was 9px for "backlog".
  const minContentOf = (k) => {
    const kcs = getComputedStyle(k)
    const probe = document.createElement('div')
    probe.style.cssText = 'position:absolute;visibility:hidden;left:-9999px;top:0;width:min-content'
    probe.style.font = kcs.font
    probe.style.whiteSpace = kcs.whiteSpace
    probe.textContent = k.textContent
    document.body.appendChild(probe)
    const w = probe.getBoundingClientRect().width
    probe.remove()
    return w
  }

  const children = [...card.children].map((k) => {
    const b = k.getBoundingClientRect()
    return {
      cls: k.className,
      w: b.width,
      top: b.top,
      minContent: minContentOf(k),
      // The id is `white-space: nowrap`, so its own content width is exactly "what it
      // needs" — which is what the row is supposed to give it and no more.
      sw: k.scrollWidth,
      // Where the TEXT actually ends. A `nowrap` child whose column is narrower than
      // its content keeps painting past its own box — the box ends where the track
      // ends, the ink does not, and only the second one reaches the operator.
      inkRight: b.right + Math.max(0, k.scrollWidth - b.width),
      h: b.height,
      text: k.textContent ?? '',
    }
  })
  const by = (c) => children.find((k) => k.cls === c)
  const rest = by('ic-row-rest')
  const rcs = getComputedStyle(card.querySelector('.ic-row-rest'))
  // THE TITLE'S OWN SINGLE-LINE WIDTH, from the font it is actually set in. The mean
  // glyph advance rather than a guessed average, because A4's ceiling is stated in lines
  // and lines are derived from this number.
  const oneLine = (() => {
    const probe = document.createElement('div')
    probe.style.cssText = 'position:absolute;visibility:hidden;left:-9999px;top:0;width:max-content;white-space:nowrap'
    probe.style.font = rcs.font
    probe.textContent = rest.text
    document.body.appendChild(probe)
    const w = probe.getBoundingClientRect().width
    probe.remove()
    return w
  })()
  return {
    id: card.dataset.card,
    tracks: cs.gridTemplateColumns.split(' ').filter((t) => t.length > 0).length,
    childCount: children.length,
    children,
    cardW: box.width,
    contentRight: box.right - padRight,
    cardH: box.height,
    fontSize: parseFloat(cs.fontSize),
    // ONE MEASURED LINE BOX. The lane name is one short word and is never the wrapping
    // one, so its own height IS the row's line height. The title cannot supply it: a
    // grid item is blockified, so it reports a single client rect however many lines of
    // text it holds, and `line-height: normal` parses to NaN.
    lineH: by('ic-lane-name').h,
    oneLine,
    id_: by('ic-id'),
    rest,
    widestRight: Math.max(...children.map((k) => k.inkRight)),
    // WHICH child actually ends furthest right, and by how much past ITS OWN text the box
    // is — `scrollWidth - clientWidth` is the ink that has nowhere to go, and naming it is
    // the difference between "a card overflows" and a sentence somebody can act on.
    spill: children.reduce((a, k) => (k.inkRight > a.inkRight ? k : a), children[0]),
  }
})

const SWEEP = []
for (const width of WIDTHS) {
  await page.setViewportSize({ width, height: 900 })
  // The shell re-applies its arrangement on `resize`; the panels re-render on the
  // state change that follows. One frame is enough and is what the browser gets anyway.
  await page.waitForFunction((n) => document.querySelectorAll('.ic-card').length === n, CARDS.length)
  await page.waitForTimeout(30)
  const cards = await page.evaluate(MEASURE)
  const arrangement = await page.evaluate(() => document.body.dataset.width)
  // THE WORST CARD, chosen by measurement rather than by position: least room for the
  // title, and a taller card breaks the tie.
  const worst = cards.reduce((a, c) =>
    (c.rest.w < a.rest.w || (c.rest.w === a.rest.w && c.cardH > a.cardH)) ? c : a, cards[0])
  const fleetMinRest = Math.min(...cards.map((c) => c.rest.w))
  const tallest = Math.max(...cards.map((c) => c.cardH))
  SWEEP.push({ width, arrangement, fleetMinRest, tallest, worst: worst.id })

  if (noise.length > 0) { bad('render', `@${width} the page rendered without error`, noise.join('; ')); noise.length = 0 }

  // A1 — NO CHILD'S COLUMN IS NARROWER THAN THE TEXT IN IT, ON ANY CARD IN THE FLEET.
  // This is the brief's own sentence as a measurable condition: a child that gets a real
  // column has one at least as wide as the content it holds, and a child that fell off
  // the end of the template has one that is not. It catches both halves of the shipped
  // layout at once — the title's 3px column against a 60px longest word, and the LANE
  // NAME's `1ch` track laying "backlog" out 9px wide.
  //
  // It replaced two earlier formulations that both went green on the defect. Counting
  // tracks and comparing `gridColumnStart` cannot see it, because `gridColumnStart`
  // reads `auto` for every auto-placed item. Comparing each child's left edge against
  // the declared column starts cannot see it either, because the surplus child does not
  // land past the end of the template — it wraps to a new line at column ONE, whose
  // start is a perfectly declared one.
  const squeezed = cards.flatMap((c) =>
    c.children.filter((k) => k.w < k.minContent - 1).map((k) => ({ c, k })))
  if (squeezed.length === 0) {
    ok('render', `@${width} every child's column fits its own text, on all ${cards.length} cards`,
      `tightest is ${Math.round(Math.min(...cards.flatMap((c) => c.children.map((k) => k.w - k.minContent))))}px of slack, ${arrangement} arrangement`)
  } else {
    bad('render', `@${width} every child's column fits its own text`,
      squeezed.map(({ c, k }) => `${c.id} ${k.cls} ${Math.round(k.w)}px column for ${Math.round(k.minContent)}px of text (${c.tracks} tracks for ${c.childCount} children)`).join('; '))
  }

  // A2 — THE TITLE'S COLUMN HAS A USABLE WIDTH, ON EVERY CARD. 6em is three or four
  // words: not a target, a floor below which the column has stopped being a column. The
  // fleet minimum is the number, which is why this is not a per-card figure.
  const floor = 6 * worst.fontSize
  if (worst.rest.w >= floor) ok('render', `@${width} the narrowest title column is usable`,
    `${Math.round(fleetMinRest)}px ≥ ${Math.round(floor)}px (worst card ${worst.id})`)
  else bad('render', `@${width} the narrowest title column is usable`,
    `${Math.round(fleetMinRest)}px wide on ${worst.id}, below the ${Math.round(floor)}px floor — the row has stopped being a row`)

  // A3 — THE ID'S COLUMN GIVES IT WHAT IT NEEDS AND NO MORE, ON EVERY CARD. This is the
  // half of the brief a width floor cannot reach. board.ts already settles which of the
  // two flexible claims wins: "the title takes what the row has left; the id takes what
  // it needs." An id is `white-space: nowrap`, so "what it needs" is its min-content — and
  // A1 already measured it, because A1 asks the same question of every child.
  //
  // This one was written first against `scrollWidth` and passed on the defect: a grid
  // item's `scrollWidth` is `max(clientWidth, content)`, so a 1238px box holding 67px of
  // id reports 1238 and agrees with itself. `scrollWidth` is kept for A5, where the
  // question really is how far the ink goes; it cannot answer this one.
  // The narrow arrangement gives the id a WHOLE LINE of its own, so a column wider than
  // the id is not the defect there — a child alone on its line is competing with nobody.
  // What the defect looks like is the id on the same line as the meta and still holding
  // slack, because then it took a share that was the title's.
  const fatIds = cards.filter((c) => {
    const alone = c.children.every((k) => k === c.id_ || Math.abs(k.top - c.id_.top) > 1)
    return !alone && c.id_.w > c.id_.minContent + 1
  })
  if (fatIds.length === 0) ok('render', `@${width} every id's column is only as wide as the id`,
    `widest is ${Math.round(Math.max(...cards.map((c) => c.id_.w - c.id_.minContent)))}px of slack`)
  else bad('render', `@${width} every id's column is only as wide as the id`,
    fatIds.map((c) => `${c.id} ${Math.round(c.id_.w)}px column for ${Math.round(c.id_.minContent)}px of id on a shared line`).join('; '))

  // A4 — NO CARD IS TALLER THAN ITS TITLE WOULD BE AT THE FLOOR COLUMN, ON EVERY CARD.
  //
  // THE CEILING IS DERIVED, NOT PICKED. The first version said "8 lines of title", which
  // is a number taken from the fixture it shipped with — a title long enough for "more
  // than one line" and short enough to fit in eight. Re-point the fixture at a real card
  // and the same number stops meaning anything: it failed a card that was merely long,
  // at 1280px, where the layout was FINE. **A ceiling calibrated to the fixture cannot
  // survive a change of fixture, and a guard that fails on correct output is the same
  // defect as one that passes on broken output.**
  //
  // So the ceiling is a statement about the COLUMN, not about a card length: a title laid
  // out at 6em — the floor A2 already demands — takes `ceil(oneLine / floor)` lines, and
  // a row holding that plus its own id line, its meta line and its padding may be exactly
  // that tall and no taller. Anything above it is the title being given LESS than the
  // floor, which is A2's defect showing up as a height. The original six-track defect
  // measured 501-569px for one sentence and T-SWEEP-11 measured 1615-2703px for the same
  // sentence across a 360px-wide band; both are this assertion failing.
  const ceilingOf = (c) => {
    const linesAtFloor = Math.max(1, Math.ceil(c.oneLine / floor))
    // +3 lines: the id's own row where the stacked arrangement gives it one, the lane
    // bar's row in the same shape, and one for the row's own baseline slack.
    return (linesAtFloor + 3) * c.lineH + 3 * c.fontSize
  }
  const tall = cards.filter((c) => c.cardH > ceilingOf(c))
  if (tall.length === 0) {
    ok('render', `@${width} no card is taller than its title at the floor`,
      `tallest ${Math.round(tallest)}px over a ${Math.round(Math.min(...cards.map(ceilingOf)))}px–${Math.round(Math.max(...cards.map(ceilingOf)))}px ceiling, line box ${Math.round(worst.lineH)}px`)
  } else {
    bad('render', `@${width} no card is taller than its title at the floor`,
      tall.map((c) => `${c.id} ${Math.round(c.cardH)}px tall over a ${Math.round(ceilingOf(c))}px ceiling (title column ${Math.round(c.rest.w)}px)`).join('; '))
  }

  // A5 — nothing hangs off the end of any card, TEXT included. § Tokens forbids a
  // sideways scrollbar, and the narrow arrangement's own second attempt gave the id a
  // 245px column for 329px of `nowrap` text: every box ended inside the card while the
  // id painted 84px past its edge. Measuring boxes alone would have called that green.
  const spilled = cards.filter((c) => c.widestRight > c.contentRight + 1)
  if (spilled.length === 0) ok('render', `@${width} nothing overflows any card`,
    `rightmost is inside every card, worst by ${Math.round(Math.max(...cards.map((c) => c.contentRight - c.widestRight)))}px`)
  else bad('render', `@${width} nothing overflows any card`,
    spilled.map((c) => `${c.id} ${c.spill.cls} ends ${Math.round(c.widestRight - c.contentRight)}px past the content edge (${Math.round(c.spill.w)}px box, ${Math.round(c.spill.sw)}px of text)`).join('; '))
}

// THE SWEEP, PRINTED. The brief asks for the measured minimum title width at each width
// and this is it; a reader can see the floor's shape across the band without re-running.
console.log('\n  the sweep — viewport → arrangement, narrowest title column, tallest card')
for (const r of SWEEP) {
  console.log(`    ${String(r.width).padStart(5)}px  ${r.arrangement.padEnd(6)}  title ${String(Math.round(r.fleetMinRest)).padStart(4)}px  card ${String(Math.round(r.tallest)).padStart(5)}px`)
}
console.log('')

await ctx.close()
await browser.close()
server.close()
console.log(`\nboard-row-columns: ${pass} passed, ${fail} failed`)
process.exit(fail === 0 ? 0 : 1)