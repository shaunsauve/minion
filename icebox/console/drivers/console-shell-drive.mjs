// Drive E18.2's flow: ONE person's path across all eleven domains, in one page and one
// server process, captured as a numbered sequence.
//
// WHY A SEQUENCE AND NOT ELEVEN FRAMES. Eleven L0 verdicts already exist and every one of
// them opened a single domain in its own capture set. None of them can answer the question a
// person actually has — does a click's consequence show up, does a count on one screen agree
// with the rows on the screen it sends you to, does anything survive crossing the shell and
// coming back. E15.17's first verdict failed exactly there: its frames came from two different
// server processes, so no frame showed a consequence of the frame before it.
//
// SO EVERY FRAME IS NUMBERED AND NAMED FOR THE ACTION THAT PRODUCED IT, and the record carries
// the step list in order. A judge reads them as a strip: step N's claim is settled by step
// N+1's pixels, not by a sidecar.
//
// It records what the UI said. Whether those numbers are true of the machine is the shell
// wrapper's question, asked against the fixture it built and against the reaper directly.
//
// usage: node minion-watch/console/drivers/console-shell-drive.mjs <base-url> <out-dir> <project-name>

import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { openPage, pageErrors } from '../../../_shared/harness-rung.mjs'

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
  action: 'self',
  bodyLen: 'page',
  detailHeading: 'page',
  detailText: 'page',
  domain: 'page',
  frame: 'self',
  head: 'page',
  n: 'self',
  project: 'page',
  rows: 'page',
  saysReading: 'page',
  status: 'page',
}


const [base, out, project] = process.argv.slice(2)
if (!base || !out || !project) {
  console.error('usage: node minion-watch/console/drivers/console-shell-drive.mjs <base-url> <out-dir> <project-name>')
  process.exit(64)
}

// THE CAPTURE RUNG IS DECLARED, NOT TYPED HERE: engine, headless, viewport and the page's
// own complaint log all come from `.agents.json` -> harness, and the rung is probed on every
// run (`_shared/harness-rung.mjs`). A missing engine exits 3 from there — unavailable, not
// failed.
mkdirSync(out, { recursive: true })
const { browser, ctx, page, noise } = await openPage()

const steps = []
const card = () => page.locator('.ic-home-card').filter({ hasText: project }).first()

// SETTLE ON THE PAGE'S OWN SIGNALS, NEVER ON A DURATION. Three of them, because this shell
// has three different ways of being mid-read: a count still pending, a list still fetching,
// and a row set still arriving one preview at a time (Worktreess forks a subprocess per repo).
// A fixed sleep reads whichever of the three happened to finish, which is how a populated
// project was recorded as empty elsewhere in this suite.
async function settle() {
  await page.waitForFunction(
    () => !document.querySelector('[data-pending="true"]'), null, { timeout: 20000 }).catch(() => {})
  await page.waitForFunction(
    () => {
      const el = document.querySelector('.ic-domain-body') || document.querySelector('main')
      return el !== null && (el.textContent || '').trim().length > 0
    }, null, { timeout: 20000 }).catch(() => {})
  let last = -1
  for (let i = 0; i < 40; i++) {
    const n = await page.locator('.ic-row').count()
    if (n === last) return n
    last = n
    await page.waitForTimeout(200)
  }
  return last
}

// One step = one action, one settle, one frame, one row in the record. The frame's name
// carries the action so the strip can be read without the record open.
async function step(action) {
  const n = steps.length + 1
  const tag = `${String(n).padStart(2, '0')}-${action}`
  const rows = await settle()
  const body = await page.locator('.ic-domain-body').innerText().catch(() => '')
  const entry = {
    n,
    action,
    frame: `${tag}.png`,
    // The nav's own answer to "where am I", not the action's intention — a step that failed
    // to navigate must read as the domain it is actually on.
    domain: await page.locator('.ic-nav-item[aria-current="true"]').getAttribute('data-domain').catch(() => null),
    project: await page.locator('.ic-switcher-current').innerText().then((t) => t.trim()).catch(() => ''),
    rows,
    head: await page.locator('.ic-domain-head').innerText().then((t) => t.replace(/\s+/g, ' ').trim()).catch(() => ''),
    // THE WHOLE DETAIL, collapsed — and it is recorded on EVERY step, not only after a click.
    // "Is the detail about the row I just clicked" is only answerable by comparing the step
    // before the click with the step after it: a detail that always names the row would pass a
    // contains-check while showing the previous selection, and the first line is no help
    // either, because it is the word "Detail" on every screen.
    detailText: await page.locator('.ic-detail').innerText()
      .then((t) => t.replace(/\s+/g, ' ').trim()).catch(() => ''),
    detailHeading: await page.locator('.ic-detail').innerText()
      .then((t) => t.split('\n').map((l) => l.trim()).filter(Boolean)[0] || '').catch(() => ''),
    // THE STATUS LINE, on every step. § Shell: it holds the last sentence the server returned,
    // including refusals, and clears when the next request starts. Recorded per step because
    // that is a claim about TWO frames — empty before the refusal, carrying the server's
    // sentence after it — and because a background read that cleared it would show up here as
    // a sentence that vanished between steps.
    status: await page.locator('.ic-status').innerText()
      .then((t) => t.replace(/\s+/g, ' ').trim()).catch(() => ''),
    // ZERO VS ABSENT (docs/DESIGN.md § Tokens): a screen still saying "reading" when its step
    // ended is a screen whose number nobody may quote.
    saysReading: /\breading\b/i.test(body),
    bodyLen: body.replace(/\s+/g, ' ').trim().length,
  }
  steps.push(entry)
  await page.screenshot({ path: join(out, entry.frame), fullPage: true })
  return entry
}

// The reap preview is a POST per project, so its response IS the arrival of Worktrees' data —
// there is no loading marker on that domain to wait for.
async function withPreview(action) {
  const wait = page.waitForResponse((r) => /\/reap\/.*\/preview/.test(r.url()), { timeout: 20000 })
    .catch(() => null)
  await action()
  await wait
}

async function openDomain(id) {
  const click = async () => { await page.locator(`.ic-nav-item[data-domain="${id}"]`).click() }
  if (id === 'worktrees') await withPreview(click)
  else await click()
}

await page.goto(base, { waitUntil: 'load' })
await page.waitForSelector('.ic-health .ic-health-value')

// 1. LAND. The nav is read here, once, because "all eleven domains are reachable" is a claim
//    about the shell rather than about any one screen.
const landed = await step('land-home')
landed.navDomains = await page.locator('.ic-nav-item').evaluateAll(
  (els) => els.map((e) => e.dataset.domain))
landed.cardCounts = await card().locator('.ic-home-count').allInnerTexts()
  .then((a) => a.map((t) => t.replace(/\s+/g, ' ').trim())).catch(() => [])

// 2. CROSS BY CLICKING A COUNT, not by clicking the nav. § Home makes a count a control, so
//    this is the one move where the number on one screen and the rows on the next are supposed
//    to be the same fact — and the only move that can catch them disagreeing.
await withPreview(async () => { await card().locator('.ic-home-count').nth(1).click() })
await step('click-worktrees-count')

// 3. ACT. Selecting a row is the smallest action with a visible consequence, and the next
//    frame is where that consequence has to appear.
const firstBranch = page.locator('.ic-row[data-branch]').first()
if (await firstBranch.count() > 0) {
  const label = await firstBranch.innerText().then((t) => t.split('\n')[0].trim()).catch(() => '')
  await firstBranch.click()
  const sel = await step('select-worktree-row')
  sel.clickedRow = label
}

// 4. COME BACK. The counts read on landing must still read the same: a tour of the shell is
//    not supposed to change what Home says.
await page.locator('.ic-nav-item[data-domain="home"]').click()
const back = await step('back-home')
back.cardCounts = await card().locator('.ic-home-count').allInnerTexts()
  .then((a) => a.map((t) => t.replace(/\s+/g, ' ').trim())).catch(() => [])

// 5. THE BOARD, and a card selected on it — the second domain in this fixture with real rows,
//    so the second place a consequence can be judged rather than assumed.
await openDomain('board')
await step('open-board')
const firstCard = page.locator('.ic-row[data-card]').first()
if (await firstCard.count() > 0) {
  const label = await firstCard.innerText().then((t) => t.split('\n')[0].trim()).catch(() => '')
  await firstCard.click()
  const sel = await step('select-board-card')
  sel.clickedRow = label
}

// 5b. PROVOKE A REFUSAL, because the status line's whole job is to carry the server's last
//     sentence "including refusals" (§ Shell) and a walk that never gets refused never shows
//     one. Setting a priority on a TASK is refused by kb itself, which § Board names — so this
//     is a refusal the design asks for rather than one manufactured by breaking something.
//
//     It is also the only beat that can see a sentence being wiped: a background read clears
//     the line, and a liveness poll on a timer once gave every refusal a life of ten seconds.
const prio = page.locator('.ic-detail [data-form="priority"]')
if (await prio.count() > 0) {
  await prio.locator('input[name="priority"]').fill('9')
  await prio.locator('button').click()
  await page.waitForTimeout(1200)
  await step('refuse-task-priority')

  // THEN WAIT OUT A LIVENESS TICK WITHOUT TOUCHING ANYTHING. The shell re-reads `/health` every
  // ten seconds; twelve seconds of doing nothing guarantees at least one of those reads happened
  // between this frame and the last. If the shell's own traffic can wipe the line, it is wiped
  // here — which is not a hypothetical: a poll added for the uptime field did exactly that, and
  // gave every server sentence a life of at most ten seconds.
  await page.waitForTimeout(12000)
  await step('status-after-a-liveness-tick')
}

// 6. EVERY REMAINING DOMAIN, in nav order. Most have no state in this fixture and that is the
//    point: the sequence asks whether each one says so in words, in its own voice, rather than
//    rendering a blank or sitting on "reading" forever.
for (const id of ['setup', 'sessions', 'servers', 'apocrypha', 'schedule', 'connectors', 'laya', 'usage']) {
  await openDomain(id)
  await step(`open-${id}`)
}

// 7. RETURN TO WORKTREES. The same screen, after eight crossings: the row count has to be the
//    count it was, or something in the shell is losing or re-deriving state on a move.
await openDomain('worktrees')
await step('return-worktrees')

await ctx.close()
await browser.close()
writeFileSync(join(out, 'drive.json'), JSON.stringify({ project, steps }, null, 1) + '\n')
writeFileSync(join(out, 'console-messages.txt'), noise.join('\n') + '\n')
const errors = pageErrors(noise)
if (errors.length > 0) {
  console.error(`the page reported ${errors.length}:`)
  for (const e of errors) console.error(`  ${e}`)
  process.exit(2)
}
console.log(`drove ${steps.length} steps across the shell; evidence in drive.json`)
