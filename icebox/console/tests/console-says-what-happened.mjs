// JOURNEY: three facts the server already knows, and the console either shows them or
// does not. T-SWEEP-13 (a duplicate task id), T-SWEEP-14 (the status line wiped by the
// page's own per-project loop), T-SWEEP-15 (the Schedule list learning that a fire
// happened underneath it).
//
// WHY ONE FILE AND NOT THREE. One stub server, one chromium, one page and one boot pay
// for all three, and the three have the same spine — each is a fact the SERVER holds and
// the page drops — so the file is named for that and not for a row id. `coder § What
// Tests to Write` is explicit that adding a function past the budget is a defect and that
// the accepted change folds new truth into an existing check; three separate drivers would
// have paid three boots for three claims about one page.
//
// WHY A BROWSER AND NOT A PARSE OF THE SOURCE. `grep collides_with console/src/` returned
// nothing while the server was sending the field on every card and the two cinder `T001`
// cards sat on the page reading as ordinary rows — the page discarded a field it had never
// been told about, which no assertion over the text of the bundle could see. The notice's
// PAINTED box is measured the same way: `display: block` is in the stylesheet either way,
// and only a laid-out box says the sentence is on screen and inside its card.
//
// WHY IT MOUNTS THE PRODUCT'S OWN `console/dist`. Driving `console/src`, or last build's
// dist, is how ten harnesses in this repo reported green on a change that was never loaded.
// Each mutation is applied to the SERVED copy, never to what the assertions read — the
// first version of `board-row-columns.mjs` appended its CSS to a variable the asset server
// then ignored and reported PASSING.
//
// usage:  node console/tests/console-says-what-happened.mjs [--mutate=no-collision|loop-loud|no-schedule-poll]
// exit:   0 every assertion held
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
const ALLOWED_MUTATIONS = ['no-collision', 'loop-loud', 'no-schedule-poll']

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
  console.log('console-says-what-happened: playwright is not importable here — the pixel rung is absent')
  process.exit(3)
}
if (chromium === undefined) { console.log('console-says-what-happened: no chromium in the rung'); process.exit(3) }

// --- console/dist IS THE PAGE UNDER TEST --------------------------------------
// Compared against the newest FILE inside dist: a directory's mtime does not move when a
// rebuild overwrites the same filenames, so a `-newer dist` test refuses forever once src
// is touched. `board-row-columns.mjs` states why at length; this is the same refusal.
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
if (newestDist === 0) { console.log('console-says-what-happened: console/dist is empty — build first'); process.exit(2) }
if (newestUnder(join(CONSOLE, 'src')) > newestDist) {
  console.log('console-says-what-happened: console/src is newer than console/dist — rebuild (`npm run build`) first')
  process.exit(2)
}

// --- the assets, with the mutation applied on the way to the browser ----------
const INDEX_HTML = readFileSync(join(CONSOLE, 'index.html'), 'utf8')
let css = readFileSync(join(CONSOLE, 'public/console.css'), 'utf8')
const boardJs = { text: readFileSync(join(DIST, 'panels/board.js'), 'utf8') }
const apiJs = { text: readFileSync(join(DIST, 'api.js'), 'utf8') }
const shellJs = { text: readFileSync(join(DIST, 'ConsoleShell.js'), 'utf8') }

/** Rewrite one exact anchor in a served asset, and REFUSE if it is not there.
 *
 *  A mutation that cannot be applied is not a red run, it is a run that proved nothing, and
 *  "the defect is gone" and "my mutation did not land" are different facts of which only one
 *  is green. Every one of these exits 2 rather than passing silently. */
function rewrite(asset, from, to, what) {
  if (!asset.text.includes(from)) {
    console.log(`console-says-what-happened: --mutate=${MUTATE} did not find ${what} — refusing to report green`)
    process.exit(2)
  }
  asset.text = asset.text.replace(from, to)
}

if (MUTATE === 'no-collision') {
  // T-SWEEP-13's defect, restored IN THE PRODUCT: the row's notice is computed and thrown
  // away. The detail pane's half goes with it, because the operator who cannot see the
  // collision in the row is exactly the operator who must click to find out.
  rewrite(boardJs, 'if (c.collides_with.length === 0)', 'if (true)', 'the row\'s empty-collides_with test')
  rewrite(boardJs, 'if (card.collides_with.length > 0)', 'if (false)', 'the detail pane\'s collision notice')
} else if (MUTATE === 'loop-loud') {
  // T-SWEEP-14's defect, restored IN THE PRODUCT: `asBackground` stops MARKING what is
  // inside it, so every read is the page's own request again and every request start
  // empties the status line.
  //
  // IT IS THE WINDOW THAT IS MUTATED, NOT THE CALL SITE, and that is the point: the first
  // version of this mutation unwrapped `asBackground(async () => {...})` into
  // `(async () => {...})`, which is a function VALUE and never runs — so the loop sent no
  // requests at all and the guard went red reporting "no loop to survive", which is a red
  // run that proves something else entirely. The window is also the honest half to restore:
  // `asBackground`'s own contract is that a read added inside it CANNOT regress the status
  // line, because there is nothing to regress, and that claim is what this turns off.
  rewrite(apiJs, 'backgroundDepth += 1;', 'backgroundDepth += 0;', 'asBackground\'s entry counter')
  rewrite(apiJs, 'backgroundDepth -= 1;', 'backgroundDepth -= 0;', 'asBackground\'s exit counter')
} else if (MUTATE === 'no-schedule-poll') {
  // T-SWEEP-15's defect, restored IN THE PRODUCT: the Schedule list stops riding the tick.
  rewrite(shellJs, 'await this.pollSchedule();', '/* poll removed */', 'the Schedule poll on the liveness tick')
} else if (MUTATE !== '') {
  console.log(`console-says-what-happened: no mutation named "${MUTATE}" (${ALLOWED_MUTATIONS.join(' | ')}) — refusing to report green`)
  process.exit(2)
}

// @tswb/core is resolved the way the real server resolves it — dist/ then the package
// root — so the split under test is the engine's own, not a stand-in for it.
const PKG = join(CONSOLE, 'node_modules/@tswb/core')
if (!existsSync(join(PKG, 'dist', 'index.js'))) {
  console.log(`console-says-what-happened: ${PKG} has no dist/index.js — the layout engine is not installed here`)
  process.exit(2)
}
const readAsset = (url) => {
  if (url === '/' || url.startsWith('/?')) return INDEX_HTML
  // The MUTATED copies are served from the variables, never from disk. Reading the files here
  // instead is how a mutation reports green on the unmutated page.
  if (url === '/app/panels/board.js') return boardJs.text
  if (url === '/app/api.js') return apiJs.text
  if (url === '/app/ConsoleShell.js') return shellJs.text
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

// --- the stub server ---------------------------------------------------------
// NOT A MOCK OF THE PAGE. Every field below is a shape the real server sends
// (`_shared/server_board.py`'s `render()` is the source of the card's shape) and what is
// stubbed is the server, the only thing this guard has no business standing up.
const PROJECT = (name) => ({ key: `/tmp/console-says/${name}/.git`, name, path: `/tmp/console-says/${name}`, reachable: true, origin: 'declared' })
const PROJECTS = ['alpha', 'beta', 'gamma', 'delta'].map(PROJECT)

// THE DUPLICATE, BUILT THE WAY `_shared/kb_board.py` `_identify()` builds one, INCLUDING THE
// cids it mints. A card whose written id is unique is its raw id; a COLLIDING line mints
// `<raw_id>@<basename>:<line + 1>`; an id-less line mints `<basename>:<line + 1>` and no `@`
// at all. That last shape is why the row cannot branch on the id — `_identify()`'s own comment
// says `cid` cannot make the distinction "because both mint". The unique card and the id-less
// one are both in the fleet because `collides_with` is `[]` on both, and a guard that only ever
// held the colliding case could not tell "no notice" from "no data".
const card = (id, o = {}) => ({
  id, kind: 'task', lane: 'backlog', text: `${id} — a fixture card`, priority: 'P2',
  holder: null, since: null, path: 'docs/TODO.md', line: 1, raw_id: id, collides_with: [], ...o,
})
const CARDS = [
  card('T001@TODO.md:12', { raw_id: 'T001', collides_with: ['T001@TODO.md:54'], line: 11 }),
  card('T001@TODO.md:54', { raw_id: 'T001', collides_with: ['T001@TODO.md:12'], line: 53 }),
  card('T-UNIQUE', { line: 89 }),
  card('TODO.md:140', { raw_id: '', line: 139, text: 'a line that wrote no id at all' }),
]
const DUP_A = 'T001@TODO.md:12'
const DUP_B = 'T001@TODO.md:54'

/** How long a reap preview takes. Long enough that Home's per-project loop is still
 *  walking its projects while the operator is already reading a sentence — which is the
 *  only window in which T-SWEEP-14 is visible at all. */
const REAP_MS = 400
/** The server's own scheduler pass fires the schedule this long after the page first
 *  asks for it, and the pass itself is not what is under test: `_shared/server_schedule.sh`
 *  owns that. What is under test is whether the PAGE ever asks again. */
const SCHEDULE_FIRES_MS = 8000

const counts = { reap: 0, reapDone: 0, schedule: 0, scheduleFiredAt: null, scheduleFirstReadAt: null }
const json = (res, body) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)) }

const server = createServer(async (req, res) => {
  const url = req.url ?? '/'
  if (url.startsWith('/health')) {
    return json(res, { ok: true, pid: 4242, started_at: 0, uptime_s: 12, config_mtime_ns: 0, registry_taken_at: 0,
      parts: ['E15.1', 'E15.2', 'E15.4', 'E15.6', 'E15.7', 'E15.18', 'E15.20', 'E15.24'] })
  }
  if (url.startsWith('/config')) return json(res, { config: { scanRoots: ['/tmp/console-says'], managed: ['/tmp/console-says'] }, digest: 'd1' })
  if (url === '/projects' || url === '/projects?') return json(res, { projects: PROJECTS })
  if (url.startsWith('/projects/') && url.includes('/board')) {
    return json(res, { repo: PROJECTS[0].key, view: 'combined', lanes: { backlog: CARDS, doing: [], done: [] }, unparsed: 0 })
  }
  if (url.startsWith('/sessions')) return json(res, { sessions: [] })
  if (url.startsWith('/daemons')) return json(res, { daemons: [], port_range: [4000, 5000] })
  if (url.startsWith('/connectors')) return json(res, { connectors: [] })
  if (url.startsWith('/reap/') && url.endsWith('/preview')) {
    counts.reap += 1
    await new Promise((r) => setTimeout(r, REAP_MS))
    counts.reapDone += 1
    return json(res, { repo: PROJECTS[0].key, token: 'tok', raw: '', rows: [], needing_adjudication: [] })
  }
  if (url.startsWith('/schedule/')) {
    counts.schedule += 1
    const now = Date.now()
    if (counts.scheduleFirstReadAt === null) counts.scheduleFirstReadAt = now
    if (counts.scheduleFiredAt === null && now - counts.scheduleFirstReadAt > SCHEDULE_FIRES_MS) counts.scheduleFiredAt = now
    return json(res, { schedules: [{
      id: 'sch-1', tmux: 'probe', time: '* * * * *',
      payload: { kind: 'prompt', text: 'probe' }, agent: null, login_id: null,
      last_result: counts.scheduleFiredAt === null ? 'never' : 'fired',
    }] })
  }
  const body = readAsset(url)
  if (body === null) { res.writeHead(404); return res.end('no route') }
  const type = url.endsWith('.css') ? 'text/css' : url.endsWith('.js') ? 'text/javascript' : 'text/html'
  res.writeHead(200, { 'content-type': type })
  res.end(body)
}).listen(0, '127.0.0.1')
await new Promise((r) => server.once('listening', r))
const base = `http://127.0.0.1:${server.address().port}/`

const browser = await chromium.launch({ headless: true })
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
const page = await ctx.newPage()
const noise = []
page.on('pageerror', (e) => noise.push(String(e)))
console.log(`console-says-what-happened: ${MUTATE ? `mutation "${MUTATE}" (a shipped defect, restored)` : 'the shipped bundle'} — ${PROJECTS.length} projects, ${CARDS.length} cards`)

const status = () => page.evaluate(() => document.querySelector('.ic-status')?.textContent ?? '')

// ================================================================================
// T-SWEEP-13 — a duplicate id is a fact, not an error to hide
// ================================================================================
await page.goto(base)
await page.waitForFunction(() => document.querySelector('[data-domain="board"]') !== null)
// THE GESTURE. The nav press, not a state poke.
await page.click('[data-domain="board"]')
await page.waitForFunction((n) => document.querySelectorAll('.ic-card').length === n, CARDS.length)

/** Every card, measured: the row's own text, the notice's own painted box, and whether
 *  the title's text lines share a line with the notice. */
const READ_ROWS = () => [...document.querySelectorAll('.ic-card')].map((cardEl) => {
  const rest = cardEl.querySelector('.ic-row-rest')
  const note = cardEl.querySelector('.ic-collision')
  const cs = getComputedStyle(cardEl)
  const contentRight = cardEl.getBoundingClientRect().right - parseFloat(cs.paddingRight)
  const out = {
    id: cardEl.dataset.card,
    text: cardEl.textContent,
    children: cardEl.children.length,
    contentRight,
    note: note === null ? null : {
      text: note.textContent,
      display: getComputedStyle(note).display,
      box: note.getBoundingClientRect(),
      color: getComputedStyle(note).color,
    },
  }
  if (note !== null) {
    // THE TITLE'S OWN LINE BOXES, from a Range over its text. A notice that shares the
    // title's last line reads as part of the title, and only the geometry can tell.
    const range = document.createRange()
    range.selectNodeContents(rest.firstChild ?? rest)
    out.titleLines = [...range.getClientRects()].map((r) => ({ top: r.top, bottom: r.bottom }))
    out.noteSharesALineWithTheTitle = out.titleLines.some((l) => l.bottom > out.note.box.top && l.top < out.note.box.bottom)
  }
  return out
})
const rows = await page.evaluate(READ_ROWS)

if (noise.length > 0) { bad('the board rendered without error', noise.join('; ')); noise.length = 0 }
else ok('the board rendered without error')

// A1 — EACH COLLIDING ROW NAMES THE SHARED ID AND THE SIBLING, AND THE PAIR NAMES EACH OTHER.
const dup = rows.filter((r) => r.id === DUP_A || r.id === DUP_B)
const other = (id) => (id === DUP_A ? DUP_B : DUP_A)
const unnamed = dup.filter((r) => r.note === null || !r.note.text.includes('T001') || !r.note.text.includes(other(r.id)))
if (dup.length === 2 && unnamed.length === 0) {
  ok('each colliding row names the written id and the sibling that shares it',
    dup.map((r) => `${r.id} → "${r.note.text}"`).join('  ·  '))
} else {
  bad('each colliding row names the written id and the sibling that shares it',
    unnamed.length === 0
      ? `only ${dup.length} of the two colliding cards are on screen`
      : unnamed.map((r) => `${r.id} shows ${r.note === null ? 'no notice at all' : JSON.stringify(r.note.text)}`).join('; '))
}

// A2 — A CARD THAT DOES NOT COLLIDE SHOWS NO NOTICE. Both senses of `collides_with === []`,
// because they are the two the empty branch has to get right, and they look nothing alike on
// screen: a unique id mints itself, while an id-less line mints `TODO.md:140` — no `@` at all,
// the same shape a non-colliding qualified id would have if one existed.
const QUIET_IDS = ['T-UNIQUE', 'TODO.md:140']
const quiet = rows.filter((r) => QUIET_IDS.includes(r.id))
const wronglyMarked = quiet.filter((r) => r.note !== null)
if (quiet.length === 2 && wronglyMarked.length === 0) {
  ok('a unique id and a line that wrote none both carry no notice',
    `the branch is on emptiness, and both read "${quiet.map((r) => r.id).join('" and "')}"`)
} else {
  bad('a unique id and a line that wrote none both carry no notice',
    quiet.length === 2 ? wronglyMarked.map((r) => `${r.id} shows "${r.note.text}"`).join('; ') : `only ${quiet.length} of the two quiet cards are on screen`)
}

// A3 — THE NOTICE IS PAINTED, ON A LINE OF ITS OWN, INSIDE ITS CARD. `display: block` is in
// the stylesheet whether or not the notice is rendered, so the stylesheet cannot be the
// evidence; the box is.
const paint = dup.map((r) => r.note).filter(Boolean)
const unpainted = paint.filter((n) => n.box.width <= 0 || n.box.height <= 0 || n.display === 'none')
const offCard = paint.filter((n) => n.box.right > (rows.find((r) => r.note === n)?.contentRight ?? 0))
const shared = paint.filter((n) => rows.find((r) => r.note === n)?.noteSharesALineWithTheTitle)
if (paint.length === 2 && unpainted.length === 0 && shared.length === 0 && offCard.length === 0) {
  ok('the notice is painted, on a line of its own, inside its card',
    `${Math.round(paint[0].box.width)}×${Math.round(paint[0].box.height)}px on ${paint[0].display}, colour ${paint[0].color}`)
} else {
  bad('the notice is painted, on a line of its own, inside its card',
    [
      unpainted.length ? `${unpainted.length} notice(s) have no box` : '',
      shared.length ? `${shared.length} notice(s) share a line with the title` : '',
      offCard.length ? `${offCard.length} paint past the card's content edge` : '',
      paint.length === 0 ? `the card is ${rows[0]?.children ?? '?'} grid children and none of them is the notice` : '',
    ].filter(Boolean).join('; '))
}

// A4 — THE DETAIL PANE STATES IT TOO, and only for a card that collides. The row carries it
// in one squeezed cell; this is where the operator decides WHICH of the two to act on.
//
// SCOPED TO `.ic-detail`, and that is the same trap `_shared/console-ui-suite.mjs` records:
// an unscoped read of the layout root also returns the LIST, so the colliding rows' own notices
// answer the assertion for the ordinary card and it passes on the wrong evidence.
const detailOf = async (id) => {
  await page.click(`.ic-card[data-card="${id}"]`)
  await page.waitForTimeout(150)
  return page.evaluate(() => document.querySelector('.ic-detail')?.textContent ?? '')
}
const dupDetail = await detailOf(DUP_A)
const quietDetail = await detailOf('T-UNIQUE')
if (dupDetail.includes('T001') && dupDetail.includes(DUP_B) && !quietDetail.includes('not unique')) {
  ok('the detail pane names the collision, and an ordinary card names none',
    `selecting ${DUP_A} names its sibling; T-UNIQUE carries none`)
} else {
  bad('the detail pane names the collision, and an ordinary card names none',
    `the colliding card's detail ${dupDetail.includes(DUP_B) ? 'names the sibling' : 'does NOT name the sibling'}; the unique card's detail ${quietDetail.includes('not unique') ? 'carries a notice it should not' : 'carries none'}`)
}

// ================================================================================
// T-SWEEP-14 — the status line holds the sentence while the page reads on its own account
// ================================================================================
// THE GESTURE IS AN OPERATOR'S. `refresh` on Worktrees is a request the person made, and
// its answer is the sentence. Home's four per-project reap previews are requests the page
// made on its own — and boot opens on Home (`DOMAINS[0]`), so that loop is already walking
// its projects while the operator is reading. This navigates to Worktrees and presses
// `refresh` inside that window, which is where the defect is visible at all.
await page.click('[data-domain="worktrees"]')
await page.waitForSelector('button:text-is("refresh")')
await page.locator('button', { hasText: /^refresh$/ }).first().click()

const reapAnsweredAt = async (n) => {
  const deadline = Date.now() + 20_000
  while (counts.reapDone < n && Date.now() < deadline) await page.waitForTimeout(60)
  return counts.reapDone >= n
}
// A1 — THE SENTENCE ARRIVES, which is the half that already worked.
const appeared = await page.waitForFunction(
  () => (document.querySelector('.ic-status')?.textContent ?? '') !== '',
  null, { timeout: 15_000 },
).then(() => true, () => false)
const said = await status()
if (appeared) ok('the reap answer reaches the status line', JSON.stringify(said))
else bad('the reap answer reaches the status line', `the line still reads ${JSON.stringify(await status())} 15s after the press`)

// A2 — AND IT IS STILL THERE AFTER THE WHOLE PER-PROJECT LOOP HAS LANDED. The loop is
// asserted to have HAPPENED first: a guard that watched a sentence survive nothing would
// pass on a page that had stopped reading, which is the failure `board-row-columns.mjs`
// records for a fixture that only ever built the easy card.
const loopRan = await reapAnsweredAt(PROJECTS.length)
// Then one reap interval and a bit more, so a wipe that lands on a LATER project's request
// start — not the first — is still inside the window.
await page.waitForTimeout(REAP_MS + 800)
const afterLoop = await status()
if (loopRan && afterLoop === said && said !== '') {
  ok('the sentence survives every reap preview the page sent on its own account',
    `${counts.reapDone} previews answered, the last ${Math.round(REAP_MS / 1000) + 1}s ago, and the line still reads the same sentence`)
} else {
  bad('the sentence survives every reap preview the page sent on its own account',
    !loopRan
      ? `only ${counts.reapDone} of ${PROJECTS.length} reap previews came back inside 20s (${counts.reap} sent), so there was no loop to survive`
      : `the line read ${JSON.stringify(said)} and now reads ${JSON.stringify(afterLoop)} after ${counts.reapDone} previews`)
}

// ================================================================================
// T-SWEEP-15 — the Schedule list learns that a fire happened underneath it
// ================================================================================
// THE PAGE IS NOT ASKED AND IS NOT TOUCHED. The stub above flips `last_result` eight
// seconds after the page first reads the list, which is what the server's own scheduler
// pass does to the file it reads from; between the two readings this driver clicks nothing,
// types nothing and reloads nothing.
//
// `_shared/server_schedule.sh` owns the interval and `_shared/test-server-schedule.sh` owns
// the pass. What is under test here is only the question the sweep left open: does the PAGE
// ask again, and does it repaint when the answer changed.
await page.click('[data-domain="schedule"]')
await page.waitForSelector('.ic-schedule')
const scheduleAt = () => page.evaluate(() => document.querySelector('.ic-schedule-result')?.textContent ?? '(gone)')
const firstReading = await scheduleAt()
const readsAfterFirst = counts.schedule
let learned = null
const pollDeadline = Date.now() + 25_000
while (learned === null && Date.now() < pollDeadline) {
  if ((await scheduleAt()) === 'fired') learned = Date.now()
  await page.waitForTimeout(250)
}
if (firstReading === 'never' && learned !== null && counts.schedule > readsAfterFirst) {
  ok('the Schedule row learns a fire with no reload and no interaction',
    `read "${firstReading}" on arrival, then "${firstReading === 'never' ? 'fired' : ''}" after ${Math.round((learned - (pollDeadline - 25_000)) / 100) / 10}s, on read ${counts.schedule} of the list (the page asked again ${counts.schedule - readsAfterFirst} time(s) unasked)`)
} else {
  bad('the Schedule row learns a fire with no reload and no interaction',
    firstReading !== 'never'
      ? `the row read ${JSON.stringify(firstReading)} on arrival, so the guard cannot see a change`
      : learned === null
        ? `25s after arriving, with the server's own field flipped at +${SCHEDULE_FIRES_MS}ms, the row still reads ${JSON.stringify(await scheduleAt())}`
        : `the row changed but the page only read the list ${counts.schedule} time(s) in total, so it cannot be polling`)
}

if (noise.length > 0) { bad('the whole run rendered without a page error', noise.join('; ')); noise.length = 0 }
else ok('the whole run rendered without a page error')

await page.waitForTimeout(200)
await ctx.close()
await browser.close()
server.close()
console.log(`\nconsole-says-what-happened: ${pass} passed, ${fail} failed`)
process.exit(fail === 0 ? 0 : 1)