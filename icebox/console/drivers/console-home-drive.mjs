// Drive E15.17's flow: open Home, read both cards, click a count, and land in that domain
// already filtered to the project.
//
// It records what the UI said — the rendered counts and named rows. Whether those numbers
// agree with tmux, `git worktree list`, and the daemon registry is the shell wrapper's
// question, asked of each directly.
//
// usage: node minion-watch/console/drivers/console-home-drive.mjs <base-url> <out-dir> <full-project> <empty-project>

import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { openPage, pageErrors } from '../../../_shared/harness-rung.mjs'

// WAIT FOR THE ROW, THEN COUNT. A fixed sleep is a guess about a subprocess: the worktree list
// comes from a reap preview that forks git per repo, and 900ms is sometimes enough and
// sometimes not -- this read reported an empty list on a project with one worktree about every
// other run. `waitFor` polls for the first matching row and gives up after the timeout, so the
// count that follows is still the real count: if no row ever arrives this returns 0 and the
// assertion fails, which is the honest outcome. It cannot manufacture a row that is not there.
async function rowsAfter(page, selector) {
  await page.locator(selector).first().waitFor({ timeout: 15000 }).catch(() => {})
  return await page.locator(selector).count()
}


const [base, out, fullProject, emptyProject] = process.argv.slice(2)
if (!base || !out || !fullProject || !emptyProject) {
  console.error('usage: node minion-watch/console/drivers/console-home-drive.mjs <base-url> <out-dir> <full-project> <empty-project>')
  process.exit(64)
}

// THE CAPTURE RUNG IS DECLARED, NOT TYPED HERE: engine, headless, viewport and the page's
// own complaint log all come from `.agents.json` -> harness, and the rung is probed on every
// run (`_shared/harness-rung.mjs`). A missing engine exits 3 from there — unavailable, not
// failed.
mkdirSync(out, { recursive: true })
const { browser, ctx, page, noise } = await openPage()

const record = {}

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
  afterDaemonClick: 'page',
  afterSessionsClick: 'page',
  afterWorktreesClick: 'page',
  emptyCounts: 'page',
  fullCounts: 'page',
  fullNamed: 'page',
  homeProjectPath: 'page',
  libraryStrip: 'page',
  unreachableText: 'page',
}

const card = (name) => page.locator('.ic-home-card').filter({ hasText: name }).first()
const counts = async (name) => {
  const c = card(name)
  const texts = await c.locator('.ic-home-count').allInnerTexts()
  return texts.map((t) => t.replace(/\s+/g, ' ').trim())
}

await page.goto(base, { waitUntil: 'load' })
await page.waitForSelector('.ic-health .ic-health-value')
await page.waitForTimeout(1200) // the worktree preview per card is a real subprocess

record.fullCounts = await counts(fullProject)
record.fullNamed = await card(fullProject).locator('.ic-home-named .ic-row-meta').allInnerTexts()
record.emptyCounts = await counts(emptyProject)
record.unreachableText = await page.locator('.ic-home-unreachable').count() > 0
  ? await page.locator('.ic-home-unreachable').innerText() : ''
record.libraryStrip = await page.locator('.ic-home-strip').count() > 0
  ? await page.locator('.ic-home-strip').innerText() : ''
// WAIT FOR THE COUNT, NOT FOR THE CLOCK. The worktree count costs a reap subprocess per
// project and renders `…` until it lands, so a fixed sleep reads whatever happens to be on
// screen — which is how this recorded `0 worktrees` against git's 1.
await page.waitForFunction(
  () => !Array.from(document.querySelectorAll('.ic-home-count')).some((b) => b.dataset.pending === 'true'),
  null,
  { timeout: 15000 },
).catch(() => {})
record.fullCounts = await card(fullProject).locator('.ic-home-count').allInnerTexts()
record.fullNamed = await card(fullProject).locator('.ic-home-named .ic-row-meta').allInnerTexts()
// THE EMPTY PROJECT'S COUNTS ARE RE-READ HERE TOO, and that is the fix. They were read
// ONCE, at the top, BEFORE the wait above -- so the worktree count was still the '…' that
// means "not counted yet", because the count costs a reap subprocess per project and a
// loaded machine does not finish it before the page is read. The FULL project's counts were
// re-read after the wait; the EMPTY project's were not, so the suite asserted against a
// count that had not arrived and failed on a machine that was merely busy.
//
// The failure read 'sessions=0 worktrees=… daemons=0' -- the '…' is the tell, and it is
// the same shape as the fixed 1200ms this wait replaced: a fixed reading standing in for
// an event that has not happened yet.
record.emptyCounts = await counts(emptyProject)
// T-CONSOLE-TOKEN-CASING: the card head's second span IS the project path (home.ts's
// `head.append(... p.path)`), read as a DOM string rather than a screenshot so a future
// normalising call shows up as an unequal string, not a glyph an L0 judge has to squint at.
record.homeProjectPath = await card(fullProject).locator('.ic-home-card-head .ic-row-meta').innerText()
await page.screenshot({ path: join(out, '60-home.png'), fullPage: true })

// Click the sessions count on the full project and confirm the landing is filtered.
await card(fullProject).locator('.ic-home-count').first().click()
await page.waitForTimeout(900)
record.afterSessionsClick = {
  domain: await page.locator('.ic-nav-item[aria-current="true"]').innerText(),
  project: await page.locator('.ic-switcher-current').innerText(),
  rows: await rowsAfter(page, '.ic-row[data-session]'),
  // The same project's path, read off the Sessions row (sessions.ts's `s.cwd`) rather than
  // the Home card above -- same directory, two independent renders.
  rowPath: await page.locator('.ic-row[data-session] .ic-row-path').first().innerText(),
}
await page.screenshot({ path: join(out, '61-after-sessions-click.png') })

// Back to Home, click the daemon count, confirm Servers lands filtered.
await page.locator('.ic-nav-item[data-domain="home"]').click()
await page.waitForTimeout(900)
await card(fullProject).locator('.ic-home-count').nth(2).click()
await page.waitForTimeout(900)
record.afterDaemonClick = {
  domain: await page.locator('.ic-nav-item[aria-current="true"]').innerText(),
  filterNote: await page.locator('.ic-home-filter-note').count() > 0
    ? await page.locator('.ic-home-filter-note').innerText() : '',
  rows: await rowsAfter(page, '.ic-row[data-daemon]'),
}
await page.screenshot({ path: join(out, '62-after-daemon-click.png') })

// E15.23's own clause: the dashboard's worktree count opens Worktrees already filtered
// to the project it was clicked from — back to Home first, since the daemon click above
// already navigated away.
await page.locator('.ic-nav-item[data-domain="home"]').click()
await page.waitForTimeout(900)
await card(fullProject).locator('.ic-home-count').nth(1).click()
await page.waitForTimeout(900)
record.afterWorktreesClick = {
  domain: await page.locator('.ic-nav-item[aria-current="true"]').innerText(),
  project: await page.locator('.ic-switcher-current').innerText(),
  rows: await rowsAfter(page, '.ic-row[data-branch]'),
}
await page.screenshot({ path: join(out, '63-after-worktrees-click.png') })

await ctx.close()
await browser.close()
writeFileSync(join(out, 'drive.json'), JSON.stringify(record, null, 1) + '\n')
writeFileSync(join(out, 'console-messages.txt'), noise.join('\n') + '\n')
const errors = pageErrors(noise)
if (errors.length > 0) {
  console.error(`the page reported ${errors.length}:`)
  for (const e of errors) console.error(`  ${e}`)
  process.exit(2)
}
console.log('drove the home flow; evidence in drive.json')
