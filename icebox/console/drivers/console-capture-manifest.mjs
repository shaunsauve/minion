// The capture manifest — WHAT to photograph, declared.
//
// This file is the consolidation's point. `console-capture.mjs` used to know that Servers,
// Schedule, Connectors and Usage were unavailable on the operator's machine, which is an
// assumption about one server wearing the costume of a script. Here it is data, and it is
// data about the DOM: every entry states what would satisfy it, in either direction.
//
// Why `waitFor` is a SET on every entry. A capture that names one selector can only ever
// be right about one server state. `test-console-fixture.sh` supplies four domains the old
// capture waited for being absent, so it waited 30 seconds and died — twice — leaving
// frames on disk that made a failed run look complete. **The state of the server is an
// input, not an assumption**, and the type that expresses it is a list.
//
// What this file does NOT do. It does not judge anything. It says what should exist; the
// runner decides whether it did; a human or an L0 judge decides what it means. A manifest
// that encoded verdicts would be a gate that cannot fail.

/** Every nav domain, captured. `states` carries the cases that are genuinely different
 *  evidence rather than different angles on one thing — empty vs populated is two
 *  subjects, four viewports is one. */
export default [
  {
    domain: 'home',
    waitFor: ['.ic-home-card', '.ic-domain-body', '.ic-unavailable'],
    record: '.ic-domain-body',
  },
  {
    domain: 'setup',
    waitFor: ['.ic-domain-body', '.ic-setup-form', '.ic-unavailable'],
    record: '.ic-domain-body',
  },
  {
    domain: 'board',
    waitFor: ['.ic-board-list', '.ic-domain-body', '.ic-unavailable'],
    // TWO STATES ONLY IF EACH ONE ACTUALLY CHANGES THE PAGE. The first version of this entry
    // declared `list` and `empty` with no `apply()` on either, so both photographed the same
    // DOM and produced BYTE-IDENTICAL files (md5 330cffc9..., 2026-10-12) while the runner
    // reported MATCHED. A state that does not move the page is one piece of evidence named
    // twice, and it now fails the capture rather than inflating it.
    states: [
      { name: 'combined', waitFor: ['.ic-board-list', '.ic-domain-body'] },
      {
        name: 'backlog',
        waitFor: ['.ic-board-list', '.ic-domain-body'],
        apply: async (page) => {
          await page.locator('.ic-board-lane, [data-lane], .ic-lane').first().click().catch(async () => {
            await page.getByText('backlog', { exact: true }).first().click()
          })
        },
      },
    ],
    record: '.ic-domain-body',
  },
  {
    domain: 'sessions',
    waitFor: ['.ic-session-row', '.ic-domain-body', '.ic-unavailable'],
    record: '.ic-domain-body',
  },
  {
    domain: 'servers',
    // The old capture waited here for `.ic-unavailable` and only there. Both directions are
    // now legitimate, and which one holds is the report's finding, not the script's belief.
    waitFor: ['.ic-server-row', '.ic-domain-body', '.ic-unavailable'],
    record: '.ic-domain-body',
  },
  {
    domain: 'worktrees',
    waitFor: ['.ic-worktree-row', '.ic-domain-body', '.ic-unavailable'],
    record: '.ic-domain-body',
  },
  {
    domain: 'apocrypha',
    waitFor: ['.ic-apocrypha-row', '.ic-domain-body', '.ic-unavailable'],
    record: '.ic-domain-body',
  },
  {
    domain: 'schedule',
    waitFor: ['.ic-schedule-row', '.ic-domain-body', '.ic-unavailable'],
    record: '.ic-domain-body',
  },
  {
    domain: 'connectors',
    waitFor: ['.ic-connector-row', '.ic-domain-body', '.ic-unavailable'],
    record: '.ic-domain-body',
  },
  {
    domain: 'laya',
    waitFor: ['.ic-laya-region', '.ic-domain-body', '.ic-unavailable'],
    record: '.ic-domain-body',
  },
  {
    domain: 'usage',
    waitFor: ['.ic-usage-row', '.ic-domain-body', '.ic-unavailable'],
    record: '.ic-domain-body',
  },
]