// JOURNEY: point the picker at a directory, tick two of the four projects it lists, and
// save — the board then lists exactly those two.
//
// EVERY STEP IS SETTLED FROM OUTSIDE THE PAGE, and that is the whole standard this file is
// held to. Three channels, in order of authority:
//
//   1. THE SERVER'S OWN ANSWER. The page is driven against `picker-backend.py`, which loads
//      the real route modules through the real loader and calls the same handler the
//      dispatcher would — so `/candidates` really is `server_routes.candidates`, `/projects`
//      really is `server_registry.rescan` over a real config and a real cache file, and
//      `PATCH /config` really is the digest-gated `ConfigStore.patch_hand_keys`. This file
//      makes its OWN requests to that server (outOfPage()) and settles every claim on them.
//   2. WHAT LEFT THE BROWSER. The write log and the request log are the page's effect on the
//      world, read where they are recorded rather than read off a screen — a control that
//      renders the right words and sends nothing is exactly the defect the log exists to
//      see, and no rendered state distinguishes it from a working control.
//   3. THE PAGE'S OWN WORD. Rendered names, box states, the managed textarea. Supporting
//      signal throughout: nothing below is decided by it, and two sections exist partly to
//      check the page does not contradict the server (the two acts not being blurred, and the
//      list being withdrawn when the directory changes).
//
// EVERY ASSERTION HAS A STABLE ID, because the wrapper that runs this names the assertion a
// mutation is REQUIRED to turn red. Without one, "the mutation went red" is a claim nobody
// can check, and a mutation that broke something else entirely reads as a pass.
//
// THE MUTATIONS ARE THE POINT, and they are the two the epic names as its red-proofs.
// `--mutate=save-registers-directory` turns the picker's press into "register the
// DIRECTORY" — the write path lands the scanned root in `scanRoots` and the rescan then finds
// every project under it, so the board shows four where the operator ticked two.
// `--mutate=tick-all` ignores the boxes and stages every candidate the server listed, so a
// project the operator did not tick appears. Both are applied to the COMPILED panel this
// process serves, never to the working tree and never to the assertions, and a mutation that
// cannot be applied exits 2 rather than reporting green.
//
// A THIRD, for the login registry this file added when it stopped stubbing `/connectors`:
// `--mutate=connector-establish-drops-the-secret` takes the secret out of the establish the
// page sends, so the server's own route refuses it ("establish needs a secret") and the page
// shows a refusal instead of a login. It is applied to the COMPILED `state.js` this process
// serves, and section 9's three assertions are the ones it must turn red.
//
// A FOURTH, for the digest gate on the save. `--mutate=save-drops-the-digest` takes the
// `digest` key out of the body `configPatch` sends, so `flow/save-is-digest-gated` is the
// assertion that can see a save the page no longer gates. Applied to the compiled `api.js`
// this process serves, never to the working tree. The write log records that body. The
// backend, only on this mutation, copies the current digest into the body it hands the
// real handler (`IAHP_PICKER_MISSING_DIGEST_LANDS`), so the write still lands and every
// assertion that reads the board stays green. The product gate is not changed.
//
// THE FIXTURE KEEPS TWO FACTS THAT A HAND-WRITTEN STUB WOULD ROUND OFF. The scan root is
// the path the operator TYPES (`/var/folders/...`, a symlink on macOS) while every project
// path the server reports is RESOLVED (`/private/var/folders/...`) — so a page that matched
// on `path.startsWith(root)` would render zero for the directory just scanned, and the
// assertion on the staged lines is exactly that gap. And `src2` carries a SUBMODULE, whose
// working tree holds a `.git` FILE: a `*/.git` glob finds `echo` and nothing else, so that
// section is where the route's own resolution can be seen rather than assumed.
//
// usage:  node minion-watch/console/tests/project-picker.mjs <out-dir> <fixture-root>
//                                 [--mutate=save-registers-directory|tick-all|save-drops-the-digest]
// exit:   0 every assertion passed
//         1 an assertion failed
//         2 the check could not run (no bundle, no backend, mutation would not apply)
//         3 the pixel rung is absent — an unavailable instrument, not a failed check

import { createServer } from 'node:http'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const CONSOLE = dirname(dirname(fileURLToPath(import.meta.url)))
const REPO = dirname(dirname(CONSOLE))   // CONSOLE is minion-watch/console; the repo root is two up
const DIST = join(CONSOLE, 'dist')
const BACKEND = join(CONSOLE, 'tests', 'picker-backend.py')
const SHARED = join(REPO, 'minion-watch', 'server')
const MUTATE = (process.argv.slice(2).find((a) => a.startsWith('--mutate=')) ?? '').slice(9)
const ALLOWED_MUTATIONS = ['save-registers-directory', 'tick-all', 'connector-establish-drops-the-secret', 'save-drops-the-digest']

const OUT = process.argv[2]
const ROOT = process.argv[3]
if (!OUT || !ROOT) {
  console.log('project-picker: usage: <out-dir> <fixture-root>')
  process.exit(2)
}
mkdirSync(OUT, { recursive: true })

let pass = 0
let fail = 0
const results = []
/** `id` is the STABLE NAME the wrapper greps for — never a sentence, because a sentence
 *  cannot be referenced without being quoted exactly and quoting it is how a reference stops
 *  matching the next time the wording improves. `claim` is the sentence, and it is printed so
 *  a reader of the log never has to open this file to know what was being claimed. */
const ok = (kind, id, claim, detail = '') => {
  pass++
  results.push({ id, ok: true, detail: `${claim}${detail ? ' — ' + detail : ''}` })
  console.log(`  ok    ${id}  ${claim}${detail ? '  — ' + detail : ''}`)
}
const bad = (kind, id, claim, why) => {
  fail++
  results.push({ id, kind, ok: false, why })
  // FAIL IS THE SHIPPED PATH'S MISS. A mutation pass is required to miss the assertion
  // it names, and the wrapper reads that miss from the JSON, not from this word. Printing
  // FAIL for that expected miss made the click log read as though the shipped save had
  // registered the wrong projects.
  const mark = MUTATE === '' ? 'FAIL' : 'red '
  console.log(`  ${mark}  ${id}  ${claim} — ${why}`)
}

// --- the rung, and the refusal that is not a failure -------------------------
let chromium
try {
  const pw = await import('playwright')
  chromium = pw.chromium
} catch {
  console.log('project-picker: playwright is not installed here — an unavailable instrument, not a failed check')
  process.exit(3)
}
if (!existsSync(join(DIST, 'main.js')) || !existsSync(join(DIST, 'panels', 'setup.js'))) {
  console.log(`project-picker: ${DIST} has no built page — run 'npm run build' in console/ first`)
  process.exit(2)
}
if (!existsSync(BACKEND)) {
  console.log(`project-picker: no backend at ${BACKEND}`)
  process.exit(2)
}
const PKG = join(CONSOLE, 'node_modules/@tswb/core')
if (!existsSync(join(PKG, 'dist', 'index.js'))) {
  console.log(`project-picker: ${PKG} has no dist/index.js — the layout engine is not installed here`)
  process.exit(2)
}

// --- the shipped bundle, and the two mutations onto it ------------------------
const INDEX_HTML = readFileSync(join(CONSOLE, 'index.html'), 'utf8')
let setupJs = readFileSync(join(DIST, 'panels', 'setup.js'), 'utf8')
// THE STORE, SERVED LIKE THE PANEL. The third mutation is a defect in the STORE's establish
// path rather than in the panel, so the asset it is applied to is the store — read from disk
// once and SERVED FROM MEMORY, exactly as `setupJs` is. Reading it from disk inside the
// asset server instead is how a mutation reports green on the unmutated page.
let stateJs = readFileSync(join(DIST, 'state.js'), 'utf8')
let apiJs = readFileSync(join(DIST, 'api.js'), 'utf8')

// RED-PROOF 1 — THE WRITE REGISTERS THE DIRECTORY RATHER THAN THE SELECTION. The press
// writes the scanned directory into `scanRoots` and leaves `managed` as it was, which is
// exactly the shape EPICS.md § E24.1 calls the likely blocker: the board then shows every
// project one level under the directory instead of the two that were ticked.
const DIR_MUTATION_BEFORE = `draft.managed = [...already, ...add].join('\\n');`
const DIR_MUTATION_AFTER =
  `draft.roots = [...draftLines(draft.roots).map((i) => i.value), picker.dir.trim()].join('\\n');\n`
  + `    draft.managed = [...already].join('\\n');`

// RED-PROOF 2 — A CANDIDATE THE OPERATOR DID NOT TICK STILL APPEARS. The boxes become
// decoration: the press stages the server's whole list.
const TICK_MUTATION_BEFORE = `const add = wanted.filter((c) => !already.includes(c.path)).map((c) => c.path);`
const TICK_MUTATION_AFTER = `const add = (picker.answer ?? []).filter((c) => !already.includes(c.path)).map((c) => c.path);`

// RED-PROOF 3 — THE ESTABLISH REACHES THE SERVER WITHOUT THE SECRET. The page sends the
// login it was given, minus the one field the server refuses to do without, so the server's
// OWN route refuses the request and the page shows that refusal instead of a row. The
// defect it restores is the one a stub could hide: a page that believes it established a
// login the server never heard of.
const SECRET_MUTATION_BEFORE =
  `const answer = await api.connectorEstablish(platform, label, secret, browserProfile || undefined);`
const SECRET_MUTATION_AFTER =
  `const answer = await api.connectorEstablish(platform, label, '', browserProfile || undefined);`

// RED-PROOF 4 — THE SAVE BODY DROPS THE DIGEST KEY. The page still calls configPatch,
// and the body that leaves it no longer carries `digest`, which is the one field
// `flow/save-is-digest-gated` reads back off the request.
const DIGEST_MUTATION_BEFORE = `configPatch: (digest, set) => call('PATCH', '/config', { digest, set }),`
const DIGEST_MUTATION_AFTER = `configPatch: (_digest, set) => call('PATCH', '/config', { set }),`

if (MUTATE !== '' && !ALLOWED_MUTATIONS.includes(MUTATE)) {
  console.log(`project-picker: no mutation named "${MUTATE}" (${ALLOWED_MUTATIONS.join(' | ')}) — refusing to report green`)
  process.exit(2)
}
if (MUTATE === 'save-registers-directory') {
  const before = setupJs
  setupJs = setupJs.replace(DIR_MUTATION_BEFORE, DIR_MUTATION_AFTER)
  if (setupJs === before) {
    console.log('project-picker: --mutate=save-registers-directory did not match the shipped staging write — refusing to report green')
    process.exit(2)
  }
} else if (MUTATE === 'tick-all') {
  const before = setupJs
  setupJs = setupJs.replace(TICK_MUTATION_BEFORE, TICK_MUTATION_AFTER)
  if (setupJs === before) {
    console.log('project-picker: --mutate=tick-all did not match the shipped staging filter — refusing to report green')
    process.exit(2)
  }
} else if (MUTATE === 'connector-establish-drops-the-secret') {
  const before = stateJs
  stateJs = stateJs.replace(SECRET_MUTATION_BEFORE, SECRET_MUTATION_AFTER)
  if (stateJs === before) {
    console.log('project-picker: --mutate=connector-establish-drops-the-secret did not match the shipped establish — refusing to report green')
    process.exit(2)
  }
} else if (MUTATE === 'save-drops-the-digest') {
  const before = apiJs
  apiJs = apiJs.replace(DIGEST_MUTATION_BEFORE, DIGEST_MUTATION_AFTER)
  if (apiJs === before || apiJs.split(DIGEST_MUTATION_AFTER).length !== 2) {
    console.log('project-picker: --mutate=save-drops-the-digest did not match the shipped configPatch once — refusing to report green')
    process.exit(2)
  }
}

const readAsset = (url) => {
  if (url === '/' || url.startsWith('/?')) return INDEX_HTML
  if (url === '/app/panels/setup.js') return setupJs
  if (url === '/app/state.js') return stateJs
  if (url === '/app/api.js') return apiJs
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

// --- the fixture --------------------------------------------------------------
// FIVE REPOSITORIES ACROSS TWO DIRECTORIES, and the split is the measurement rather than
// decoration. `src` holds four plain siblings, which is the written flow's "four projects it
// lists". `src2` holds one repo carrying a submodule, so the submodule is found by the same
// route without changing what the four-project flow asserts. `repo` is the SERVER's own root:
// ConfigStore and the registry cache live under it, which is why it is a real git repository
// (`iahp-server.sh` takes its runtime directory from `git rev-parse --git-common-dir`) and
// why nothing in the journey has to invent a runtime directory.
const SRC = join(ROOT, 'src')
const SRC2 = join(ROOT, 'src2')
const SERVER_REPO = join(ROOT, 'repo')
const NAMES = ['alpha', 'bravo', 'charlie', 'delta']
const TICKED = ['alpha', 'charlie']
const UNPICKED = ['bravo', 'delta']

const git = (args, cwd) => execFileSync('git', args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] })

function makeRepo(dir, message = 'seed') {
  mkdirSync(dir, { recursive: true })
  git(['init', '-q', '-b', 'main'], dir)
  git(['config', 'user.email', 't@t'], dir)
  git(['config', 'user.name', 't'], dir)
  writeFileSync(join(dir, 'README.md'), `# ${basename(dir)}\n`)
  git(['add', '-A'], dir)
  git(['commit', '-qm', message], dir)
}

function buildFixture() {
  for (const d of [SRC, SRC2, SERVER_REPO, join(ROOT, 'sub-src')]) {
    rmSync(d, { recursive: true, force: true })
  }
  mkdirSync(SRC, { recursive: true })
  mkdirSync(SRC2, { recursive: true })
  for (const n of NAMES) makeRepo(join(SRC, n))
  // THE SUBMODULE SOURCE IS A REAL REPOSITORY AND IT IS NOT UNDER `src2`, which is the
  // detail that makes section 6's count mean something: a clone of a repository that also
  // sat one level under the scanned directory would be a second, unrelated candidate, and
  // `src2` would hold three repositories for a reason that has nothing to do with submodules.
  // With the source outside, `src2` holds exactly what the measurement is about — one repo
  // and the working tree of a repository nested inside it.
  //
  // That nested working tree holds a `.git` FILE, not a directory — which is the whole reason
  // `discover_candidates` resolves every hit through `git rev-parse --git-common-dir`
  // instead of globbing `*/.git`, and the reason this section exists at all.
  makeRepo(join(ROOT, 'sub-src'), 'the submodule source')
  makeRepo(join(SRC2, 'echo'))
  git(['-c', 'protocol.file.allow=always', 'submodule', 'add', '-q', join(ROOT, 'sub-src'), 'vendor/nested'], join(SRC2, 'echo'))
  git(['commit', '-qm', 'carry a submodule'], join(SRC2, 'echo'))
  makeRepo(SERVER_REPO)
  writeFileSync(join(SERVER_REPO, '.agents.json'),
    JSON.stringify({ server: { port: 4247, staleAfterSeconds: 3600, scanRoots: [], managed: [] } }, null, 1) + '\n')
}

try {
  buildFixture()
} catch (e) {
  console.log(`project-picker: the fixture would not build under ${ROOT} — ${e.message}`)
  process.exit(2)
}

// --- the server, and what left the browser ------------------------------------
/** Every request that reached the server, in order — see the header on why that is a channel
 *  rather than a debug aid. */
const requestLog = []
/** The writes only — PATCH bodies — because "which lists did the save send" is a claim about
 *  a body, and the body is where it is recorded. */
const writes = []
let rescans = 0

const server = createServer((req, res) => {
  const url = req.url ?? '/'
  if (url === '/health') {
    requestLog.push({ method: 'GET', path: '/health' })
    return json(res, {
      ok: true, pid: 0, started_at: 0, uptime_s: 1, config_mtime_ns: 0, registry_taken_at: 0,
      // The parts the REAL loader discovered (`iahp_server.ServerContext.parts` computes the
      // same set from the same table). `/health` is answered here rather than in the backend
      // because it is the one route nothing in this journey settles a step on — it exists so
      // the page's liveness tick has something to read.
      parts: ['E15.1', 'E15.2', 'E15.4', 'E15.6', 'E15.7', 'E15.10', 'E15.16', 'E15.18', 'E15.20', 'E15.22', 'E15.24', 'E15.26', 'E15.28', 'E24.1'],
    })
  }
  // THE SERVER'S OWN ROUTES, dispatched through the backend — the same `picker-backend.py`
  // that answers `/candidates`, `/config`, `/rescan` and `/projects`. `/connectors` USED TO
  // BE A STUB IN THIS FILE — `if (url === '/connectors') return json(res, { connectors: [] })`
  // — and it answered EVERY method, so `establish` was never really called and the login
  // registry this page reads was a shape this file invented. It is the server's route now
  // (`minion-watch/server/server_routes/connectors.py`), over the same `ConfigStore` and the same
  // machine-local runtime directory every other answer here comes from.
  if (url.startsWith('/candidates') || url.startsWith('/config') || url === '/rescan'
      || url.startsWith('/projects') || url === '/connectors') {
    const at = url.indexOf('?')
    const path = at === -1 ? url : url.slice(0, at)
    const query = Object.fromEntries(new URLSearchParams(at === -1 ? '' : url.slice(at + 1)))
    let body = null
    req.on('data', (c) => { body = (body ?? '') + c })
    req.on('end', () => {
      const parsed = body && body.length > 0 ? JSON.parse(body) : null
      requestLog.push({ method: req.method, path, query })
      if (req.method === 'PATCH' && parsed !== null) writes.push(parsed)
      if (path === '/rescan') rescans += 1
      // The recorded `writes` entry is the body the page sent. The env below is
      // read only by picker-backend.py, and only the digest-drop pass sets it,
      // so that pass's handler can land the write while this log still omits
      // the key. A clean pass leaves the variable unset.
      const backendEnv = { ...process.env }
      if (MUTATE === 'save-drops-the-digest') backendEnv.IAHP_PICKER_MISSING_DIGEST_LANDS = '1'
      const out = execFileSync(process.env.PYTHON_UNDER_TEST || 'python3',
        [BACKEND, SHARED, SERVER_REPO, JSON.stringify({ method: req.method, path, query, body: parsed })],
        { encoding: 'utf8', env: backendEnv })
      const answer = JSON.parse(out)
      json(res, answer.body, answer.status)
    })
    return
  }
  if (url === '/sessions') return json(res, { sessions: [] })
  if (url.startsWith('/daemons')) return json(res, { daemons: [], port_range: [40000, 40100] })
  if (url === '/usage') return json(res, { platforms: [], parts: {} })
  if (url === '/schedules') return json(res, { schedules: [] })
  if (url.includes('/reap/')) return json(res, { repo: 'x', token: 't', raw: '', rows: [], needing_adjudication: [] })
  const body = readAsset(url)
  if (body === null) { res.writeHead(404); return res.end('no route') }
  const type = url.endsWith('.css') ? 'text/css' : url.endsWith('.js') ? 'text/javascript' : 'text/html'
  res.writeHead(200, { 'content-type': type })
  res.end(body)
}).listen(0, '127.0.0.1')
await new Promise((r) => server.once('listening', r))
const own = server.address()
// ONE SERVER, AND THE PAGE IS DRIVEN AGAINST THE ONE THE OUT-OF-PAGE CHANNEL ASKS. A
// `base` taken from argv would let a caller point the browser at a different server than the
// assertions read, and every comparison below would then compare two different worlds —
// which is the exact failure an out-of-page observation exists to prevent.
const base = `http://127.0.0.1:${own.port}`

function json(res, body, status = 200) {
  res.writeHead(status, { 'content-type': 'application/json' })
  res.end(JSON.stringify(body))
}

/** THE OUT-OF-PAGE CHANNEL. This file's own request to the same server the page talks to —
 *  not the page's rendering, not the page's request, the server's answer. Every assertion
 *  below that decides a step is made against one of these. */
async function outOfPage(path, options = {}) {
  const res = await fetch(`${base}${path}`, options)
  return { status: res.status, body: await res.json() }
}

// --- the page ----------------------------------------------------------------
const browser = await chromium.launch({ headless: true })
console.log(`project-picker: ${MUTATE ? `mutation "${MUTATE}" (a shipped defect, restored)` : 'shipped picker and shipped save path'} — ${NAMES.length} projects in the directory, ${TICKED.length} to be ticked`)

const ctx = await browser.newContext({ viewport: { width: 1280, height: 980 } })
const page = await ctx.newPage()
const noise = []
page.on('pageerror', (e) => noise.push(String(e)))

async function openSetup() {
  await page.goto(base)
  await page.waitForFunction(() => document.querySelector('.ic-nav-item[data-domain="setup"]') !== null)
  await page.locator('.ic-nav-item[data-domain="setup"]').click()
  await page.waitForSelector('[data-form="setup-save"] button')
}

const dirField = () => page.locator('[data-form="setup-picker"] input[name="scanDir"]')
const rows = () => page.locator('[data-form="setup-picker"] .ic-pick')
const scanRootsBox = () => page.locator('[data-form="setup-roots"] textarea[name="scanRoots"]')
const managedBox = () => page.locator('[data-form="setup-roots"] textarea[name="managed"]')
const lastWrite = () => writes[writes.length - 1]
const PROBE_MS = 3000
const probe = (sel) => page.locator(sel).first().innerText({ timeout: PROBE_MS }).catch(() => '')

/** Polls a predicate that MAY be async. A Playwright locator is a thenable, so a predicate
 *  written `() => rows().count() > 0` returns a PROMISE — always truthy — and this returned
 *  on the first turn; every caller then waited on its NEXT locator instead, which is a
 *  thirty-second default timeout rather than the ten this was meant to bound. Measured: 36
 *  seconds for a journey that takes three. */
async function waitFor(what, test, ms = 10000) {
  const until = Date.now() + ms
  while (Date.now() < until) {
    if (await test()) return true
    await new Promise((r) => setTimeout(r, 50))
  }
  bad('harness', 'flow/reached-the-state-it-needed', 'the flow reached the state it needed', `waited for ${what}`)
  return false
}

/** Point the picker at a directory and press the control, exactly as an operator would. */
async function scanAt(dir) {
  await dirField().fill(dir)
  await page.getByRole('button', { name: 'find projects in it' }).click()
}

const listIsUp = async () => (await rows().count()) > 0

// --- 1. the candidate list is the server's answer -----------------------------
await openSetup()
await scanAt(SRC)
await waitFor('the candidate list', listIsUp)

// THE SERVER, ASKED DIRECTLY. Same route, same fixture, no page involved.
const serverAnswer = await outOfPage(`/candidates?path=${encodeURIComponent(SRC)}`)
const byName = Object.fromEntries(serverAnswer.body.candidates.map((c) => [c.name, c]))

if (serverAnswer.status === 200 && serverAnswer.body.count === 4) {
  ok('world', 'candidates/server-answers-four', 'the server answers four candidates for the directory',
    `${serverAnswer.body.count} in ${serverAnswer.body.duration_ms}ms`)
} else {
  bad('world', 'candidates/server-answers-four', 'the server answers four candidates for the directory',
    `${serverAnswer.status} with count ${serverAnswer.body.count}`)
}

// THE PAGE'S LIST, AGAINST THAT ANSWER — name AND resolved path, in the server's order.
// The paths are the RESOLVED ones (`/private/var/...`), and that is the assertion: a page
// that had globbed for itself would render the typed path here, and every `startsWith` join
// in this console would then silently answer zero for the directory just scanned.
const shown = await rows().locator('.ic-pick-name').allInnerTexts()
const shownPaths = await rows().locator('.ic-pick-path').allInnerTexts()
const expected = serverAnswer.body.candidates
if (JSON.stringify(shown) === JSON.stringify(expected.map((c) => c.name))
    && JSON.stringify(shownPaths) === JSON.stringify(expected.map((c) => c.path))) {
  ok('world', 'candidates/page-drew-the-server-list',
    'the picker drew exactly the candidates the server named, in its order', shown.join(', '))
} else {
  bad('world', 'candidates/page-drew-the-server-list',
    'the picker drew exactly the candidates the server named, in its order',
    `page ${JSON.stringify(shown)} against ${JSON.stringify(expected.map((c) => c.name))}`)
}

const sentCands = requestLog.filter((r) => r.path === '/candidates')
if (sentCands.length > 0 && sentCands[sentCands.length - 1].query.path === SRC) {
  ok('world', 'candidates/page-sent-the-typed-path', 'the page sent the directory the operator typed, not one it chose')
} else {
  bad('world', 'candidates/page-sent-the-typed-path', 'the page sent the directory the operator typed, not one it chose',
    JSON.stringify(sentCands.map((r) => r.query.path)))
}

// A BOX PER CANDIDATE, addressed BY ROLE AND ACCESSIBLE NAME, so a page that rendered four
// spans with no boxes at all fails here rather than passing on a row count.
const alphaBox = page.getByRole('checkbox', { name: new RegExp(`^${NAMES[0]} `) })
if (await alphaBox.count() === 1 && await alphaBox.isChecked() === false) {
  ok('render', 'candidates/one-box-per-candidate',
    'each candidate has a box whose accessible name carries its path, and an unticked one is unticked')
} else {
  bad('render', 'candidates/one-box-per-candidate',
    'each candidate has a box whose accessible name carries its path, and an unticked one is unticked',
    `${await alphaBox.count()} box(es) matched`)
}

await page.screenshot({ path: join(OUT, 'picker-scanned.png'), fullPage: true })

// --- 2. A DIRECTORY THAT IS NOT A DIRECTORY IS REFUSED, AT THE CONTROL ----------
const missing = join(SRC, 'not-a-directory')
await scanAt(missing)
const serverRefusal = await outOfPage(`/candidates?path=${encodeURIComponent(missing)}`)
await page.waitForSelector('[data-form="setup-picker"] .ic-inline-refusal', { timeout: 5000 }).catch(() => {})
const refusalText = (await probe('[data-form="setup-picker"] .ic-inline-refusal')).trim()

if (serverRefusal.status === 400 && serverRefusal.body.error === 'bad_request') {
  ok('world', 'candidates/not-a-directory-refused', 'the server refuses a path that is not a directory',
    `${serverRefusal.status} ${serverRefusal.body.error}`)
} else {
  bad('world', 'candidates/not-a-directory-refused', 'the server refuses a path that is not a directory',
    `${serverRefusal.status} ${JSON.stringify(serverRefusal.body).slice(0, 120)}`)
}
if (serverRefusal.body.detail && refusalText === serverRefusal.body.detail) {
  ok('world', 'candidates/refusal-is-the-servers-sentence',
    'the refusal on screen is the server\'s own sentence, at the picker', refusalText.slice(0, 90))
} else {
  bad('world', 'candidates/refusal-is-the-servers-sentence',
    'the refusal on screen is the server\'s own sentence, at the picker',
    `page "${refusalText.slice(0, 90)}" against server "${(serverRefusal.body.detail ?? '').slice(0, 90)}"`)
}
if ((await dirField().inputValue()) === missing) {
  ok('render', 'candidates/refusal-keeps-the-typed-text', 'the refused scan kept the operator\'s text in the field')
} else {
  bad('render', 'candidates/refusal-keeps-the-typed-text', 'the refused scan kept the operator\'s text in the field',
    `field reads "${await dirField().inputValue()}"`)
}

// --- 3. THE TWO ACTS ARE NOT BLURRED ------------------------------------------
await scanAt(SRC)
await waitFor('the candidate list again', listIsUp)
const rootsBefore = await scanRootsBox().inputValue()
if (rootsBefore === '') {
  ok('world', 'acts/picker-directory-is-not-a-scan-root',
    'scanning a directory through the picker did not put it in the scan roots')
} else {
  bad('world', 'acts/picker-directory-is-not-a-scan-root',
    'scanning a directory through the picker did not put it in the scan roots',
    `scanRoots reads "${rootsBefore}"`)
}

// --- 4. THE FLOW. point, tick two of four, save ---------------------------------
for (const name of TICKED) {
  await page.locator(`.ic-pick[data-candidate="${byName[name].key}"] input`).check()
}
await page.screenshot({ path: join(OUT, 'picker-two-ticked.png'), fullPage: true })

const addLabel = await page.getByRole('button', { name: /add the ticked/ }).innerText()
if (/add the ticked 2 projects/.test(addLabel)) {
  ok('render', 'flow/add-control-counts-the-ticks', 'the add control names how many are ticked', addLabel)
} else {
  bad('render', 'flow/add-control-counts-the-ticks', 'the add control names how many are ticked', addLabel)
}

// `stageTicked` is synchronous and `state.changed()` rebuilds the region inside the click's
// own task, so the textarea is already carrying the staged lines by the time click resolves.
await page.getByRole('button', { name: /add the ticked/ }).click()
const staged = (await managedBox().inputValue()).split('\n').filter(Boolean)

if (JSON.stringify(staged) === JSON.stringify(TICKED.map((n) => byName[n].path))) {
  ok('world', 'flow/staged-as-managed-paths', 'the ticked two were staged as managed paths, resolved by the server',
    staged.map((p) => basename(p)).join(', '))
} else {
  bad('world', 'flow/staged-as-managed-paths', 'the ticked two were staged as managed paths, resolved by the server',
    `staged ${JSON.stringify(staged.map((p) => basename(p)))}`)
}
if (writes.length === 0) {
  ok('world', 'flow/staged-not-sent', 'the press STAGED — nothing was written to the server')
} else {
  bad('world', 'flow/staged-not-sent', 'the press STAGED — nothing was written to the server',
    `${writes.length} write(s) reached the server`)
}
await page.screenshot({ path: join(OUT, 'picker-staged.png'), fullPage: true })

// A SECOND PRESS MUST NOT DO THE WORK TWICE. The control reads `unavailable` once its work
// is staged, and — this is the stronger half, and the reason the control is styled
// unavailable rather than `disabled` — a press that lands anyway still changes nothing.
await page.getByRole('button', { name: /add the ticked/ }).click().catch(() => {})
const stagedTwice = (await managedBox().inputValue()).split('\n').filter(Boolean)
if (stagedTwice.length === 2) {
  ok('render', 'flow/second-press-adds-nothing', 'a second press adds nothing — the staged selection is not doubled')
} else {
  bad('render', 'flow/second-press-adds-nothing', 'a second press adds nothing — the staged selection is not doubled',
    stagedTwice.map((p) => basename(p)).join(', '))
}
// AND THE WORLD'S HALF: nothing was WRITTEN. The textarea above is the page's own
// evidence, and it can only ever show what the page holds; the write count at the
// server is the fact, and the two are separate claims that can fail separately.
if (writes.length === 0) {
  ok('world', 'flow/second-press-wrote-nothing', 'a second press wrote nothing at the server')
} else {
  bad('world', 'flow/second-press-wrote-nothing', `${writes.length} write(s) reached the server`)
}

const digestBefore = (await outOfPage('/config')).body.digest
await page.getByRole('button', { name: 'save and rescan' }).click()
await waitFor('the save to reach the server', () => writes.length > 0)
await waitFor('the rescan the save runs', () => rescans > 0)

const sent = lastWrite()
if (sent !== undefined && JSON.stringify(sent.set.scanRoots) === '[]'
    && JSON.stringify(sent.set.managed) === JSON.stringify(TICKED.map((n) => byName[n].path))) {
  ok('world', 'flow/save-carries-the-selection', 'the save carried the selection in managed and NOTHING in scan roots')
} else {
  bad('world', 'flow/save-carries-the-selection', 'the save carried the selection in managed and NOTHING in scan roots',
    `scanRoots ${JSON.stringify(sent?.set?.scanRoots)}, managed ${JSON.stringify((sent?.set?.managed ?? []).map((p) => basename(p)))}`)
}
if (sent?.digest === digestBefore) {
  ok('world', 'flow/save-is-digest-gated', 'the save is gated on the digest the page read', sent.digest)
} else {
  bad('world', 'flow/save-is-digest-gated', 'the save is gated on the digest the page read',
    `sent ${sent?.digest}, server had ${digestBefore}`)
}

// --- 5. THE BOARD LISTS EXACTLY THE TWO. SERVER'S OWN /projects ----------------
// THIS IS THE ASSERTION BOTH MUTATIONS MUST TURN RED, so it is the one the wrapper names.
const board = await outOfPage('/projects')
const onBoard = board.body.projects.map((p) => p.name).sort()
if (JSON.stringify(onBoard) === JSON.stringify([...TICKED].sort())) {
  ok('world', 'board/only-the-ticked-two', 'the board lists exactly the two that were ticked', onBoard.join(', '))
} else {
  bad('world', 'board/only-the-ticked-two', 'the board lists exactly the two that were ticked',
    `board holds ${JSON.stringify(onBoard)}; the operator ticked ${JSON.stringify(TICKED)}`)
}
for (const never of UNPICKED) {
  if (!onBoard.includes(never)) {
    ok('world', `board/unticked-${never}-absent`, `the unticked project "${never}" is not registered anywhere`)
  } else {
    bad('world', `board/unticked-${never}-absent`, `the unticked project "${never}" is not registered anywhere`, 'it is on the board')
  }
}

const origins = Object.fromEntries(board.body.projects.map((p) => [p.name, p.origin]))
if (Object.values(origins).every((o) => o === 'declared')) {
  ok('world', 'board/origin-is-declared', 'both are registered by DECLARATION, not by a scan of the directory',
    JSON.stringify(origins))
} else {
  bad('world', 'board/origin-is-declared', 'both are registered by DECLARATION, not by a scan of the directory',
    JSON.stringify(origins))
}

// The route's own report, read again from outside: the two now read as managed, the other
// two do not. This is the join the page could not do for itself (`/tmp/x` declared versus
// `/private/tmp/x` resolved) and the reason `server_routes/candidates.py` computes it.
const after = await outOfPage(`/candidates?path=${encodeURIComponent(SRC)}`)
const managedNow = Object.fromEntries(after.body.candidates.map((c) => [c.name, c.managed]))
if (JSON.stringify(managedNow) === JSON.stringify({ alpha: true, bravo: false, charlie: true, delta: false })) {
  ok('world', 'board/route-reports-managed-afterwards',
    'the picker\'s own list now reports the two as already managed and the other two as not',
    JSON.stringify(managedNow))
} else {
  bad('world', 'board/route-reports-managed-afterwards',
    'the picker\'s own list now reports the two as already managed and the other two as not',
    JSON.stringify(managedNow))
}

// The page's own board leg. Supporting signal — the assertion above is the one that counts —
// but a page that disagreed with its own server would be a defect worth catching.
await page.locator('.ic-nav-item[data-domain="home"]').click()
await page.waitForSelector('.ic-home-card', { timeout: 5000 }).catch(() => {})
const homeCards = await page.locator('.ic-home-card').evaluateAll((els) => els.map((e) => e.dataset.project))
const homeKeys = Object.values(byName).filter((c) => homeCards.includes(c.key)).map((c) => c.name).sort()
if (JSON.stringify(homeKeys) === JSON.stringify([...TICKED].sort())) {
  ok('world', 'board/screen-shows-the-two', 'the board screen shows those two project rows and no others', homeKeys.join(', '))
} else {
  bad('world', 'board/screen-shows-the-two', 'the board screen shows those two project rows and no others', JSON.stringify(homeKeys))
}
await page.screenshot({ path: join(OUT, 'board-after-pick.png'), fullPage: true })

// --- 6. A SUBMODULE IS FOUND, WHICH A `*/.git` GLOB NEVER WOULD ----------------
await openSetup()
await scanAt(SRC2)
await waitFor('the submodule candidates', listIsUp)
const subAnswer = await outOfPage(`/candidates?path=${encodeURIComponent(SRC2)}`)
const subShown = (await rows().locator('.ic-pick-path').allInnerTexts()).map((p) => p.replace(/^\/+/, ''))
if (subAnswer.body.count === 2 && subShown.some((p) => p.endsWith('echo/vendor/nested'))) {
  ok('world', 'submodule/nested-repo-found', 'a submodule one level deeper is found, which a `*/.git` glob would miss',
    subShown.map((p) => basename(p)).join(', '))
} else {
  bad('world', 'submodule/nested-repo-found', 'a submodule one level deeper is found, which a `*/.git` glob would miss',
    `server count ${subAnswer.body.count}, page ${JSON.stringify(subShown.map((p) => basename(p)))}`)
}

// --- 7. A CHANGED DIRECTORY WITHDRAWS THE LIST --------------------------------
await dirField().fill(join(SRC, 'alpha'))
await page.waitForSelector('[data-form="setup-picker"] .ic-picker-state', { timeout: 5000 }).catch(() => {})
const noteText = await probe('[data-form="setup-picker"] .ic-picker-state')
const stillShown = await rows().count()
if (/changed since the last scan/.test(noteText) && stillShown === 0) {
  ok('render', 'picker/stale-directory-withdraws-list',
    'editing the directory withdraws the list rather than leaving it under a field that no longer names it')
} else {
  bad('render', 'picker/stale-directory-withdraws-list',
    'editing the directory withdraws the list rather than leaving it under a field that no longer names it',
    `${stillShown} rows still shown, note reads "${noteText.trim().slice(0, 80)}"`)
}

// --- 8. THE WRITE-TIME REFUSAL STILL APPLIES ---------------------------------
// A `scanRoots` entry that is not a directory is refused by `PATCH /config`, and that
// refusal has to reach the operator AT THE SAVE CONTROL with their text intact. The picker
// did not weaken it — the picker is not a second write path, it stages into the same draft —
// and nothing below would notice if it had, because nothing else in this journey sends a bad
// `scanRoots` entry. `_shared/console-e1802.sh` names the refusal in a comment about what a
// fixture must not do and asserts nothing, and its name does not match run-suites' glob
// either, so this is the only place the refusal is actually checked.
const badRoot = join(ROOT, 'no-such-root')
const writesBeforeRefusal = writes.length
await openSetup()
await scanRootsBox().fill(badRoot)
await page.getByRole('button', { name: 'save and rescan' }).click()
await page.waitForSelector('[data-form="setup-save"] .ic-inline-refusal', { timeout: 5000 }).catch(() => {})

// COUNTED HERE, BETWEEN THE PAGE'S SAVE AND THIS FILE'S OWN REPLAY. The replay below goes
// through the same server and the same write log, so a count taken after it would be two
// higher and the assertion would be measuring this file rather than the page.
const writesAfterPageSave = writes.length
if (writesAfterPageSave === writesBeforeRefusal + 1) {
  ok('world', 'write/refused-save-sent-exactly-one-write', 'the refused save sent exactly one write, and the server refused it')
} else {
  bad('world', 'write/refused-save-sent-exactly-one-write', 'the refused save sent exactly one write, and the server refused it',
    `${writesAfterPageSave - writesBeforeRefusal} write(s) left the browser`)
}

// THE SERVER, ASKED DIRECTLY, with the same digest-gated body the page just sent.
const digestForRefusal = (await outOfPage('/config')).body.digest
const writeRefusal = await outOfPage('/config', {
  method: 'PATCH',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ digest: digestForRefusal, set: { scanRoots: [badRoot], managed: [] } }),
})
const saveRefusalText = (await probe('[data-form="setup-save"] .ic-inline-refusal')).trim()

if (writeRefusal.status === 400 && writeRefusal.body.error === 'bad_request'
    && /not an existing directory/.test(writeRefusal.body.detail ?? '')) {
  ok('world', 'write/bad-scan-root-refused', 'the server still refuses a scanRoots entry that is not a directory',
    `${writeRefusal.status} ${writeRefusal.body.error}`)
} else {
  bad('world', 'write/bad-scan-root-refused', 'the server still refuses a scanRoots entry that is not a directory',
    `${writeRefusal.status} ${JSON.stringify(writeRefusal.body).slice(0, 120)}`)
}
if (writeRefusal.body.detail && saveRefusalText === writeRefusal.body.detail) {
  ok('world', 'write/refusal-at-the-save-control', "the write refusal is the server's own sentence, shown at the save",
    saveRefusalText.slice(0, 90))
} else {
  bad('world', 'write/refusal-at-the-save-control', "the write refusal is the server's own sentence, shown at the save",
    `page "${saveRefusalText.slice(0, 90)}" against server "${(writeRefusal.body.detail ?? '').slice(0, 90)}"`)
}
if ((await scanRootsBox().inputValue()) === badRoot) {
  ok('render', 'write/refusal-keeps-the-typed-text', 'the refused save kept the operator\'s scanRoots text')
} else {
  bad('render', 'write/refusal-keeps-the-typed-text', 'the refused save kept the operator\'s scanRoots text',
    `scanRoots reads "${await scanRootsBox().inputValue()}"`)
}
// NOTHING CHANGED. The picker's two are still the board's two, which is also the check that
// the refused write did not quietly become a second write path on its way to the server.
const boardAfterRefusal = await outOfPage('/projects')
const onBoardAfter = boardAfterRefusal.body.projects.map((p) => p.name).sort()
if (JSON.stringify(onBoardAfter) === JSON.stringify([...TICKED].sort())) {
  ok('world', 'write/refused-write-registered-nothing', 'the refused write changed nothing — the board still holds exactly the two')
} else {
  bad('world', 'write/refused-write-registered-nothing', 'the refused write changed nothing — the board still holds exactly the two',
    `board holds ${JSON.stringify(onBoardAfter)}`)
}
await page.screenshot({ path: join(OUT, 'picker-write-refusal.png'), fullPage: true })

// --- 9. THE LOGIN REGISTRY IS THE SERVER'S OWN, NOT A STUB'S --------------------
// THE PAGE OPENS THE REGISTRY AND MAKES A LOGIN IN IT, and both of its requests reach the
// server's own route: `GET /connectors` and `POST /connectors` were answered by a line in
// THIS FILE — `if (url === '/connectors') return json(res, { connectors: [] })` — which
// answered every method, so the establish was never really called and the browser's path
// and the HTTP path could not disagree: they never met.
//
// WHAT THE STUB SAID, AND WHAT THE SERVER SAYS. The stub answered `{connectors: []}` — an
// empty list, forever. The server's route answers the registry it actually holds, which
// for a fixture that has never established a login is ALSO an empty list, and stops being
// one the moment the operator makes a login. So the expectation here is not "the list is
// empty" — that is what the stub said and it is indistinguishable from the server's own
// answer for this fixture. The expectation is THE ROW THE OPERATOR JUST MADE, named by the
// id the server minted, with the secret stored machine-local and in no response at all.
const CONNECTOR_SECRET = 'fixture-secret-not-a-credential'
await page.locator('.ic-nav-item[data-domain="connectors"]').click()
await page.waitForSelector('[data-form="connector-establish"]', { timeout: 5000 }).catch(() => {})
const registryBefore = await page.locator('.ic-row.ic-connector').count()
if (registryBefore === 0) {
  ok('world', 'connectors/the-registry-starts-empty', 'the registry holds no login before the operator makes one')
} else {
  bad('world', 'connectors/the-registry-starts-empty', 'the registry holds no login before the operator makes one',
    `${registryBefore} row(s) already on the screen`)
}

await page.locator('[data-form="connector-establish"] input[name="platform"]').fill('facebook')
await page.locator('[data-form="connector-establish"] input[name="label"]').fill('work')
await page.locator('[data-form="connector-establish"] input[name="secret"]').fill(CONNECTOR_SECRET)
// THE ANSWER, NOT THE RENDERING: the press is waited on by the RESPONSE it caused, so the
// row below is the server's answer and not a row the page drew for itself.
const establishResponse = await Promise.all([
  page.waitForResponse((r) => r.url().endsWith('/connectors') && r.request().method() === 'POST',
    { timeout: 10_000 }).catch(() => null),
  page.locator('[data-form="connector-establish"] button').click(),
]).then(([r]) => r)
await page.waitForSelector('.ic-row.ic-connector', { timeout: 5000 }).catch(() => {})

// THE SERVER'S OWN ANSWER, asked from outside the page — the same channel every other
// claim in this file is settled on.
const registry = await outOfPage('/connectors')
const registered = registry.body?.connectors ?? []
const row = registered.length === 1 ? registered[0] : undefined
if (establishResponse !== null && establishResponse.status() === 200
    && row !== undefined && row.label === 'work' && row.platform === 'facebook'
    && row.state === 'ready' && typeof row.id === 'string' && row.id.length > 0) {
  ok('world', 'connectors/the-server-registered-the-login',
    'the server\'s own route registered the login the operator just made',
    `${row.platform}/${row.label} is ${row.state}, id ${row.id}`)
} else {
  bad('world', 'connectors/the-server-registered-the-login',
    'the server\'s own route registered the login the operator just made',
    `establish answered ${establishResponse === null ? 'nothing' : establishResponse.status()}, `
    + `the registry holds ${JSON.stringify(registered).slice(0, 160)}`)
}

// THE PAGE SHOWS THE ROW THE SERVER NAMES — the same ID, not a row of the same shape. A
// page that drew its own row would pass a label check and fail this one. The read is
// BOUNDED: `getAttribute` waits for the element, and Playwright's default is thirty
// seconds — a read of a row that is not there would spend them silently.
const shownId = await page.locator('.ic-row.ic-connector').first()
  .getAttribute('data-connector', { timeout: 3000 }).catch(() => null)
if (row !== undefined && shownId !== null && shownId === row.id) {
  ok('render', 'connectors/the-page-shows-the-servers-own-row',
    'the page shows the row the server named, by the id the server minted', shownId)
} else {
  bad('render', 'connectors/the-page-shows-the-servers-own-row',
    'the page shows the row the server named, by the id the server minted',
    `page shows ${JSON.stringify(shownId)}, server named ${JSON.stringify(row?.id)}`)
}

// THE SECRET IS STORED MACHINE-LOCAL AND IN NO ANSWER AT ALL. `minion-watch/server/server_connectors.py`
// keeps it in the server's runtime directory and drops it from every row that leaves over
// HTTP — the stub could never show either half of this, because the stub never stored one.
const registryFile = join(SERVER_REPO, '.iahp-runtime', 'connectors.json')
const stored = existsSync(registryFile) ? readFileSync(registryFile, 'utf8') : ''
const answered = JSON.stringify(registry.body)
const onPage = await page.locator('body').innerText().catch(() => '')
if (stored.includes(CONNECTOR_SECRET) && !answered.includes(CONNECTOR_SECRET) && !onPage.includes(CONNECTOR_SECRET)) {
  ok('world', 'connectors/the-secret-is-stored-and-never-answered',
    'the secret is in the machine-local registry and in no answer and on no page')
} else {
  bad('world', 'connectors/the-secret-is-stored-and-never-answered',
    'the secret is in the machine-local registry and in no answer and on no page',
    `stored ${stored.includes(CONNECTOR_SECRET)}, answered ${answered.includes(CONNECTOR_SECRET)}, `
    + `on the page ${onPage.includes(CONNECTOR_SECRET)}`)
}
await page.screenshot({ path: join(OUT, 'picker-connectors.png'), fullPage: true })

// --- the page's own error channel ----------------------------------------------
await ctx.close()
await browser.close()
server.close()

const errors = noise.filter((n) => !/favicon/.test(n))
if (errors.length > 0) {
  bad('render', 'page/no-error', 'the page raised no error', errors.slice(0, 2).join(' | '))
} else {
  ok('render', 'page/no-error', 'the page raised no error')
}

writeFileSync(join(OUT, 'project-picker.json'), JSON.stringify({
  mutation: MUTATE || null,
  src: SRC,
  ticked: TICKED,
  fixture_repo: SERVER_REPO,
  results,
}, null, 1) + '\n')
console.log(`\nproject-picker: ${pass} passed, ${fail} failed`)
process.exit(fail === 0 ? 0 : 1)