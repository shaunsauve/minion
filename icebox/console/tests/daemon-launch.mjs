// JOURNEY: an operator owns a daemon's LAUNCH — which of the two reload modes it declares,
// that only ONE supervisor acts on it, and what the recipe now says against what the
// running process was actually started with — with every claim about the world settled by
// something outside the page.
//
// WHAT SETS THIS APART FROM `daemon-lifecycle.mjs` (E23.1), which drove the same domain: it
// proved that a recipe is RE-READ and the process is NOT replaced. This one starts where
// that left off and asks the three questions E25.1 exists to answer, which are all questions
// about a difference the server already holds and did not present:
//
//   1. a `self` daemon's own reload happened ONCE — iahp did not also poll its paths, so a
//      `watch` daemon beside it still polls, both generation counts are 2, and the pid that
//      reloaded itself is the SAME pid (the fixture reloads IN PLACE, so a changed pid can
//      only mean somebody else replaced the process);
//   2. a recipe edited on disk is PENDING: the server's own row says the launch differs and
//      names what changed, while the running process still reports the old argv and the state
//      file on disk still holds the old argv — three readers, one of which is cold;
//   3. the marker written into a project the operator only ever SCANNED carries an ask the
//      server can keep, because that project's root `daemon.json` is listed.
//
// Every assertion carries a `settledBy` field naming which instrument settled it, so a reader
// can tell a world claim from a rendering claim without reading this file. The page's own
// word is asserted where a person reads it and settles nothing.
//
// `--no-page` RUNS THE SAME FLOW WITHOUT A BROWSER, and every assertion that can only be
// settled by the RENDERING is then reported `skipped` rather than quietly passing. The three
// red-proofs this guard exists for are all settled outside the page, so the mutation passes
// run without one and the clean pass — which produces the frames a perceptual judge reads —
// drives the page. A guard that runs four browsers to learn nothing four times is a guard
// nobody runs.
//
// The fixture daemon is a real HTTP server that watches ITSELF when — and only when — the
// mode iahp handed it says so, and that reloads in place with `os.execv`. A port that moved
// between generations, or a second process the fixture forgot about, would be the harness's
// own noise rather than the product's.
//
// See also:
//   iahp-desktop/server/server_daemons.py       - `reload`, `launch()`, `launch_changes()`, `servable_projects()`
//   iahp-desktop/server/iahp_server.py          - `_watch_daemons`, which skips every row that is not `watch`
//   _shared/server_marker.py        - the `.iahp/marker.json` whose first ask claim 3 tests
//   _shared/harness-rung.mjs        - the declared capture rung this driver probes and opens
//
// usage: node iahp-desktop/console/tests/daemon-launch.mjs <base-url> <out-dir> <project-dir> <server-repo> <scan-only-project> [--mutate=NAME] [--no-page]
// exit:  0 every assertion that ran held
//        1 an assertion failed
//        2 the check could not run (stale bundle, no harness block, no socket-table instrument)
//        3 the pixel rung is absent — an unavailable instrument, not a failed check

import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import { dirname, join } from 'node:path'

const HERE = dirname(import.meta.url.replace(/^file:\/\//, ''))
const CONSOLE = join(HERE, '..')
const REPO = join(CONSOLE, '..', '..')   // CONSOLE is iahp-desktop/console; the repo root is two up

const argvAll = process.argv.slice(2)
const positional = argvAll.filter((a) => !a.startsWith('--'))
const [base, out, projectArg, serverRepoArg, scanOnlyArg] = positional
const MUTATE = (argvAll.find((a) => a.startsWith('--mutate=')) ?? '').slice(9)
const PAGE = !argvAll.includes('--no-page')
if (!base || !out || !projectArg || !serverRepoArg || !scanOnlyArg) {
  console.error('usage: node iahp-desktop/console/tests/daemon-launch.mjs <base-url> <out-dir> <project-dir> <server-repo> <scan-only-project> [--mutate=NAME] [--no-page]')
  process.exit(64)
}
// PHYSICAL PATHS, resolved before anything compares two of them: `TMPDIR` on a Mac sits under
// `/var`, a symlink to `/private/var`, and `server_daemons.servable_projects()` resolves what
// it is handed — so a fixture that compared the unresolved form against a resolved one would
// make every assertion below false by construction.
const projectDir = realpathSync(projectArg)
const scanOnlyDir = realpathSync(scanOnlyArg)
const serverRepo = realpathSync(serverRepoArg)
const configPath = join(serverRepo, '.agents.local.json')
const watchId = 'e251-watch-daemon'
const selfId = 'e251-self-daemon'
const scanId = 'e251-scan-only-daemon'

const results = []
let pass = 0
let fail = 0
let skipped = 0

function settle(kind, id, name, settledBy, passed, detail = '', why = '') {
  results.push({ id, name, kind, settledBy, ok: !!passed, detail, why })
  if (passed) {
    pass++
    console.log(`  ok    ${name}  [${settledBy}]${detail ? '  — ' + detail : ''}`)
  } else {
    fail++
    console.log(`  FAIL  ${name}  [${settledBy}] — ${why}`)
  }
}

/** A claim this pass cannot make, REPORTED rather than dropped. A silently absent assertion is
 *  a guard with a hole in it that nobody is told about. */
function skip(id, name, why) {
  skipped++
  results.push({ id, name, ok: null, skipped: true, why })
  console.log(`  skip  ${name}  — ${why}`)
}
const note = (line) => console.log(`        · ${line}`)

function writeReport() {
  try {
    mkdirSync(out, { recursive: true })
    writeFileSync(join(out, 'daemon-launch.json'),
      JSON.stringify({ pass, fail, skipped, mutate: MUTATE || 'clean', page: PAGE, results }, null, 1) + '\n')
  } catch { /* a report that cannot be written is not a verdict */ }
}

// --- the instruments, before anything runs ---------------------------------

let harnessBlock
try {
  harnessBlock = JSON.parse(readFileSync(join(REPO, '.agents.json'), 'utf8')).harness
} catch {
  console.error(`daemon-launch: ${join(REPO, '.agents.json')} is unreadable — the capture rung is undeclared`)
  process.exit(2)
}
let LSOF_BIN = null
for (const candidate of ['/usr/sbin/lsof', '/usr/local/bin/lsof', 'lsof']) {
  if (candidate.includes('/')) { if (existsSync(candidate)) { LSOF_BIN = candidate; break } continue }
  try { execFileSync('/bin/sh', ['-c', `command -v ${candidate}`], { stdio: 'ignore' }); LSOF_BIN = candidate; break } catch { /* keep looking */ }
}
if (!LSOF_BIN) {
  console.error('daemon-launch: lsof is not present — the socket table is this suite\'s instrument and it is absent')
  process.exit(2)
}
// THE PAGE IS THE ONLY THING THAT NEEDS PIXELS, so the pixel rung is probed only when there
// is a page to drive. Probing it in a `--no-page` pass would make a machine without a browser
// read as a product with a broken launch.
let chromium = null
if (PAGE) {
  if (!existsSync(join(CONSOLE, 'dist', 'main.js'))) {
    console.error(`daemon-launch: ${join(CONSOLE, 'dist')} has no main.js — the page under test is missing`)
    process.exit(2)
  }
  const rungProbe = (harnessBlock.engineTiers || []).find((t) => t.id === 'console-l0')
  if (!rungProbe?.probe) {
    console.error('daemon-launch: .agents.json → harness.engineTiers declares no console-l0 probe')
    process.exit(3)
  }
  try {
    execFileSync('/bin/sh', ['-c', rungProbe.probe], { stdio: 'ignore', timeout: 60_000 })
  } catch {
    console.error(`daemon-launch: the console-l0 rung failed its own probe: ${rungProbe.probe}`)
    process.exit(3)
  }
  try {
    const { createRequire } = await import('node:module')
    const { pathToFileURL } = await import('node:url')
    const resolved = createRequire(join(REPO, 'daemon-launch.probe.js')).resolve(harnessBlock.runner)
    const pw = await import(pathToFileURL(resolved).href)
    chromium = pw.chromium ?? pw.default?.chromium
  } catch {
    chromium = null
  }
  if (!chromium) {
    console.error(`daemon-launch: ${harnessBlock.runner}/${harnessBlock.browser} is not importable here — the rung is unavailable, not failed`)
    process.exit(3)
  }
}

// --- the instruments -------------------------------------------------------

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// HOW LONG A WAIT FOR THE WORLD MAY TAKE. `server_daemons.stop` bounds itself at about four
// seconds, and `_watch_daemons` fires at worst on its next 1.0s tick plus the 0.75s debounce
// — so anything that waits less than that is waiting for a restart that has not had time to
// happen, and a count taken early reads "one" whether the product is right or broken.
const SETTLE_MS = 6000
// THE POLLER'S BASELINE, AND WHY THE MEASUREMENT WAS WRONG WITHOUT IT. `_watch_daemons`
// records the first fingerprint it takes for a running row and compares the NEXT one against
// it, so a touch that lands BEFORE that baseline is invisible to it forever. The first
// version of this driver touched the payload as soon as the daemon answered — about a third
// of a second later — and the fixture reloads in a quarter second, so iahp's baseline
// usually landed AFTER the touch, the mutation "iahp also polls a self daemon" stayed GREEN,
// and the guard proved nothing. The baseline is a real precondition of the measurement, so it
// is waited out rather than hoped for: longer than one 1.0s tick.
const BASELINE_MS = 2000
// AND THE BOUND THAT IS ABOUT A SECOND RESTART ARRIVING FROM SOMEWHERE ELSE: the fixture's
// own reload lands within a quarter second, so the only question this settles is whether a
// SECOND supervisor also acted. iahp's worst case for that is one tick (1.0s) plus the
// debounce (0.75s) plus a stop and a start (about 0.1s each) — under two seconds — so this is
// the wait after which "still two" is a fact about the product rather than about this
// driver's impatience.
const SECOND_SUPERVISOR_MS = 2500

function sh(cmd, args) {
  try {
    return { status: 0, out: execFileSync(cmd, args, { encoding: 'utf8', timeout: 10_000 }) }
  } catch (e) {
    return { status: e.status ?? 1, out: `${e.stdout ?? ''}${e.stderr ?? ''}` }
  }
}

function processTable(pid) {
  if (!pid) return { alive: false, args: '' }
  const r = sh('ps', ['-o', 'pid=,args=', '-p', String(pid)])
  const line = r.out.trim()
  return { alive: r.status === 0 && line.length > 0, args: line }
}

function socketTable(port) {
  if (!port) return { pids: [] }
  const r = sh(LSOF_BIN, ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-Fpcn'])
  const pids = []
  for (const line of r.out.split('\n')) {
    if (line.startsWith('p')) pids.push(Number(line.slice(1)))
  }
  return { pids }
}

function get(url, timeoutMs = 2500) {
  return new Promise((done) => {
    const req = http.get(url, { timeout: timeoutMs }, (res) => {
      let body = ''
      res.setEncoding('utf8')
      res.on('data', (c) => { body += c })
      res.on('end', () => done({ status: res.statusCode, body }))
    })
    req.on('timeout', () => { req.destroy(); done({ error: 'timeout' }) })
    req.on('error', (e) => done({ error: e.code || e.message }))
  })
}

async function until(fn, ms, every = 150) {
  const t0 = Date.now()
  for (;;) {
    let v
    try { v = await fn() } catch { v = undefined }
    if (v) return v
    if (Date.now() - t0 > ms) return undefined
    await sleep(every)
  }
}

async function daemonSays(port) {
  if (!port) return null
  const r = await get(`http://127.0.0.1:${port}/`, 2000)
  if (r.error || r.status !== 200) return null
  try { return JSON.parse(r.body) } catch { return null }
}

async function serverSays(route) {
  const r = await get(`${base}${route}`)
  if (r.error || r.status !== 200) return null
  try { return JSON.parse(r.body) } catch { return null }
}

/** A POST or PATCH as an instrument. `null` is a real answer — a refusal and a transport
 *  failure look the same to `curl -f` — and every caller says which one it expected. */
function postJSON(route, body, method = 'POST') {
  try {
    const out = execFileSync('curl', ['-sf', '-m', '15', '-X', method, '-H', 'X-Iahp-Source: harness',
      '-H', 'content-type: application/json', '-d', JSON.stringify(body), `${base}${route}`],
    { encoding: 'utf8', timeout: 20_000 })
    try { return JSON.parse(out) } catch { return { raw: out } }
  } catch {
    return null
  }
}

/** THE REGISTRY'S OWN KEY for a project: the resolved absolute git common dir, which is what
 *  `server_registry.git_common_dir()` returns and therefore what a forget is addressed to. */
function registryKey(dir) {
  return encodeURIComponent(execFileSync('git',
    ['-C', dir, 'rev-parse', '--path-format=absolute', '--git-common-dir'],
    { encoding: 'utf8' }).trim())
}

const daemonRoute = (id, verb) => `/daemons/${encodeURIComponent(id)}/${verb}`
const rows = async () => (await serverSays('/daemons'))?.daemons ?? []
const rowOf = async (id) => (await rows()).find((d) => d.id === id) ?? null

function managedOnDisk() {
  try {
    const body = JSON.parse(readFileSync(configPath, 'utf8'))
    const list = Array.isArray(body?.server?.managed) ? body.server.managed : []
    return list.map((p) => realpathSync(p))
  } catch { return [] }
}

/** THE FIXTURE'S OWN ACCOUNT OF EVERY GENERATION IT HAS RUN, read from the file it appends
 *  to at every start. It is the instrument for "how many times did this come back", and it is
 *  deliberately NOT the server's record: the record is one row, and a row cannot count its
 *  own replacements. */
function generations(id) {
  try {
    return readFileSync(join(projectDir, 'generations.log'), 'utf8')
      .split('\n').filter((l) => l.trim().length > 0)
      .map((l) => JSON.parse(l))
      .filter((g) => g.daemon === id)
  } catch { return [] }
}

// --- the page, when this pass drives it ------------------------------------
mkdirSync(out, { recursive: true })
const viewport = harnessBlock.viewport ?? { width: 1440, height: 900 }
let browser = null
let ctx = null
let page = null
const noise = []
const launchField = (which) => `[data-launch="${which}"] .ic-field-value`
const fieldByLabel = (label) =>
  page.locator('.ic-field')
    .filter({ has: page.locator('.ic-field-label', { hasText: new RegExp(`^${label}$`) }) })
    .first()
const daemonRow = (id) => page.locator('.ic-row[data-daemon]').filter({ hasText: id }).first()

if (PAGE) {
  browser = await chromium.launch({ headless: harnessBlock.headless ?? true })
  ctx = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    deviceScaleFactor: viewport.deviceScaleFactor ?? 2,
  })
  page = await ctx.newPage()
  page.on('console', (m) => noise.push(`${m.type()}: ${m.text()}`))
  page.on('pageerror', (e) => noise.push(`pageerror: ${e.message}`))
  page.on('requestfailed', (r) => noise.push(`requestfailed: ${r.url()} ${r.failure()?.errorText ?? ''}`.trim()))
  await page.goto(base, { waitUntil: 'load' })
  await page.waitForSelector('.ic-health .ic-health-value', { timeout: 15_000 })
}
let shotNo = 0
const shot = async (slug) => {
  if (!PAGE) return
  shotNo += 1
  await page.screenshot({ path: join(out, `${String(shotNo * 10).padStart(2, '0')}-${slug}.png`) })
    .catch(() => {})
}
const openServers = async () => {
  if (!PAGE) return
  await page.locator('.ic-nav-item[data-domain="servers"]').click()
  await page.locator('.ic-row[data-daemon]').first().waitFor({ timeout: 10_000 })
}
const openDetail = async (id) => {
  if (!PAGE) return
  await daemonRow(id).click()
  await page.waitForTimeout(200)
}
const fieldText = async (which) =>
  (await page.locator(launchField(which)).innerText().catch(() => '')).trim()

/** The operator's declaration, whichever way this pass made it. The page is the operator's
 *  way and the clean pass uses it; `--no-page` sends the same PATCH the Setup panel sends,
 *  which is why the claim under test is the server's answer either way. */
async function declare() {
  if (PAGE) {
    await page.locator('.ic-nav-item[data-domain="setup"]').click()
    await page.waitForSelector('textarea[name="managed"]', { timeout: 10_000 })
    await page.locator('textarea[name="managed"]').fill(projectDir)
    await page.locator('textarea[name="scanRoots"]').fill(dirname(scanOnlyDir))
    await page.locator('[data-form="setup-save"] button', { hasText: 'save and rescan' }).click()
    return 'the page (Setup → managed and scan roots → save and rescan)'
  }
  const digest = (await serverSays('/config'))?.digest
  postJSON('/config', { digest, set: { managed: [projectDir], scanRoots: [dirname(scanOnlyDir)] } }, 'PATCH')
  postJSON('/rescan', {})
  return "the server's own PATCH /config and POST /rescan"
}
const act = async (id, verb) => {
  if (PAGE) {
    await openDetail(id)
    await page.locator('[data-form="daemon"] button', { hasText: new RegExp(`^${verb}$`) }).first().click()
    return
  }
  // THE KEY, NOT THE ID: every daemon route is addressed by `<the project's path>::<id>`,
  // and the row is the only place that composite exists — a route built from the bare id
  // 404s, which is how this pass's first version started nothing at all and reported the
  // product as broken.
  const key = (await rowOf(id))?.key
  if (!key) return
  postJSON(daemonRoute(key, verb), {})
}

const bye = async (code) => {
  writeReport()
  try { if (ctx) await ctx.close(); if (browser) await browser.close() } catch { /* closing is not the verdict */ }
  process.exit(code)
}

try {
  // =========================================================================
  // STEP 0 — REGISTER TWO PROJECTS: one declared, one reached only by a scan root. The
  // second one is the whole of claim 3.
  // =========================================================================
  const declaredVia = await declare()
  // 6s, not 12: a rescan of a three-repository fixture finishes in a fraction of a second, and
  // a bound that is generous is paid for in full by the pass where the answer never comes —
  // which is exactly the pass whose speed nobody is measuring anyway.
  const registered = await until(async () => {
    const m = managedOnDisk()
    return m.includes(projectDir) ? m : undefined
  }, 6000, 200)
  settle('world', 'setup/declaration-is-on-disk',
    'the operator\'s declaration reached the config file the server reads',
    "the server repo's .agents.local.json on disk, with the server's own GET /config",
    !!registered,
    `made ${declaredVia}; managed now holds [${(registered ?? []).map((p) => p.split('/').pop()).join(', ') || 'nothing'}]`,
    `after saving and rescanning, managed on disk reads [${JSON.stringify(managedOnDisk())}] and never gained ${projectDir}`)

  // TWO HALVES, READ SEPARATELY, so the failure says WHICH one is missing: the registry knows
  // the project (a scan root contained it) and the daemon list does not.
  //
  // AND THE REGISTRATION IS WAITED FOR, WHERE IT CAN BE NAMED. The page's save writes the
  // config file and only THEN posts its rescan, so a driver that reads `/projects` the moment
  // the file changes is reading a registry that has not been written yet — which is a race a
  // 12-second wait was papering over, and that wait was paid in full by the pass where the
  // answer never comes. The claim below waits for the registry row (the scan found the
  // project) and then for the daemon row (discovery served it), so a failure says which half.
  const rawKey = decodeURIComponent(registryKey(scanOnlyDir))
  const registryRow = await until(async () => {
    const list = (await serverSays('/projects'))?.projects ?? []
    return list.find((p) => p.key === rawKey) ?? undefined
  }, 4000, 200)
  const scanRow = registryRow ? await until(() => rowOf(scanId), 4000, 200) : undefined
  settle('world', 'discovery/scan-discovered-project-serves-its-daemon',
    'a project the server only ever REACHED BY SCANNING serves the daemon at its root',
    "the server's own GET /projects (the registry row) and GET /daemons (the daemon row it must produce)",
    !!registryRow && !!scanRow,
    scanRow
      ? `registry row origin=${registryRow?.origin}, and ${scanRow.key} lists as "${scanRow.state}"`
      : `registry row ${registryRow ? 'present' : 'ABSENT'}, daemon row ${scanRow ? 'present' : 'ABSENT'}`,
    `POST /rescan ran with ${dirname(scanOnlyDir)} as a scan root; ${
      registryRow ? 'the registry holds the project' : 'the registry does NOT hold the project'}`
    + ` and GET /daemons lists ${scanRow ? 'its daemon' : `no ${scanId}`} — a marker in that project promises a daemon this server will not honour`)
  await shot('servers-two-projects')

  // =========================================================================
  // CLAIM 3, THE COLD HALF: the marker in that project exists AND asks for exactly the
  // thing the row above now honours. Both halves are needed — a marker that was never
  // written makes the row trivial, and a row that was never listed makes the marker a lie.
  // =========================================================================
  let marker = null
  try {
    marker = JSON.parse(readFileSync(join(scanOnlyDir, '.iahp', 'marker.json'), 'utf8'))
  } catch { marker = null }
  const asks = Array.isArray(marker?.asks) ? marker.asks : []
  const daemonAsk = asks.find((a) => /daemon\.json/i.test(String(a))) ?? ''
  settle('world', 'discovery/marker-ask-is-one-the-server-keeps',
    'the marker in the scanned-only project asks for a daemon.json — and the server lists one',
    'the marker file on disk, read cold by a second process',
    !!daemonAsk && !!scanRow,
    daemonAsk ? `"${daemonAsk.slice(0, 72)}…"` : 'the marker carries no daemon ask',
    marker === null
      ? `${join(scanOnlyDir, '.iahp', 'marker.json')} is unreadable, so there is no promise to keep`
      : asks.length === 0
        ? 'the marker carries no asks at all'
        : !daemonAsk
          ? `the marker asks [${asks.map((a) => String(a).slice(0, 40)).join(' | ')}] and none of them is about a daemon.json`
          : `the marker does ask for a daemon.json and the server does not list one — ${scanId} is absent from /daemons`)

  // =========================================================================
  // STEP 1 — START THE `watch` DAEMON. It is the control: everything about the `self`
  // daemon below is a claim that iahp's poller is the ONLY supervisor there, and a control
  // that had not itself been seen to poll would make that vacuous.
  // =========================================================================
  await openServers()
  await act(watchId, 'start')
  const started = await until(async () => {
    const r = await rowOf(watchId)
    if (!r?.port) return undefined
    return (await daemonSays(r.port)) ?? undefined
  }, SETTLE_MS, 200)
  const watchPid = started?.pid ?? null
  settle('world', 'watch/start-produces-a-real-process',
    'starting it produced a process the process table and the socket table both know',
    "the daemon's own HTTP body, then the process table and the socket table",
    !!started && processTable(watchPid).alive
      && socketTable(started.port).pids.includes(watchPid),
    started ? `pid ${watchPid} on ${started.port}` : 'nothing answered on any port the server allocated',
    started
      ? `the daemon answered as pid ${watchPid}, and the process/socket tables do not show it there`
      : 'after the start, nothing answered on the port the server had allocated')

  // =========================================================================
  // STEP 2 — THE PENDING COMPARISON, BEFORE ANY EDIT. A daemon nobody has edited has
  // nothing pending, and a page that claimed otherwise would be the same defect this whole
  // step exists to fix — so "same" is asserted first and "differs" second.
  // =========================================================================
  await openDetail(watchId)
  const beforeRow = await rowOf(watchId)
  if (PAGE) {
    const beforeRunning = await fieldText('running')
    const beforePending = await fieldText('pending')
    const beforeNote = await page.locator('[data-launch-note]').first().getAttribute('data-launch-note').catch(() => null)
    settle('world', 'pending/nothing-pending-before-an-edit',
      'a recipe nobody has edited reports no pending change',
      "the server's own GET /daemons, with the page's rendering as supporting signal",
      beforeRow?.pending_differs === false && (beforeRow?.pending_changes ?? []).length === 0
        && beforeNote === 'same' && beforeRunning === beforePending,
      `pending_differs=${beforeRow?.pending_differs}; page reads "${beforeNote}" and both launches are ${
        beforeRunning === beforePending ? 'identical' : 'DIFFERENT'} already`,
      `the row reports pending_differs=${JSON.stringify(beforeRow?.pending_differs)} before anything was edited`)
  } else {
    skip('pending/nothing-pending-before-an-edit',
      'a recipe nobody has edited reports no pending change (rendering)',
      '--no-page: the page is not driven in this pass; the same fact is read from GET /daemons '
      + `below, where pending_differs reads ${JSON.stringify(beforeRow?.pending_differs)}`)
  }

  // =========================================================================
  // STEP 3 — EDIT THE RECIPE ON DISK. Nothing calls it: no restart, no route, no button.
  // =========================================================================
  const recipePath = join(projectDir, 'daemon.json')
  const recipe = JSON.parse(readFileSync(recipePath, 'utf8'))
  const entry = (recipe.daemons ?? []).find((d) => d.id === watchId)
  const genIndex = (entry?.command ?? []).indexOf('--gen')
  if (genIndex < 0) {
    settle('harness', 'pending/fixture-carries-a-generation',
      "the fixture's recipe carries a generation to change",
      'the fixture on disk', false, '', `${recipePath} has no --gen marker, so step 3 has nothing to change`)
  } else {
    const was = String(entry.command[genIndex + 1])
    entry.command[genIndex + 1] = '2'
    writeFileSync(recipePath, `${JSON.stringify(recipe, null, 1)}\n`)
    note(`edited ${recipePath} on disk: --gen ${was} → 2 (nothing called it, and no watch path changed)`)

    await openServers()
    await page?.goto?.(base, { waitUntil: 'load' }).catch(() => {})
    if (PAGE) {
      await page.waitForSelector('.ic-health .ic-health-value', { timeout: 15_000 })
      await openServers()
    }

    // THE SERVER'S OWN ANSWER. This is the claim that settles step 3 — the recipe is new,
    // the row says the launch differs, and the difference is NAMED rather than merely flagged.
    const afterRow = await rowOf(watchId)
    const changes = afterRow?.pending_changes ?? []
    const argvChange = changes.find((c) => c.field === 'argv') ?? null
    settle('world', 'pending/server-names-the-difference',
      'the server says the launch it is running and the launch it would run next DIFFER, and names what changed',
      "the server's own GET /daemons — pending_differs, and pending_changes naming the field and both readings",
      afterRow?.pending_differs === true && argvChange !== null
        && Array.isArray(argvChange.was) && Array.isArray(argvChange.now)
        && argvChange.now.includes('2') && argvChange.was.includes(was),
      afterRow?.pending_differs
        ? `pending_differs=true; argv change names ${argvChange.now.filter((t) => !argvChange.was.includes(t)).join(' ')}`
        : `pending_differs=${JSON.stringify(afterRow?.pending_differs)}, changes=${JSON.stringify(changes)}`,
      `the recipe on disk says --gen 2 and /daemons reports pending_differs=${JSON.stringify(afterRow?.pending_differs)}`
      + ` with changes ${JSON.stringify(changes)} — an edited recipe that the row does not report as pending is invisible to the operator`)

    // THE THREE READERS THAT AGREE THE PROCESS HAS NOT MOVED. The daemon's own body, the
    // process table, and the state file read cold from disk — none of them is the page.
    const stillOld = await daemonSays(started?.port)
    const stillAlive = processTable(watchPid)
    settle('world', 'pending/running-process-keeps-the-old-argv',
      'the running process still reports the OLD generation on the SAME pid — the edit is pending, not applied',
      "the daemon's own HTTP body, then the process table",
      stillOld?.generation === was && stillOld?.pid === watchPid && stillAlive.alive,
      `the daemon reports generation ${stillOld?.generation} pid ${stillOld?.pid}; the record's pending argv asks for ${argvChange?.now?.join(' ') ?? '—'}`,
      `after the edit the daemon reports generation ${stillOld?.generation} on pid ${stillOld?.pid}`
      + ` (ps: ${stillAlive.args || 'absent'})`)

    let record = null
    try {
      const st = JSON.parse(readFileSync(join(serverRepo, '.git', 'iahp-server', 'daemons.json'), 'utf8'))
      record = st?.daemons?.[afterRow?.key] ?? null
    } catch { record = null }
    settle('world', 'pending/state-file-holds-the-running-argv',
      'the state file on disk holds the running argv, so the two readings are comparable',
      'the server\'s own state file, read cold from disk by a second process',
      Array.isArray(record?.argv) && record.argv.includes(was) && !record.argv.includes('2'),
      record?.argv ? record.argv.join(' ') : '(the record is unreadable)',
      `the state file for ${afterRow?.key} carries argv ${JSON.stringify(record?.argv)} — `
      + 'without it the page would have nothing honest to compare the recipe against')

    // THE PAGE, WHICH IS WHERE A PERSON LOOKS. Supporting signal: the three assertions above
    // settle the claims, and this one settles only that the operator can see them.
    await openDetail(watchId)
    if (PAGE) {
      const shownRunning = await fieldText('running')
      const shownPending = await fieldText('pending')
      const shownNote = await page.locator('[data-launch-note]').first().getAttribute('data-launch-note').catch(() => null)
      const shownSentence = await page.locator('[data-launch-note="differs"] .ic-inline-refusal').innerText().catch(() => '')
      settle('render', 'pending/detail-shows-both-launches-and-says-they-differ',
        'the daemon\'s detail shows the launch it is running and the launch it would run next, and says they differ',
        "the page's own rendering — supporting signal; the three assertions above settle the claims",
        shownNote === 'differs' && shownRunning.includes(was) && shownPending.includes('2')
          && /restart/i.test(shownSentence),
        `running: "${shownRunning}" · next: "${shownPending}" · note: "${shownSentence.slice(0, 90)}"`,
        `the detail reads pending="${shownNote}" with running="${shownRunning}" and next="${shownPending}"`
        + ` and the sentence ${JSON.stringify(shownSentence)}`)

      const reloadWord = await fieldByLabel('reload').innerText().catch(() => '')
      settle('render', 'detail/reload-mode-is-in-the-operators-words',
        'the detail says WHO reloads this daemon, in words rather than as the recipe\'s token',
        "the page's own rendering — supporting signal; the server's own `reload` settles the mode",
        /iahp polls these paths/i.test(reloadWord),
        `"${reloadWord.replace(/\s+/g, ' ').slice(0, 100)}"`,
        `the detail's reload field reads ${JSON.stringify(reloadWord.replace(/\s+/g, ' '))} — `
        + 'the operator cannot tell which supervisor is in charge from it')
      await shot('servers-detail-pending-launch-differs')
    } else {
      for (const [id, name] of [
        ['pending/detail-shows-both-launches-and-says-they-differ', "the daemon's detail shows both launches and says they differ"],
        ['detail/reload-mode-is-in-the-operators-words', 'the detail says who reloads this daemon, in words'],
      ]) {
        skip(id, name, '--no-page: a rendering claim, settled in the clean pass that drives the page and keeps the frames')
      }
    }
  }

  // =========================================================================
  // STEP 4 — THE `self` DAEMON, ITS HANDOVER, AND ITS OWN RELOAD. Its recipe says the daemon
  // watches itself, and iahp hands it the paths at launch: `IAHP_RELOAD_MODE` says which
  // supervisor is in charge and `IAHP_WATCH_PATHS` carries the list iahp has agreed not to
  // poll.
  //
  // IT IS STARTED HERE, AFTER THE PENDING STEPS, AND THAT IS THE POINT OF ITS POSITION: the
  // poller's baseline is taken on the first tick after the row reads as running, and a touch
  // before that baseline is invisible to it for ever. Starting it after the edit gives those
  // two seconds for free — the steps above already take longer — where starting it earlier and
  // touching straight away measured a baseline that had not been taken yet.
  // =========================================================================
  await openServers()
  await act(selfId, 'start')
  const selfStarted = await until(async () => {
    const r = await rowOf(selfId)
    if (!r?.port) return undefined
    return (await daemonSays(r.port)) ?? undefined
  }, SETTLE_MS, 200)
  const selfPid = selfStarted?.pid ?? null
  settle('world', 'self/handover-is-what-the-daemon-read',
    'the daemon was launched with the paths it is to watch, and told iahp is not watching them',
    "the daemon's own HTTP body — the environment iahp handed it, quoted back by the process it started",
    !!selfStarted && selfStarted.mode === 'self' && String(selfStarted.watch_paths ?? '') !== '',
    selfStarted ? `mode=${selfStarted.mode} watch_paths=${JSON.stringify(selfStarted.watch_paths)}` : 'the daemon never answered',
    selfStarted
      ? `the daemon reports mode=${JSON.stringify(selfStarted.mode)} and watch_paths=${JSON.stringify(selfStarted.watch_paths)}`
      : 'the self daemon never answered on its port, so there is no handover to check')
  if (PAGE) {
    await openDetail(selfId)
    const handoverWord = await fieldByLabel('reload').innerText().catch(() => '')
    settle('render', 'detail/self-mode-is-in-the-operators-words',
      'the detail says the daemon watches ITSELF, so the operator is not left inferring it from a token',
      "the page's own rendering — supporting signal; the daemon's own body settles the mode",
      /watches itself/i.test(handoverWord) && /does not poll/i.test(handoverWord),
      `"${handoverWord.replace(/\s+/g, ' ').slice(0, 110)}"`,
      `the detail's reload field for the self daemon reads ${JSON.stringify(handoverWord.replace(/\s+/g, ' '))}`)
  } else {
    skip('detail/self-mode-is-in-the-operators-words', 'the detail says the daemon watches itself, in words',
      '--no-page: a rendering claim, settled in the clean pass that drives the page')
  }

  // =========================================================================
  // STEP 5 — TOUCH ONE PATH OF EACH, ONCE. Each daemon reloads itself; iahp must not reload
  // the `self` one and must reload the `watch` one.
  //
  // The two touches happen together so that ONE wait can settle both, and the wait is
  // BASELINE_MS + SECOND_SUPERVISOR_MS long: the first because iahp compares against a
  // fingerprint it took when the row first read as running (a touch before that baseline is
  // invisible to it for ever), the second because iahp's worst case for acting on it is one
  // tick plus the debounce. Sleeping both out before counting is what makes "still two" a fact
  // about the product rather than about this driver's impatience.
  // =========================================================================
  // THE BASELINE IS WAITED OUT, not hoped for — and the wait is here, after the handover and
  // the detail reads above have already spent most of it, rather than in front of them.
  await sleep(BASELINE_MS)
  writeFileSync(join(projectDir, 'self-payload.txt'), `touch ${Date.now()}\n`)
  writeFileSync(join(projectDir, 'watch-payload.txt'), `touch ${Date.now()}\n`)
  await until(async () => (generations(selfId).length >= 2 && generations(watchId).length >= 2
    ? true : undefined), SETTLE_MS, 150)
  await sleep(SECOND_SUPERVISOR_MS)

  const selfGens = generations(selfId)
  settle('world', 'self/one-restart',
    'a `self` daemon reloaded ITSELF exactly once, and iahp did not restart it as well',
    "the fixture daemon's own generation log on disk, after a wait long enough for a second supervisor to have acted",
    selfGens.length === 2,
    `generations: ${selfGens.map((g) => `${g.gen}@${g.pid}`).join(' → ') || 'none'}; waited ${BASELINE_MS + SECOND_SUPERVISOR_MS}ms around the touch`,
    `the daemon's generation log holds ${selfGens.length} generation(s) [${selfGens.map((g) => `${g.gen}@${g.pid}`).join(', ')}]`
    + ' — one is its own reload and the rest is iahp polling a process it agreed not to supervise')

  const selfAfter = await daemonSays(selfStarted?.port)
  const oldSelf = processTable(selfPid)
  settle('world', 'self/iahp-did-not-replace-the-process',
    'the reloading process is the SAME pid — nothing but the daemon restarted it',
    'the process table (ps -p), with the fixture\'s own generation log for the count',
    !!selfAfter && selfAfter.pid === selfPid && oldSelf.alive && selfGens.length === 2,
    `pid ${selfPid} before, ${selfAfter?.pid} after; ps: ${oldSelf.args || 'absent'}`,
    selfAfter === null
      ? 'the self daemon stopped answering on its own port after its reload, so the pid it reloaded as is unknown'
      : `the self daemon's pid moved from ${selfPid} to ${selfAfter.pid} — iahp replaced a process that reloads itself`)

  // =========================================================================
  // AND THE CONTROL: iahp still polls a `watch` daemon. Without this the step above would
  // also be satisfied by a server that stopped watching anything at all.
  // =========================================================================
  const watchGens = generations(watchId)
  const watchNow = await daemonSays(started?.port)
  settle('world', 'watch/iahp-still-polls',
    'a `watch` daemon beside it IS restarted by iahp when its path changes — the mode decides, not the server',
    "the fixture daemon's own generation log on disk, and the daemon's own body for the pid",
    watchGens.length === 2 && watchNow?.pid !== watchPid && !!watchPid,
    `${watchGens.length} generation(s); pid ${watchPid} → ${watchNow?.pid}`,
    `the watch daemon did not come back: ${watchGens.length} generation(s), pid ${watchPid} → ${watchNow?.pid}`
    + ' — skipping a `self` row has taken the polling with it')

  const watchReason = (await rowOf(watchId))?.last_restart_reason ?? ''
  settle('world', 'watch/restart-names-the-path',
    'and the restart says WHICH path changed, so the operator can account for it',
    "the server's own GET /daemons — last_restart_reason",
    /watched path changed/.test(watchReason),
    `"${watchReason}"`,
    `the row's last_restart_reason reads ${JSON.stringify(watchReason)} — a restart nobody can account for`)

  // =========================================================================
  // CLEANUP: stop both, and take the declaration out again.
  // =========================================================================
  await act(selfId, 'stop')
  await act(watchId, 'stop')
  if (PAGE) {
    await page.locator('.ic-nav-item[data-domain="setup"]').click()
    await page.waitForSelector('textarea[name="managed"]', { timeout: 10_000 })
    await page.locator('textarea[name="managed"]').fill('')
    await page.locator('[data-form="setup-save"] button', { hasText: 'save and rescan' }).click()
  } else {
    const digest = (await serverSays('/config'))?.digest
    postJSON('/config', { digest, set: { managed: [] } }, 'PATCH')
  }
  const cleared = await until(async () => (managedOnDisk().length === 0 ? true : undefined), 8000, 200)
  // CLEARING THE DECLARATION IS NOT UNREGISTERING, and this is where that stops being a
  // sentence. `server_daemons.servable_projects()` is fed `server.managed` ∪ the server's
  // REGISTRY (E25.1), and `rescan` is a union merge, so the row the scan wrote survives the
  // declaration being cleared — which is the same lifetime `server_marker` decision 3 gives
  // the `.iahp/` marker. Asserted rather than assumed, and asserted WITH the refusal it runs
  // into: `POST /projects/<key>/forget` answers "a declared project cannot be forgotten this
  // way", so the operator's way out of a scan-discovered project is its `daemon.json`, not the
  // declaration. A reader needs both facts, and only the first one is comfortable.
  //
  // **`registered` IS PART OF THE CLAIM NOW, AND WITHOUT IT THIS STOPS GUARDING ANYTHING.**
  // E25.2 gave `view()` a row for every record whose recipe is gone — which is exactly what
  // makes the operator's `forget` reachable at all — so a daemon that was started and stopped,
  // like this one, keeps a row even when its project is in neither list. Measured rather than
  // reasoned: under this suite's own `discovery-managed-only` mutation, which puts the declared
  // list back on its own, this assertion stayed GREEN on a ghost row while the registry was
  // demonstrably no longer keeping the project servable. A row that merely EXISTS no longer
  // says the registry kept it; a row that exists **and is still registered** says exactly
  // that, and that flag is what separates the two.
  // 2.5s, not 4: the config store re-resolves on every request, so the row is either there
  // on the next read or it is gone — this is a question about the present, not about a
  // process starting.
  const afterClear = await until(async () => (await rowOf(watchId)) ?? undefined, 2500, 200)
  const forgetAnswer = postJSON(`/projects/${registryKey(projectDir)}/forget`, {})
  settle('world', 'cleanup/row-follows-the-registration',
    'clearing the declaration does NOT unlist the recipe — the registry row is what keeps a project\'s daemon servable',
    "the server repo's .agents.local.json on disk, the server's own GET /daemons (the row AND its `registered` flag), and POST /projects/<key>/forget",
    !!cleared && !!afterClear && afterClear.registered === true,
    `managed is empty and the recipe still lists as "${afterClear?.state}" registered=${String(afterClear?.registered)}; the project-level forget answered ${
      forgetAnswer ? `forgotten=${forgetAnswer.forgotten}` : 'nothing (refused, as a declared row must be)'}`,
    !cleared
      ? `managed still holds ${managedOnDisk().length} entry(ies) after being cleared`
      : afterClear === undefined
        ? `the recipe is not listed at all once the declaration is cleared — ${
          forgetAnswer ? `and the project forget answered ${JSON.stringify(forgetAnswer)}` : 'no forget was needed'}`
        : afterClear.registered !== true
          ? `the recipe survives only as a GONE row (registered=${String(afterClear.registered)}) — a record left that row on the board, not the registry keeping this project servable, so a project nobody can serve is back to carrying a marker whose ask cannot succeed`
          : `the recipe stopped being listed the moment the declaration was cleared — ${
            forgetAnswer ? `and the project forget answered ${JSON.stringify(forgetAnswer)}` : 'no forget was needed'}`)

  const errors = noise.filter((n) => n.startsWith('pageerror') || n.startsWith('requestfailed'))
  if (errors.length > 0) {
    settle('render', 'page/no-console-errors', 'the page reported no errors of its own',
      "the page's own console", false, '', errors.slice(0, 3).join(' | '))
  }
} catch (e) {
  settle('harness', 'driver/completed', 'the driver ran the whole flow', 'the driver itself', false, '',
    `threw: ${String(e).split('\n').slice(0, 3).join(' / ')}`)
} finally {
  try { writeFileSync(join(out, 'console-messages.txt'), noise.join('\n') + '\n') } catch { /* the flow is the verdict */ }
}

console.log(`\n${pass} passed, ${fail} failed${skipped ? `, ${skipped} skipped (no page in this pass)` : ''}`
  + `${MUTATE ? `  — pass with the ${MUTATE} mutation applied to the server's copy of _shared/` : ''}`)
await bye(fail > 0 ? 1 : 0)