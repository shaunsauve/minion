// JOURNEY: four facts the server already knows, and the console either shows them or
// does not. T-SWEEP-13 (a duplicate task id), T-SWEEP-14 (the status line wiped by the
// page's own per-project loop), T-SWEEP-15 (the Schedule list learning that a fire
// happened underneath it), T-SWEEP-18 (the same wipe on the SECOND screen that walks
// projects — Apocrypha, which is a loop over projects each holding a loop over files, and
// whose reads can be refused).
//
// AND TWO REGISTRIES THAT ARE THE SERVER'S OWN, not this file's. `GET /connectors` and
// `GET /schedule/<repo>` used to be answered by STUBS in this file — `if (url.startsWith(
// '/connectors')) return json(res, { connectors: [] })` and `if (url.startsWith('/schedule/'))`
// — and the stub answered EVERY method, so `establish` and `create` were never really
// called either. The browser's path and the HTTP path could not disagree, because they never
// met. Both routes are the server's own now, dispatched through the real route modules
// (`minion-watch/console/tests/route-backend.py`, which loads `minion-watch/server/server_routes/*.py` through the
// real loader and calls the same handler the dispatcher would), and the OPERATOR makes the
// login and the schedule through the page's own forms — so what the page shows is what the
// server holds.
//
// WHY ONE FILE AND NOT FOUR. One stub server, one chromium, one page and one boot pay
// for all four, and the four have the same spine — each is a fact the SERVER holds and
// the page drops — so the file is named for that and not for a row id. `coder § What
// Tests to Write` is explicit that adding a function past the budget is a defect and that
// the accepted change folds new truth into an existing check; four separate drivers would
// have paid four boots for four claims about one page.
//
// WHY A BROWSER AND NOT A PARSE OF THE SOURCE. `grep collides_with minion-watch/console/src/` returned
// nothing while the server was sending the field on every card and the two cinder `T001`
// cards sat on the page reading as ordinary rows — the page discarded a field it had never
// been told about, which no assertion over the text of the bundle could see. The notice's
// PAINTED box is measured the same way: `display: block` is in the stylesheet either way,
// and only a laid-out box says the sentence is on screen and inside its card.
//
// WHY IT MOUNTS THE PRODUCT'S OWN `console/dist`. Driving `minion-watch/console/src`, or last build's
// dist, is how ten harnesses in this repo reported green on a change that was never loaded.
// Each mutation is applied to the SERVED copy, never to what the assertions read — the
// first version of `board-row-columns.mjs` appended its CSS to a variable the asset server
// then ignored and reported PASSING.
//
// usage:  node minion-watch/console/tests/console-says-what-happened.mjs [--mutate=no-collision|loop-loud|no-schedule-poll|apoc-walk-loud]
// exit:   0 every assertion held
//         1 an assertion failed
//         2 the check could not run (stale bundle, mutation would not apply)
//         3 the pixel rung is absent — an unavailable instrument, not a failed check

import { createServer } from 'node:http'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const CONSOLE = dirname(dirname(fileURLToPath(import.meta.url)))
const REPO = dirname(dirname(CONSOLE))   // CONSOLE is minion-watch/console; the repo root is two up
const DIST = join(CONSOLE, 'dist')
const BACKEND = join(CONSOLE, 'tests', 'route-backend.py')
const SHARED = join(REPO, 'minion-watch', 'server')
const MUTATE = (process.argv.slice(2).find((a) => a.startsWith('--mutate=')) ?? '').slice(9)
const ALLOWED_MUTATIONS = ['no-collision', 'loop-loud', 'no-schedule-poll', 'apoc-walk-loud',
  'connector-establish-drops-the-secret', 'schedule-save-drops-the-prompt']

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
  console.log('console-says-what-happened: minion-watch/console/src is newer than console/dist — rebuild (`npm run build`) first')
  process.exit(2)
}

// --- the assets, with the mutation applied on the way to the browser ----------
const INDEX_HTML = readFileSync(join(CONSOLE, 'index.html'), 'utf8')
let css = readFileSync(join(CONSOLE, 'public/console.css'), 'utf8')
const boardJs = { text: readFileSync(join(DIST, 'panels/board.js'), 'utf8') }
const apiJs = { text: readFileSync(join(DIST, 'api.js'), 'utf8') }
const shellJs = { text: readFileSync(join(DIST, 'ConsoleShell.js'), 'utf8') }
const stateJs = { text: readFileSync(join(DIST, 'state.js'), 'utf8') }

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
} else if (MUTATE === 'apoc-walk-loud') {
  // T-SWEEP-18's defect, restored IN THE PRODUCT: the apocrypha walk is no longer a
  // window. `asBackground` ITSELF is untouched — it is `api.ts` that is left alone here on
  // purpose, because the claim under test is about THIS walk and not about the window's
  // mechanism, and `--mutate=loop-loud` already takes the mechanism out globally.
  //
  // **THE READS STILL HAPPEN**, and getting that right is the whole difficulty here.
  // `loop-loud`'s own note is that unwrapping `asBackground(async () => {...})` into
  // `(async () => {...})` leaves a function VALUE — `await` on a function, a walk that
  // sends nothing, and a guard that then goes red reporting "there was no walk to
  // survive". This mutation made exactly that mistake first, and the symptom was
  // indistinguishable from a product defect: `projects.length` read 4, the loop ran zero
  // times and no apocrypha request was ever sent. So the arrow is INVOKED — `});` becomes
  // `})();` — and both halves carry their own anchor, because a moved brace has to be
  // exit 2 rather than a walk that silently stops reading.
  rewrite(
    stateJs,
    'await asBackground(async () => {\n            for (const p of this.projects) {',
    'await (async () => {\n            for (const p of this.projects) {',
    'the apocrypha walk\'s background window',
  )
  rewrite(
    stateJs,
    '        });\n    }\n    async openApocrypha(projectPath, rel) {',
    '        })();\n    }\n    async openApocrypha(projectPath, rel) {',
    'the apocrypha walk\'s closing brace, so the arrow is called rather than awaited',
  )
} else if (MUTATE === 'connector-establish-drops-the-secret') {
  // THE ESTABLISH REACHES THE SERVER WITHOUT THE SECRET. The server's own route refuses it
  // ("establish needs a secret"), so no login is registered and the page shows a refusal
  // where a row should be. The defect it restores is the one the old stub hid: a page that
  // believes it established a login the server never heard of.
  rewrite(
    stateJs,
    'const answer = await api.connectorEstablish(platform, label, secret, browserProfile || undefined);',
    "const answer = await api.connectorEstablish(platform, label, '', browserProfile || undefined);",
    'the establish the page sends',
  )
} else if (MUTATE === 'schedule-save-drops-the-prompt') {
  // THE SAVE REACHES THE SERVER WITHOUT THE PROMPT. `server_schedule.save()` refuses a
  // payload with no text ("payload needs a non-empty string text"), so the definition is
  // never written into the project and the page shows a refusal where a schedule should be.
  rewrite(
    stateJs,
    'const answer = await api.scheduleCreate(p.path, d.tmux, d.time, payload, d.agent || undefined, d.loginId || undefined);',
    "const answer = await api.scheduleCreate(p.path, d.tmux, d.time, { kind: d.kind, text: '' }, d.agent || undefined, d.loginId || undefined);",
    'the save the page sends',
  )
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
  if (url === '/app/state.js') return stateJs.text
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
// (`minion-watch/server/server_board.py`'s `render()` is the source of the card's shape) and what is
// stubbed is the server, the only thing this guard has no business standing up.
//
// THE TWO REGISTRIES ARE NOT STUBBED, and they cannot be: a schedule's definition lives IN
// the target project (`docs/DESIGN.md` § Schedule: "Save writes the definition into the
// target project") and a login's registry lives in the server's machine-local runtime
// directory (`docs/DESIGN.md` § Connectors). A stub that held either of them in its own
// memory was holding a copy of a thing whose whole point is that the server holds it — and
// the two routes were reachable from the page only through that copy. So the fixture grows
// a REAL server root and REAL project directories, and the two routes are dispatched to the
// server's own modules.
const FIXTURE = mkdtempSync(join(tmpdir(), 'iahp-console-says-'))
const SERVER_ROOT = join(FIXTURE, 'server-repo')
const PROJECTS_DIR = join(FIXTURE, 'projects')
mkdirSync(SERVER_ROOT, { recursive: true })
mkdirSync(PROJECTS_DIR, { recursive: true })
for (const name of ['alpha', 'beta', 'gamma', 'delta']) mkdirSync(join(PROJECTS_DIR, name), { recursive: true })
// THE RESOLVED PATH, and it is the resolved one on purpose. A project path the server
// reports is a realpath (`server_registry` resolves every path it reports), and on macOS
// the temporary directory is a symlink — so the definition the route writes lands under
// `/private/var/...`, and reading it back means reading the resolved path.
const PROJECTS_RESOLVED = realpathSync(PROJECTS_DIR)
// THE SERVER'S OWN CONFIG. `managed` names the directory the projects live in, because
// `minion-watch/server/server_routes/schedule.py` refuses a repository outside a managed root
// ("is not inside a managed root") — the schedule routes are only reachable for a project
// the server is actually registered for, and a fixture that pretended otherwise would be
// testing a route that cannot be reached.
writeFileSync(join(SERVER_ROOT, '.agents.json'), JSON.stringify({
  server: { port: 0, staleAfterSeconds: 3600, scanRoots: [], managed: [PROJECTS_RESOLVED] },
}, null, 1) + '\n')

const PROJECT = (name) => ({
  key: join(PROJECTS_RESOLVED, name, '.git'),
  name,
  path: join(PROJECTS_RESOLVED, name),
  reachable: true,
  origin: 'declared',
})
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
 *  asks for it, and the pass itself is not what is under test: `minion-watch/server/server_schedule.py`
 *  owns that. What is under test is whether the PAGE ever asks again. */
const SCHEDULE_FIRES_MS = 8000

/** How long every apocrypha read takes, and WHY IT CANNOT BE SHORTER.
 *
 *  T-SWEEP-18 is only visible while the walk is STILL WALKING. The refusal the operator's
 *  click raises has to land BEFORE the reads that would clear it, or the guard is timing a
 *  page that has already finished reading — which is the shape of assertion that passes on
 *  a defect. At 400ms the walk is four projects and five files deep when the click lands,
 *  so two more reads follow it. That is the reap leg's figure too, so both halves of one run
 *  agree on what a slow read costs. */
const APOC_MS = 400

/** ONE PROJECT REFUSES ITS WHOLE LIST, ONE PROJECT REFUSES ONE FILE, ONE HAS NO KEY, AND
 *  ONE IS ORDINARY. The walk visits them in registry order, and the ORDER IS THE FIXTURE:
 *
 *  - beta's list refusal lands before gamma has read a single file, so "a group refusal
 *    survives the next project's reads" is a claim about something that happens later.
 *  - gamma's refused file is read BEFORE gamma's ordinary file, so "a file refusal survives
 *    the next file in the SAME project" is a different ordering from the first, and a guard
 *    holding only one of them is holding half a defect.
 *  - delta is last and has no key, so there is always one more read AFTER the last refusal —
 *    a guard that only watched the reads immediately following a refusal would pass on a
 *    page that recovered one project later. */
const APOC = {
  alpha: {
    key: 'key-alpha',
    // THE DECLINED FILE IS THE SECOND OF FOUR, AND THE POSITION IS THE FIXTURE. The walk
    // reads `one.md`, is refused `two.md`, then reads `three.md` and `four.md` — so a row
    // that carries the sentence has to have survived a read of the SAME project after it —
    // and beta, gamma and delta are all still unread when the operator clicks, so the same
    // row also has to survive three more projects. One fixture, both orderings, and it is
    // the one that fails: a walk with the refusal on its LAST file has no request start
    // after the click's answer lands, so the line would hold for the wrong reason.
    files: ['one.md', 'two.md', 'three.md', 'four.md'],
    // THE ONE RULE, USED TWICE. The walk reads this file for its heading and the operator's
    // click reads it again to open it, and the server declines both — so the sentence on the
    // status line and the sentence on the row are the same fact rather than two fixtures
    // that happen to agree.
    refuse: { 'two.md': 'alpha will not hand over two.md' },
  },
  beta: { listRefusal: 'beta will not list its private material' },
  gamma: { key: 'key-gamma', files: ['g-one.md', 'g-two.md'] },
  delta: { noKey: true },
}
const APOC_LIST_READS = Object.keys(APOC).length
const APOC_WALK_FILE_READS = Object.values(APOC).reduce((n, s) => n + (s.files?.length ?? 0), 0)
/** Plus the one read the operator's own click makes. */
const APOC_CLICK_READS = 1

const counts = {
  reap: 0, reapDone: 0, schedule: 0, scheduleFiredAt: null, scheduleFirstReadAt: null,
  apocList: 0, apocFile: 0, apocPending: 0,
}
const json = (res, body, status = 200) => {
  res.writeHead(status, { 'content-type': 'application/json' })
  res.end(JSON.stringify(body))
}
const refusal = (res, code, detail) => {
  res.writeHead(403, { 'content-type': 'application/json' })
  res.end(JSON.stringify({ error: code, detail }))
}

const server = createServer(async (req, res) => {
  const url = req.url ?? '/'
  if (url.startsWith('/health')) {
    return json(res, { ok: true, pid: 4242, started_at: 0, uptime_s: 12, config_mtime_ns: 0, registry_taken_at: 0,
      parts: ['E15.1', 'E15.2', 'E15.4', 'E15.6', 'E15.7', 'E15.18', 'E15.20', 'E15.24'] })
  }
  if (url.startsWith('/config')) return json(res, { config: { scanRoots: [PROJECTS_DIR], managed: [PROJECTS_DIR] }, digest: 'd1' })
  if (url === '/projects' || url === '/projects?') return json(res, { projects: PROJECTS })
  if (url.startsWith('/projects/') && url.includes('/board')) {
    return json(res, { repo: PROJECTS[0].key, view: 'combined', lanes: { backlog: CARDS, doing: [], done: [] }, unparsed: 0 })
  }
  if (url.startsWith('/sessions')) return json(res, { sessions: [] })
  if (url.startsWith('/daemons')) return json(res, { daemons: [], port_range: [4000, 5000] })
  if (url.startsWith('/reap/') && url.endsWith('/preview')) {
    counts.reap += 1
    await new Promise((r) => setTimeout(r, REAP_MS))
    counts.reapDone += 1
    return json(res, { repo: PROJECTS[0].key, token: 'tok', raw: '', rows: [], needing_adjudication: [] })
  }
  // THE SERVER'S OWN TWO REGISTRIES. `GET /connectors`, `POST /connectors`,
  // `GET /schedule/<repo>`, `POST /schedule/<repo>` and `POST /schedule/<repo>/<id>/fire`
  // used to be answered by STUBS in this file, and the stub answered every method, so
  // `establish` and `create` were never really called either. They are the server's routes
  // now, dispatched through the real route modules over a real `ConfigStore` and a real
  // machine-local runtime directory — the same handler the dispatcher would call.
  //
  // ONLY THE PAGE'S READS ARE COUNTED. The count is the evidence for T-SWEEP-15 ("the page
  // asked again"), so a request this file makes itself must not be counted as one the page
  // made: the fixture's own fire below is a POST, and a read this file made would be
  // counted separately. A counter that mixed the two would let the page stop polling and
  // still look like it had asked again.
  if (url.startsWith('/connectors') || url.startsWith('/schedule/')) {
    const at = url.indexOf('?')
    const path = at === -1 ? url : url.slice(0, at)
    const query = Object.fromEntries(new URLSearchParams(at === -1 ? '' : url.slice(at + 1)))
    let body = null
    req.on('data', (c) => { body = (body ?? '') + c })
    req.on('end', () => {
      const parsed = body && body.length > 0 ? JSON.parse(body) : null
      if (req.method === 'GET' && path.startsWith('/schedule/')) {
        counts.schedule += 1
        if (counts.scheduleFirstReadAt === null) counts.scheduleFirstReadAt = Date.now()
      }
      const out = execFileSync(process.env.PYTHON_UNDER_TEST || 'python3',
        [BACKEND, SHARED, SERVER_ROOT,
          JSON.stringify({ method: req.method, path, query, body: parsed })],
        { encoding: 'utf8' })
      const answer = JSON.parse(out)
      json(res, answer.body, answer.status)
    })
    return
  }
  // APOCYPHA IS A TWO-LEVEL ROUTE AND THE URL SAYS SO: `/apocrypha/<path>/files` lists and
  // `/apocrypha/<path>/files/<rel>` reads one. The path is percent-encoded, so no literal
  // slash appears inside either segment and `[^/?]+` splits the three parts exactly.
  const apoc = /^\/apocrypha\/([^/?]+)\/files(?:\/([^/?]*))?/.exec(url)
  if (apoc !== null) {
    const name = decodeURIComponent(apoc[1]).split('/').pop()
    const spec = name === undefined ? undefined : APOC[name]
    if (spec === undefined) { res.writeHead(404); return res.end('no such project') }
    counts.apocPending += 1
    await new Promise((r) => setTimeout(r, APOC_MS))
    try {
      if (apoc[2] === undefined) {
        counts.apocList += 1
        if (spec.listRefusal !== undefined) return refusal(res, 'no_private_material', spec.listRefusal)
        return json(res, { files: spec.files ?? [], apocrypha_key: spec.noKey === true ? null : spec.key })
      }
      const rel = decodeURIComponent(apoc[2])
      counts.apocFile += 1
      if (spec.refuse?.[rel] !== undefined) return refusal(res, 'private_material_refused', spec.refuse[rel])
      // The heading is the file's first non-blank line, which is what `state.ts` reads it
      // out of — so the guard reads the fixture's own shape rather than a string shaped to
      // match the assertion.
      return json(res, { content: `# ${rel}\n\nprivate material held by ${name}`, digest: `d-${name}-${rel}` })
    } finally {
      counts.apocPending -= 1
    }
  }
  const body = readAsset(url)
  if (body === null) { res.writeHead(404); return res.end('no route') }
  const type = url.endsWith('.css') ? 'text/css' : url.endsWith('.js') ? 'text/javascript' : 'text/html'
  res.writeHead(200, { 'content-type': type })
  res.end(body)
}).listen(0, '127.0.0.1')
await new Promise((r) => server.once('listening', r))
const base = `http://127.0.0.1:${server.address().port}/`
const ORIGIN = `http://127.0.0.1:${server.address().port}`

/** THE OUT-OF-PAGE CHANNEL: this file's own request to the same server the page is talking
 *  to — not the page's rendering, not the page's request, the server's answer. */
async function outOfPage(path, options = {}) {
  const res = await fetch(`${ORIGIN}${path}`, options)
  return { status: res.status, body: await res.json() }
}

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

if (noise.length > 0) { bad('render', 'the board rendered without error', noise.join('; ')); noise.length = 0 }
else ok('render', 'the board rendered without error')

// A1 — EACH COLLIDING ROW NAMES THE SHARED ID AND THE SIBLING, AND THE PAIR NAMES EACH OTHER.
const dup = rows.filter((r) => r.id === DUP_A || r.id === DUP_B)
const other = (id) => (id === DUP_A ? DUP_B : DUP_A)
const unnamed = dup.filter((r) => r.note === null || !r.note.text.includes('T001') || !r.note.text.includes(other(r.id)))
if (dup.length === 2 && unnamed.length === 0) {
  ok('world', 'each colliding row names the written id and the sibling that shares it',
    dup.map((r) => `${r.id} → "${r.note.text}"`).join('  ·  '))
} else {
  bad('world', 'each colliding row names the written id and the sibling that shares it',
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
  ok('render', 'a unique id and a line that wrote none both carry no notice',
    `the branch is on emptiness, and both read "${quiet.map((r) => r.id).join('" and "')}"`)
} else {
  bad('render', 'a unique id and a line that wrote none both carry no notice',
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
  ok('render', 'the notice is painted, on a line of its own, inside its card',
    `${Math.round(paint[0].box.width)}×${Math.round(paint[0].box.height)}px on ${paint[0].display}, colour ${paint[0].color}`)
} else {
  bad('render', 'the notice is painted, on a line of its own, inside its card',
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
// SCOPED TO `.ic-detail`, and that is the same trap `minion-watch/console/drivers/console-ui-suite.mjs` records:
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
  ok('render', 'the detail pane names the collision, and an ordinary card names none',
    `selecting ${DUP_A} names its sibling; T-UNIQUE carries none`)
} else {
  bad('render', 'the detail pane names the collision, and an ordinary card names none',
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
if (appeared) ok('render', 'the reap answer reaches the status line', JSON.stringify(said))
else bad('render', 'the reap answer reaches the status line', `the line still reads ${JSON.stringify(await status())} 15s after the press`)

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
  ok('render', 'the sentence survives every reap preview the page sent on its own account',
    `${counts.reapDone} previews answered, the last ${Math.round(REAP_MS / 1000) + 1}s ago, and the line still reads the same sentence`)
} else {
  bad('render', 'the sentence survives every reap preview the page sent on its own account',
    !loopRan
      ? `only ${counts.reapDone} of ${PROJECTS.length} reap previews came back inside 20s (${counts.reap} sent), so there was no loop to survive`
      : `the line read ${JSON.stringify(said)} and now reads ${JSON.stringify(afterLoop)} after ${counts.reapDone} previews`)
}

// ================================================================================
// T-SWEEP-15 — the Schedule list learns that a fire happened underneath it
// ================================================================================
// AND, FIRST, THE TWO REGISTRIES THE PAGE NOW READS FROM THE SERVER.
//
// THE LOGIN. The Connectors screen is where a login is established ("Establish ... are the
// operator's actions, done once, at the browser"), so the operator establishes one there
// and the SERVER's own route mints the row. The stub this file used to answer `/connectors`
// with said `{connectors: []}` for every method — which is indistinguishable from the
// server's own answer for a registry that holds nothing, and hid the establish entirely.
//
// THE SCHEDULE. The operator saves one through the page's own form, so the browser POSTs
// `/schedule/<repo>` and the server's own route writes the definition into the PROJECT —
// which is where a schedule's definition lives (docs/DESIGN.md § Schedule). The schedule
// names the login, because a schedule that sends a prompt names the login it sends it
// with.
//
// THE PAGE IS NOT ASKED AND IS NOT TOUCHED, AFTER THAT. The fixture fires the schedule
// eight seconds after the page first reads the list, which is what the server's own
// scheduler pass does to the file it reads from; between the two readings this driver
// clicks nothing, types nothing and reloads nothing.
//
// `minion-watch/server/server_schedule.py` owns the interval and `minion-watch/tests/test-server-schedule.sh` owns
// the pass. What is under test here is only the question the sweep left open: does the PAGE
// ask again, and does it repaint when the answer changed.
await page.click('[data-domain="connectors"]')
await page.waitForSelector('[data-form="connector-establish"]', { timeout: 10_000 }).catch(() => {})
const CONNECTOR_SECRET = 'fixture-secret-not-a-credential'
await page.locator('[data-form="connector-establish"] input[name="platform"]').fill('facebook')
await page.locator('[data-form="connector-establish"] input[name="label"]').fill('schedule-login')
await page.locator('[data-form="connector-establish"] input[name="secret"]').fill(CONNECTOR_SECRET)
const establishResponse = await Promise.all([
  page.waitForResponse((r) => r.url().endsWith('/connectors') && r.request().method() === 'POST',
    { timeout: 10_000 }).catch(() => null),
  page.locator('[data-form="connector-establish"] button').click(),
]).then(([r]) => r)
await page.waitForSelector('.ic-row.ic-connector', { timeout: 5000 }).catch(() => {})

// THE SERVER'S OWN ANSWER, asked from outside the page. The row the page is about to be
// offered is the row the server holds.
const registry = await outOfPage('/connectors')
const registryRows = registry.body?.connectors ?? []
const connector = registryRows.length === 1 ? registryRows[0] : undefined
if (establishResponse !== null && establishResponse.status() === 200
    && connector !== undefined && connector.label === 'schedule-login'
    && connector.platform === 'facebook' && connector.state === 'ready'
    && typeof connector.id === 'string' && connector.id.length > 0) {
  ok('world', 'the server registered the login the operator just made, and the page shows that row',
    `${connector.platform}/${connector.label} is ${connector.state}, id ${connector.id}`)
} else {
  bad('world', 'the server registered the login the operator just made, and the page shows that row',
    `establish answered ${establishResponse === null ? 'nothing' : establishResponse.status()}, `
    + `the registry holds ${JSON.stringify(registryRows).slice(0, 160)}`)
}
// THE READ IS BOUNDED: `getAttribute` waits for the element, and Playwright's default is
// thirty seconds — a read of a row that is not there would spend them silently.
const shownConnector = await page.locator('.ic-row.ic-connector').first()
  .getAttribute('data-connector', { timeout: 3000 }).catch(() => null)
if (connector !== undefined && shownConnector === connector.id) {
  ok('render', 'the page shows the row the server named, by the id the server minted', shownConnector)
} else {
  bad('render', 'the page shows the row the server named, by the id the server minted',
    `page shows ${JSON.stringify(shownConnector)}, server named ${JSON.stringify(connector?.id)}`)
}

// THE SCHEDULE. The operator saves one through the page's own form.
await page.click('[data-domain="schedule"]')
await page.waitForSelector('[data-form="schedule-create"]', { timeout: 10_000 }).catch(() => {})
const SCHEDULE_TMUX = 'console-says-probe'
await page.locator('[data-form="schedule-create"] input[name="tmux"]').fill(SCHEDULE_TMUX)
await page.locator('[data-form="schedule-create"] input[name="time"]').fill('* * * * *')
await page.locator('[data-form="schedule-create"] input[name="text"]').fill('probe')
await page.locator('[data-form="schedule-create"] select[name="login_id"]').selectOption(connector?.id ?? '')
const createResponse = await Promise.all([
  page.waitForResponse((r) => r.url().includes('/schedule/') && r.request().method() === 'POST',
    { timeout: 10_000 }).catch(() => null),
  page.locator('[data-form="schedule-create"] button').click(),
]).then(([r]) => r)
await page.waitForSelector('.ic-schedule', { timeout: 10_000 }).catch(() => {})

// THE SERVER'S OWN STATE: the definition lives in the PROJECT, not in the server's runtime
// directory (docs/DESIGN.md § Schedule), so the file on disk is read back to prove what the
// response claimed. The id is read from there and NOT from this file's own request, so the
// fixture's reads cannot be counted as the page's.
const SCHEDULE_FILE = join(PROJECTS_RESOLVED, 'alpha', 'schedule.json')
const stored = existsSync(SCHEDULE_FILE) ? JSON.parse(readFileSync(SCHEDULE_FILE, 'utf8')) : { schedules: {} }
const storedRows = Object.values(stored.schedules ?? {})
const scheduleId = storedRows.length === 1 ? storedRows[0].id : undefined
if (createResponse !== null && createResponse.status() === 200
    && storedRows.length === 1 && storedRows[0].tmux === SCHEDULE_TMUX
    && storedRows[0].login_id === connector?.id && storedRows[0].last_result === 'never') {
  ok('world', 'the server wrote the schedule into the project, and the page shows it',
    `id ${storedRows[0].id}, tmux ${storedRows[0].tmux}, naming login ${storedRows[0].login_id}`)
} else {
  bad('world', 'the server wrote the schedule into the project, and the page shows it',
    `create answered ${createResponse === null ? 'nothing' : createResponse.status()}, `
    + `the project holds ${JSON.stringify(storedRows).slice(0, 200)}`)
}

// THE FIRE, EIGHT SECONDS AFTER THE PAGE FIRST READ THE LIST — THROUGH THE SERVER'S OWN
// ROUTE. The stub this file replaced flipped `last_result` in its own memory; the server's
// own scheduler pass flips it in the PROJECT's file, and the route the page reads is the
// server's. So the fixture now does what the pass does, through `POST /schedule/<repo>/
// <id>/fire`, and the value the page learns was written by the server.
//
// THE LOGIN IS EXPIRED FIRST, and that is the only way to reach a fire that touches no
// tmux session: `server_schedule.fire()` checks the login BEFORE any tmux is touched
// (docs/DESIGN.md: "nothing is sent, and no session is started"), and a login that is not
// ready is answered `connector expired` and recorded on the row. The `expired` state cannot
// be reached over HTTP — `establish()` always mints `ready` — so the fixture flips that one
// field in the state file the route itself wrote, exactly as `_shared/
// test-server-routes-schedule.sh` does and for the same reason.
const CONNECTOR_STATE = join(SERVER_ROOT, '.iahp-runtime', 'connectors.json')
if (connector !== undefined && existsSync(CONNECTOR_STATE)) {
  const state = JSON.parse(readFileSync(CONNECTOR_STATE, 'utf8'))
  state.connectors[connector.id].state = 'expired'
  writeFileSync(CONNECTOR_STATE, JSON.stringify(state))
}

const scheduleAt = () => page.evaluate(() => document.querySelector('.ic-schedule-result')?.textContent ?? '(gone)')
const firstReading = await scheduleAt()
const readsAfterFirst = counts.schedule
// THE VALUE THE SERVER WRITES. It is not `fired`: a fire whose login is not ready is
// answered `connector expired`, and that is the word the server puts on the row. The
// expectation changed with the route, and the change is recorded here rather than being
// quietly adjusted — the stub's own `fired` was a word this file invented, and the server
// does not use it for a fire that sent nothing.
const FIRED_WORD = 'connector expired'
let learned = null
let fired = false
const pollDeadline = Date.now() + 25_000
while (learned === null && Date.now() < pollDeadline) {
  if (!fired && Date.now() - (counts.scheduleFirstReadAt ?? Date.now()) > SCHEDULE_FIRES_MS) {
    fired = true
    counts.scheduleFiredAt = Date.now()
    const fire = await outOfPage(`/schedule/${encodeURIComponent(PROJECTS[0].path)}`
      + `/${encodeURIComponent(scheduleId ?? '')}/fire`, { method: 'POST' })
    if (fire.status !== 200) {
      bad('harness', 'the fixture could not fire the schedule through the server\'s own route',
        `the fire answered ${fire.status} ${JSON.stringify(fire.body).slice(0, 160)}`)
    }
  }
  if ((await scheduleAt()) === FIRED_WORD) learned = Date.now()
  await page.waitForTimeout(250)
}
if (firstReading === 'never' && learned !== null && counts.schedule > readsAfterFirst) {
  ok('world', 'the Schedule row learns a fire with no reload and no interaction',
    `read "${firstReading}" on arrival, then "${FIRED_WORD}" after ${Math.round((learned - (pollDeadline - 25_000)) / 100) / 10}s, on read ${counts.schedule} of the list (the page asked again ${counts.schedule - readsAfterFirst} time(s) unasked)`)
} else {
  bad('world', 'the Schedule row learns a fire with no reload and no interaction',
    firstReading !== 'never'
      ? `the row read ${JSON.stringify(firstReading)} on arrival, so the guard cannot see a change`
      : learned === null
        ? `25s after arriving, with the server's own row fired at +${SCHEDULE_FIRES_MS}ms, the row still reads ${JSON.stringify(await scheduleAt())}`
        : `the row changed but the page only read the list ${counts.schedule} time(s) in total, so it cannot be polling`)
}

// ================================================================================
// T-SWEEP-18 — the SAME wipe, on the screen whose walk is a loop over loops
// ================================================================================
// Apocrypha is the second screen that walks every project on its own account, and it is
// shaped differently from Home: the walk is over projects, each of which then walks its own
// files, and — this is the half Home does not have — two of those reads can be REFUSED.
//
// THE GESTURE IS AN OPERATOR'S, ON THE SCREEN UNDER TEST. Opening Apocrypha starts the
// walk; the operator then clicks the one file the server will not hand over, and the
// refusal the click raises goes to the status line through `openApocrypha`'s `note()`. So
// this leg asserts a refusal REACHING the line and then surviving it, which is the only
// shape that answers the question the prompt actually asks: does the walk hide a refusal,
// and does it also erase one.
await page.click('[data-domain="apocrypha"]')
// SCOPED TO THE OPEN DOMAIN'S OWN PANEL. `DomainPanel.render()` returns early when the
// domain is not open, so `.ic-domain[data-domain="apocrypha"]` holds nothing but this
// screen — and the panel-level `.ic-inline-refusal` is `apocryphaRefusal` here and only
// here, because nothing on this screen writes `lastRefusal` unless a save is refused.
const APOC_PANEL = '.ic-domain[data-domain="apocrypha"] .ic-domain-body'
const readApoc = () => page.evaluate((sel) => {
  const body = document.querySelector(sel)
  return {
    groupRefusal: body?.querySelector('.ic-inline-refusal')?.textContent ?? '',
    groups: [...(body?.querySelectorAll('.ic-apocrypha-group') ?? [])].map((g) => ({
      head: g.querySelector('.ic-pane-head')?.textContent ?? '',
      empty: g.querySelector('.ic-empty')?.textContent ?? '',
      rows: [...g.querySelectorAll('.ic-row')].map((r) => ({
        file: r.querySelector('.ic-id')?.textContent ?? '',
        rest: r.querySelector('.ic-row-rest')?.textContent ?? '',
      })),
    })),
  }
}, APOC_PANEL)

// THE CLICK, ON THE ROW THE SERVER WILL DECLINE. It is clicked the moment it appears, which
// is while the walk is still inside alpha — two more files in the SAME project and three
// whole projects still to read, so every one of those request starts is a chance to take
// the sentence away. The selector is a SUFFIX because `data-file` is `<registry key>::<name>`
// and the registry key is a path; the tail is the part that means something. `::g-two.md`
// does not match `::two.md`.
const refusedSelector = '.ic-row[data-file$="::two.md"]'
const rowAppeared = await page.waitForSelector(refusedSelector, { timeout: 25_000 }).then(() => true, () => false)
await page.click(refusedSelector)

const walkDone = async () => {
  const deadline = Date.now() + 30_000
  while (Date.now() < deadline) {
    if (counts.apocPending === 0
      && counts.apocList >= APOC_LIST_READS
      && counts.apocFile >= APOC_WALK_FILE_READS + APOC_CLICK_READS) return true
    await page.waitForTimeout(60)
  }
  return false
}
const walkRan = await walkDone()
// One read interval past the last answer, so a wipe that lands on the LAST request start
// rather than the first is still inside the window.
await page.waitForTimeout(APOC_MS + 800)

// A1 — THE WALK REALLY HAPPENED, OR NONE OF THE THREE BELOW MEANS ANYTHING. Each project
// listed, each file read, and the operator's own click is counted separately so this
// cannot be satisfied by the walk alone.
const readEnough = counts.apocList >= APOC_LIST_READS
  && counts.apocFile >= APOC_WALK_FILE_READS + APOC_CLICK_READS
if (rowAppeared && walkRan && readEnough) {
  ok('world', 'the apocrypha walk listed every project and read every file, and the operator read one',
    `${counts.apocList} list read(s) for ${APOC_LIST_READS} projects, ${counts.apocFile} file read(s) for ${APOC_WALK_FILE_READS} listed files plus the click's`)
} else {
  bad('world', 'the apocrypha walk listed every project and read every file, and the operator read one',
    !rowAppeared
      ? 'the row the server refuses never appeared, so there was no operator gesture to judge'
      : `only ${counts.apocList}/${APOC_LIST_READS} list reads and ${counts.apocFile}/${APOC_WALK_FILE_READS + APOC_CLICK_READS} file reads came back inside 30s, so there was no walk to survive`)
}

// A2 — A REFUSAL RAISED IN ONE PROJECT'S GROUP SURVIVES THE NEXT PROJECTS' READS. Beta's
// list is refused on read one, and three more projects are still unread when it lands
// (gamma's list and two files, delta's list). The sentence is drawn above the groups, which
// is where an operator looks for it: § Apocrypha asks for the server's sentence in the
// detail, and this panel has no status line of its own.
const apoc = await readApoc()
if (readEnough && apoc.groupRefusal === APOC.beta.listRefusal) {
  ok('render', 'a group refusal survives the next projects\u2019 reads and is on the panel',
    `"${apoc.groupRefusal}" — still there after ${counts.apocList} list reads and ${counts.apocFile} file reads`)
} else {
  bad('render', 'a group refusal survives the next projects\u2019 reads and is on the panel',
    !readEnough
      ? 'the walk did not finish, so there is nothing to have survived'
      : `the panel reads ${JSON.stringify(apoc.groupRefusal)} where the server's refusal ${JSON.stringify(APOC.beta.listRefusal)} should be`)
}

// A3 — A FILE THE SERVER REFUSES SAYS SO ON ITS OWN ROW, AND THE FILES AFTER IT IN THE SAME
// PROJECT STILL READ. This is the half the prompt asks about by name, and it is a DIFFERENT
// ordering from A2: two.md is refused, then three.md and four.md are read in the same walk,
// and those rows carry the files' own headings rather than anything from the refusal. Before
// the fix the refusal reached NO row at all — the cell was `''`, which is exactly what a
// file whose first line is not a heading looks like.
const alpha = apoc.groups.find((g) => g.head === 'alpha')
const alphaRows = Object.fromEntries((alpha?.rows ?? []).map((r) => [r.file, r.rest]))
const AFTER = ['three.md', 'four.md']
if (readEnough && alphaRows['two.md'] === APOC.alpha.refuse['two.md'] && AFTER.every((f) => alphaRows[f] === f)) {
  ok('world', 'a refused file says so on its own row, and the files after it in the same project still read',
    `two.md carries "${alphaRows['two.md']}", and ${AFTER.map((f) => `${f} carries "${alphaRows[f]}"`).join(', ')} — read after it`)
} else {
  bad('world', 'a refused file says so on its own row, and the files after it in the same project still read',
    alpha === undefined
      ? `no alpha group on the panel; heads are ${JSON.stringify(apoc.groups.map((g) => g.head))}`
      : `two.md reads ${JSON.stringify(alphaRows['two.md'] ?? '(no row)')}, and ${AFTER.map((f) => `${f} reads ${JSON.stringify(alphaRows[f] ?? '(no row)')}`).join(', ')}`)
}

// A4 — AND THE REFUSAL THE OPERATOR'S OWN CLICK RAISED IS STILL ON THE STATUS LINE AFTER
// THE WHOLE WALK HAS LANDED. This is the assertion the defect fails: the click's answer
// reaches the line (that part already worked), and then the reads the page sent on its own
// account take it away. It is separate from A2 and A3 because those two are about the
// PANEL, and a fix that only quieted the walk while leaving the panel's own sentences on
// the shared line would still fail here.
const afterWalk = await status()
if (readEnough && afterWalk === APOC.alpha.refuse['two.md']) {
  ok('render', 'the refusal the operator\u2019s click raised survives every read the walk sent after it',
    `the line still reads "${afterWalk}" with ${counts.apocList} list reads and ${counts.apocFile} file reads behind it`)
} else {
  bad('render', 'the refusal the operator\u2019s click raised survives every read the walk sent after it',
    readEnough
      ? `the line reads ${JSON.stringify(afterWalk)} where the click's refusal ${JSON.stringify(APOC.alpha.refuse['two.md'])} should be`
      : 'the walk did not finish, so there is nothing to have survived')
}

if (noise.length > 0) { bad('render', 'the whole run rendered without a page error', noise.join('; ')); noise.length = 0 }
else ok('render', 'the whole run rendered without a page error')

await page.waitForTimeout(200)
await ctx.close()
await browser.close()
server.close()
rmSync(FIXTURE, { recursive: true, force: true })
console.log(`\nconsole-says-what-happened: ${pass} passed, ${fail} failed`)
process.exit(fail === 0 ? 0 : 1)