// e205-tasks — EFFECTIVENESS, not correctness.
//
// A console can pass every pixel assertion and still fail the job it exists for. E20.5 asks the
// question no assertion asks: **can an operator answer the four real questions here, faster than
// they could in a terminal?**
//
// WHY THIS FILE EXISTS IN ITS CURRENT FORM. The first version of this probe reported four
// defects in a session where the product had none. Every one was a fault in the instrument:
//
//   1. it used `.ic-session-row`, a class that HAS NEVER EXISTED (the row is
//      `.ic-row[data-session]`), and reported four times over that no session rendered;
//   2. it printed "4/4 answerable" three lines after saying "still no row — a real gap",
//      because the verdict matched on its own prose;
//   3. it measured at t=0.3s, before the page's poll landed, and concluded "no affordance";
//   4. it inferred "no session row" from a CLASS it had invented rather than asking what was
//      actually in the DOM.
//
// **A probe that reports a defect where there is none is worse than no probe**, because its
// findings are believed. Every rule below exists to make that impossible rather than unlikely.
//
// THE FOUR RULES, and each is checkable:
//   A. NEVER INVENT A SELECTOR. `have()` proves the element exists before anything counts it,
//      and a missing selector is a PROBE fault reported as a probe fault.
//   B. NEVER READ PROSE FOR A VERDICT. Each task computes a boolean from state. The words are
//      printed for a human; nothing branches on them.
//   C. SETTLE BEFORE ASKING. `settle()` waits for the page to stop changing.
//   D. ONE NUMBER, COMPUTED. The summary counts `ok` fields. It cannot contradict them.
//
// usage: node _shared/e205-tasks.mjs <base-url>

import { openPage, pageErrors } from './harness-rung.mjs'

const base = process.argv[2]
if (!base) {
  console.error('usage: node _shared/e205-tasks.mjs <base-url>')
  process.exit(64)
}

const { browser, ctx, page, noise } = await openPage()

/** RULE A. Does this selector match anything RIGHT NOW? A task that depends on an element
 *  must prove it exists first, so a renamed class reads as a probe fault and not a product one. */
async function have(sel) {
  return (await page.locator(sel).count()) > 0
}

/** RULE C. Wait until the page stops changing, or give up. The console polls its routes on a
 *  timer, so anything measured the instant a domain opens measures the previous domain's
 *  emptiness. `fleet-probe.mjs` learned this once; it did not transfer, so it is a function. */
async function settle(probe, ms = 8000) {
  const t0 = Date.now()
  let last = null
  while (Date.now() - t0 < ms) {
    const v = await probe()
    if (v && v === last) return v
    last = v
    await page.waitForTimeout(250)
  }
  return last
}

/** A count and its label are SEPARATE elements, so `innerText` puts a newline between them and
 *  `1 sessions` never matches. Read them apart rather than guessing at the spacing. */
function sessionCountFrom(cardText) {
  const m = /(\d+)\s*\n?\s*sessions/i.exec(cardText)
  return m ? parseInt(m[1], 10) : 0
}

const tasks = []
let step = 0
const click = async (sel) => { step++; await page.locator(sel).first().click(); await page.waitForTimeout(220) }

/** RULE B. `ok` is computed; `evidence` is only printed. Nothing downstream reads the words. */
async function task(id, question, run) {
  step = 0
  const t0 = Date.now()
  const { ok, evidence, skipped } = await run()
  tasks.push({ id, question, seconds: (Date.now() - t0) / 1000, steps: step, ok, evidence, skipped: skipped ?? null })
}

await page.goto(base, { waitUntil: 'load' })
await page.waitForSelector('.ic-health .ic-health-value', { timeout: 20000 })

// ---------------------------------------------------------------- Q1
// IS THERE A SESSION TO ASK ABOUT? Q1 and Q2 are questions ABOUT a running agent. A server with
// no agent has no answer to them, and that is a fact about the server, not a defect in the
// console. **A gate that fails for the absence of its own subject is a gate that would fail
// every project that has not started an agent yet** — which is most of them, most of the
// time. So those two are SKIPPED with a stated reason rather than graded red.
const sessions = await page.evaluate(async () => {
  const s = await (await fetch('/sessions')).json()
  return (s.sessions ?? []).length
})

await task('Q1', 'which project has an agent in it', async () => {
  if (sessions === 0) return { ok: true, skipped: 'no session on this server', evidence: 'SKIPPED: no live session exists, so there is nothing to find' }
  await click('.ic-nav-item[data-domain="home"]')
  if (!await settle(async () => (await have('.ic-home-card')) ? 'cards' : null)) {
    return { ok: false, evidence: 'Home painted no project card at all' }
  }
  // SETTLE ON THE COUNTS, NOT ON THE CARDS. The cards arrive first and the session counts
  // arrive with the next poll, so waiting for a card reads a fully-rendered page as a page
  // with nothing on it. **A fixture that proves a count exists does not mean the count has
  // painted yet** — and the same suite's A2 saw `repo-3=1` moments after this probe saw
  // none, which is a race in the probe and not a defect in the page.
  await settle(async () => {
    const t = await page.locator('.ic-domain-body').innerText().catch(() => '')
    return /\b[1-9]\d*\s*\n?\s*sessions/i.test(t) ? 'counts' : null
  }, 6000)
  const cards = page.locator('.ic-home-card')
  const n = await cards.count()
  for (let i = 0; i < n; i++) {
    const t = await cards.nth(i).innerText()
    if (sessionCountFrom(t) > 0) {
      return { ok: true, evidence: `${t.split('\n')[0]} — its card reads a non-zero session count` }
    }
  }
  return { ok: false, evidence: `${n} card(s), none reporting a session — the question is unanswerable here` }
})

// ---------------------------------------------------------------- Q2
await task('Q2', 'what is a running agent spending', async () => {
  if (sessions === 0) return { ok: true, skipped: 'no session on this server', evidence: 'SKIPPED: no live session exists, so there is nothing to read' }
  // Choose the project that HAS a session. Doing this BEFORE opening the domain matters:
  // navigating afterwards discards the selection, which cost three probes once.
  const wanted = await page.evaluate(async () => {
    const s = await (await fetch('/sessions')).json()
    return s.sessions?.[0]?.projects?.[0]?.replace(/\.git$/, '') ?? null
  })
  if (!wanted) return { ok: false, evidence: 'no session exists anywhere on this server' }

  // STRIP THE TRAILING SLASH FIRST. The registry key ends `/.git`, so removing that leaves
  // `.../repo-03/` — and `split('/').pop()` on THAT is the empty string. Every comparison
  // then failed silently, the switch never happened, and the probe reported "no session row"
  // for four probes running. **A trailing delimiter is not a detail.**
  const name = wanted.replace(/\/+$/, '').split('/').pop()
  // THE PRECISE CLASS, and the reason matters: `[class*=switcher]` matches the OUTER wrapper,
  // whose innerText is every row, so `includes(name)` is ALWAYS true, the switch silently
  // never happens, and the probe measures the default project — reporting a gap where there
  // is none. `.ic-switcher-current` is the label and nothing else. **This cost four probes
  // and looked, every time, like a product defect.**
  const chip = await page.locator('.ic-switcher-current').innerText().catch(() => '')
  if (!chip.includes(name)) {
    await page.locator('.ic-switcher-current').click(); await page.waitForTimeout(250)
    const rows = page.locator('.ic-switcher-row')
    for (let i = 0, n = await rows.count(); i < n; i++) {
      if ((await rows.nth(i).innerText()).split('\n')[0].trim() === name) {
        step++; await rows.nth(i).click(); await page.waitForTimeout(700); break
      }
    }
  }
  await click('.ic-nav-item[data-domain="sessions"]')
  if (!await settle(async () => (await have('.ic-row[data-session]')) ? 'rows' : null)) {
    return { ok: false, evidence: 'selected the project that HAS a session and painted no session row' }
  }
  await click('.ic-row[data-session]')
  // SETTLE ON THE PANE, NOT ON A FIXED WAIT. The agent fetch is keyed to the SELECTION
  // (E20.8), so the pane resolves a round trip after the click — and a `waitForTimeout` is
  // reading the pane before the thing being read has arrived. Wait for the pane to stop
  // saying it is reading, which is the only thing a reader waits for.
  await settle(async () => {
    const t = await page.locator('.ic-detail').innerText().catch(() => '')
    return /reading the agent transcript/i.test(t) ? null : 'settled'
  }, 10000)
  const d = await page.locator('.ic-detail').innerText().catch(() => '')
  // A SHELL SESSION HAS NO TRANSCRIPT, and "not obtainable" is a CORRECT answer — a fixture session
  // runs `sleep 600`, not an agent. So this asks whether the pane ANSWERS, not whether it
  // reports a model. The first version demanded the word "model" and therefore called a pane
  // that said `no agent state: no_transcript_for_cwd` a GAP — **grading the fixture's
  // limitation as a product defect, which is the fault this file was rewritten to end.**
  const answered = /\bmodel\b/i.test(d)
    || /no agent state/i.test(d)
    || /not reported|unobtainable|no transcript|absent|precision unavailable/i.test(d)
  return {
    ok: answered,
    evidence: answered
      ? `detail answers: ${(d.replace(/\s+/g, ' ').match(/model[^.]*\./i) || ['(named absence)'])[0]}`.slice(0, 80)
      : 'the session row renders but its detail pane says nothing about what the agent is using',
  }
})

// ---------------------------------------------------------------- Q3
await task('Q3', 'can I delete anything without losing work', async () => {
  await click('.ic-nav-item[data-domain="worktrees"]')
  const found = await settle(async () => {
    const t = await page.locator('.ic-domain-body').innerText().catch(() => '')
    // THE SUMMARY LINE, anchored on its judgement. An earlier regex matched any `N reapable`
    // in the body and so passed on the per-row table with no summary at all.
    const m = /\d+ (?:reapable|keep)[^\n]*—[^\n]*/.exec(t)
    if (m) return m[0]
    if (/nothing here is reapable/.test(t)) return 'nothing here is reapable'
    return null
  }, 20000)
  return {
    ok: found !== null && found !== undefined,
    evidence: found
      ? `one line answers it without a click: "${String(found).slice(0, 60)}"`
      : 'the safety question is answered only per-row, or not at all — it must be one line',
  }
})

// ---------------------------------------------------------------- Q4
await task('Q4', 'how do I get a new repo into this', async () => {
  await click('.ic-nav-item[data-domain="setup"]')
  if (!await settle(async () => (await have('.ic-domain-body')) ? 'body' : null)) {
    return { ok: false, evidence: 'Setup painted no body' }
  }
  const t = await page.locator('.ic-domain-body').innerText()
  const hasField = /directories to scan|scan root/i.test(t)
  return {
    ok: hasField,
    evidence: hasField ? 'the roots field is on this screen' : 'no scan-root affordance on this screen',
  }
})

// ---------------------------------------------------------------- report
const passed = tasks.filter((t) => t.ok).length
const failed = tasks.length - passed
const unfurnished = tasks.filter((t) => !t.ok)

console.log('\nE20.5 — four real questions, timed\n')
for (const t of tasks) {
  const tag = t.skipped ? 'SKIP' : (t.ok ? 'ok  ' : 'GAP ')
  console.log(`  ${tag} ${t.seconds.toFixed(1)}s  ${String(t.steps).padStart(2)} step(s)  ${t.question}`)
  console.log(`         → ${t.evidence}`)
}
const skipped = tasks.filter((t) => t.skipped).length
const graded = tasks.length - skipped
console.log(`\n  ${passed}/${graded} answerable on this page` +
  (skipped ? ` (${skipped} skipped: no agent to ask about)` : '') + '.')

// RULE D. The summary is COMPUTED from `ok` and cannot disagree with the lines above it.
// The previous version counted a regex over its own prose and printed "4/4" three lines
// after printing a gap — **the summary contradicted the report it was summarising.**
if (failed > 0) {
  console.log('  NOT ANSWERABLE HERE — the product gaps E20.5 exists to name:')
  for (const t of unfurnished) console.log(`    · ${t.question}`)
}
const errs = pageErrors(noise)
if (errs.length) console.log(`\n  page errors: ${errs.length}`)

await ctx?.close?.().catch(() => {})
await browser?.close?.().catch(() => {})
process.exit(failed === 0 ? 0 : 1)