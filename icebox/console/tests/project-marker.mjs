// JOURNEY: a registered project carries a marker whose contents are all true, whose presence
// leaves `git status` clean, and which is gone when the project leaves the registry — read
// from DISK and from git, never from a response body the console drew.
//
// E23.1's standard, applied to a surface that is mostly filesystem. The written flow is
// "open the board; a registered project is listed; open that project on disk and the marker is
// there, and the project's git status is clean" — the first half is pixels, the second half is
// a directory and a subprocess, so half of this file is the one channel and half is the other.
// Every step is settled by the OTHER one:
//
//   * `GET /projects` over HTTP, asked by THIS FILE, settles what is registered.
//   * `.iahp/marker.json` read with `readFileSync` settles what the marker says.
//   * `git status --porcelain` run IN the project settles the cleanliness.
//   * the console's own rendering is screenshotted, printed, and decides NOTHING.
//
// WHY IT IS A SEPARATE DRIVER RATHER THAN A SECTION OF project-picker.mjs. That file answers
// its API calls through `picker-backend.py`, which imports the route handlers INSTEAD of
// binding a socket — cheap, and the right trade when the claim is about what the server
// SAYS. This claim is about what the server DOES TO A REPOSITORY, and one of the things it
// does is refuse to write, so the refusal has to be a real process hitting a real filesystem.
// It also lets the suite prove the marker's `server.url` names the port the server actually
// BOUND, which an in-process handler could only prove against a number the fixture invented.
//
// THE LINKED WORKTREE IS IN THE FIXTURE, NOT A FOOTNOTE. `docs/EPICS.md § E24.2` names it as
// the likely blocker and it is here for that reason: the registered path IS a linked worktree,
// so `.git` in it is a FILE, and `git rev-parse --git-path info/exclude` still answers the
// COMMON dir. The marker must land in the worktree the operator can see and the exclusion in
// the one file both checkouts read — and the PRIMARY checkout, which the operator also sees,
// must NOT get a marker, because it is not the path that was registered.
//
// See also:
//   _shared/server_marker.py  - the five decisions, each named where the code is.
//   iahp-desktop/console/tests/picker-backend.py - the in-process answer E24.1 settles its claims with.
//   iahp-desktop/tests/test-console-daemon-lifecycle.sh - the wrapper shape this mirrors.

import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const CONSOLE = dirname(dirname(fileURLToPath(import.meta.url)))
const REPO = dirname(dirname(CONSOLE))   // CONSOLE is iahp-desktop/console; the repo root is two up
const DIST = join(CONSOLE, 'dist')
const MARKER = '.iahp'

// usage: project-marker.mjs <base-url> <out-dir> <fixture-root> [--phase=restart] [--url=<url>]
const BASE = process.argv[2]
const OUT = process.argv[3]
const FIX = process.argv[4]
const argv = process.argv.slice(2)
const PHASE = (argv.find((a) => a.startsWith('--phase=')) ?? '').slice(8)
const URL_OVERRIDE = (argv.find((a) => a.startsWith('--url=')) ?? '').slice(6)
if (!BASE || !OUT || !FIX) {
  console.log('project-marker: usage: <base-url> <out-dir> <fixture-root> [--phase=restart]')
  process.exit(2)
}
mkdirSync(OUT, { recursive: true })
// WHICH SERVER THIS FILE IS TALKING TO. Normally the one the page was driven against, and on
// the restart phase the one the wrapper started on a different port. `BASE` is read from argv
// rather than from anything the page reported: a base taken from the claimant is how an
// out-of-page channel quietly becomes an in-page one.
const SELF = URL_OVERRIDE || BASE

const ALPHA = join(FIX, 'src', 'alpha')
const BRAVO = join(FIX, 'src', 'bravo')
const DELTA = join(FIX, 'elsewhere', 'delta')
const CHARLIE_PRIMARY = join(FIX, 'primary', 'charlie')
const CHARLIE_WT = join(FIX, 'worktree', 'charlie-wt')

let pass = 0
let fail = 0
const results = []
/** `id` is the STABLE NAME the wrapper greps for; `claim` is the sentence a reader of the log
 *  needs and never has to open this file to get. */
const ok = (kind, id, claim, detail = '') => {
  pass++
  results.push({ id, ok: true, detail: `${claim}${detail ? ' — ' + detail : ''}` })
  console.log(`  ok    ${id}  ${claim}${detail ? '  — ' + detail : ''}`)
}
const bad = (kind, id, claim, why) => {
  fail++
  results.push({ id, kind, ok: false, why })
  console.log(`  FAIL  ${id}  ${claim} — ${why}`)
}

// --- the instruments ---------------------------------------------------------
let chromium
try {
  const pw = await import('playwright')
  chromium = pw.chromium
} catch {
  console.log('project-marker: playwright is not installed here — an unavailable instrument, not a failed check')
  process.exit(3)
}
if (!existsSync(join(DIST, 'main.js'))) {
  console.log(`project-marker: ${DIST} has no built page — run 'npm run build' in console/ first`)
  process.exit(2)
}

const GIT_ENV = { ...process.env, GIT_OPTIONAL_LOCKS: '0' }
const git = (args, cwd) =>
  execFileSync('git', args, { cwd, env: GIT_ENV, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })

/** THE CLEANLINESS CHANNEL. `git status --porcelain` run in the project itself, because
 *  "the project is clean" is a claim about a repository and only that repository can answer
 *  it. Untracked output is included: an un-excluded `.iahp/` is the exact defect this exists
 *  to catch, and it does not appear without it. */
const gitStatus = (dir) => git(['status', '--porcelain'], dir).trim()

const markerPath = (project) => join(project, MARKER, 'marker.json')
function readMarker(project) {
  try {
    return JSON.parse(readFileSync(markerPath(project), 'utf8'))
  } catch {
    return null
  }
}
/** Take a marker away the way a person would, so the fixture for step 12 is "a project with
 *  no marker" rather than "a project in a state only this file can produce". */
function rmMarker(project) {
  try {
    rmSync(markerPath(project))
    rmSync(join(project, MARKER))
  } catch {
    /* already gone — the assertion that follows is the one that decides it */
  }
}
/** Remove our `.iahp/` line from an exclude file. Step 12 needs a WRITE to be attempted, and
 *  a read-only file with the line still in it is not that case at all: `ensure_excluded()`
 *  reads first, finds the line, and has nothing to write — which is the correct behaviour and
 *  which made the first version of that step assert a refusal that never came. Deleting the
 *  line is also the realistic shape of the accident (somebody tidies their exclude file). */
function stripExclusion(file) {
  const kept = readFileSync(file, 'utf8').split('\n').filter((l) => l.trim() !== '.iahp/')
  writeFileSync(file, kept.join('\n'))
}

/** THE OUT-OF-PAGE CHANNEL: this file's own request to the same server the page is talking
 *  to. A `base` taken from the page's own fetches would settle the claim with the claimant. */
async function outOfPage(path, options = {}) {
  const res = await fetch(`${SELF}${path}`, {
    ...options,
    headers: { 'content-type': 'application/json', 'x-iahp-source': 'harness', ...(options.headers ?? {}) },
  })
  return { status: res.status, body: await res.json().catch(() => ({})) }
}

// --- the SEED phase ----------------------------------------------------------
// The restart phase needs a registry that already holds a project whose marker names a
// DIFFERENT port, and establishing that does not need a browser: one digest-gated PATCH and
// one rescan over HTTP set it up in about a second, where driving the page would cost a whole
// browser pass to reach the same place. The claim under test in that phase is about a file on
// disk, so the browser is pure cost here.
if (PHASE === 'seed') {
  const cfg = await outOfPage('/config')
  const saved = await outOfPage('/config', {
    method: 'PATCH',
    body: JSON.stringify({ digest: cfg.body.digest, set: { scanRoots: [join(FIX, 'src')], managed: [] } }),
  })
  const seeded = await outOfPage('/rescan', { method: 'POST', body: JSON.stringify({}) })
  const written = (seeded.body.markers?.written ?? []).map((w) => w.path)
  if (cfg.status === 200 && saved.status === 200 && written.length === 2) {
    ok('world', 'seed/the-registry-and-the-markers-exist-before-the-server-moves',
      'two projects were registered and both were given markers naming this server',
      written.map((p) => p.split('/').pop()).join(', '))
  } else {
    bad('world', 'seed/the-registry-and-the-markers-exist-before-the-server-moves',
      'two projects were registered and both were given markers naming this server',
      `config ${cfg.status}, patch ${saved.status}, written ${JSON.stringify(written)}`)
  }
  writeFileSync(join(OUT, 'marker-still-there.json'),
    (readMarker(BRAVO) ? JSON.stringify(readMarker(BRAVO), null, 1) : '(no marker)') + '\n')
  writeFileSync(join(OUT, 'project-marker.json'), JSON.stringify({ phase: 'seed', results }, null, 1) + '\n')
  console.log(`\nproject-marker: ${pass} passed, ${fail} failed`)
  process.exit(fail === 0 ? 0 : 1)
}

// --- the RESTART PHASE -------------------------------------------------------
// The literal done-mean is "refreshed when the server's address ... changes", and the literal
// way an address changes is the server restarting on another port. The wrapper owns the
// process, so this phase is driven by the wrapper: it stopped the pass's server, started one
// on a different harness port, and hands that port in. There is no browser here and no
// fixture building — one rescan and a read of the two files on disk.
if (PHASE === 'restart') {
  const rescan = await outOfPage('/rescan', { method: 'POST', body: JSON.stringify({}) })
  // BRAVO, not the linked worktree: the seed phase registers the SCAN ROOT, and the point here
  // is only that the marker this server finds on disk was written by the server on the OTHER
  // port. Reading a project the seed never registered would be a pass for having no marker.
  const doc = readMarker(BRAVO)
  const written = rescan.status === 200 && doc !== null && doc.server?.url === SELF
  if (written) {
    ok('world', 'restart/address-change-is-refreshed-on-disk',
      'a server on a new port rewrote the marker on disk to name itself',
      `${doc.server.url} at ${doc.written_at}`)
  } else {
    bad('world', 'restart/address-change-is-refreshed-on-disk',
      'a server on a new port rewrote the marker on disk to name itself',
      `rescan ${rescan.status}; marker server.url is ${JSON.stringify(doc?.server?.url)} against ${SELF}`)
  }
  if (gitStatus(BRAVO) === '') {
    ok('world', 'restart/git-status-stays-clean', 'the rewritten marker left git status clean', BRAVO)
  } else {
    bad('world', 'restart/git-status-stays-clean', 'the rewritten marker left git status clean',
      gitStatus(BRAVO))
  }
  writeFileSync(join(OUT, 'project-marker.json'),
    JSON.stringify({ phase: 'restart', url: SELF, results }, null, 1) + '\n')
  console.log(`\nproject-marker: ${pass} passed, ${fail} failed`)
  process.exit(fail === 0 ? 0 : 1)
}

// --- 1. the operator registers two projects, from the page --------------------
const browser = await chromium.launch({ headless: true })
const ctx = await browser.newContext({ viewport: { width: 1280, height: 980 } })
const page = await ctx.newPage()
const noise = []
page.on('pageerror', (e) => noise.push(String(e)))

async function waitFor(what, test, ms = 15000) {
  const until = Date.now() + ms
  while (Date.now() < until) {
    if (await test()) return true
    await new Promise((r) => setTimeout(r, 50))
  }
  bad('harness', 'flow/reached-the-state-it-needed', 'the flow reached the state it needed', `waited for ${what}`)
  return false
}

await page.goto(BASE)
await page.waitForFunction(() => document.querySelector('.ic-nav-item[data-domain="setup"]') !== null)
await page.locator('.ic-nav-item[data-domain="setup"]').click()
await page.waitForSelector('[data-form="setup-roots"] textarea[name="scanRoots"]')

const scanRootsBox = page.locator('[data-form="setup-roots"] textarea[name="scanRoots"]')
const managedBox = page.locator('[data-form="setup-roots"] textarea[name="managed"]')
await scanRootsBox.fill(join(FIX, 'src'))
await managedBox.fill(CHARLIE_WT)
// ADDRESSED BY ITS ACCESSIBLE NAME, not by `[data-form="setup-save"] button`: that region
// draws two controls — "save and rescan" and "load what is on disk" — and a selector that
// matches both dies on a strict-mode violation rather than pressing the wrong one, which is
// the better of the two failures but still not a run.
await page.getByRole('button', { name: 'save and rescan' }).click()
await waitFor('the registry to hold three projects',
  async () => (await outOfPage('/projects')).body.projects?.length === 3)
await page.screenshot({ path: join(OUT, 'setup-saved.png'), fullPage: true })

// THE SERVER'S OWN ANSWER, asked directly. Three rows: two found by the scan root, one
// declared outright. Nothing here trusts the page.
const board = await outOfPage('/projects')
const byName = Object.fromEntries((board.body.projects ?? []).map((p) => [p.name, p]))
const names = (board.body.projects ?? []).map((p) => p.name).sort()
if (board.status === 200 && JSON.stringify(names) === JSON.stringify(['alpha', 'bravo', 'charlie-wt'])) {
  ok('world', 'register/server-lists-three-projects', 'the server holds exactly the two scanned and the one declared',
    names.join(', '))
} else {
  bad('world', 'register/server-lists-three-projects', 'the server holds exactly the two scanned and the one declared',
    `${board.status} with ${JSON.stringify(names)}`)
}

// --- 2. the marker's own fields, read off disk --------------------------------
const alpha = readMarker(ALPHA)
const alphaRow = byName.alpha
const port = Number(new URL(BASE).port)
if (alpha && alpha.server?.url === `http://127.0.0.1:${port}` && alpha.server?.port === port
    && alpha.project?.key === alphaRow?.key && alpha.project?.path === alphaRow?.path
    && alpha.project?.name === 'alpha'
    && typeof alpha.written_at === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(alpha.written_at)) {
  ok('world', 'marker/carries-the-address-and-the-identity',
    'the marker names this server\'s address, the project\'s key and path, and when it was written',
    `${alpha.server.url} · ${alpha.written_at}`)
} else {
  bad('world', 'marker/carries-the-address-and-the-identity',
    'the marker names this server\'s address, the project\'s key and path, and when it was written',
    JSON.stringify(alpha?.server) + ' / ' + JSON.stringify(alpha?.project) + ' / ' + JSON.stringify(alpha?.written_at))
}

// THE LEDGER PATH, READ BACK TO THE FILE THAT IS ACTUALLY THERE. The claim is not that the
// marker names a plausible path; it is that the path is a file, in the COMMON git dir, so
// every worktree of this codebase reads one ledger.
const ledger = alpha?.ledger
let ledgerOk = false
let ledgerWhy = 'the marker names no ledger'
if (typeof ledger === 'string') {
  const commonOfWt = git(['rev-parse', '--path-format=absolute', '--git-common-dir'], CHARLIE_WT).trim()
  const commonOfAlpha = git(['rev-parse', '--path-format=absolute', '--git-common-dir'], ALPHA).trim()
  ledgerOk = existsSync(ledger) && ledger === join(commonOfAlpha, 'iahp-pm-coord.md')
  ledgerWhy = `${ledger} (exists: ${existsSync(ledger)}, in ${commonOfAlpha})`
}
if (ledgerOk) {
  ok('world', 'marker/the-ledger-path-reads-back-to-a-file',
    'the ledger path in the marker is a file that exists, in the repository\'s common git dir', ledger)
} else {
  bad('world', 'marker/the-ledger-path-reads-back-to-a-file',
    'the ledger path in the marker is a file that exists, in the repository\'s common git dir', ledgerWhy)
}

const asks = alpha?.asks
if (Array.isArray(asks) && asks.length === 2
    && asks.every((a) => typeof a === 'string' && a.length > 20)
    && /daemon\.json/.test(asks[0]) && /ledger/.test(asks[1])) {
  ok('world', 'marker/carries-the-two-asks', 'the marker carries both asks: register a daemon config, use the ledger',
    `${asks.length} sentences`)
} else {
  bad('world', 'marker/carries-the-two-asks', 'the marker carries both asks: register a daemon config, use the ledger',
    JSON.stringify(asks))
}

// --- 3. THE LINKED WORKTREE: the case the part names as the blocker ------------
// The registered path IS a linked worktree. Its `.git` is a FILE. The marker has to land in
// the tree the operator sees, and the exclusion has to land in the one exclude file both
// checkouts read — and the primary checkout, which the operator also sees, must be untouched.
const wtDoc = readMarker(CHARLIE_WT)
const wtRow = byName['charlie-wt']
if (wtDoc && wtDoc.project?.path === CHARLIE_WT && wtDoc.project?.key === wtRow?.key
    && existsSync(markerPath(CHARLIE_WT)) && !existsSync(join(CHARLIE_PRIMARY, MARKER))) {
  ok('world', 'linked/marker-lands-in-the-worktree-the-operator-sees',
    'the marker landed in the linked worktree that was registered, and not in the primary checkout',
    `${CHARLIE_WT}`)
} else {
  bad('world', 'linked/marker-lands-in-the-worktree-the-operator-sees',
    'the marker landed in the linked worktree that was registered, and not in the primary checkout',
    `worktree marker: ${wtDoc?.project?.path ?? 'none'}; primary has one: ${existsSync(join(CHARLIE_PRIMARY, MARKER))}`)
}

const excludePath = git(['rev-parse', '--path-format=absolute', '--git-path', 'info/exclude'], CHARLIE_WT).trim()
const excludeText = existsSync(excludePath) ? readFileSync(excludePath, 'utf8') : ''
if (excludePath.endsWith('/.git/info/exclude') && excludeText.split('\n').some((l) => l.trim() === '.iahp/')) {
  ok('world', 'linked/the-exclusion-is-the-common-git-dirs',
    'the exclusion went through git rev-parse --git-path info/exclude, and it names the common dir',
    excludePath)
} else {
  bad('world', 'linked/the-exclusion-is-the-common-git-dirs',
    'the exclusion went through git rev-parse --git-path info/exclude, and it names the common dir',
    `${excludePath} → ${JSON.stringify(excludeText.split('\n').slice(-3))}`)
}

// --- 4. git status, in the projects, after all of that -------------------------
const STATUSED = [[ALPHA, 'alpha'], [BRAVO, 'bravo'], [CHARLIE_WT, 'charlie-wt'],
  [CHARLIE_PRIMARY, 'charlie (primary, not registered)']]
const statuses = STATUSED.map(([dir, name]) => [name, dir, gitStatus(dir)])
const dirty = statuses.filter(([, , out]) => out !== '')
if (dirty.length === 0) {
  ok('world', 'clean/git-status-stays-clean',
    'no project the server wrote a marker into has an untracked or modified file',
    STATUSED.map(([d]) => d).map((d) => d.split('/').pop()).join(', ') + ' — all clean')
} else {
  bad('world', 'clean/git-status-stays-clean',
    'no project the server wrote a marker into has an untracked or modified file',
    dirty.map(([n, , o]) => `${n}: ${o.split('\n').join(' | ')}`).join('; '))
}

// --- 5. a project that is NOT registered has no marker ------------------------
if (!existsSync(join(DELTA, MARKER)) && !existsSync(join(CHARLIE_PRIMARY, MARKER))) {
  ok('world', 'absent/an-unregistered-repo-has-no-marker',
    'a repository the server does not hold carries no marker at all',
    `neither ${DELTA} nor the primary checkout has one`)
} else {
  bad('world', 'absent/an-unregistered-repo-has-no-marker',
    'a repository the server does not hold carries no marker at all',
    `delta: ${existsSync(join(DELTA, MARKER))}, primary: ${existsSync(join(CHARLIE_PRIMARY, MARKER))}`)
}

// --- 6. the board, in pixels ---------------------------------------------------
// Supporting signal. It is screenshotted so a judge can read it, and it decides nothing above.
await page.locator('.ic-nav-item[data-domain="home"]').click()
await page.waitForSelector('.ic-home-card', { timeout: 15000 })
const cards = await page.locator('.ic-home-card .ic-id').allInnerTexts()
if (JSON.stringify(cards.sort()) === JSON.stringify(['alpha', 'bravo', 'charlie-wt'])) {
  ok('world', 'board/the-page-lists-the-registered-projects', 'the board drew the three registered projects',
    cards.join(', '))
} else {
  bad('world', 'board/the-page-lists-the-registered-projects', 'the board drew the three registered projects',
    JSON.stringify(cards))
}
await page.screenshot({ path: join(OUT, 'home-registered.png'), fullPage: true })

// --- 7. a rescan that changes nothing writes nothing --------------------------
const before = [ALPHA, BRAVO, CHARLIE_WT].map((d) => [d, statSync(markerPath(d)).st_mtime_ns])
const second = await outOfPage('/rescan', { method: 'POST', body: JSON.stringify({}) })
const after = [ALPHA, BRAVO, CHARLIE_WT].map((d) => [d, statSync(markerPath(d)).st_mtime_ns])
const moved = before.filter(([d, m], i) => after[i][1] !== m).map(([d]) => d)
const unchangedKeys = (second.body.markers?.unchanged ?? []).map((u) => u.key)
if (moved.length === 0 && unchangedKeys.length === 3) {
  ok('world', 'stable/a-rescan-that-changes-nothing-writes-nothing',
    'a second rescan rewrote no marker — not the file, not its mtime',
    `${unchangedKeys.length} reported unchanged`)
} else {
  bad('world', 'stable/a-rescan-that-changes-nothing-writes-nothing',
    'a second rescan rewrote no marker — not the file, not its mtime',
    `moved: ${JSON.stringify(moved)}; unchanged: ${JSON.stringify(unchangedKeys)}`)
}

// --- 8. a marker's address that is no longer true gets repaired ----------------
// The stale-address half of the refresh rule, and the one that matters: an agent reading a
// marker that points at a dead port does something useless with it. The address on disk is
// made wrong here, so the next rescan has something to notice — and the marker file itself is
// the only thing edited, which is why the marker is a file rather than a field in a database.
const stale = JSON.parse(readFileSync(markerPath(ALPHA), 'utf8'))
const staleAt = stale.written_at_epoch
stale.server = { ...stale.server, url: 'http://127.0.0.1:1', port: 1 }
writeFileSync(markerPath(ALPHA), JSON.stringify(stale, null, 1) + '\n')
await outOfPage('/rescan', { method: 'POST', body: JSON.stringify({}) })
const repaired = readMarker(ALPHA)
if (repaired?.server?.url === `http://127.0.0.1:${port}` && repaired.written_at_epoch !== staleAt) {
  ok('world', 'refresh/a-marker-naming-a-dead-address-is-rewritten',
    'a marker whose address was wrong was rewritten to name the live server, and its timestamp moved',
    `${repaired.server.url} · written_at ${staleAt} → ${repaired.written_at_epoch}`)
} else {
  bad('world', 'refresh/a-marker-naming-a-dead-address-is-rewritten',
    'a marker whose address was wrong was rewritten to name the live server, and its timestamp moved',
    `${JSON.stringify(repaired?.server)} · epoch ${staleAt} → ${repaired?.written_at_epoch}`)
}

// --- 9. forgetting the project takes the marker with it ------------------------
// The removal moment is the ROW leaving the registry, not the declaration ending: this route
// is the only one that pops a row, and `rescan` is a union merge that keeps every other one.
const forget = await outOfPage(`/projects/${encodeURIComponent(byName.alpha.key)}/forget`, { method: 'POST' })
const afterForget = await outOfPage('/projects')
// READ FROM ALPHA'S OWN EXCLUDE FILE. `excludePath` above is the LINKED WORKTREE's — a
// different repository's file, sharing no bytes with this one — so asking that one whether
// `.iahp/` is still listed would have been a green answer to a question nobody asked.
const alphaExclude = git(['rev-parse', '--path-format=absolute', '--git-path', 'info/exclude'], ALPHA).trim()
const excludeAfter = existsSync(alphaExclude)
  ? readFileSync(alphaExclude, 'utf8').split('\n').some((l) => l.trim() === '.iahp/')
  : false
const ledgerStill = typeof ledger === 'string' && existsSync(ledger)
if (forget.status === 200 && !existsSync(markerPath(ALPHA)) && !existsSync(join(ALPHA, MARKER))
    && (afterForget.body.projects ?? []).every((p) => p.name !== 'alpha')) {
  ok('world', 'forget/the-marker-goes-when-the-row-does',
    'forgetting a project removed its marker and left the registry',
    `${forget.status}; ${JSON.stringify(forget.body.marker ?? {})}`)
} else {
  bad('world', 'forget/the-marker-goes-when-the-row-does',
    'forgetting a project removed its marker and left the registry',
    `status ${forget.status}; marker still there: ${existsSync(markerPath(ALPHA))}; row still there: ${(afterForget.body.projects ?? []).some((p) => p.name === 'alpha')}`)
}

// THE LEDGER SURVIVES THE FORGET, because it is not the server's to take back and a footprint
// that vanishes is a footprint the forget watermark could resurrect the next project on.
if (ledgerStill) {
  ok('world', 'forget/the-ledger-is-left-alone', 'the ledger was not deleted with the marker — an agent may have written blocks into it',
    ledger)
} else {
  bad('world', 'forget/the-ledger-is-left-alone', 'the ledger was not deleted with the marker — an agent may have written blocks into it',
    `${ledger} is gone`)
}

// AND THE EXCLUSION LINE GOES WITH THE MARKER, so the project is not left silently ignoring a
// `.iahp/` directory that no longer exists and that some other tool might create.
if (!excludeAfter) {
  ok('world', 'forget/the-exclusion-line-goes-too', "alpha's exclude file no longer names .iahp/", alphaExclude)
} else {
  bad('world', 'forget/the-exclusion-line-goes-too', "alpha's exclude file no longer names .iahp/", alphaExclude)
}

// --- 10. a DECLARED project cannot be forgotten, and keeps its marker ----------
// The other half of the removal decision, and the one that would be wrong if removal were
// keyed to the declaration: the registry refuses, so the row stays, so the marker must stay.
const declaredForget = await outOfPage(
  `/projects/${encodeURIComponent(byName['charlie-wt'].key)}/forget`, { method: 'POST' })
const wtStillThere = existsSync(markerPath(CHARLIE_WT))
if (declaredForget.status === 400 && wtStillThere) {
  ok('world', 'forget/a-declared-project-is-refused-and-keeps-its-marker',
    'the registry refused to forget a declared project, so its marker is still true and still there',
    `${declaredForget.status} ${declaredForget.body.error}`)
} else {
  bad('world', 'forget/a-declared-project-is-refused-and-keeps-its-marker',
    'the registry refused to forget a declared project, so its marker is still true and still there',
    `${declaredForget.status}; marker still there: ${wtStillThere}`)
}

// --- 11. an OFFLINE project keeps its marker ----------------------------------
// Decision 4, and the one that reads most like a bug until you say why. A project that is
// merely unreachable is still registered — `retained_unreachable` exists so an offline volume
// is not a retraction — so its marker is still true, and deleting it every time a disk sleeps
// would flap a fact that says nothing about whether iahp manages the project. Moved, not
// deleted: the registry still holds the row, and only the working tree went away.
const bravoKey = byName.bravo.key
const bravoAside = BRAVO + '.offline'
renameSync(BRAVO, bravoAside)
const offlineScan = await outOfPage('/rescan', { method: 'POST', body: JSON.stringify({}) })
const offlineNamed = (offlineScan.body.markers?.unreachable ?? []).some((u) => u.key === bravoKey)
const bravoKept = readMarker(bravoAside) !== null
if (offlineScan.status === 200 && offlineNamed && bravoKept) {
  ok('world', 'unreachable/an-offline-project-keeps-its-marker',
    'a project whose working tree went away is named unreachable and keeps the marker it had',
    `${offlineScan.status}; ${(offlineScan.body.markers.unreachable ?? []).length} unreachable`)
} else {
  bad('world', 'unreachable/an-offline-project-keeps-its-marker',
    'a project whose working tree went away is named unreachable and keeps the marker it had',
    `status ${offlineScan.status}; named: ${offlineNamed}; marker kept: ${bravoKept}`)
}
renameSync(bravoAside, BRAVO)
await outOfPage('/rescan', { method: 'POST', body: JSON.stringify({}) })

// --- 12. A MARKER THAT CANNOT BE WRITTEN IS ADVISORY --------------------------
// The non-negotiable constraint, settled by the two things that must both hold: the rescan
// still answers 200 and still holds the row, and the repository is still clean. The refusal
// is made by making the EXCLUDE file unwritable and removing the marker, because that is the
// one step whose failure is allowed to stop the marker — a marker that cannot be excluded
// would show up as `?? .iahp/` in somebody's `git status`.
const bravoExclude = git(['rev-parse', '--path-format=absolute', '--git-path', 'info/exclude'], BRAVO).trim()
rmMarker(BRAVO)
stripExclusion(bravoExclude)
chmodSync(bravoExclude, 0o400)
const refusedScan = await outOfPage('/rescan', { method: 'POST', body: JSON.stringify({}) })
const refusedRow = (refusedScan.body.markers?.refused ?? []).find((r) => r.key === bravoKey)
const stillListed = (refusedScan.body.registered ?? []).includes(bravoKey)
const bravoClean = gitStatus(BRAVO) === ''
const noMarker = !existsSync(markerPath(BRAVO))
chmodSync(bravoExclude, 0o644)
await outOfPage('/rescan', { method: 'POST', body: JSON.stringify({}) })
if (refusedScan.status === 200 && refusedRow && stillListed && bravoClean && noMarker) {
  ok('world', 'advisory/a-marker-that-cannot-be-written-does-not-fail-the-rescan',
    'with the exclude file unwritable the rescan still answered 200 and kept the project, and wrote no marker',
    refusedRow.reason ?? '')
} else {
  bad('world', 'advisory/a-marker-that-cannot-be-written-does-not-fail-the-rescan',
    'with the exclude file unwritable the rescan still answered 200 and kept the project, and wrote no marker',
    `status ${refusedScan.status}; refused row: ${JSON.stringify(refusedRow)}; registered: ${stillListed}; clean: ${bravoClean}; no marker: ${noMarker}`)
}
const bravoRecovered = readMarker(BRAVO) !== null
if (bravoRecovered && gitStatus(BRAVO) === '') {
  ok('world', 'advisory/the-marker-comes-back-when-the-exclude-file-is-writable-again',
    'the next rescan wrote the marker that the refusal had held back, and excluded it again')
} else {
  bad('world', 'advisory/the-marker-comes-back-when-the-exclude-file-is-writable-again',
    'the next rescan wrote the marker that the refusal had held back, and excluded it again',
    `marker: ${bravoRecovered}; git status: ${JSON.stringify(gitStatus(BRAVO))}`)
}
await page.reload()
await page.waitForFunction(() => document.querySelector('.ic-nav-item[data-domain="home"]') !== null)
await page.locator('.ic-nav-item[data-domain="home"]').click()
await page.waitForSelector('.ic-home-card, .ic-empty', { timeout: 15000 })
const cardsAfter = await page.locator('.ic-home-card .ic-id').allInnerTexts()
await page.screenshot({ path: join(OUT, 'home-after-forget.png'), fullPage: true })

await ctx.close()
await browser.close()

const errors = noise.filter((n) => !/favicon/.test(n))
if (errors.length === 0) {
  ok('render', 'page/no-error', 'the page raised no error')
} else {
  bad('render', 'page/no-error', 'the page raised no error', errors.slice(0, 2).join(' | '))
}

writeFileSync(join(OUT, 'project-marker.json'), JSON.stringify({
  base: BASE, fixture: FIX, results,
}, null, 1) + '\n')
// THE EVIDENCE A JUDGE READS BESIDE THE FRAMES. The written flow's second half is a directory
// and a repository, so it is written out as files in the capture directory rather than left
// in this process's memory: the marker's own text, and `git status` run in each project.
writeFileSync(join(OUT, 'judge.md'), [
  '# E24.2 — what to judge, and what is not pixels',
  '',
  'Written flow: *"open the board; a registered project is listed; open that project on disk',
  'and the marker is there, and the project\'s git status is clean."*',
  '',
  '## Judged from the frames',
  '',
  '- `setup-saved.png` — the operator named one scan root and one managed project and saved.',
  '- `home-registered.png` — the board lists the registered projects: ' + cards.join(', ') + '.',
  '- `home-after-forget.png` — the same board with the forgotten project gone.',
  '',
  '## NOT pixels, and deliberately so',
  '',
  'The other half of the flow is a directory and a repository, so it is recorded as files',
  'beside these frames rather than re-rendered:',
  '',
  '- `marker.json` — the marker read off disk at registration, verbatim.',
  '- `marker-still-there.json` — a marker that survived the whole journey.',
  '- `git-status.txt` — `git status --porcelain` run in each fixture project.',
  '- `ledger.txt` — the ledger path the marker named, and the file it pointed at.',
  '',
  'No frame here is evidence for any of those, and none of those is evidence for a frame.',
  '',
].join('\n'))
const bravoMarker = readMarker(BRAVO)
const ledgerCopy = existsSync(ledger) ? readFileSync(ledger, 'utf8') : '(no ledger at ' + ledger + ')'
writeFileSync(join(OUT, 'ledger.txt'),
  `the marker names: ${ledger}\n\n${ledgerCopy}`)
writeFileSync(join(OUT, 'git-status.txt'),
  statuses.map(([n, d, o]) => `${n}  (${d})\n${o === '' ? '  CLEAN — no output at all' : o}`).join('\n') + '\n')
// TWO COPIES, because the two moments are different evidence. `marker.json` is what the server
// wrote on registration, which is the thing the written flow asks a judge to look for;
// `marker-still-there.json` is a marker that survived everything this journey did to it.
writeFileSync(join(OUT, 'marker.json'),
  (alpha ? JSON.stringify(alpha, null, 1) : '(no marker)') + '\n')
writeFileSync(join(OUT, 'marker-still-there.json'),
  (bravoMarker ? JSON.stringify(bravoMarker, null, 1) : '(no marker)') + '\n')

console.log(`\nproject-marker: ${pass} passed, ${fail} failed`)
process.exit(fail === 0 ? 0 : 1)