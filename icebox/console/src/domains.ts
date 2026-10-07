import type { Project } from './api.js'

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
   *  block does not have.
   *
   *  `request` returns null when the read cannot be sent — no project selected, or no
   *  apocrypha key on this one. That is a different state from "the server answered
   *  with none" and the page says so. */
  read?: {
    request: (p: Project | null) => { method: 'GET' | 'POST'; url: string } | null
    rows: (body: any) => Row[]
  }
}

// The registry's two identifiers are NOT interchangeable, and getting them backwards is
// a 404 per domain: `key` is the git common dir, which /projects and the board take;
// `path` is the working tree, which the reap and apocrypha routes take.

export interface Row {
  /** The full id. Never elided. */
  id: string
  rest: string
  record: Record<string, unknown>
}

/** A card's `text` is the whole source line — `**T-ID — the title.**` — so printing it
 *  raw puts markdown asterisks on screen and repeats the id the row already shows in
 *  full beside it. The id column is the id; this is what is left.
 *
 *  The holder mark and the priority badge § Board puts before the id are E15.27's, with
 *  the row shape they need. */
function title(text: string, id: string): string {
  let t = text.trim()
  if (t.startsWith('**')) t = t.slice(2)
  if (t.endsWith('**')) t = t.slice(0, -2)
  if (t.startsWith(id)) t = t.slice(id.length).replace(/^\s*[—–-]\s*/, '')
  return t.trim()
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
      request: (p) => (p ? { method: 'GET', url: `/projects/${encodeURIComponent(p.key)}/board` } : null),
      // The board answers `lanes`, one array per lane — never a flat `cards`. § Board
      // puts ONE list on screen at a time with the other two counts in the head, so
      // this takes the backlog lane; the list control and the three counts are E15.27's.
      rows: (b) => rowsFrom(b?.lanes?.backlog ?? [], (c) => String(c.id), (c) => title(String(c.text ?? ''), String(c.id))),
    },
  },
  {
    id: 'sessions',
    label: 'Sessions',
    requires: 'E15.4',
    missing: 'the session routes (E15.4) are not loaded',
    read: {
      request: () => ({ method: 'GET', url: '/sessions' }),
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
      // POST, not GET: the preview issues the one-time token an apply would need, so it
      // is not a safe read and the route says so by its method.
      request: (p) => (p ? { method: 'POST', url: `/reap/${encodeURIComponent(p.path)}/preview` } : null),
      rows: (b) => rowsFrom(b?.rows ?? [], (r) => String(r.branch ?? r.id ?? ''), (r) => String(r.verdict ?? r.reason ?? '')),
    },
  },
  {
    id: 'apocrypha',
    label: 'Apocrypha',
    requires: 'E15.7',
    missing: 'the apocrypha routes (E15.7) are not loaded',
    read: {
      // Keyed by the WORKING TREE path, not the registry key: apocrypha_dir_for() takes
      // a working tree.
      request: (p) => (p ? { method: 'GET', url: `/apocrypha/${encodeURIComponent(p.path)}/files` } : null),
      rows: (b) => rowsFrom(b?.files ?? [], (f) => String(f), () => ''),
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
      request: () => ({ method: 'GET', url: '/decisions' }),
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
