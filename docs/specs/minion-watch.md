# minion-watch — the boundary and the layout

> **Historical:** the plan for moving the app out of iahp, written before the move. Paths in it are iahp's tree at the time; the repo root is now minion-watch. Current layout: `README.md` § Layout.

**What this is.** The written answer to E34.1: one folder for the operator's own app, every
file that moves into it, what stays in the skill library and why, every reference the move
breaks, and the order to move in. It moves files. It changes no behaviour.

**How to read the numbers.** Every count below has the command that produced it beside it, so
a later reader can re-run it rather than trust it. Counts were taken on 2026-12-04 at commit
`51b34fb2`.

---

## 0. The one rule this layout obeys

> **The desktop may import the library. The library may not import the desktop.**

That is the whole boundary. A file belongs to minion-watch when nothing in the library needs
it to exist; a file belongs to the library when a skill, a hook or a shared script reaches it.

There is exactly **one** violation of the rule in the tree today, and it decides one of the
borderline cases below:

```
rg -uu -n '^\s*(import|from) [a-zA-Z_]' iahp:_shared/project_asks.py
```

`iahp:_shared/project_asks.py` imports `server_marker`. `project_asks.py` is the library's — it is
the command `iahp:skills/claim/SKILL.md` tells every agent to run first — so `server_marker` cannot
leave `_shared/` without breaking the claim skill in every project. **It stays.** See § 3.

---

## 1. The folder

**`minion-watch/` at the repo root.** (The one alternative worth naming is `app/`; it loses
because "app" says nothing about *which* app, and the operator's own word is "minion-watch".
`desktop/` cannot be the name — it is today's tray app, which E33.2 archives.)

```
minion-watch/
  README.md          one page: what this is, how to start it, what it must never do
  server/            iahp_server.py, iahp-server.sh, server_*.py, server_routes/
  console/           the web console, verbatim from today's console/
    drivers/         today's iahp:_shared/console-* drivers and guards
  extension/         the browser side panel, verbatim from today's extension/
  tray/              E33's fresh app — empty when the move is finished
  tray.archive/      today's desktop/ tree, archived by E33.2
  tests/             the server and console suites that live in _shared/ today
```

`tray.archive/` is where E33.2's archive lands. E33.2 currently names `desktop.archive/`; read
that as this path. Nothing in E33's own work moves twice because of it — the archive step is
step 1 of the move order in § 5.

---

## 2. What moves — enumerated

Tracked-file counts, from `git ls-files <glob> | wc -l`.

| What | From | To | Files | Command |
|---|---|---|---|---|
| Server entry point | `iahp:_shared/iahp_server.py` | `icebox/server/` | 1 | `git ls-files iahp:_shared/iahp_server.py \| wc -l` |
| Server launcher | `iahp:_shared/iahp-server.sh` | `icebox/server/` | 1 | `git ls-files iahp:_shared/iahp-server.sh \| wc -l` |
| Server modules | `iahp:_shared/server_*.py` (20 today, 19 move) | `icebox/server/` | 19 | `git ls-files 'iahp:_shared/server_*.py' \| wc -l` → 38, of which 18 are the routes below |
| Server routes | `iahp:_shared/server_routes/` | `icebox/server/server_routes/` | 18 | `git ls-files iahp:_shared/server_routes \| wc -l` |
| Shared state locking | `iahp:_shared/atomic_state.py` | `icebox/server/` | 1 | `rg -uu -l 'import atomic_state' _shared skills claude` → 6 files, all server modules |
| Web console | `console/` | `icebox/console/` | 34 | `git ls-files console \| wc -l` |
| Console drivers and guards | `iahp:_shared/console-*` | `icebox/console/drivers/` | 22 | `git ls-files 'iahp:_shared/console-*' \| wc -l` |
| Browser side panel | `extension/` | `icebox/extension/` | 4 | `git ls-files extension \| wc -l` |
| Tray app (archived) | `desktop/` | `icebox/tray.archive/` | 19 | `git ls-files desktop \| wc -l` |
| Server suites | `iahp:_shared/test-server*.sh` | `icebox/tests/` | 28 | `git ls-files 'iahp:_shared/test-server*' \| wc -l` |
| Console suites | `iahp:_shared/test-console*.sh` | `icebox/tests/` | 28 | `git ls-files 'iahp:_shared/test-console*' \| wc -l` |
| Four more server/desktop suites | `iahp:_shared/test-operator-server-restart.sh`, `test-operator-journey.sh`, `test-e32-desktop-docs.sh`, `test-schedule-lock-race.sh` | `icebox/tests/` | 4 | the first two start the launcher (`rg -n 'iahp-server' iahp:_shared/test-operator-*.sh`); `test-e32-desktop-docs.sh` asserts on `iahp:_shared/iahp-server.sh` by name; `test-schedule-lock-race.sh` is the shell half of the Python suite below |
| Two Python suites | `iahp:_shared/schedule-lock-race.test.py`, `iahp:_shared/server-state-concurrency.test.py` | `icebox/tests/` | 2 | both import or copy server modules (`rg -n 'import server_' iahp:_shared/server-state-concurrency.test.py`; the lock-race one copies `server_cron` and `server_connectors`) |
| Extension suite | `iahp:_shared/test-browser-extension.mjs` | `icebox/tests/` | 1 | its header names `extension/panel.js` |

**Total: 181 tracked files.** (`1+1+19+18+1+34+22+4+19+28+28+4+2+1`.)

### Borderline items — each decided, one line why

- **`extension/` moves.** It exists only to be an HTTP client of the server; nothing in the
  library loads it. Its one library-side reference is its own test, which moves with it.
- **`iahp:_shared/shell-l0*` and `iahp:_shared/shell_l0.py` (11 files) stay.** It is a *harness rung*,
  declared in `.agents.json` beside `console-l0` and `server-http`, and `iahp:skills/pm/track.md`
  names `shell-l0` as a test-method token. A rung that photographs one app is still a rung.
  Keeping it costs zero edits. (If the operator later wants "everything that only serves the
  app" inside the folder, this is the one item that would move, at a cost of 4 path edits in
  `.agents.json`.)
- **`iahp:_shared/console-*` (22) moves.** Every one drives the console page against the server.
- **`iahp:_shared/server_marker.py` stays.** `project_asks.py` imports it, and `iahp:skills/claim`
  runs `project_asks.py`. See § 0.
- **`iahp:_shared/server_agentstate.py` moves.** Its only importer is
  `iahp:_shared/server_routes/sessions.py`; `rg -uu -l server_agentstate _shared skills claude console desktop`
  returns 6 files, all of them server, console or server-test files.
- **`iahp:_shared/atomic_state.py` moves.** Imported by 6 files, all server modules; no library
  script, skill or doc names it (`rg -uu -n atomic_state _shared skills claude docs/*.md .agents.json justfile setup.sh README.md`).
  This is the second-closest call in the list: it is *named* like a library utility, and it
  behaves like one, but nothing in the library calls it.
- **Tests: the 63 named above move; every other `iahp:_shared/test-*.sh` stays.** The line is
  "does this suite start, drive or assert on the server, the console or the tray?"
- **`.git/iahp-server/` and `.git/iahp-shell/` do not move, and are not renamed.** They are
  runtime state keyed on the git *common* dir, so every worktree shares them:
  `.git/iahp-server/` holds the per-port lock dirs, the registry cache, the outbox and
  `decisions.jsonl`; `.git/iahp-shell/` is the tray app's browser profile, computed by
  `desktop/main.mjs` as git-common-dir + `iahp-shell`. Moving or renaming either orphans live
  state and breaks the running server. `.git/iahp-claims/`, `iahp-parked/`,
  `iahp-pm-coord.md` and `iahp-sendlog.jsonl` are library state and are not touched at all.
- **`docs/` files about the console and the server stay in `docs/`.** They are the repo's
  record, the pre-commit gate resolves citations inside them, and `docs/ACCEPTANCE.md` cites
  them. Their *citations* are updated (section 4G); the files themselves do not move. (Moving them
  under `minion-watch/docs/` is possible — the gate's corpus glob would still reach them —
  but it buys nothing and costs every citation in `docs/ACCEPTANCE.md`.)

---

## 3. What stays in the library, and why

**The library keeps working with `minion-watch/` absent.** Three measurements:

1. `iahp:_shared/provider-dispatch.sh` — the file `ccmix-router` and `claudex` look up at
   `~/.claude/skills/_shared/provider-dispatch.sh` — names the server, the console, the tray
   or the extension **zero** times:
   `rg -n 'server|console|desktop' iahp:_shared/provider-dispatch.sh` → no output.
2. `~/src/dotfiles/bin/claudex` names a `_shared/` path exactly twice, both times
   `provider-dispatch.sh`: `rg -n '_shared/' ~/src/dotfiles/bin/claudex` → 2 lines (56, 407).
   (The looser `rg -n '_shared'` returns 4, because two of them are the function name
   `_claudex_link_shared`.)
3. `setup.sh` names the server, console, tray or extension **zero** times:
   `rg -n 'iahp-server|iahp_server|server_|console|desktop|extension' setup.sh` → only pi's
   unrelated `extensions` lines.

**What the desktop imports from the library** (the allowed direction), and why each stays:

| Library file | Who reaches it | Why it stays |
|---|---|---|
| `iahp:_shared/kb_core.py`, `kb_board.py`, `kb_edit.py` | `server_board.py` imports all three | `iahp:skills/ag/list.py`, `iahp:skills/pm/brief.py`, `iahp:_shared/progress.sh`, `test-kb.sh` and `test-edit.sh` import them too (`rg -uu -l 'import kb_(core\|board\|edit)' _shared skills claude`) |
| `iahp:_shared/server_marker.py` | `server_browser.py`, `server_daemons.py`, `server_routes/projects.py`, `project_asks.py` | `project_asks.py` is the claim skill's command (§ 0) |
| `iahp:_shared/harness-rung.sh`, `harness-rung.mjs` | the launcher sources the first; 7 suite references to the second | the harness is the library's; it is also what refuses a fixture binding port 4247 |
| `iahp:_shared/fixture-root.sh`, `lib.sh`, `tmux-guard.sh`, `worktree-reap.sh`, `project_asks.py` | the server and console suites | library plumbing; `worktree-reap.sh` is `/reap`'s implementation |

**The one thing to say plainly about `iahp:skills/claim`, `iahp:skills/park`, `.iahp/marker.json` and
`/provider`:** none of them needs a running server. `iahp:skills/claim/SKILL.md` runs
`python3 iahp:_shared/project_asks.py brief`, which reads `.iahp/marker.json` off disk and exits 3
when there is no marker — an answer, not a failure. Its `ask` and `status` verbs do talk to a
server, and they already fail with a connection error today when none is running; the move
does not change that. `/provider` and `ccmix-router` go through `provider-dispatch.sh`, which
never touches the server.

---

## 4. Every reference that breaks

### The gate that makes "leave it" impossible

`iahp:skills/skill-manager/scripts/check_refs.py` is the pre-commit citation gate, and
`iahp:_shared/gate-records.sh` ratchets it: a citation whose target does not exist is a **new
finding**, and a new finding refuses the commit. So every citation to a moved path must be
updated **in the same commit as the move**, and the ratchet re-run
(`iahp:_shared/gate-records.sh --ratchet`) with `iahp:_shared/refs-baseline.txt` updated. This is the
single largest cost of the move and it is why § 5 puts reference updates inside each step
rather than after them.

Two facts about the gate that shape the work:

- Its source-assertion family globs `iahp:_shared/test-*.sh` and `iahp:_shared/check*.sh` explicitly
  (`iahp:skills/skill-manager/scripts/check_refs.py`, the `paths = sorted(set(...))` line). Moved
  suites leave that population, so their grep assertions stop being checked until the glob is
  widened — a gate that quietly stops examining 60 suites is the failure the gate exists to
  prevent. Widen the glob in the same commit.
- `run-suites.sh` needs **no** change: it discovers with
  `git ls-files -- '*test*.sh'`, which is path-agnostic. A moved suite is still discovered.

### A. The suites' `$HERE` geometry — the biggest edit surface

The suites resolve both their siblings and the library's helpers from their own directory.
Occurrences across `iahp:_shared/test-server*.sh` and `iahp:_shared/test-console*.sh`, from
`rg -uo -N '\$HERE/[a-zA-Z0-9_.-]+' iahp:_shared/test-server*.sh iahp:_shared/test-console*.sh | sed 's/.*://' | sort | uniq -c | sort -rn`:

| Reference | Count | After the move | Fix |
|---|---|---|---|
| `$HERE/harness-rung.sh` | 44 | library | forwarder |
| `$HERE/fixture-root.sh` | 42 | library | forwarder |
| `$HERE/iahp-server.sh` | 32 | `../server/` | path update |
| `$HERE/..` | 28 | repo root, now two levels up | path update |
| `$HERE/console-dist-current.sh` | 22 | `../console/drivers/` | path update |
| `$HERE/server_routes` | 21 | `../server/server_routes` | path update |
| `$HERE/console-out.sh` | 13 | `../console/drivers/` | path update |
| `$HERE/worktree-reap.sh` | 10 | library | forwarder |
| `$HERE/tmux-guard.sh` | 9 | library | forwarder |
| `$HERE/harness-rung.mjs` | 7 | library | forwarder |
| `$HERE/server_*.py` (4 files) | 11 | `../server/` | path update |
| `$HERE/project_asks.py` | 3 | library | forwarder |
| `$HERE/lib.sh` | 2 | library | forwarder |
| `$HERE/console-*` (4 more) | 8 | `../console/drivers/` | path update |

**Recommended fix: seven one-line forwarder files in `icebox/tests/`** —
`harness-rung.sh`, `harness-rung.mjs`, `fixture-root.sh`, `worktree-reap.sh`,
`tmux-guard.sh`, `project_asks.py`, `lib.sh` — each doing nothing but sourcing or exec'ing the
library original by absolute path resolved from the repo root. That removes 117 of the ~250
references for the price of 7 small files, and it makes the seam visible: "this directory's
suites reach the library's helpers through these files". The alternative — repointing every
reference — is 250 line edits across 60 files, each one a chance to break a suite. The
forwarders are the cheaper, more legible option; a forwarder is not a shim that hides a
dependency, it is a named crossing point.

### B. `.agents.json` — 7 lines, path update

`rg -uu -c '_shared/(iahp-server|console-|test-server)' .agents.json` → 7. They are
`harness.agentServerCommand` (line 57 — it names **both** `iahp:_shared/iahp-server.sh` and
`IAHP_CONSOLE_DIR=<repo>/console`, so a fixture server keeps working only if both halves are
updated), `harness.engineTiers[console-l0]`'s `purpose`, `driver` and `guard` (lines 65, 66,
68), `harness.engineTiers[console-contract].driver` (line 76),
`harness.engineTiers[server-http].driver` (line 84), and one `knownTraps` sentence (line 110).
The `server` key (`port: 4247`) and `harness.reservedPorts` do not change — the operator's
server is still 4247, and the guard that protects it is library code.

### C. `justfile` — 5 live lines, path update

`rg -uu -n '_shared/(iahp-server|iahp_server|console-)|cd console' justfile` → lines 3
(`server :=`), 32 (`--exec 'python3 iahp:_shared/iahp_server.py'`, inside a `launch` recipe that
also watches `_shared` — after the move it would watch a directory the server is no longer
in), 41 and 45 (`cd console`), 52 (`node iahp:_shared/console-capture.mjs`). Two further lines (57,
58) name `iahp:_shared/console-gates.sh`, a script that no longer exists; they are history and stay.
`console-gates` itself needs no change: it calls `iahp:_shared/run-suites.sh`, which stays.

### D. `README.md` — 1 line

Line 55, the start command: `rg -n 'iahp-server' README.md`.

### E. `skills/` — 3 files, path update (prose citations)

`iahp:skills/claim/SKILL.md` (2 lines naming `iahp:_shared/server_daemons.py`),
`iahp:skills/baseline/references/isolation.md` (3 lines naming `server_send.py`, `server_sendlog.py`),
`iahp:skills/setup/check-config.sh` (1 comment line naming `server_config.py`).
Count: `rg -uu -c '<union of moving paths>' skills` → those three files.

### F. `docs/` — the 10 worst, all path updates

Staying files that cite a moving path — **25 files, 351 lines** — from
`rg -uu -c '<union of the moving paths>' skills _shared claude justfile setup.sh .agents.json README.md $(git ls-files docs | rg -v '^docs/captures/')`
with the moving files themselves filtered out (the union is
`iahp:_shared/iahp_server\.py|iahp:_shared/iahp-server\.sh|iahp:_shared/server_[a-z_]+\.py|iahp:_shared/server_routes|iahp:_shared/console-[a-z0-9-]+|iahp:_shared/test-server[a-z0-9-]*\.sh|iahp:_shared/test-console[a-z0-9-]*\.sh`).
Counted without this spec: its own 15 citations of today's paths would make it 26 files and
366 lines, and those 15 are updated in step 5 like any other.

Seventeen of the 25 are not docs (`iahp:_shared/project_asks.py` 5, `justfile` 4,
`iahp:_shared/test-kb.sh` 4, `iahp:_shared/kb_core.py` 4, `.agents.json` 4,
`iahp:skills/baseline/references/isolation.md` 3, `iahp:skills/claim/SKILL.md` 2,
`icebox/_shared/test-mutation-anchor.sh` 2, `icebox/_shared/mutation-anchor.py` 2, and one line each in
`iahp:skills/setup/check-config.sh`, `iahp:_shared/tmux-guard.sh`, `iahp:_shared/test-tmux-isolation.sh`,
`iahp:_shared/test-budget.sh`, `iahp:_shared/refs-baseline.txt`, `iahp:_shared/acceptance-reachability.py`,
`icebox/_shared/NOTES-E16.md`, `README.md`) and are covered by 4A–4E. The eight docs by this count,
worst first, followed by the three that carry only a bare `console/` / `desktop/` /
`extension/` name (a separate count, `rg -uu -c '(^|[^A-Za-z0-9_./-])(console|desktop|extension)/' ...`):

| File | Lines citing a moving path |
|---|---|
| `docs/ACCEPTANCE.md` | 145 |
| `docs/EPICS.md` | 83 |
| `docs/TODO.md` | 33 |
| `docs/e15-server-design.md` | 30 |
| `docs/DESIGN.md` | 9 |
| `docs/ARCHITECTURE.md` | 9 |
| `docs/REQUIREMENTS.md` | 2 (+2 bare `console/`) |
| `docs/NOTABLE_BUG_RESOLUTIONS.md` | 2 |
| `docs/console-audit.md` | 3 (bare `console/`) |
| `docs/PROJECT.md`, `docs/FEATURES.md` | 1 each (bare dir names) |

`docs/EPICS.md` (65), `docs/ACCEPTANCE.md` (21) and `docs/TODO.md` (12) also carry bare
`console/` / `desktop/` / `extension/` path names, from
`rg -uu -c '(^|[^A-Za-z0-9_./-])(console|desktop|extension)/' ...`.

**These are not this spec's to edit** — `docs/ARCHITECTURE.md`, `REQUIREMENTS.md`, `EPICS.md`
and `TODO.md` are pm/architect follow-ups, and the epic text is history that should keep
saying what it said. The rule for the implementer: a citation inside a *live* document gets
the new path; a citation inside a *historical* record (an epic's verdict line, a bug
resolution) is left, because `check_refs.py` already exempts a sentence that says a path was
moved, deleted or renamed.

### G. `docs/captures/**` — 290 files, leave them

`rg -uu -l 'iahp:_shared/server_' docs/captures | wc -l` → 290. These are captured evidence from
past runs, not live documentation. They stay as they are and are not counted as breakage.

### H. Two defaults inside the server that name a directory

Both are path updates, not behaviour changes, and both must land in the same commit as the
move or the operator's server serves nothing:

1. `iahp:_shared/server_routes/console.py` resolves the console as `_repo(req) / "console"` unless
   `IAHP_CONSOLE_DIR` is set. After the move that default points at a directory that is gone.
   Fix: the default becomes the new path (or the launcher exports `IAHP_CONSOLE_DIR`).
2. `iahp:_shared/iahp-server.sh` computes `REPO_ROOT="${IAHP_SERVER_REPO:-$(cd "$HERE/.." && pwd)}"`.
   After the move `$HERE/..` is the desktop folder, not the repo, so the git-common-dir lookup
   and the runtime dir would be wrong. Fix: `../..`, or require `IAHP_SERVER_REPO`.

### I. What does not break

`run-suites.sh` (§ 4, the gate paragraph), `harness-rung.sh` (zero references to the moved
paths), `setup.sh` (§ 3), `claudex` (§ 3), `provider-dispatch.sh` (§ 3), `.git/iahp-server/`
and `.git/iahp-shell/` (§ 2), and every `docs/captures/` file.

---

## 5. Move order

Each step is one commit, and each commit carries **its own** reference updates and its own
gate re-ratchet — a commit that leaves a dangling citation is refused, so "move now, fix
references later" is not available.

**Step 1 — the tray archive.** `desktop/` → `icebox/tray.archive/`; create the empty
`tray/`.
*Check:* `git ls-files icebox/tray.archive | wc -l` → 19, and
`rg -uu 'iahp-server' tray` → no output (E33.2's own check). Port 4247 is not
touched: nothing in this step starts or stops a server.

**Step 2 — the server.** `iahp_server.py`, `iahp-server.sh`, the 19 `server_*.py`,
`server_routes/`, `atomic_state.py` → `icebox/server/`. In the same commit: the two
defaults in section 4H; `sys.path` gains the library directory so `kb_*` and `server_marker` still
import; `justfile`'s `server` and `launch`; `.agents.json`'s `agentServerCommand`.
*Check:* the operator restarts their own server
(`IAHP_OPERATOR_SERVER=1 IAHP_SERVER_PORT=4247 bash icebox/server/iahp-server.sh start`)
and `curl -s -m 2 http://127.0.0.1:4247/health` answers 200 with a pid that matches
`... status`.

**Step 3 — the console, its drivers, the extension.** `console/` →
`icebox/console/`; `iahp:_shared/console-*` → `icebox/console/drivers/`; `extension/` →
`icebox/extension/`. In the same commit: the `server_routes/console.py` default if it
was not already done, `justfile`'s `console-build` / `console-watch` / `console-capture`, and
`.agents.json`'s `console-l0` driver and guard.
*Check:* `just console-build` succeeds and the page loads at `/` and `/app/` from the new
location.

**Step 4 — the suites.** The 63 files of § 2 → `icebox/tests/`, plus the seven
forwarders of section 4A, plus the remaining `$HERE` path updates.
*Check:* `bash iahp:_shared/run-suites.sh` reports the same number of suites as before the step
(the runner discovers by `git ls-files -- '*test*.sh'`, so the count is the honest measure
that nothing stopped running), and the widened `check_refs.py` glob still examines them.

**Step 5 — the references and the ratchet.** The docs and skills citations of sections 4E and 4F,
`README.md`, `iahp:_shared/refs-baseline.txt`, and `gate-records.sh --ratchet`.
*Check:* `rg -uu '<union of old paths>' skills _shared claude console desktop extension docs justfile setup.sh .agents.json README.md`
finds nothing outside `docs/captures/` and the historical records, and the pre-commit gate is
green without `--no-verify`.

---

## 6. What this spec does not decide

- **Any behaviour change.** No route changes, no port changes, no new features, no renames of
  runtime state. The two defaults named in section 4H are path corrections.
- **Whether `server_marker.py` should be renamed** now that it lives in the library under a
  server name. That is a follow-up, and it is not a move.
- **Whether `shell-l0` should move later** (§ 2), or whether the server's design docs should
  move under `minion-watch/docs/` (§ 2).
- **E33's fresh tray app** — what it looks like, and E33.4's per-provider login, which is
  `/architect`'s separate call.
- **Whether `minion-watch/` should ever become its own repository.** The operator said
  "within iahp"; one repo, one boundary.
- **Edits to `docs/ARCHITECTURE.md`, `docs/REQUIREMENTS.md`, `docs/EPICS.md` and
  `docs/TODO.md`** — those are pm/architect follow-ups after this spec lands.
