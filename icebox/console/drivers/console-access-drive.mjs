// Drive E15.28's three flows through the page: open and save a private file, read the
// worktree preview, and try to record a decision whose decider is laya.
//
// It records what the UI said. Whether the save reached disk, whether the rows match the
// reaper, and whether anything was appended to the decision log are the shell wrapper's
// questions — each has a subject outside the browser.
//
// usage: node _shared/console-access-drive.mjs <base-url> <out-dir> <project> <file>
// exit:  0 driven · 2 the page errored or a step could not be driven

import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const [base, out, project, file, staleFile] = process.argv.slice(2)
if (!base || !out || !project || !file || !staleFile) {
  console.error('usage: node _shared/console-access-drive.mjs <base-url> <out-dir> <project> <file> <stale-file>')
  process.exit(64)
}

let chromium
try {
  ({ chromium } = await import('playwright'))
} catch {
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
const open = async (domain) => {
  await page.locator(`.ic-nav-item[data-domain="${domain}"]`).click()
  await page.waitForTimeout(600)
}

await page.goto(base, { waitUntil: 'load' })
await page.waitForSelector('.ic-health .ic-health-value')
await page.locator('.ic-switcher-current').click()
await page.locator('.ic-switcher-row', { hasText: project }).first().click()
await page.waitForTimeout(500)

// ---- 1. apocrypha: open a file, read it, save a change --------------------------
await open('apocrypha')
// The list now spans every reachable project (E15.21), and each project's headings are
// read one file at a time after its own listing — wait for BOTH fixture files by name
// rather than a fixed delay, since the number of reachable projects (and hence the
// number of sequential reads ahead of this one) is not fixed either.
await page.waitForSelector('.ic-row[data-file$="::notes.md"]')
await page.waitForSelector('.ic-row[data-file$="::stale.md"]')
record.apocryphaFiles = await page.locator('.ic-row[data-file]').allInnerTexts()
record.headingShown = await page.locator('.ic-row[data-file$="::notes.md"] .ic-row-rest').innerText()
await page.locator(`.ic-row[data-file$="::${file}"]`).click()
await page.waitForTimeout(800)
record.openedContent = await page.locator('.ic-detail textarea[name="content"]').inputValue()
record.openedDigest = await page.locator('.ic-detail').innerText()
await page.screenshot({ path: join(out, '30-apocrypha-open.png') })

const saved = `the original line\nedited from the console at ${new Date().toISOString()}`
await page.locator('.ic-detail textarea[name="content"]').fill(saved)
await page.waitForTimeout(200)
record.dirtyState = await page.locator('.ic-detail').innerText()
await page.locator('.ic-detail [data-form="apocrypha"] button', { hasText: 'save' }).first().click()
await page.waitForTimeout(1200)
record.savedText = 'edited from the console at'
record.saveStatus = await page.locator('.ic-status').innerText()
await page.screenshot({ path: join(out, '31-apocrypha-saved.png') })

// The stale case: the file changes underneath the open editor, and the next save must be
// refused rather than silently winning. Written through the SERVER so nothing in this
// script needs to know where apocrypha lives on disk.
// On a SECOND file, so the stale case cannot destroy the evidence for the save above.
await page.locator(`.ic-row[data-file$="::${staleFile}"]`).click()
await page.waitForTimeout(800)
await page.evaluate(async ([proj, rel]) => {
  const list = await (await fetch('/projects')).json()
  const p = (list.projects ?? []).find((x) => x.name === proj)
  const read = await (await fetch(`/apocrypha/${encodeURIComponent(p.path)}/files/${encodeURIComponent(rel)}`)).json()
  await fetch(`/apocrypha/${encodeURIComponent(p.path)}/files/${encodeURIComponent(rel)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content: 'changed underneath the editor\n', expect_digest: read.digest }),
  })
}, [project, staleFile])
await page.locator('.ic-detail textarea[name="content"]').fill('a save made against a digest that is now stale\n')
await page.locator('.ic-detail [data-form="apocrypha"] button', { hasText: 'save' }).first().click()
await page.waitForTimeout(1200)
record.staleStatus = await page.locator('.ic-status').innerText()
record.staleDraftKept = await page.locator('.ic-detail textarea[name="content"]').inputValue()
await page.screenshot({ path: join(out, '32-apocrypha-stale.png') })

// ---- 2. worktrees: the preview, the quarantine rule, apply ----------------------
await open('worktrees')
await page.waitForTimeout(1500)
record.reapBranches = await page.locator('.ic-row[data-branch]').evaluateAll(
  (rows) => rows.map((r) => r.dataset.branch))
record.reapRows = await page.locator('.ic-row[data-branch]').allInnerTexts()
await page.screenshot({ path: join(out, '33-worktrees.png') })

if (record.reapBranches.length > 0) {
  await page.locator('.ic-row[data-branch]').first().click()
  await page.waitForTimeout(400)
  record.reapDetail = await page.locator('.ic-detail').innerText()
  record.deleteControls = await page.locator('.ic-detail button', { hasText: 'delete' }).count()
  await page.screenshot({ path: join(out, '34-worktree-row.png') })
}

// The quarantine row specifically — selected, so the no-delete rule is exercised on the
// row it is about rather than asserted about a preview that happened to produce none.
record.quarantineRows = await page.locator('.ic-row[data-quarantine="true"]').evaluateAll(
  (rows) => rows.map((r) => r.dataset.branch))
if (record.quarantineRows.length > 0) {
  await page.locator('.ic-row[data-quarantine="true"]').first().click()
  await page.waitForTimeout(400)
  record.quarantineDetail = await page.locator('.ic-detail').innerText()
  record.quarantineDeleteControls = await page.locator('.ic-detail button', { hasText: 'delete' }).count()
  await page.screenshot({ path: join(out, '34b-quarantine-row.png') })
} else {
  record.quarantineDeleteControls = null
}

// The apply control lives on the DOMAIN now, so it is read there.
const applyCtl = page.locator('.ic-domain-body .ic-unavailable-control')
record.applyControl = await applyCtl.count() > 0 ? await applyCtl.innerText() : ''
record.applyDisabled = await applyCtl.count() > 0 ? await applyCtl.locator('button').isDisabled() : null
record.rawDisclosure = await page.locator('.ic-raw summary').count() > 0
  ? await page.locator('.ic-raw summary').innerText() : ''
// OPEN it. A disclosure nobody opens is a summary line with an unknown behind it, and the
// judge said so: its existence was all the evidence showed.
if (await page.locator('.ic-raw summary').count() > 0) {
  await page.locator('.ic-raw summary').click()
  await page.waitForTimeout(300)
  record.rawBody = await page.locator('.ic-raw-body').innerText()
  await page.screenshot({ path: join(out, '33b-reaper-raw.png') })
}

// ---- 3. decisions: laya is refused, a human is not ------------------------------
await open('laya')
record.decisionTypesShown = await page.locator('.ic-domain-body').innerText()

// `routing` is not a type this server knows, and using it made BOTH the laya attempt and
// the human one fail with "unknown decision type" — so the laya refusal passed for a
// reason that had nothing to do with laya. The counterpart check (a human decision must
// succeed) is what exposed it. `seat_attention` is a type the server actually registers.
async function recordDecision(by) {
  const form = page.locator('[data-form="decision"]')
  await form.locator('input[name="type"]').fill('seat_attention')
  await form.locator('input[name="options"]').fill('seat-one, seat-two')
  await form.locator('input[name="chosen"]').fill('seat-one')
  await form.locator('input[name="decided_by"]').fill(by)
  await form.locator('button').click()
  await page.waitForTimeout(1200)
  return page.locator('.ic-status').innerText()
}

record.layaStatus = await recordDecision('laya')
await page.screenshot({ path: join(out, '35-laya-refused.png') })
// The draft must survive the refusal — a page that clears the fields makes the operator
// retype work the server never took.
record.draftAfterRefusal = await page.locator('[data-form="decision"] input[name="decided_by"]').inputValue()
record.typesShown = await page.locator('[data-form="decision-types"]').count() > 0
  ? await page.locator('[data-form="decision-types"]').innerText() : ''
record.refusalNearForm = await page.locator('[data-form="decision"] .ic-inline-refusal').count() > 0
  ? await page.locator('[data-form="decision"] .ic-inline-refusal').innerText() : ''

record.humanStatus = await recordDecision('e1528-human')
await page.waitForTimeout(400)
record.decisionsAfter = await page.locator('.ic-row[data-decision]').allInnerTexts()
await page.screenshot({ path: join(out, '36-decision-recorded.png') })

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
console.log('drove three flows; evidence in drive.json')
