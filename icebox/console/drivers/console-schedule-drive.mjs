// Drive E15.18's flow: open Schedule, save three schedules through the real form (an
// already-running target, a cold target with an agent, and one naming an expired login),
// fire each from the page, and read back the three results.
//
// The cold target lives in a SECOND project: server_sessions.start_check() refuses to start
// a second tmux session whose cwd is already another live session's pane (E15.4's "cheap, real
// confusion" guard), so a cold-start schedule cannot share a project with an already-running
// one — that is a real product rule, not a thing this driver works around.
//
// It records what the UI said. Whether `tmux has-session` and the real sendlog ledger agree
// with that is the shell wrapper's question.
//
// usage: node minion-watch/console/drivers/console-schedule-drive.mjs <base-url> <out-dir> <project1-name> <project2-name> <already-tmux> <cold-tmux> <never-tmux> <agent> <expired-connector-id>

import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { openPage, pageErrors } from '../../../_shared/harness-rung.mjs'

const [base, out, project1Name, project2Name, alreadyTmux, coldTmux, neverTmux, agent, expiredId] = process.argv.slice(2)
if (!base || !out || !project1Name || !project2Name || !alreadyTmux || !coldTmux || !neverTmux || !agent || !expiredId) {
  console.error('usage: node minion-watch/console/drivers/console-schedule-drive.mjs <base-url> <out-dir> <project1-name> <project2-name> <already-tmux> <cold-tmux> <never-tmux> <agent> <expired-connector-id>')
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
  detailAlready: 'page',
  detailCold: 'page',
  detailNever: 'page',
  rowCountProject1: 'page',
  rowCountProject2: 'page',
}

async function switchProject(name) {
  await page.locator('.ic-switcher-current').click()
  await page.locator('.ic-switcher-row').filter({ hasText: name }).first().click()
  await page.waitForTimeout(300)
}

async function save(tmux, text, agentValue, loginId) {
  await page.locator('[data-form="schedule-create"] input[name="tmux"]').fill(tmux)
  // A real five-field cron time, not a placeholder instant. `server_schedule.save()`
  // REFUSES an expression outside the supported subset (T-SWEEP-3) rather than storing
  // one it would never act on, so a driver that filled `2026-10-08T12:00:00Z` now got a
  // 400 and saved nothing. `* * * * *` is in the subset and says the same thing here:
  // these schedules are fired from the page by hand, and the interval itself is
  // `minion-watch/tests/test-server-schedule.sh`'s job.
  await page.locator('[data-form="schedule-create"] input[name="time"]').fill('* * * * *')
  await page.locator('[data-form="schedule-create"] input[name="text"]').fill(text)
  if (agentValue) await page.locator('[data-form="schedule-create"] input[name="agent"]').fill(agentValue)
  if (loginId) await page.locator('[data-form="schedule-create"] select[name="login_id"]').selectOption(loginId)
  await page.locator('[data-form="schedule-create"] button').click()
  await page.locator('.ic-row.ic-schedule').filter({ hasText: tmux }).first().waitFor()
}

async function fire(tmux) {
  await page.locator('.ic-row.ic-schedule').filter({ hasText: tmux }).first().click()
  await page.waitForTimeout(200)
  // A real fire goes through send_text()'s turn-boundary debounce (>= 2s) plus, on a cold
  // start, server_sessions' own inventory wait (up to 2s more) — a fixed short timeout
  // here reads the detail panel before the server has actually answered. Wait for the
  // fire response itself, whatever it costs, rather than guessing a delay.
  const [resp] = await Promise.all([
    page.waitForResponse((r) => r.url().includes('/fire'), { timeout: 15000 }),
    page.locator('[data-form="schedule-actions"] button').filter({ hasText: 'fire now' }).click(),
  ])
  if (!resp.ok()) {
    console.error(`fire(${tmux}) got HTTP ${resp.status()}: ${await resp.text()}`)
  }
  await page.waitForTimeout(400)
  return page.locator('.ic-detail').innerText()
}

await page.goto(base, { waitUntil: 'load' })
await page.waitForSelector('.ic-health .ic-health-value')
await page.locator('.ic-nav-item[data-domain="schedule"]').click()
await page.waitForTimeout(300)

await switchProject(project1Name)
await save(alreadyTmux, 'already-running-payload', null, null)
await save(neverTmux, 'should-never-send-payload', agent, expiredId)
record.rowCountProject1 = await page.locator('.ic-row.ic-schedule').count()
await page.screenshot({ path: join(out, '90-schedule-list.png'), fullPage: true })

record.detailAlready = await fire(alreadyTmux)
record.detailNever = await fire(neverTmux)
// The list frame above is taken before any fire, and the later frame is the other
// project's cold start. This is the expired login's own result, while it is on screen.
await page.screenshot({ path: join(out, '92-schedule-expired.png'), fullPage: true })

await switchProject(project2Name)
await save(coldTmux, 'cold-start-payload', agent, null)
record.rowCountProject2 = await page.locator('.ic-row.ic-schedule').count()
record.detailCold = await fire(coldTmux)
await page.screenshot({ path: join(out, '91-schedule-fired.png'), fullPage: true })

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
console.log('drove the schedule flow; evidence in drive.json')
