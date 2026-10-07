// The nav, as data.
//
// A domain's capability is read from `parts` on GET /health, never decided here:
// docs/DESIGN.md says "The page reads `parts` on `/health` at load. A part that is
// absent marks its domain unavailable even if this table expected it live." So
// `requires` names the part, and the page compares. A table that carried the
// verdict instead would go stale the first time a route module landed, and would
// go stale silently — which is the only kind of stale that matters.
//
// Every domain keeps its nav entry whether or not its part is loaded. Hiding one
// would make the console look finished.

export interface Domain {
  id: string
  /** The nav label. Never abbreviated — the shell drawing in docs/DESIGN.md
   *  shortens them to fit ASCII, the page does not. */
  label: string
  /** The epic part whose route module this domain reads. */
  requires: string
  /** What is missing, in the page's own words, when `requires` is not loaded.
   *  Shown verbatim in the domain body; it names the part. */
  missing: string
  /** Reads this domain performs once its part is loaded. Empty for a domain whose
   *  body is its own composition (Home, Setup) rather than a list. A domain with no
   *  `read` also has NO detail region — docs/DESIGN.md § Home declares only
   *  library-daemons and cards, so a detail panel there is a region its own layout
   *  block does not have. */
  read?: { path: (projectKey: string | null) => string | null; rows: (body: any) => Row[] }
}

export interface Row {
  /** The full id. Never elided. */
  id: string
  rest: string
  record: Record<string, unknown>
}

function rowsFrom(items: any[], id: (x: any) => string, rest: (x: any) => string): Row[] {
  return items.map((x) => ({ id: id(x), rest: rest(x), record: x as Record<string, unknown> }))
}

export const DOMAINS: Domain[] = [
  {
    id: 'home',
    label: 'Home',
    requires: 'E15.1',
    missing: 'the registry route (E15.1) is not loaded, so there are no project cards',
  },
  {
    id: 'setup',
    label: 'Setup',
    requires: 'E15.1',
    missing: 'the config route (E15.1) is not loaded, so scan roots cannot be read or saved',
  },
  {
    id: 'board',
    label: 'Board',
    requires: 'E15.2',
    missing: 'the board routes (E15.2) are not loaded',
    read: {
      path: (key) => (key ? `/projects/${encodeURIComponent(key)}/board` : null),
      rows: (b) => rowsFrom(b?.cards ?? [], (c) => String(c.id), (c) => String(c.title ?? '')),
    },
  },
  {
    id: 'sessions',
    label: 'Sessions',
    requires: 'E15.4',
    missing: 'the session routes (E15.4) are not loaded',
    read: {
      path: () => '/sessions',
      rows: (b) => rowsFrom(b?.sessions ?? [], (s) => String(s.name), (s) => String(s.cwd ?? '')),
    },
  },
  {
    id: 'servers',
    label: 'Servers',
    requires: 'E15.16',
    missing: 'no supervisor route exists (E15.16), so a registered daemon cannot be listed, started or stopped',
  },
  {
    id: 'worktrees',
    label: 'Worktrees',
    requires: 'E15.6',
    missing: 'the reap preview route (E15.6) is not loaded',
    read: {
      path: (key) => (key ? `/projects/${encodeURIComponent(key)}/reap` : null),
      rows: (b) => rowsFrom(b?.rows ?? b?.branches ?? [], (r) => String(r.branch ?? r.id ?? ''), (r) => String(r.verdict ?? r.reason ?? '')),
    },
  },
  {
    id: 'apocrypha',
    label: 'Apocrypha',
    requires: 'E15.7',
    missing: 'the apocrypha routes (E15.7) are not loaded',
    read: {
      path: (key) => (key ? `/projects/${encodeURIComponent(key)}/apocrypha` : null),
      rows: (b) => rowsFrom(b?.files ?? b?.entries ?? [], (f) => String(f.path ?? f.name ?? ''), (f) => String(f.bytes ?? '')),
    },
  },
  {
    id: 'schedule',
    label: 'Schedule',
    requires: 'E15.18',
    missing: 'the server does not store or fire schedules yet (E15.18), and a fire also needs the send route',
  },
  {
    id: 'connectors',
    label: 'Connectors',
    requires: 'E15.20',
    missing: 'the login registry (E15.20) does not exist yet, so no authenticated session is held here',
  },
  {
    id: 'laya',
    label: 'Laya',
    requires: 'E15.10',
    missing: 'the decision routes (E15.10) are not loaded',
    read: {
      path: () => '/decisions',
      rows: (b) => rowsFrom(b?.decisions ?? [], (d) => String(d.id), (d) => String(d.type ?? d.decided_by ?? '')),
    },
  },
  {
    id: 'usage',
    label: 'Usage',
    requires: 'E15.24',
    missing: 'nothing counts sends, fires or reads per platform yet (E15.24)',
  },
]
