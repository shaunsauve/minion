// JOURNEY: a board card's title is readable. One card, seven children, four viewport
// widths, and the width of the title's own column measured by a browser rather than
// counted out of the stylesheet.
//
// WHY A BROWSER AND NOT A PARSE OF console.css. `coder` § Never assert source text: a
// check that greps `grid-template-columns` out of the sheet proves someone edited the
// file and nothing whatever about the page. `.ic-card` declared SIX tracks, the row
// builder appends SEVEN children, and the title fell into an implicit track that
// resolved to its min-content width — 3px — and wrapped one word per line. Nothing in
// the file was syntactically wrong and no assertion reading the file would have caught
// it; only a laid-out box has the width.
//
// THE REAL CSS AND THE REAL RENDERER. `console/public/console.css` is served byte for
// byte as the page's own stylesheet and `console/dist/panels/board.js` is the compiled
// `renderBoardBody`, called the way `DomainPanel` calls it. The only thing substituted
// is the five fields of `ConsoleState` that `renderBoardBody` reads, so the row under
// test is the product's own row and not a hand-written imitation of one.
//
// FOUR WIDTHS, because the defect was not width-dependent and a fix that only works
// wide would not have shown it. 1440/1024/800 are the wide arrangement and 420 is the
// narrow one, chosen by the same `innerWidth < 800` predicate `ConsoleShell
// .applyArrangement` uses to set `data-width`.
//
// THE MUTATION IS THE POINT. `--mutate=implicit-track` re-asserts the shipped
// declarations — the six tracks, and `grid-column: auto` on every child the fix named —
// on the way to the browser, never by changing what the assertions look at. A mutation
// that cannot be applied REFUSES with exit 2 rather than passing silently: "the defect
// is gone" and "my mutation did not land" are different facts and only one is green.
//
// usage:  node console/tests/board-row-columns.mjs [--mutate=implicit-track]
// exit:   0 every assertion passed at every width
//         1 an assertion failed
//         2 the check could not run (stale bundle, mutation would not apply)
//         3 the pixel rung is absent — an unavailable instrument, not a failed check

import { createServer } from 'node:http'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const CONSOLE = dirname(dirname(fileURLToPath(import.meta.url)))
const DIST = join(CONSOLE, 'dist')
const MUTATE = (process.argv.slice(2).find((a) => a.startsWith('--mutate=')) ?? '').slice(9)

const WIDTHS = [1440, 1024, 800, 420]

let pass = 0
let fail = 0
const ok = (name, detail = '') => { pass++; console.log(`  ok    ${name}${detail ? '  — ' + detail : ''}`) }
const bad = (name, why) => { fail++; console.log(`  FAIL  ${name} — ${why}`) }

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
// Driving console/src, or last build's console/dist, is how ten harnesses in this repo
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
  console.log('board-row-columns: console/src is newer than console/dist — rebuild (`npm run build`) first')
  process.exit(2)
}

// --- the shipped stylesheet, plus the mutation -------------------------------
let css = readFileSync(join(CONSOLE, 'public/console.css'), 'utf8')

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
if (MUTATE === 'implicit-track') {
  css += SHIPPED_DEFECT
} else if (MUTATE !== '') {
  console.log(`board-row-columns: no mutation named "${MUTATE}" — refusing to report green`)
  process.exit(2)
}
const boardJs = readFileSync(join(DIST, 'panels', 'board.js'), 'utf8')

// Two cards, and the second one is the hard half: a 41-character id, which is what
// `max-content` for the id means on a narrow screen. Both were measured against this
// file; a fixture with two short ids would pass with the title collapsed to 0px.
const PAGE = `<!doctype html><html><head><meta charset="utf-8">
<link rel="stylesheet" href="/console.css">
<style>html,body{margin:0;padding:0;background:#14171C;color:#F2F4F7}#host{padding:16px}</style>
</head><body><div id="host"></div>
<script type="module">
import { renderBoardBody } from '/board.js';
// The five fields renderBoardBody reads off ConsoleState. Nothing else about the page
// is substituted, so the row measured below is the product's own row.
// data-width is set the way ConsoleShell.applyArrangement sets it — same flag, same
// 800 breakpoint — because the narrow arrangement's rules are selected by it.
document.body.dataset.width = window.innerWidth < 800 ? 'narrow' : 'wide';
const CARDS = [
  { id: 'T-EVIDENCE.2', lane: 'backlog', priority: 'P2', holder: '@reviewer', kind: 'part',
    text: '**T-EVIDENCE.2** — the board row keeps its lane name, its holder, its badge, the full id and then the title text, which is long enough to need more than one line' },
  { id: 'E20.10-a-long-epic-part-identifier-0007', lane: 'backlog', priority: 'P1', holder: '', kind: 'task',
    text: '**E20.10** — a deliberately long identifier beside a short sentence' },
];
const state = {
  boardRefusal: null, lane: 'backlog', boardView: 'combined',
  board: { lanes: { backlog: CARDS, doing: [], done: [] } },
  selection: { get: () => null, set: () => {} },
  changed: () => {},
};
renderBoardBody(state, document.getElementById('host'));
window.__ready = true;
</script></body></html>`

const server = createServer((req, res) => {
  if (req.url === '/console.css') { res.writeHead(200, { 'content-type': 'text/css' }); res.end(css) }
  else if (req.url === '/board.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); res.end(boardJs) }
  else { res.writeHead(200, { 'content-type': 'text/html' }); res.end(PAGE) }
}).listen(0, '127.0.0.1')
await new Promise((r) => server.once('listening', r))
const base = `http://127.0.0.1:${server.address().port}/`

const browser = await chromium.launch({ headless: true })
console.log(`board-row-columns: ${MUTATE ? `mutation "${MUTATE}" (the shipped defect, restored)` : 'shipped stylesheet'}`)

for (const width of WIDTHS) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 } })
  const page = await ctx.newPage()
  const noise = []
  page.on('pageerror', (e) => noise.push(String(e)))
  await page.goto(base)
  await page.waitForFunction(() => window.__ready === true)

  const cards = await page.evaluate(() => [...document.querySelectorAll('.ic-card')].map((card) => {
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
      }
    })
    const by = (c) => children.find((k) => k.cls === c)
    return {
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
      id: by('ic-id'),
      rest: by('ic-row-rest'),
      widestRight: Math.max(...children.map((k) => k.inkRight)),
    }
  }))

  if (noise.length > 0) bad(`@${width} the page rendered without error`, noise.join('; '))

  for (const [n, c] of cards.entries()) {
    const tag = `@${width} card${n + 1}`

    // A1 — NO CHILD'S COLUMN IS NARROWER THAN THE TEXT IN IT. This is the brief's own
    // sentence as a measurable condition: a child that gets a real column has one at least
    // as wide as the content it holds, and a child that fell off the end of the template
    // has one that is not. It catches both halves of the shipped layout at once — the
    // title's 3px column against a 60px longest word, and the LANE NAME's `1ch` track
    // laying "backlog" out 9px wide.
    //
    // It replaced two earlier formulations that both went green on the defect. Counting
    // tracks and comparing `gridColumnStart` cannot see it, because `gridColumnStart`
    // reads `auto` for every auto-placed item. Comparing each child's left edge against
    // the declared column starts cannot see it either, because the surplus child does not
    // land past the end of the template — it wraps to a new line at column ONE, whose
    // start is a perfectly declared one.
    const squeezed = c.children.filter((k) => k.w < k.minContent - 1)
    if (squeezed.length === 0) {
      ok(`${tag} every child's column fits its own text`, `tightest is ${Math.round(Math.min(...c.children.map((k) => k.w - k.minContent)))}px of slack`)
    } else {
      bad(`${tag} every child's column fits its own text`,
        `${squeezed.map((k) => `${k.cls} ${Math.round(k.w)}px column for ${Math.round(k.minContent)}px of text`).join('; ')} — ${c.tracks} tracks declared for ${c.childCount} children`)
    }

    // A2 — the title's column has a usable width. 6em is three or four words: not a
    // target, a floor below which the column has stopped being a column.
    const floor = 6 * c.fontSize
    if (c.rest.w >= floor) ok(`${tag} the title's column is usable`, `${Math.round(c.rest.w)}px ≥ ${floor}px`)
    else bad(`${tag} the title's column is usable`, `${Math.round(c.rest.w)}px wide, below the ${floor}px floor`)

    // A3 — THE ID'S COLUMN GIVES IT WHAT IT NEEDS AND NO MORE. This is the half of the
    // brief a width floor cannot reach. board.ts already settles which of the two
    // flexible claims wins: "the title takes what the row has left; the id takes what it
    // needs." An id is `white-space: nowrap`, so "what it needs" is its min-content — and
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
    const alone = c.children.every((k) => k === c.id || Math.abs(k.top - c.id.top) > 1)
    if (alone) ok(`${tag} the id's column is only as wide as the id`,
      `${Math.round(c.id.w)}px column for ${Math.round(c.id.minContent)}px of id, on a line of its own`)
    else if (c.id.w <= c.id.minContent + 1) ok(`${tag} the id's column is only as wide as the id`,
      `${Math.round(c.id.w)}px column for ${Math.round(c.id.minContent)}px of id`)
    else bad(`${tag} the id's column is only as wide as the id`,
      `${Math.round(c.id.w)}px column for ${Math.round(c.id.minContent)}px of id on a shared line — the flexible track went to the id, not the title`)

    // A4 — the card is as tall as its text and not taller, measured against ONE line box.
    // The line box comes from the lane name — one short word, never the wrapping one —
    // because the title cannot supply it: a grid item is blockified and reports a single
    // client rect however many lines of text it holds, and `line-height: normal` parses
    // to NaN. The defect measured 501-569px for one sentence wrapped one word per line;
    // 8 lines of title plus the row's own padding and baseline slack is generous.
    const ceil = 8 * c.lineH + 3 * c.fontSize
    if (c.cardH <= ceil) {
      ok(`${tag} the card is not taller than its text`,
        `${Math.round(c.cardH)}px ≤ ${Math.round(ceil)}px, line box ${Math.round(c.lineH)}px`)
    } else {
      bad(`${tag} the card is not taller than its text`,
        `${Math.round(c.cardH)}px tall over a ${Math.round(ceil)}px ceiling — the title is wrapping one word per line`)
    }

    // A5 — nothing hangs off the end of the card, TEXT included. § Tokens forbids a
    // sideways scrollbar, and the narrow arrangement's own second attempt gave the id a
    // 245px column for 329px of `nowrap` text: every box ended inside the card while the
    // id painted 84px past its edge. Measuring boxes alone would have called that green.
    if (c.widestRight <= c.contentRight + 1) ok(`${tag} nothing overflows the card`,
      `rightmost ${Math.round(c.widestRight)}px ≤ ${Math.round(c.contentRight)}px`)
    else bad(`${tag} nothing overflows the card`,
      `rightmost child ends at ${Math.round(c.widestRight - c.contentRight)}px past the card's content edge`)
  }
  await ctx.close()
}

await browser.close()
server.close()
console.log(`\nboard-row-columns: ${pass} passed, ${fail} failed`)
process.exit(fail === 0 ? 0 : 1)