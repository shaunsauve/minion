// Drive E15.18's flow: open Schedule, save three schedules through the real form (an
// already-running target, a cold target with an agent, and one naming an expired login),
// fire each from the page, and read back the three results.
//
// The cold target lives in a SECOND project: server_sessions.start_check() refuses to start
// a second tmux seat whose cwd is already another live session's pane (E15.4's "cheap, real
// confusion" guard), so a cold-start schedule cannot share a project with an already-running
// one — that is a real product rule, not a thing this driver works around.
//
// It records what the UI said. Whether `tmux has-session` and the real sendlog ledger agree
// with that is the shell wrapper's question.
//
// usage: node _shared/console-schedule-drive.mjs <base-url> <out-dir> <project1-name> <project2-name> <already-tmux> <cold-tmux> <never-tmux> <agent> <expired-connector-id>

import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const [base, out, project1Name, project2Name, alreadyTmux, coldTmux, neverTmux, agent, expiredId] = process.argv.slice(2)
if (!base || !out || !project1Name || !project2Name || !alreadyTmux || !coldTmux || !neverTmux || !agent || !expiredId) {
  console.error('usage: node _shared/console-schedule-drive.mjs <base-url> <out-dir> <project1-name> <project2-name> <already-tmux> <cold-tmux> <never-tmux> <agent> <expired-connector-id>')
  process.exit(64)
}

let chromium
try { ({ chromium } = await import('playwright')) } catch {
  console.error('playwright is not importable from here — the L0 rung is unavailable, not failed')
  process.exit(3)
}

mkdirSync(out, { recursive: true })
const browser = await chromium.launch({ headless: true })
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })
const page = await ctx.newPage()
const noise = []
page.on('console', (m) => noise.push(`${m.type()}: ${m.text()}`))
page.on('pageerror', (e) => noise.push(`pageerror: ${e.message}`))
page.on('requestfailed', (r) => noise.push(`requestfailed: ${r.url()} ${r.failure()?.errorText}`))

const record = {}

async function switchProject(name) {
  await page.locator('.ic-switcher-current').click()
  await page.locator('.ic-switcher-row').filter({ hasText: name }).first().click()
  await page.waitForTimeout(300)
}

async function save(tmux, text, agentValue, loginId) {
  await page.locator('[data-form="schedule-create"] input[name="tmux"]').fill(tmux)
  await page.locator('[data-form="schedule-create"] input[name="time"]').fill('2026-10-08T12:00:00Z')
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

await switchProject(project2Name)
await save(coldTmux, 'cold-start-payload', agent, null)
record.rowCountProject2 = await page.locator('.ic-row.ic-schedule').count()
record.detailCold = await fire(coldTmux)
await page.screenshot({ path: join(out, '91-schedule-fired.png'), fullPage: true })

await ctx.close()
await browser.close()
writeFileSync(join(out, 'drive.json'), JSON.stringify(record, null, 1) + '\n')
writeFileSync(join(out, 'console-messages.txt'), noise.join('\n') + '\n')
const errors = noise.filter((n) => n.startsWith('pageerror') || n.startsWith('requestfailed'))
if (errors.length > 0) {
  console.error(`the page reported ${errors.length}:`)
  for (const e of errors) console.error(`  ${e}`)
  process.exit(2)
}
console.log('drove the schedule flow; evidence in drive.json')
