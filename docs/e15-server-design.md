# E15.1 — Local Server: Architecture Decisions

Scope: the shape of the persistent local process whose first feature is its own
configuration and project registry. No implementation code here.

Authority is `docs/EPICS.md` § E15 and `AGENTS.md`; where this document and those
disagree, they win. Every decision below names what it was chosen over, because the
epic's give-up condition for E15.1 is a *drift* ("3 passes where configuration has
migrated into a database") and a decision without a rejected alternative does not
resist drift.

Measured on this machine 2026-10-03 while writing this; the epic's own figures are
older and have moved (§ Verification).

---

## 1. Language / runtime

**Decision: the Python standard library only — `http.server.ThreadingHTTPServer` plus
`BaseHTTPRequestHandler` and `json` — written to a 3.9 syntax floor. No third-party
package, no virtualenv, no dependency manifest.**

Chosen over Flask, FastAPI + uvicorn, and Starlette.

The constraint that decides it: this library is consumed by other projects **by
symlink or submodule**, so a dependency is not paid once here — it is paid by every
consumer, who must now provision an interpreter environment before an iahp skill will
run. There is **no dependency manifest of any kind** in this repo — no
`requirements.txt`, `pyproject.toml`, `setup.py` or `Pipfile` — which is not an
oversight but the current contract, and stdlib-only is how that contract stays true.

**The honest version of "stdlib-only", because it is not absolute here.** Three
third-party packages do appear: `openpyxl` (`canadian-accountant/scripts/build_workbook.py`),
`markdown` + `weasyprint` (`patent-lawyer/scripts/markdown_to_pdf.py`), and pyobjc
(`_shared/native_ax.py`, bare module-level). Every one of them is in a **leaf domain
tool that is optional** — a skill you either invoke or never touch. **None is in shared
coordination machinery.** And the cost is visible: `markdown_to_pdf.py:40` tells the user
to run `./scripts/install.sh`, **a file that does not exist in the repo** — a dependency
whose install path rotted. The server is shared coordination machinery that E15.2–E15.9
all build on, so it takes the stricter rule, not the leaf-tool one.

**Version floor: write to 3.9 syntax, not to 3.14.** This matters and is easy to get
wrong. The repo **declares no floor anywhere** — no `python_requires`, nothing in
`setup.sh` or the docs — and its effective floor is ~3.7 (f-strings throughout; the one
file using builtin generics guards them with `from __future__ import annotations`). More
pointedly, `claude/hooks/message-display-paths.py` hardcodes `#!/usr/bin/python3`, the
**system** interpreter, which on macOS trails the one on `PATH`. 3.14.3 is what is
installed here today, but a consumer reaching this library by submodule may have older.
`http.server`, `json`, `hashlib` and `os.replace` are all ancient, so the server costs
nothing by staying at a 3.9 floor and gains portability. Shebang
`#!/usr/bin/env python3`, matching every file here but that one hook.

**What stdlib-only actually costs, stated so it is not discovered later:**

- *No routing layer.* A dispatch table of `(method, compiled path regex) -> handler`
  is tens of lines. Accepted.
- *Thread per request, no async.* At this scale — one user, one phone client in
  E15.9 — irrelevant. The one thing it must buy is that `GET /health` answers 200
  while a rescan is in flight, which is why it is `ThreadingHTTPServer` and not
  `HTTPServer`.
- *`http.server` is explicitly not a hardened server.* This is the real cost and it
  is bounded here by binding **loopback only** (§ 5). It becomes a genuine problem at
  **E15.8**, which exposes the server remotely through freeloadr. Record now: E15.8
  must terminate TLS and authentication **in the tunnel**, not by hardening
  `BaseHTTPRequestHandler`. If E15.8 cannot, the honest answer there is a dependency
  or a different server — taken at E15.8, with E15.8's evidence, not pre-emptively here.
- *No schema validation library.* Hand-written validation of five endpoints' bodies.
  Accepted, and it keeps the error vocabulary explicit (§ 5).

POSIX `sh` stays the language of the *start/stop wrapper* (§ 6), matching
`_shared/*.sh`; Python is the language of the server itself.

**What would break stdlib-only:** needing WebSockets (E15.4's live session view may
want them), or needing TLS termination in-process. Neither is in E15.1. If E15.4
wants a push channel, server-sent events are stdlib and should be tried before a
dependency is admitted.

---

## 2. Where the code lives

**Decision: flat files in `_shared/`, no new directory.**

```
_shared/iahp_server.py       the HTTP layer: dispatch table, handlers, bind, pidfile
_shared/server_config.py     resolve + reload + write the config overlay
_shared/server_registry.py   discovery, footprints, watermark, inventory cache
_shared/iahp-server.sh       start / stop / status wrapper (the only user entry point)
_shared/test-server.sh       the suite
```

Chosen over a new top-level `server/` directory, and over `_shared/server/`.

The repo's convention, read off the tree rather than asserted: a **top-level directory
is a skill and carries a `SKILL.md`** — 73 of the 77 do, and the only four that do not
are `_shared/`, `claude/`, `docs/` and `synced/`, none of them a persona. `_shared/` is
the non-skill machinery, with `test-*.sh` siblings beside the code they test. The server
is not a skill persona: nothing loads it to adopt a voice. So a top-level `server/` would
either need a `SKILL.md` it has no content for, or would be the fifth exception to a rule
with four.

**Flat rather than `_shared/server/`, and the precedent cuts both ways — stated because
an earlier draft of this document got it wrong.** `_shared/` is *not* purely flat: it
holds `fleet/` and `git-hooks/` alongside its 22 `.sh`, 10 `.md` and 4 `.py` files. So a
subdirectory for a cohesive subsystem **is** precedented, and `run-suites.sh` finds suites
at any depth, so nothing breaks either way. Flat wins on the narrower ground that the four
existing `_shared/*.py` files are themselves a cohesive subsystem — `native_ax.py`,
`app_profiles.py`, `supervisor.py` and `browser-resolve.py` are one native-app driving
stack — and they stayed flat. Four well-named files do not need a directory. This is a
weak preference, not a load-bearing decision: reverse it freely if the file count grows.

Two details the layout is actually buying:

- **File naming is already split by role in `_shared/`.** Hyphens for things you
  execute (`browser-resolve.py`, `worktree-reap.sh`), underscores for things you
  import (`app_profiles.py`, `native_ax.py`, `supervisor.py`). The server's modules
  are imported, so they are underscored; its wrapper is executed, so it is hyphenated.
- **The suite wires itself up — but only if it is a shell file.**
  `_shared/run-suites.sh` discovers suites with `git ls-files -- '*test*.sh'`, so a
  tracked `_shared/test-server.sh` joins the canonical run with no registration step,
  and is thereby protected from the `find`-descends-into-`.claude/worktrees/` defect
  that script's header records (18 suites counted as 36 on 2026-10-03). **That glob
  misses every Python test file in the repo** — `_shared/browser-resolve.test.py`,
  `canadian-accountant/scripts/test_build_workbook.py` and
  `park/scripts/test_render_transcript.py` are all invoked by hand and are in no
  canonical run. So the server's suite is a `.sh` that shells into Python, never a
  bare `test_server.py`; see T4.

**The constraint on this that E15.2 imposes, and it is a real one.** `kb/edit.py`
does `import board as B` — a *flat* import. `kb/` is not a Python package and has no
`__init__.py`. So the server must reach those modules by putting `<repo>/kb` on
`sys.path` and importing `board` / `edit` by their bare names. It must **not** try
`from kb import board`: that fails on `edit.py`'s own import line, and making it work
means converting `kb/` into a package — which is exactly the rewrite E15.2 forbids
("reuse `kb/board.py` and `kb/edit.py` unchanged; do not reimplement either").
`board.load(repo=None)` already accepts an arbitrary repo path, so it is already
multi-project capable and needs nothing.

---

## 3. The config / state split

**This is the decision the give-up condition is about, so it is stated as a rule with
a test rather than as a location.**

**Decision: the server's configuration is one key, `server`, inside the two files
`AGENTS.md` already defines — `.agents.json` (committed) and `.agents.local.json`
(gitignored, machine-local, overlays key by key) — in the iahp library repo. The key
is split into a hand-written half and a server-written half, and the server may write
only the second.**

```
.agents.json          → "server": { "port": 4247, "staleAfterSeconds": 3600 }
                        machine-independent defaults. Committed. Diffable in git.
                        The server NEVER writes this file.

.agents.local.json    → "server": {
                            "apocrypha":  "/Users/<me>/src/apocrypha",   ─┐ hand-written
                            "scanRoots":  ["/Users/<me>/src"],            │ half:
                            "managed":    ["/Users/<me>/src/foo"],        │ server never
                            "port":       4247,                          ─┘ writes these
                            "registry":   { ... },                       ─┐ server-written
                            "forgotten":  { ... }                        ─┘ half (§4, §7)
                        }
```

No new dotfile. No new directory. `AGENTS.md § Per-Project Configuration` bans both
in terms ("Not a new dotfile. Not a new directory"), and `.agents.local.json` is the
named precedent for exactly this content: "machine-local runtime state. Overlays
`.agents.json` key by key." It is already in `.gitignore`.

**Why the machine paths land in the local file and not the committed one:** they are
machine facts. `apocrypha` and `scanRoots` are absolute paths that are wrong on any
other machine, and committing them would leak the shape of this machine into a
library that gets pushed to a public mirror. The split is not a convenience; it is the
reason `.agents.local.json` exists.

**Why not `~/.iahp/config.json` or `~/Library/Application Support/`:** `AGENTS.md`
forbids it directly — "not a user-level path, for anything that names a project",
because the projects here are worked by several models at once and none can read
another's user-level state. The config names projects. It is therefore project state.

**The three rules that keep this from becoming a database. These are the give-up
condition's actual defences:**

1. **The file is the source of truth on every request, not at startup.** Each request
   `stat()`s both config files and reloads when mtime-ns or size changed. A hand edit
   with `$EDITOR` takes effect with **no API call at all**. The process therefore
   genuinely reloads config rather than owning it — which is the epic's wording.
2. **An edit through the API writes the file, then re-reads it, and the response is
   rendered from the re-read.** Never from the in-memory object that was just
   mutated. This makes the round-trip proof structural rather than a test somebody
   remembers to write: if the write silently failed, `PATCH` cannot return a success
   body, because it has nothing to render one from.
3. **The hand-written half and the server-written half are different keys, and the
   writer is restricted to the second.** `registry` and `forgotten` are generated;
   `apocrypha`, `scanRoots`, `managed`, `port` are the user's. A code path that writes
   a user key is a bug with a name.

**One simplification that is deliberately *not* taken:** `apocrypha` does not need a
new config field at all — `_shared/apocrypha.sh` already reads
`APOCRYPHA_DIR` with a default of `$HOME/src/apocrypha`. So the config field's job is
to *supply that environment variable* to anything the server shells out to, not to
start a second, competing source of truth about where apocrypha is. A server that
answered a different location than `apocrypha.sh` would be the `kb` second-parser
defect in a new place.

**How the file is read and written, assembled from precedents rather than invented —
and this turns out to be the most reusable thing E15.1 produces.**

*Reading.* Exactly one place in the repo merges both files:
`_shared/browser-resolve.py:157-166` `load(repo)`, which iterates
`('.agents.json', '.agents.local.json')` and shallow-merges one level per sub-key
(`cfg[k] = {**cfg.get(k, {}), **v}`). It is scoped to the `browser` key and is not
importable as a general helper. Every other reader re-implements its own and most read
only the committed file — `_shared/default-branch.sh:27-39` reads `landing.*` and
**ignores `.agents.local.json` entirely**, `_shared/lib.sh:22-34` `get_field()` extracts
one key, `_shared/check-requirement-coverage.sh` inlines two more `json.load` blocks. So
§ 3's loader should be `browser-resolve.py`'s merge generalised off the `browser` key, not
a fifth implementation.

*Writing.* **There is no safe writer in the repo at all.** The only script that writes
either file is `setup/check-config.sh`, a repair tool rather than a library — and the
"preserve every other key" rule is **declared in prose and left to the agent to perform
by hand**: `yolo/SKILL.md:35-37`, `rwc/SKILL.md:33-37` ("One `.agents.json` write; never
touch other keys") and `park/SKILL.md:220` ("never rewrite that file, other skills own
other keys") all state the obligation and none implements it. A hand-performed invariant
across three skills and 45 possible concurrent checkouts is the clobber waiting to happen.
So the server's writer is the **first implemented** one, and T1 should be written for
other callers to adopt.

Its four parts are each lifted from something that already works here:

- *Re-read before write*, so a concurrent change to a key you do not own is not lost —
  `_shared/app_profiles.py:74-87` `save_profile()`, whose comment is exactly this case
  ("concurrent learning about a DIFFERENT app isn't clobbered").
- *Digest guard and refuse* — `kb/edit.py`'s `digest()` / `Stale` / `os.replace`
  contract, which exists because 45 worktrees of one repo can all edit one file. The
  refusal precedent is in the config file's own history:
  `setup/check-config.sh:156-166` computes `clash = [k for k in new if k in cur and
  cur[k] != new[k]]`, prints `CONFLICT` and **leaves the file alone** rather than
  guessing. That is the behaviour `PATCH` returns 409 for.
- *Atomic replace* — `path + '.tmp'` then `os.replace`, as in `kb/edit.py:42-51` and
  `_shared/supervisor.py:58-62`.
- *An exclusive lock around the read-modify-write* — `fcntl.flock(fh, LOCK_EX)`, already
  used in `claude/hooks/message-display-paths.py:51,257`. The digest guard catches a
  *slow* concurrent edit; the lock closes the read-then-write race between two server
  threads.

**One compatibility check this design owes `setup/check-config.sh`.** That script
already classifies keys as machine-local and **migrates them out of the committed file**:
`STATE = {'state','checkpoint','tasks'}` per skill key, and
`TOP = {'yolo','wordBudget','noFocusSteal'}` at top level. `server.registry` and
`server.forgotten` are machine state by the same logic, so either those names are added to
its `STATE` set, or a `server` block that lands in `.agents.json` by mistake stays there
and becomes committed machine paths — the leak § 3 exists to prevent. **This is a
one-line coordination point with `setup/check-config.sh`, and it is easy to miss;** it is
called out in T1.

**This was not reached by inventing a dotfile, so there is no blocker to report
here.** The one place it came close: the *inventory cache* is 68+ entries of
generated data living in a file a human edits, which is an argument for a separate
cache file. It is rejected in § 7 and the reason is given there.

---

## 4. Where the `forget` watermark lives

**Decision: `.agents.local.json` → `server.forgotten`, keyed by the project's
canonical git common dir, holding `{ "at": <epoch>, "watermark": <mtime_ns or null> }`.
It is state, it is persisted, and persisting it does not violate the epic's ban.**

Chosen over (a) a marker file written into the forgotten repo's own git common dir,
in the idiom of `iahp-parked` and `iahp-land-lock`, and (b) not persisting it at all.

**Reading the ban precisely, because this is where the brief asked for care.** The
epic bans "a status field in the server's own database", and the sentence before it
says what that means: "Any **liveness** answer this server gives must come from the
thing itself (`tmux has-session`, `kill -0`, the worktree's git state), never from a
cached record of it." The defect is a **cached derivation** — a stored answer to a
question the machine can be asked right now, which is how `amux-rs workers list`
reported `running: true` for a pane that died at launch.

A forget watermark is the opposite shape. It is **not derivable from the machine at
all**: it is the record of a human decision, plus the instant that decision was taken.
Nothing on disk can be interrogated to recover "the user chose to stop seeing this
repo." And it is an **input** to a derivation, not the output of one: the registration
predicate re-derives membership from live footprints on every scan and uses the
watermark only as the floor. So it falls on the config/intent side, not the cached
liveness side. The epic also requires it to survive ("the config round-trips through a
restart unchanged", and the met-when is "a forgotten repo survives two rescans still
forgotten") — which is only possible if it is on disk.

The test to apply to anything else that wants to be stored: **can the machine be asked
this question directly?** If yes, do not store the answer. `reachable`, `alive`,
`has a claim`, `is parked` — all yes, so none of them are ever stored (§ 7). `the user
pressed forget` — no. So it is stored.

**What re-reads it:** the registration predicate inside the rescan, and nothing else.
`GET /projects` does not consult it, because a forgotten project is simply not in
`registry`.

```
newest(project) = max over, in nanoseconds:
    mtime_ns(<common>/iahp-claims)              the dir itself — mkdir of a claim bumps it
    mtime_ns(<common>/iahp-claims/<id>)         each claim, for a re-claim inside one dir
    parked_at from each <common>/worktrees/*/iahp-parked   content, not mtime
    mtime_ns(<common>/iahp-pm-coord.md)
    mtime_ns(<common>/iahp-land-lock/pid)

register(project) iff  key not in forgotten
                    or forgotten[key].watermark is null
                    or newest(project) > forgotten[key].watermark

on re-registration: delete forgotten[key]   — a stale floor must not re-suppress later
```

Four details that are the difference between this and the theatre the epic names
("forget, then the next scan sees the same old claim store and re-adds it"):

- **Nanoseconds, not seconds.** `st_mtime_ns`, and APFS stores it. With
  whole-second resolution, a claim created in the same second as the forget gives
  `newest == watermark`, which is not `>`, so the repo stays wrongly forgotten — and
  the symmetric fix, using `>=`, re-registers instantly and reproduces the theatre
  exactly.
- **`parked_at` is read from the marker's contents, not its mtime.** `park-marker.sh`
  writes `parked_at=<epoch>` into the file, and `park_marker_write` overwrites the
  marker wholesale on a second park — so the content is the authority the library
  already publishes.
- **An unreachable repo at forget time gets `watermark: null`,** meaning
  re-register on any footprint, because no floor could be computed. Said out loud
  rather than left to be a `None` comparison crash.
- **`iahp-land-lock` is transient** — `_shared/land-from-worktree.sh` creates it for
  the duration of a landing and removes it. So it is a poor *registration* signal
  (usually absent) and a good *watermark* signal (when present, something just ran).
  It is in the `max` for that reason and must not be in a "does this repo count"
  presence test on its own.

**Why not a marker in the target repo's common dir,** which is the more idiomatic
location for everything else here: forget is "the server's opinion about what to
show", and the epic is explicit that it "removes the repo from the listing and nothing
else". Writing a file into another repo on a *display* action is the overreach that
warning is about. It also cannot work: a repo that is offline or unreachable is
precisely the case that must still be forgettable, and you cannot write to it.

---

## 5. The HTTP surface for E15.1

Bind **`127.0.0.1` only**, default port **4247**, port from config. Loopback is what
bounds the `http.server` hardening gap (§ 1); E15.8 owns any wider exposure.

All responses are `application/json`. Errors are
`{"error": "<code>", "detail": "<sentence>"}` with a **closed, declared code set** —
`bad_request`, `stale_config`, `no_such_project`, `not_a_repo`, `scan_in_progress`,
`write_failed`. Declared once because `_shared/worktree-reap.sh` already paid for this
lesson: its `REAP_CODES` list exists because consumers were routing on the *human
sentence*, so rewording a reason silently changed a caller's behaviour. Clients route
on `error`; `detail` is for a human and may be reworded freely.

### `GET /health`
200. Reads no registry and runs no scan, so it answers during a rescan.
```json
{"ok": true, "pid": 12345, "started_at": 1759500000, "uptime_s": 420,
 "config_mtime_ns": 1759500000123456789, "registry_taken_at": 1759499000}
```

### `GET /config`
200. The **resolved overlay**, plus where each key came from.
```json
{"config": {"port": 4247, "apocrypha": "/Users/me/src/apocrypha",
            "scanRoots": ["/Users/me/src"], "managed": [], "staleAfterSeconds": 3600},
 "sources": {"port": ".agents.json", "apocrypha": ".agents.local.json",
             "scanRoots": ".agents.local.json"},
 "paths": {"committed": "/abs/.agents.json", "local": "/abs/.agents.local.json"},
 "digest": "sha256:…"}
```
`sources` is not decoration: the overlay has two layers, and "why is my scan root
being ignored" is unanswerable without it. `digest` is the token for `PATCH`.

### `POST /config/reload`
200 `{"reloaded": true, "changed": ["scanRoots"], "digest": "sha256:…"}`.
Mostly redundant — every request already reloads on an mtime change — and kept because
it is the endpoint that *proves* reload without a restart.

### `PATCH /config`
Writes the **file**. Body carries only hand-written keys and the digest it read:
```json
{"digest": "sha256:…", "set": {"scanRoots": ["/Users/me/src", "/Users/me/work"]}}
```
- 200 → the same body shape as `GET /config`, **rendered from a fresh read of the file.**
- 409 `stale_config` → the file changed underneath; nothing was written.
- 400 `bad_request` → a key outside the hand-written half (`registry`, `forgotten`), or
  a `scanRoots` entry that is not an existing directory.
- 500 `write_failed` → the write did not land. There is no in-memory fallback: per the
  epic, "expose an edit that writes the file, or do not expose one."

### `POST /rescan`
Optional body `{"roots": [...]}` to scan a subset. 200 on completion:
```json
{"taken_at": 1759500100, "duration_ms": 2100, "roots": ["/Users/me/src"],
 "counted": {"repos": 68, "checkouts": 391},
 "registered": ["/Users/me/src/foo/.git"], "retained_unreachable": ["/Users/me/src/old/.git"],
 "skipped_forgotten": ["/Users/me/src/bar/.git"]}
```
409 `scan_in_progress` with the running scan's `started_at` if one is already running —
refused, not queued, because two concurrent writers of `registry` is the clobber this
design spends § 3 avoiding.

### `GET /projects`
200. Never scans.
```json
{"taken_at": 1759500100, "stale": false, "projects": [
  {"key": "/Users/me/src/foo/.git", "path": "/Users/me/src/foo", "name": "foo",
   "apocrypha_key": "foo", "registered_by": ["claims", "park"],
   "first_seen": 1759400000, "last_seen": 1759500100,
   "footprint_newest_ns": 1759499000123456789,
   "checkouts": 6, "reachable": true, "declared": false}]}
```
`reachable` is computed **live, per request** — it is a liveness answer, so it is never
read from `registry`. `stale` reports `now - taken_at > staleAfterSeconds`; it
**reports** and does not trigger a scan, because the epic's whole bound is that "a scan
that walks everything on every request is a scan that gets disabled."

### `GET /projects/<key>`
200, one project, the same object. 404 `no_such_project`. `<key>` is URL-encoded.

### `POST /projects/<key>/forget`
200 `{"forgotten": true, "key": "...", "watermark_ns": 1759499000123456789}`.
Writes `.agents.local.json`. Removes the entry from `registry` and **nothing else**.
404 `no_such_project`. 400 `bad_request` on a `declared` (user-pinned) project — the
user's own declaration is not something a display action overrides; editing `managed`
is how you drop one.

### `DELETE /projects/<key>/forget`
200 `{"forgotten": false, "key": "..."}`. **An addition beyond the brief's five, and
flagged as one so it can be cut.** Without it, the only route back from a mis-aimed
forget is to make a new agent footprint in the repo, and the config file is already the
documented escape hatch — so this exposes an undo the file already has, on the write
path that is already built. Cheap; cut it if the surface must stay at five.

---

## 6. Surviving a terminal closing, on macOS, installing nothing

**Decision: `setsid`-equivalent detachment —
`subprocess.Popen(..., start_new_session=True, stdout=DEVNULL, stderr=<logfile>)` —
driven by `_shared/iahp-server.sh start`. launchd is the documented upgrade path, not
the E15.1 answer.**

Chosen over a launchd `LaunchAgent`, and over a bare `&` background job.

`&` alone is wrong and is the thing being fixed: the job stays in the terminal's
process group and session, so it takes the `SIGHUP` when the terminal closes.
`start_new_session=True` is `setsid(2)` — new session, no controlling terminal, nothing
to hang up. This is not a new idea in this repo: `_shared/native_ax.py` already
detaches `_shared/supervisor.py` with exactly
`Popen([...], stdout=DEVNULL, stderr=DEVNULL, start_new_session=True)` for a
long-lived background watcher. Reusing a pattern that already works here costs nothing
and is stdlib.

**Why not launchd, given `launchctl` is present (checked) and E11 already chose it.**
Both halves of that sentence matter, so the answer is a boundary rather than a
rejection:

- E11.1/E11.2 chose "one launchd agent per project running `claudex`", definition in
  the repo and trigger **installed-not-committed**. That is a *scheduled one-shot run*.
  E15.1 is a *persistent process*, and the brief's constraint is explicit: survive a
  terminal closing **without installing anything**. `launchctl bootstrap` of a plist
  written into `~/Library/LaunchAgents/` is an install, and it is an install into a
  **user-level path** — which `AGENTS.md` forbids "for anything that names a project",
  and this plist would name scan roots and apocrypha's path.
- `docs/TODO.md` § `T-SCHED-AUTH` already records the measured downside: "launchd fires
  reliably but leaves output in a log nobody reads."
- **launchd is not a missing tool, so this is not a finding** — it is an available
  option declined on the no-install and no-user-path rules.

**What `setup.sh` does, concretely, and it is one function-shaped addition.**
`setup.sh` installs nothing today — no pip, npm or brew, no launchd, no cron, no PATH
edit — and it already does the two things the server needs, so both are copied rather than
designed:

1. **Symlink the wrapper onto `PATH`, exactly as `kb` is.** `link_kb()`
   (`setup.sh:171-193`) does `mkdir -p ~/.local/bin` and symlinks `kb/kb.py` →
   `~/.local/bin/kb`, **refusing to touch a non-symlink already there** and only noting
   it if `~/.local/bin` is not on `PATH`. A `link_server()` of the same shape points
   `~/.local/bin/iahp-server` at `_shared/iahp-server.sh`. Teardown uses `unlink`, never
   `rm`, which is what `verify_skills_link()` and `verify_grok_rules_link()` already do
   and what this repo's `CLAUDE.md` requires.
2. **Nothing else.** No plist, no autostart, and **`setup.sh` must not start the
   server** — it is idempotent configuration, and a setup script that launches a daemon
   cannot be re-run safely. Starting is `iahp-server.sh start`, called by whoever wants
   the server.

The precedent for the runtime dir is in the same file: `verify_commit_msg_hook()`
(`setup.sh:215-233`) writes a machine-local file into `$(git rev-parse --git-dir)/hooks/`
and deliberately does **not** set `core.hooksPath`, because that would claim the whole
directory. Writing into the git dir without claiming it is exactly what
`<common>/iahp-server/` does.

**State what detachment does not buy, because launchd would have:** no restart on
crash (`KeepAlive`), and no start at login. So the server does **not** survive a reboot.
The mitigation is that starting is idempotent and cheap, in the shape
`_shared/browser-resolve.py --ensure` already established: `iahp-server.sh start`
checks the pidfile, `kill -0`s the pid, curls `/health`, and no-ops if it answers. Any
caller can call it unconditionally. If the 14-day usage gate shows the server is
actually used, a launchd plist becomes worth its install cost — and E11.2's
installed-not-committed doctrine already says how to add one.

**Pidfile and runtime dir: `<git-common-dir>/iahp-server/`, holding `pid` and `log`.**
Chosen over `/tmp` and over a repo dotfile. The common dir is already where this library
puts cross-worktree runtime state — `iahp-claims` (`claim/claim.sh`), `iahp-land-lock`
(`_shared/land-from-worktree.sh`), apocrypha's own fallback — it is shared by every
linked worktree so one checkout's server is every checkout's server, it survives a
worktree reap (`_shared/durability-ladder.md`), and it is never committed because it is
inside `.git/`. `/tmp` is rejected for the pid because it is cleared unpredictably and
two iahp checkouts would collide on one path.

**Single-instance by atomic `mkdir`,** copying `iahp-land-lock` exactly: `mkdir
<common>/iahp-server/lock` succeeds for one racer, pid written inside. A lock whose pid
fails `kill -0` is stale and is cleared — re-reading the machine, which is the doctrine,
rather than trusting the lock's existence.

**How the restart proof is taken, and it is not the server's word:**

```
curl /health                                   → 200, note pid P
curl -X PATCH /config  -d '{"set":{...}}'      → 200
kill -9 P                                      ← SIGKILL: no shutdown hook can run
_shared/iahp-server.sh start                   → new pid P'
curl /health                                   → 200, pid P' != P
curl /config                                   → the PATCHed value is present
```

`kill -9` rather than `kill` on purpose: a `SIGTERM` handler that flushes state to disk
would let a server that keeps config in memory pass this test, which is the exact defect
the epic is guarding. And the config value is additionally confirmed with
`cat .agents.local.json` — a different path than the one that wrote it, and a different
path than the one reporting it. The epic's wording is "proven by killing the process and
re-reading, not by the server reporting that it saved."

---

## 7. Bounded discovery and the inventory

**Decision: a two-level scan — glob one directory deep for repos, then
`git worktree list --porcelain` per repo — cached in
`.agents.local.json → server.registry`, invalidated only by `POST /rescan`, and a
union-merge on every rescan so nothing offline is ever dropped.**

Chosen over a recursive `find`, over re-scanning on each `GET /projects`, and over a
separate cache file.

**Bounded, with the cost measured rather than assumed.** `_shared/worktree-reap.sh`
already establishes the shape: `targets=("$root"/*/)` — one level of globbing, then
`git worktree list --porcelain`. No recursive filesystem walk, so the cost is a function
of repo count, not of tree size. Measured here 2026-10-03 on `~/src`: the git half of a
full scan is **1.24 s** over 68 repos; with footprint `stat`s a full rescan lands around
**2 s**. That is fine for an explicit action and unacceptable per request — which is the
epic's bound, now with a number behind it.

**One instrument rule, and it is a bug already paid for in this repo.** Every git call
in the scan sets `GIT_OPTIONAL_LOCKS=0`, and the scan **never runs `git status`**.
`_shared/worktree-reap.sh`'s header records why: `git status` opportunistically rewrites
the index, so *inspecting* a worktree updated its mtime, and once a recency rule read
that mtime the act of looking made every checkout look freshly touched — "first run
reapable, second run kept, forever." This design reads footprint mtimes as its
registration and watermark signal (§ 4), so it is the same defect waiting in the same
place. The instrument must not disturb what it measures.

**Keying.** The registry key is the **resolved absolute git common dir**, which is
unique per repo and stable across checkouts. It is deliberately **not**
`apocrypha_repo_key()`: that function derives from `basename`, so `~/src/foo` and
`~/work/foo` both key as `foo` and would collide in a machine-wide registry.
`apocrypha_key` is carried as a *field* so a project can be joined to its apocrypha
entry (E15.7), but it is not the identity. This is a latent collision in
`_shared/apocrypha.sh` itself and is recorded in § Verification rather than fixed here.

**Registration is by footprint, never by agents reporting in.** A candidate registers
if its common dir holds `iahp-claims/`, `iahp-pm-coord.md`, or any
`worktrees/*/iahp-parked` — all four names verified present in code
(`claim/claim.sh:93`, `pm/SKILL.md:106`, `park-marker.sh`,
`_shared/land-from-worktree.sh:421`). No endpoint exists for an agent to announce
itself, and that absence is the design: `claim/SKILL.md` forbids making a claiming path
depend on an optional tool, and an agent that must call the server is a server that is
no longer optional.

**Invalidation is exactly one event.** `POST /rescan` rewrites `registry` and
`taken_at`. `GET /projects` never scans. `stale` is reported from
`now - taken_at > staleAfterSeconds` and triggers nothing — an auto-rescan behind a
read is how the 2-second cost gets attached to a request and the feature gets switched
off. "Last taken" is `taken_at`, returned by both `/health` and `/projects`.

**How an offline project cannot be dropped — three independent nets, because this is a
data-loss-shaped failure:**

1. **A rescan is a union, not a replace.** `registry` after a scan is
   `existing ∪ discovered`; `last_seen` advances only for the discovered. An entry that
   was not found this time keeps its record untouched.
2. **Unreachability is answered live, never stored.** `reachable` is computed per
   request from the machine (does the common dir resolve, does `git -C` answer). So an
   unmounted volume shows `reachable: false` and keeps every other field — and there is
   no stored `reachable` to go stale, which is the `amux-rs workers list` defect.
3. **`config.managed` entries are `declared: true` and are never removable by a scan,**
   and `POST .../forget` refuses them. A project the user named by hand outranks
   anything discovery concludes.

Removal has exactly two paths: an explicit `forget`, and a human editing the file.

**Why not a separate cache file, which is the one real argument against § 3.** 68
registry entries — 391 checkouts summarised — is generated bulk sitting in a file a
human hand-edits, and separating them would keep the hand-edited file small. Rejected
because `AGENTS.md` bans the new dotfile it would need, names `.agents.local.json` as
the home for "machine-local runtime **state**", and the repo already does exactly this
(`.agents.json` holds `pm.init`, and the documented example holds `forge.state`). The
legibility cost is paid instead by the key split in § 3 and by the atomic
digest-guarded write: the server touches `server.registry` and `server.forgotten` and
provably nothing else.

---

## Verification — what was checked on the machine, and what moved

Checked 2026-10-03 in this worktree.

| Epic / brief asserts | On disk |
|---|---|
| 63 git repos at top level of `~/src` | **68.** Drifted +5. |
| 182 checkouts counting worktrees | **391.** More than double. |
| Footprints `iahp-claims/`, `iahp-pm-coord.md`, `iahp-land-lock`, `iahp-parked` | All four present in code, paths cited in § 7. |
| `_shared/worktree-reap.sh --porcelain` is a machine interface | Confirmed: `<repo>\t<verdict>\t<branch>\t<code>\t<reason>`, with a declared `REAP_CODES` set. |
| `kb/board.py`, `kb/edit.py` reusable unchanged | Confirmed, with the flat-import constraint in § 2. `board.load(repo)` already takes a path. |
| E13.1 landed | Confirmed (commit log, 2026-10-02). |
| amux uninstalled | Confirmed: not on `PATH`; `T-AMUX-VERDICT` marked DONE 2026-10-02. |
| Python 3.14 present | `3.14.3`. |
| `launchctl` present | Present — so launchd is declined on policy, not availability. |
| Something here already runs an HTTP server | **No.** Zero first-party hits for `http.server`, `socketserver`, `BaseHTTPRequestHandler`, `.plist`, `pidfile`. The only `HTTPServer` is in vendored `synced/`. |
| A shared `.agents.json` reader/writer exists | **No writer at all**, and one partial merger (`_shared/browser-resolve.py:157-166`, `browser` key only). See § 3. |
| `_shared/` is flat | **No** — it holds `fleet/` and `git-hooks/`. § 2 corrected. |
| A declared Python version floor | **None anywhere.** Effective floor ~3.7; one hook pins system `/usr/bin/python3`. § 1 corrected. |
| `setup.sh` installs or registers anything | **Neither.** It symlinks (`kb` → `~/.local/bin`), writes one git-hook shim, and writes no `.agents.json`. |

**The two counts matter beyond pedantry.** They moved by +8% and +115% in roughly a
day, which is itself the argument for § 7: the inventory is a moving target, so a
hardcoded bound or a one-time measurement embedded in code would be wrong within a
week. The epic's figures should be refreshed by whoever owns `docs/EPICS.md`.

**A latent defect found while reading, not fixed here:** `apocrypha_repo_key()` in
`_shared/apocrypha.sh` keys ordinary repos by `basename`, so two repos of the same name
at different paths collide onto one apocrypha directory. The file's own comment claims
"Two clones of one remote at different paths stay separate", which the basename
derivation does not deliver. Out of scope for E15.1 — the server routes around it by
keying on the common dir — but it is a real bug in a file E15.7 will build on.

---

## Assumptions

1. **The `server` key lives in the iahp library repo's own `.agents.json` /
   `.agents.local.json`**, not in each managed project's. One server per machine, one
   config. The alternative reading — a `server` key in every managed repo — would make
   the registry self-referential and is not what the epic describes.
2. **"Scan-directory list is the only generated part"** is read as: `scanRoots` are
   hand-declared, and the *project registry produced by scanning them* is the generated
   part. The phrase is ambiguous between the two.
3. **Default port 4247** is invented here. Above privileged, below macOS's ephemeral
   floor (49152). Nothing in the repo reserves a port.
4. **`staleAfterSeconds` (default 3600)** is invented. The epic requires reporting when
   the scan was last taken but names no threshold.
5. **`DELETE /projects/<key>/forget`** is beyond the brief's five endpoints, included
   with its reason and flagged as cuttable (§ 5).
6. **APFS stores nanosecond mtimes** and `st_mtime_ns` is meaningful here. Assumed, not
   measured; if it is second-resolution in practice, § 4's same-second hole returns and
   the watermark needs a sequence counter instead.
7. **The scan reads `~/src` only via the configured roots** — it does not go looking for
   repos elsewhere on the machine, and `baseline/SKILL.md § The Current Repo Is the
   Default Scope` is read as permitting a scan the user explicitly configured.

## Could not verify on disk

1. **Nothing in this repo has ever run an HTTP server**, so there is no in-repo
   precedent for `http.server` at all — only for a detached long-lived process
   (`supervisor.py`). The stdlib-only verdict in § 1 rests on the dependency argument
   and on stdlib use elsewhere, not on a working HTTP example here.
2. **The 14-day usage gate has no instrument.** The epic makes it a gate for every part
   ("count the actions taken through it"), but nothing on disk counts API actions, and
   § 5 does not add a counter. Either the server logs requests to
   `<common>/iahp-server/log` in a countable shape, or the gate cannot be applied to
   E15.1 — and an uncountable gate is how amux's 19-of-22 self-observation went
   unnoticed. **Flagged for the epic's owner; it is a gap in E15, not in this design.**
3. **`freeloadr`** (E15.8) was not located, so § 1's claim that E15.8 must terminate TLS
   in the tunnel is reasoning about a component I could not inspect.
4. **`.agents.local.json` does not exist in this checkout**, so the overlay-merge path
   is documented in `AGENTS.md` and implemented once (for the `browser` key) but has no
   live instance here to test against. The server will be the file's first real
   populator, which is a reason to get T1's writer right rather than a blocker.
5. **`docs/internal/` is gitignored**, so this document is untracked and will not
   survive a worktree reap or reach anyone else's checkout. If it is meant to be the
   design of record, it belongs somewhere tracked.

## Implementation tasks this design implies

Four, each sized for one agent, each with the observable that proves it.

**T1 — the config overlay loader/writer (`_shared/server_config.py`).** Resolve
`.agents.json` + `.agents.local.json` into one config with per-key provenance; reload on
mtime change; `flock`-held, digest-guarded, re-read-before-write, atomically-replaced
write that preserves foreign keys. Generalise `_shared/browser-resolve.py:157-166`'s merge
off the `browser` key rather than writing a fifth reader. **Carries the
`setup/check-config.sh` coordination point from § 3:** add `registry` and `forgotten` to
its `STATE` set, or a misplaced `server` block becomes committed machine paths.
*Proven by:* a test that puts an unrelated key (`"pm": {...}`) in `.agents.local.json`,
has the writer change `scanRoots`, and asserts the foreign key is **byte-identical**
afterwards; a stale-digest case that raises rather than clobbers; and a two-writer race
that ends with both keys present. No server needed — and this is the task with consumers
beyond the server, since `yolo`, `rwc` and `park` currently perform this invariant by
hand.

**T2 — discovery, footprints and the watermark (`_shared/server_registry.py`).**
Two-level scan, footprint detection, `newest()` in ns, union-merge, the forget
predicate. *Proven by:* a fixture of temp repos — one with a claim store, one with only
a park marker, one with none, one made unreachable — where a `git init` appears after
one rescan, the unreachable one stays listed, forget survives two rescans, and creating
a claim dir brings it back. Asserted on function returns, no HTTP. This is the part the
epic's met-when is actually about.

**T3 — the HTTP layer and the pidfile (`_shared/iahp_server.py`, `_shared/iahp-server.sh`).**
Dispatch table, the nine endpoints, loopback bind, `mkdir` single-instance lock,
detached start/stop/status, idempotent `start`. *Proven by:* the § 6 `kill -9`
transcript — `curl /health` before and after, pid changed, `PATCH`ed value still in
`.agents.local.json` read with `cat`; plus `/health` returning 200 while a rescan is
mid-flight, and a second `POST /rescan` getting 409 `scan_in_progress`.

**T4 — `_shared/test-server.sh`, and the usage counter if the epic's owner wants the
gate to be applicable.** The suite covering T1–T3 as one tracked file. *Proven by:*
`_shared/run-suites.sh` picking it up with no registration edit, and the suite failing
if the server is not running rather than reporting green on nothing — which is
`run-suites.sh`'s own "EMPTY IS A REFUSAL, NOT A PASS" rule applied one level down.

Order: T1 → T2 in parallel (no shared file), then T3, then T4. T2 is the risky one and
carries the epic's give-up condition in § 4.
