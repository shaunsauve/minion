// The capture manifest — WHAT to photograph, declared.
//
// This file is the consolidation's point. `console-capture.mjs` used to know that Servers,
// Schedule, Connectors and Usage were unavailable on the operator's machine, which is an
// assumption about one server wearing the costume of a script. Here it is data, and it is
// data about the DOM: every entry states what would satisfy it, in either direction.
//
// Why `waitFor` is a SET on every entry. A capture that names one selector can only ever
// be right about one server state. `console-fixture.sh` supplies four domains the old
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
    // The Board has no detail pane today (`grep -c DetailPanel board.ts` → 0), so there is
    // nothing to open. E19.3 adds one; until then this entry is honest about it rather than
    // waiting on a selector the page cannot render.
    states: [
      { name: 'list', waitFor: ['.ic-board-list', '.ic-domain-body'] },
      { name: 'empty', waitFor: ['.ic-domain-body'] },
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