# E15.1 — Local Server: Architecture Decisions

Scope: the shape of the persistent local process whose first feature is its own
configuration and project registry. No implementation code here.

Authority is `docs/EPICS.md` § E15 and `AGENTS.md`; where this document and those
disagree, they win. Every decision below names what it was chosen over, because the
epic's give-up condition for E15.1 is a *drift* ("3 passes where configuration has
migrated into a database") and a decision without a rejected alternative does not
resist drift.

Eight decisions. Seven were the original brief; **§ 8 (route registration) was added
afterwards and is the one with a deadline attached** — it is what makes E15.4, E15.6 and
E15.7 safe to build concurrently, so it has to be settled before those three are dispatched,
not when they collide.

Measured on this machine 2026-10-03 while writing this; the epic's own figures are older and
have moved (§ Verification).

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
third-party packages do appear: `openpyxl` (`skills/canadian-accountant/scripts/build_workbook.py`),
`markdown` + `weasyprint` (`skills/patent-lawyer/scripts/markdown_to_pdf.py`), and pyobjc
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
minion-watch/icebox/server/iahp_server.py          the HTTP layer: bind, pidfile, request object, dispatch
minion-watch/icebox/server/server_config.py        resolve + reload + write the config overlay; core error codes
minion-watch/icebox/server/server_registry.py      discovery, footprints, watermark, the registry.json cache
minion-watch/icebox/server/server_routes/          ONE MODULE PER EPIC PART — see § 8
    config.py                     E15.1: /config, /config/reload, /health
    projects.py                   E15.1: /projects, /rescan, /forget
minion-watch/icebox/server/iahp-server.sh          start / stop / status wrapper (the only user entry point)
minion-watch/icebox/tests/test-server.sh          the core suite (loader, config, registry)
minion-watch/icebox/tests/test-server-routes.sh   the route-contract suite
```

`server_routes/` is the one subdirectory, and § 8 is why: it is the partition that lets
E15.4, E15.6 and E15.7 be built concurrently without any two agents editing one file. It is
also the reason the "flat" preference below is a preference and not a rule.

Chosen over a new top-level `server/` directory, and over `_shared/server/`.

The repo's convention, read off the tree rather than asserted: a **top-level directory
is a skill and carries a `SKILL.md`** — 73 of the 77 do, and the only four that do not
are `_shared/`, `claude/`, `docs/` and `synced/`, none of them a persona. `_shared/` is
the non-skill machinery, with `test-*.sh` siblings beside the code they test. The server
is not a skill persona: nothing loads it to adopt a voice. So a top-level `server/` would
either need a `SKILL.md` it has no content for, or would be the fifth exception to a rule
with four.

**Flat rather than `_shared/server/`, though the precedent cuts both ways.** `_shared/` is *not* purely flat: it
holds `fleet/` and `git-hooks/` alongside its 22 `.sh`, 10 `.md` and 4 `.py` files. So a
subdirectory for a cohesive subsystem **is** precedented, and `run-suites.sh` finds suites
at any depth, so nothing breaks either way. Flat wins for the **three core modules** on the narrower ground
that the four existing `_shared/*.py` files are themselves a cohesive subsystem —
`native_ax.py`, `app_profiles.py`, `supervisor.py` and `browser-resolve.py` are one
native-app driving stack — and they stayed flat. Three well-named files do not need a
directory.

`server_routes/` **is** a directory, and for a structural reason rather than a tidiness one:
it is a discovery surface, and § 8's loader globs it. `fleet/` is the precedent. So the rule
this settles on is not "flat" but: **a directory when something enumerates its contents, flat
otherwise.**

Two details the layout is actually buying:

- **File naming is already split by role in `_shared/`.** Hyphens for things you
  execute (`browser-resolve.py`, `worktree-reap.sh`), underscores for things you
  import (`app_profiles.py`, `native_ax.py`, `supervisor.py`). The server's modules
  are imported, so they are underscored; its wrapper is executed, so it is hyphenated.
- **The suite wires itself up — but only if it is a shell file.**
  `_shared/run-suites.sh` discovers suites with `git ls-files -- '*test*.sh'`, so a
  tracked `minion-watch/icebox/tests/test-server.sh` joins the canonical run with no registration step,
  and is thereby protected from the `find`-descends-into-`.claude/worktrees/` defect
  that script's header records (18 suites counted as 36 on 2026-10-03). **That glob
  misses every Python test file in the repo** — `_shared/browser-resolve.test.py`,
  `skills/canadian-accountant/scripts/test_build_workbook.py` and
  `skills/park/scripts/test_render_transcript.py` are all invoked by hand and are in no
  canonical run. So the server's suite is a `.sh` that shells into Python, never a
  bare `test_server.py`; see T4.

**The constraint on this that E15.2 imposes, and it is a real one.** `kb_edit.py`
does `import kb_board as B` — a *flat* import. `_shared/` is not a Python package and has
no `__init__.py`. So the server must reach those modules by putting `<repo>/_shared` on
`sys.path` and importing `kb_board` / `kb_edit` / `kb_core` by their bare names. It must
**not** try `from _shared import kb_board`: that fails on `kb_edit.py`'s own import line,
and making it work means converting `_shared/` into a package — which is exactly the
rewrite E15.2 forbids ("reuse `kb/board.py` and `kb/edit.py` unchanged; do not
reimplement either" — both since renamed to `_shared/kb_board.py` and
`_shared/kb_edit.py`).
`board.load(repo=None)` already accepts an arbitrary repo path, so it is already
multi-project capable and needs nothing.

**THE THREE MODULES NOW LIVE HERE, AND THEY USED TO LIVE IN `kb/`.** The constraint was
written when they did: the board core was a terminal CLI's private directory, and the
server had to put `<repo>/kb` on `sys.path` to import a CLI's files. The CLI was then
retired as well, and the core outlived it, so `kb/board.py`, `kb/edit.py` and `kb/kb.py`
moved to `_shared/kb_board.py`, `_shared/kb_edit.py` and `_shared/kb_core.py`, and `kb/`
is gone (2026-10-15). The **constraint is unchanged and still binds** — `_shared/` is not
a package either — but the asymmetry it recorded is gone: the server no longer borrows
another tool's directory for its own core. Nothing about the modules changed but their
location and the import lines that name each other.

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
                            "forgotten":  { "<common-dir>": {"at":…, "watermark":…} }
                                        ─ INTENT. Server-written, but only on an
                                          explicit forget/un-forget — never on a timer
                                          and never on a rescan.
                        }

<git-common-dir>/iahp-server/registry.json
                      → the DERIVED inventory cache: 68+ entries, taken_at, first_seen.
                        Rewritten wholesale by a rescan. Deletable. Never hand-edited.
```

**The inventory cache does not live in `.agents.local.json`, beside the hand-written keys.**
§ 3's central defence is that a hand edit takes effect with no API call, and that property is
hard to hold in a file the server rewrites on every rescan. A `$EDITOR` save landing between a
rescan's read and its write is a real race, and `$EDITOR` does not take an advisory lock, so no
locking discipline on the server's side can see it coming. The full reasoning, and why this
costs no new location, is in § 7 § *Where the cache lives*.

No new dotfile. No new directory. `skills/AGENTS.md § Per-Project Configuration` bans both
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
3. **The writers are partitioned by file, and each file has exactly one kind of writer.**
   `.agents.local.json` is written by **only** the two user-initiated endpoints —
   `PATCH /config` and `forget`/un-forget — so every write to it answers a human action, and
   a 409 on it always means two intents collided, which is exactly when a human should be
   told. The derived cache is written by **only** `POST /rescan`, in a file no human edits.
   Within `.agents.local.json` the hand keys (`apocrypha`, `scanRoots`, `managed`, `port`)
   are still never written by the server; a code path that writes one is a bug with a name.

   The consequence worth stating plainly: **a rescan does not touch the config file at
   all**, so the race in defence 1 is not managed, it is *absent*. A rescan reads
   `forgotten` — a read is never a conflict — and writes only its cache.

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
either file is `skills/setup/check-config.sh`, a repair tool rather than a library — and the
"preserve every other key" rule is **declared in prose and left to the agent to perform
by hand**: `skills/yolo/SKILL.md:35-37`, `skills/rwc/SKILL.md:33-37` ("One `.agents.json` write; never
touch other keys") and `skills/park/SKILL.md:220` ("never rewrite that file, other skills own
other keys") all state the obligation and none implements it. A hand-performed invariant
across three skills and 45 possible concurrent checkouts is the clobber waiting to happen.
So the server's writer is the **first implemented** one, and T1 should be written for
other callers to adopt.

Its four parts are each lifted from something that already works here:

- *Re-read before write*, so a concurrent change to a key you do not own is not lost —
  `_shared/app_profiles.py:74-87` `save_profile()`, whose comment is exactly this case
  ("concurrent learning about a DIFFERENT app isn't clobbered").
- *Digest guard and refuse* — `_shared/kb_edit.py`'s `digest()` / `Stale` / `os.replace`
  contract, which exists because 45 worktrees of one repo can all edit one file. The
  refusal precedent is in the config file's own history:
  `skills/setup/check-config.sh:156-166` computes `clash = [k for k in new if k in cur and
  cur[k] != new[k]]`, prints `CONFLICT` and **leaves the file alone** rather than
  guessing. That is the behaviour `PATCH` returns 409 for.
- *Atomic replace* — `path + '.tmp'` then `os.replace`, as in `_shared/kb_edit.py:42-51` and
  `_shared/supervisor.py:58-62`.
- *An exclusive lock around the read-modify-write* — `fcntl.flock(fh, LOCK_EX)`, already
  used in `claude/hooks/message-display-paths.py:51,257`. The digest guard catches a
  *slow* concurrent edit; the lock closes the read-then-write race between two server
  threads.

**One compatibility check this design owes `skills/setup/check-config.sh`.** That script
already classifies keys as machine-local and **migrates them out of the committed file**:
`STATE = {'state','checkpoint','tasks'}` per skill key, and
`TOP = {'yolo','wordBudget','noFocusSteal'}` at top level. `server.forgotten` is machine
state by the same logic, so either that name is added to
its `STATE` set, or a `server` block that lands in `.agents.json` by mistake stays there
and becomes committed machine paths — the leak § 3 exists to prevent. **This is a
one-line coordination point with `skills/setup/check-config.sh`, and it is easy to miss;** it is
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

**The four footprints the epic lists as equals are two classes, and the split decides
what may be read for what** (measured on this machine, § Verification):

| | footprint | lifetime | registration test? | watermark input? |
|---|---|---|---|---|
| durable | `iahp-claims/` | persists | **yes** | yes |
| durable | `iahp-pm-coord.md` | persists | **yes** | yes |
| transient | `iahp-parked` | `park_marker_clear` removes it on unpark | **no** | bonus only |
| transient | `iahp-land-lock/` | created and `rm -rf`d inside one landing | **no** | bonus only |

**0 of 68 repos carry either transient marker right now**, which is the expected steady
state rather than evidence of disuse — both are held only for the seconds or hours an
operation is in flight. So their **absence proves nothing**, and a registration test that
reads them answers "no" for a repo an agent worked in yesterday. Register on the durable
pair only.

They stay safe as *watermark* inputs because the watermark is a `max()` over
possibly-absent inputs: a missing input contributes nothing, so it can neither lower the
floor nor raise it falsely. A presence **test** is what breaks. That asymmetry is the whole
of the durable/transient distinction here.

```
newest(project) = max over, in nanoseconds:
    mtime_ns(<common>/iahp-claims)                  the store dir
    mtime_ns(<common>/iahp-claims/<id>)             each claim entry
    mtime_ns(<common>/iahp-claims/<id>/meta)        each entry's meta  ← heartbeat rewrites it
    mtime_ns(<common>/iahp-pm-coord.md)
    parked_at from each <common>/worktrees/*/iahp-parked    bonus, content not mtime
    mtime_ns(<common>/iahp-land-lock/pid)                   bonus, usually absent

register(project) iff  origin == declared                ← a hand declaration outranks a forget
                    or key not in forgotten
                    or forgotten[key].watermark is null
                    or newest(project) > forgotten[key].watermark

on re-registration: delete forgotten[key]   — a stale floor must not re-suppress later
```

**Why all three levels of the claim store are read, not just the directory.** Measured in
this repo's own store: `iahp-claims/` has mtime Oct 2 15:31 while its one surviving entry
`T-NAS-TAILNET/` and that entry's `meta` are both Sep 28 20:11. The directory's mtime moved
on Oct 2 because a claim was created and removed beneath it — so "the store is written once
and never updated" is **false**, and the directory alone is a live signal. But it is not
sufficient either: `claim.sh`'s `write_meta` rewrites `meta` on every `heartbeat`, so a
long-running claim advances `meta`'s mtime continuously while the directory's may not move
at all. Reading only the directory misses an active agent; reading only the entries misses a
completed claim's creation. The `max` over all three is the only form that catches both.

**Two signals explicitly rejected, because a first pass at this reached the opposite
conclusion by using them.** *Commit dates* (`git log -1`) are not a footprint: a repo takes
commits constantly without any agent claiming anything, so commit recency re-registers every
forgotten repo on the next scan and reproduces the theatre exactly. *Worktree directory
mtimes* fail the same way, with the added defect that `git status` rewrites the index — § 7's
instrument rule exists to stop the scan from bumping the very mtimes it reads.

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
200. Runs no scan, so it answers during a rescan. Its only registry access is one cheap read of
`taken_at` — "reads no registry" was loose wording and is corrected here, since the example below
has always carried `registry_taken_at` and that field cannot exist without it.
```json
{"ok": true, "pid": 12345, "started_at": 1759500000, "uptime_s": 420,
 "config_mtime_ns": 1759500000123456789, "registry_taken_at": 1759499000,
 "parts": ["E15.1", "E15.10", "E15.2", "E15.4", "E15.6", "E15.7"]}
```
**`pid` is a contract, not a convenience.** `minion-watch/icebox/server/iahp-server.sh` reads it to verify
**identity** — `status()` compares it against the pidfile, and `start()` compares it against the
pid it spawned — because polling `/health` to decide startup succeeded, without checking *whose*
server answered, lets a foreign process on the port produce a false success; and because the real
process would then bind the freed port later, it runs on as an untracked orphan
(`T-SERVER-FOREIGN-BIND`). Removing `pid` or making it optional breaks the start script's only
means of telling its own server from someone else's. This is the amux lesson again — a liveness
answer must come from the subject, and "something is answering on this port" is not "my server
started".

`parts` is **derived from the loader's own output** — `sorted({rm.part for rm in modules})`, fixed
once at startup (E15.13.a). It is deliberately not a literal: a hardcoded list would be correct
today and wrong the first time a module is added, which would make the field a decoration rather
than a measurement. It is not a liveness answer, so caching it at startup does not collide with
§ The amux gate.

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
- 400 `bad_request` → a key outside the hand-written half (`forgotten`), or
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
refused, not queued, because two concurrent writers of the cache is the clobber this design
spends § 3 and § 7 avoiding.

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
Writes `.agents.local.json`. Removes the entry from the cached registry and **nothing
else**. The watermark is computed **live** from the repo's footprints at that instant — a
handful of `stat`s on one repo — never read from the cache, so a forget is correct even
against a stale inventory.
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
driven by `minion-watch/icebox/server/iahp-server.sh start`. launchd is the documented upgrade path, not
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

1. **Symlink the wrapper onto `PATH`.** `link_kb()` — which used to do this for `kb` and
   was removed with the CLI on 2026-10-15 — did `mkdir -p ~/.local/bin` and symlinked its
   target → `~/.local/bin/<name>`, **refusing to touch a non-symlink already there** and
   only noting it if `~/.local/bin` is not on `PATH`. A `link_server()` of the same shape
   points `~/.local/bin/iahp-server` at `minion-watch/icebox/server/iahp-server.sh`. Teardown uses `unlink`,
   never `rm`, which is what `verify_skills_link()` and `verify_grok_rules_link()` already
   do and what this repo's `CLAUDE.md` requires.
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
puts cross-worktree runtime state — `iahp-claims` (`skills/claim/claim.sh`), `iahp-land-lock`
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
minion-watch/icebox/server/iahp-server.sh start                   → new pid P'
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
`<git-common-dir>/iahp-server/registry.json`, invalidated only by `POST /rescan`, and a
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

**Keying — one identity *function*, two fields, no second implementation.** The
requirement that matters is that the server and apocrypha never disagree about what one
repo is, and that disagreement arises from a **reimplementation**, not from a second field.
So:

- `_shared/apocrypha.sh`'s `apocrypha_repo_key()` is **called, never re-derived.** It
  already solves the three-shape problem the naive rule gets wrong — ordinary
  `<repo>/.git`, bare `<repo>.git`, and submodule `<super>/.git/modules/<name>`, which a
  `basename $(dirname)` keys as `modules`, collapsing every submodule on the machine onto
  one name. Its value is stored as `apocrypha_key` and is what E15.7 joins on.
- The registry's **primary key** is the resolved absolute git common dir, because
  `apocrypha_repo_key()` is `basename`-derived and therefore **not unique**: `~/src/foo`
  and `~/work/foo` both key as `foo`, and a machine-wide registry cannot have two rows
  collapse into one.

These are not two identities in conflict — the common dir is the *row*, the apocrypha key
is the *join*, and both come from one function. The useful consequence: because the server
holds the common dirs, it is the first thing on this machine that **can detect** two repos
sharing an apocrypha key, which apocrypha itself silently merges. `GET /projects` should
therefore carry `apocrypha_key_shared_with: [...]` when non-empty — reporting a pre-existing
defect rather than inheriting it. Fixing `apocrypha.sh` stays out of scope (§ Verification).

**Submodules are discovered, and a `~/src/*/.git` glob does not find them.** A submodule's
working tree holds a `.git` *file*, not a directory, and its common dir lives under
`<super>/.git/modules/<name>` — so candidate enumeration resolves every candidate through
`git -C <dir> rev-parse --git-common-dir` rather than trusting the glob, and walks
`git -C <repo> submodule status` where there are submodules. Any count taken by globbing
alone — including the 68 in § Verification — is a floor, not a total.

**Registration is by footprint, never by agents reporting in.** No endpoint exists for an
agent to announce itself, and that absence is the design: `skills/claim/SKILL.md` forbids making a
claiming path depend on an optional tool, and an agent that must call the server is a server
that is no longer optional. The durable footprint names are verified present in code —
`skills/claim/claim.sh:93`, `skills/pm/SKILL.md:106` — with the transient pair at `park-marker.sh` and
`_shared/land-from-worktree.sh:421`.

**But footprints are the increment, not the mechanism — measured, 8 of 68.** Only 8 repos
under `~/src` carry any durable footprint (`iahp-claims`: beau, core, iahp-private,
infrastructure-as-code, tumble, wikinaut; `iahp-pm-coord.md`: iahp-private,
infrastructure-as-code, obsidian-tasks, snowcreeksoftware, tumble, wikinaut). The epic
frames footprint discovery as *how projects get registered*; at 8/68 it cannot carry that
load alone. So an entry has **one of three origins**, listed as distinct because the epic's
two met-whens pull in opposite directions — "a repo carrying only a claim store is
auto-registered" **and** "a `git init` in a scan root appears after one rescan", and a fresh
`git init` has no footprint at all:

| `origin` | how it got there | forgettable? | droppable by a scan? |
|---|---|---|---|
| `declared` | named in `config.managed` by hand | **no** | **no** |
| `footprint` | durable footprint in its common dir | yes | no (union-merge) |
| `discovered` | a repo in a scan root, no footprint yet | yes | no (union-merge) |

**The precedence rule, because "auto-registered" and "declared in a file the user edits"
will collide on the same repo and one must win: the declaration wins, in both
directions.** Three consequences, stated so they are not re-litigated per endpoint:

1. A `declared` project is **never** dropped by a scan, and `POST .../forget` **refuses**
   it with `bad_request`. Dropping it is an edit to `config.managed`, which is the user's
   own file.
2. A project that was forgotten and is **later declared** becomes visible again
   immediately, and its `forgotten` entry is deleted. The user's explicit hand edit outranks
   their own earlier forget; the alternative is a declaration that silently does nothing,
   which is unexplainable at the UI.
3. A `discovered` project that is forgotten has **no footprint to compare against**, so its
   watermark is the forget instant and it returns only when a *durable footprint* appears —
   i.e. when an agent actually works there. That is exactly the epic's "comes back when a NEW
   agent runs there", and it is why `discovered` and `footprint` are separate origins rather
   than merged.

**Invalidation is exactly one event.** `POST /rescan` rewrites `registry.json` and its
`taken_at`. `GET /projects` never scans. `stale` is reported from
`now - taken_at > staleAfterSeconds` and triggers nothing — an auto-rescan behind a
read is how the 2-second cost gets attached to a request and the feature gets switched
off. "Last taken" is `taken_at`, returned by both `/health` and `/projects`.

**How an offline project cannot be dropped — three independent nets, because this is a
data-loss-shaped failure:**

1. **A rescan is a union, not a replace.** The cache after a scan is
   `existing ∪ discovered`; `last_seen` advances only for the discovered. An entry that
   was not found this time keeps its record untouched.
2. **Unreachability is answered live, never stored.** `reachable` is computed per
   request from the machine (does the common dir resolve, does `git -C` answer). So an
   unmounted volume shows `reachable: false` and keeps every other field — and there is
   no stored `reachable` to go stale, which is the `amux-rs workers list` defect.
3. **`origin: declared` entries are never removable by a scan,**
   and `POST .../forget` refuses them. A project the user named by hand outranks
   anything discovery concludes.

Removal has exactly two paths: an explicit `forget`, and a human editing the file.

### Where the cache lives — `<git-common-dir>/iahp-server/registry.json`

**Decision: the derived inventory is a cache file in the runtime directory § 6 already
establishes, not a key in `.agents.local.json`. `forgotten` stays in `.agents.local.json`.**

**The epic calls it a cache, in those words:** "Cache the inventory, invalidate on an
explicit rescan, and say when it was last taken." What the epic requires to be a diffable
file in a repo is the **configuration** — apocrypha's location, the managed list, the scan
roots. A cache of a filesystem scan is not configuration. `forgotten` sits on the other side
of that line because it is intent (§ 4), so it stays with the config.

**It costs no new location, which is what decides it.** § 6 already puts the pidfile and log
in `<git-common-dir>/iahp-server/`, so the cache lands in a directory this design had already
specified and nothing is invented. That directory is also exactly where this library already
keeps cross-worktree derived state: `skills/claim/claim.sh` → `<common>/iahp-claims`,
`_shared/land-from-worktree.sh` → `<common>/iahp-land-lock`, `apocrypha.sh`'s fallback →
`<common>/apocrypha`. `AGENTS.md`'s "no new dotfile, no new directory" governs *skill config*
— "If a skill needs per-project **config**" — and does not reach a derived cache in the git
dir; if it did, the claim store would violate it.

**Four properties the split buys, each of which the single-file version lacked:**

1. **The hand-edit race disappears rather than being managed.** `$EDITOR` takes no advisory
   lock, so a `flock` on the server's side cannot see a human save; only the digest guard can,
   and only after the fact. With the writers partitioned by file, a rescan never
   reads-modifies-writes the file a human edits, so there is nothing to lose the race to.
2. **Deleting the cache is a safe, obvious operation.** `rm <common>/iahp-server/registry.json`
   and the next rescan rebuilds it. The single-file version made cache invalidation require
   surgery on the user's config, by hand, in JSON.
3. **Cache deletion is non-destructive of intent.** Because `forgotten` lives in the other
   file, throwing the cache away does **not** un-forget anything — the one durability property
   § 4 actually needs, preserved by construction rather than by remembering to preserve it.
4. **The config file stays legible.** 68 entries summarising 391 checkouts is bulk that would
   have buried the four keys a human came to edit.

**What it costs, said out loud:** `first_seen` is cache-lifetime, not durable — delete the
cache and a project's `first_seen` resets to the next rescan. Accepted, because nothing gates
on it; it is a display field. If something ever needs a durable first-seen, it is
intent-shaped and belongs beside `forgotten`, not in the cache.

**And the write discipline on the cache itself, since one writer is not zero writers:**
`flock` + atomic `os.replace`, with the single-writer guarantee coming from two places already
in the design — `POST /rescan` returns 409 `scan_in_progress` rather than queueing (§ 5), and
§ 6's `mkdir` single-instance lock stops a second server existing. A corrupt or unparseable
cache is treated as **absent**, not fatal: the server starts, `/projects` reports
`taken_at: null` with an empty list, and the fix is one rescan. That is the correct failure
mode for a cache and the wrong one for config — a third reason the two are not one file.

---

## 8. Route registration: how a part adds an endpoint without a shared file

**Decision: one module per part in `minion-watch/icebox/server/server_routes/`, discovered by globbing that
directory at startup. A part lands exactly two files — `minion-watch/icebox/server/server_routes/<part>.py`
and `minion-watch/icebox/tests/test-server-<part>.sh` — and edits nothing that already exists. Discovery is
validating and fails loud: any contract violation, and the server refuses to start.**

**Why this is a hard requirement and not a preference.** E15.4, E15.6 and E15.7 are
intended to be built by three **concurrent** agents in one tree. Concurrency is safe only
under a partition where no two agents write the same file, and a central router that every
part must edit to register itself is precisely the file that breaks the partition. It is not
a hypothetical cost here: this repo has already paid it, when one agent's non-pathspec
`git add` swept another's staged files. A shared router would put three agents on the same
line range of the same file, with a merge conflict as the *good* outcome and a silent
overwrite as the likely one.

### The contract a module exports

Three module-level names. Nothing else is read, and nothing is imported from the server to
declare them — a module is plain data plus functions.

```python
# minion-watch/icebox/server/server_routes/projects.py
PART   = "E15.1"                      # provenance, for GET /health and the 14-day gate
ROUTES = [
    ("GET",  r"^/projects$",                      list_projects),
    ("POST", r"^/projects/(?P<key>[^/]+)/forget$", forget_project),
]
ERRORS = frozenset({"no_such_project", "not_a_repo"})   # codes THIS module may return
```

- `ROUTES` is a list of `(method, pattern, handler)`. `method` is an uppercase HTTP verb;
  `pattern` is an anchored regex whose **named groups are the handler's keyword
  arguments**; `handler` is `handler(req, **groups) -> (int, dict)`.
- `req` is a small read-only request object the loader passes in (path, query, parsed JSON
  body, headers). Handlers never touch `BaseHTTPRequestHandler` directly, so the HTTP layer
  stays replaceable without editing a part's module.
- `PART` is the epic part, so `GET /health` can report which parts are loaded and the
  **14-day usage gate has something to attribute a request to** — which § Could-not-verify
  flags as otherwise unmeasurable.
- `ERRORS` keeps § 5's "route on the code, never the sentence" rule working without a
  shared registry: the core codes live in `server_config.py` and are **read** by parts,
  never edited, and a part's own codes are declared locally. Reading a shared file is not a
  write collision.

### How discovery works

At startup, once: `sorted(glob('minion-watch/icebox/server/server_routes/*.py'))`, each loaded by
`importlib.util.spec_from_file_location` (already in the repo's stdlib vocabulary), then
validated, then composed into one dispatch table. Sorted so the table is deterministic and
a failure is reproducible.

**It is computed once at startup and is not re-scanned on `POST /config/reload`.** Adding an
endpoint requires a restart. This is deliberate: a half-reloaded route table is a state
nobody can reason about, and restarting is one idempotent command (§ 6). Per your framing,
this does not collide with the epic's ban — the ban is on **cached liveness answers**, read
from a record instead of from the machine. A module table is neither a liveness answer nor
re-derivable from anything but the files themselves, and nothing routes a destructive verb
off its freshness.

### Failing loud, which is the harder half

A plugin loader that skips a broken module gives you an endpoint that is **absent with no
error** — a 404 indistinguishable from a path you typed wrong, and the part's author
debugging their own code for an hour. So every one of these is a startup **refusal**
(`SystemExit` naming the file and the reason, nonzero exit, nothing bound):

1. A module raises on import.
2. `PART`, `ROUTES` or `ERRORS` is missing, or has the wrong type.
3. A `ROUTES` entry is not a 3-tuple, `method` is not a known verb, or `handler` is not
   callable.
4. `pattern` does not compile, or is not anchored (`^`…`$`) — an unanchored pattern
   silently shadows another part's route.
5. **Two modules claim the same `(method, pattern)`.** This is the one that actually catches
   the concurrency accident: two agents independently adding `GET /projects` is a crash at
   startup, not a coin flip at dispatch.
6. A handler's named groups do not match its signature — caught by `inspect.signature` at
   load, not by a `TypeError` on the first live request.
7. **Zero modules discovered is also a refusal.** Lifted verbatim from
   `_shared/run-suites.sh`'s "EMPTY IS A REFUSAL, NOT A PASS": a server that binds a port
   having loaded no routes is the same lie as a test runner reporting green having executed
   nothing.
8. **Every verb in `KNOWN_METHODS` has a `Handler.do_<METHOD>`** — asserted in
   `minion-watch/icebox/tests/test-server-routes.sh`. Rule 3 alone does not catch this: `KNOWN_METHODS` can admit a
   verb like `PUT` with no `Handler.do_PUT`, so a `PUT` route satisfies rule 3, loads clean, and
   501s on every request — this list's own failure mode, delivered by the validator rather than
   around it. The general form, worth more than the rule: **a validator that accepts from a set
   wider than the runtime serves fails open**, and a list of refusals is itself a thing to check
   for completeness.

### What this was chosen over

- **A central `ROUTES = [...]` in `iahp_server.py`.** The collision the partition exists to
  prevent. Rejected outright.
- **Decorator registration (`@route("/x")`) against a shared registry object.** Looks
  decoupled and is not: the decorators only run if something imports the modules, so you
  need a central import list — the same shared file, one layer less visible.
- **Python entry points / plugin metadata.** Needs a packaging manifest, which § 1 rules
  out, and would make the library pip-installable to be loadable.
- **A JSON or TOML route manifest.** Two files per part instead of one, and the manifest is
  the shared file again.
- **Convention-based discovery inside one module** (functions named `get_projects`).
  Encodes the path in a Python identifier, so `/projects/{key}/forget` is unexpressible, and
  it is still one file.
- **A flat `_shared/server_<part>.py` glob**, with no directory. This is the live
  alternative — as of writing, `minion-watch/icebox/server/server_sessions.py`, `minion-watch/icebox/server/server_reap.py` and
  `minion-watch/icebox/server/server_apocrypha.py` already exist on disk in that shape — and it is rejected for
  a reason that is not tidiness. A flat glob cannot distinguish a route module from
  `server_config.py` or `server_registry.py`, which legitimately export no `ROUTES`. So the
  loader needs an **opt-in** marker and must **silently skip** anything without it — and a
  module whose author typed `ROUTE =` instead of `ROUTES =` is then skipped with no error,
  which is the exact failure mode § 8 is required to prevent. A dedicated directory makes
  *"every module in here must satisfy the contract"* a **total** rule, and a total rule is
  what licenses the loud failure. The directory is not decoration; it is what makes refusal
  well-defined.

  **Consequence for work already in flight:** those three files are route modules under a
  convention this decision does not adopt. Reconciling them is a `git mv` into
  `server_routes/` plus the `PART`/`ERRORS` names — cheap now, and cheaper than after they
  have handlers. **Flagged to the epic's owner rather than acted on: they are another
  agent's files and not mine to move.**

### What this costs

Import-time side effects in a part's module now run inside the server's startup, so a module
doing real work at import can hang the boot — mitigated only by convention (modules declare,
handlers do). And `glob` means a stray `.py` in that directory is a load attempt: a scratch
file called `projects_old.py` is a duplicate-route crash. That is the loud failure working as
designed, and it is worth saying out loud because it will happen to someone.

### What it buys the three concurrent parts, concretely

E15.4, E15.6 and E15.7 each add `minion-watch/icebox/server/server_routes/{sessions,reap,apocrypha}.py` plus
`minion-watch/icebox/tests/test-server-{sessions,reap,apocrypha}.sh`. **Six new files, zero shared edits, no
possible merge conflict between the three** — and `run-suites.sh`'s `git ls-files --
'*test*.sh'` picks each suite up with no registration step, so the test side is partitioned
by the same mechanism as the code side.

---

## Verification — what was checked on the machine, and what moved

Checked 2026-10-03 in this worktree.

| Epic / brief asserts | On disk |
|---|---|
| 63 git repos at top level of `~/src` | **68.** Drifted +5. |
| 182 checkouts counting worktrees | **391.** More than double. |
| Footprints `iahp-claims/`, `iahp-pm-coord.md`, `iahp-land-lock`, `iahp-parked` | All four present in code, paths cited in § 7. |
| `_shared/worktree-reap.sh --porcelain` is a machine interface | Confirmed: `<repo>\t<verdict>\t<branch>\t<code>\t<reason>`, with a declared `REAP_CODES` set. |
| `kb/board.py`, `kb/edit.py` reusable unchanged | Confirmed, with the flat-import constraint in § 2. `board.load(repo)` already takes a path. **Both since moved** to `_shared/kb_board.py` / `_shared/kb_edit.py` (2026-10-15), unchanged apart from their import lines. |
| E13.1 landed | Confirmed (commit log, 2026-10-02). |
| amux uninstalled | Confirmed: not on `PATH`; `T-AMUX-VERDICT` marked DONE 2026-10-02. |
| Python 3.14 present | `3.14.3`. |
| `launchctl` present | Present — so launchd is declined on policy, not availability. |
| Something here already runs an HTTP server | **No.** Zero first-party hits for `http.server`, `socketserver`, `BaseHTTPRequestHandler`, `.plist`, `pidfile`. The only `HTTPServer` is in vendored `synced/`. |
| A shared `.agents.json` reader/writer exists | **No writer at all**, and one partial merger (`_shared/browser-resolve.py:157-166`, `browser` key only). See § 3. |
| `_shared/` is flat | **No** — it holds `fleet/` and `git-hooks/`. |
| A declared Python version floor | **None anywhere.** Effective floor ~3.7; one hook pins system `/usr/bin/python3`. |
| `setup.sh` installs or registers anything | **Neither.** It symlinks (`kb` → `~/.local/bin`), writes one git-hook shim, and writes no `.agents.json`. |
| apocrypha is cloned | **Yes** — `~/src/apocrypha`, a git repo with 35 repo dirs under it. So `apocrypha_available()` is true and `apocrypha_dir()` returns the versioned path, not the common-dir fallback. |
| `freeloadr` exists | **Yes** — `~/src/freeloadr`. E15.8 has a component to build against. |
| tmux present | **3.7c, ~10 live sessions.** E15.4/E15.5 need no missing-tool finding. |
| Durable vs transient footprints | **0 of 68** repos carry `iahp-parked` or `iahp-land-lock`; **8 of 68** carry `iahp-claims/` or `iahp-pm-coord.md`. |
| Claim-store recency is readable | **Yes** — store dir Oct 2 15:31 vs its only entry and that entry's `meta` both Sep 28 20:11, and `write_meta` rewrites `meta` per heartbeat. § 4. |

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
   repos elsewhere on the machine, and `skills/baseline/SKILL.md § The Current Repo Is the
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
3. **`freeloadr` exists at `~/src/freeloadr` but I did not read it.** So § 1's claim that
   E15.8 must terminate TLS and auth in the tunnel is a *requirement placed on* that
   component, not an observation about what it does. Whoever takes E15.8 should confirm it
   can before accepting § 1's loopback-only bound as sufficient.
4. **`.agents.local.json` does not exist in this checkout**, so the overlay-merge path
   is documented in `AGENTS.md` and implemented once (for the `browser` key) but has no
   live instance here to test against. The server will be the file's first real
   populator, which is a reason to get T1's writer right rather than a blocker.
5. **`docs/internal/` is gitignored**, so this document is untracked and will not
   survive a worktree reap or reach anyone else's checkout. If it is meant to be the
   design of record, it belongs somewhere tracked.

## Implementation tasks this design implies

Five, each sized for one agent, each with the observable that proves it. **T3 grew out of
§ 8 and is the gate on concurrency:** until the route loader exists, E15.4/E15.6/E15.7 have
nowhere to add an endpoint except a shared file, which is the collision § 8 exists to
prevent. It is small and it blocks three parts, so it lands early and alone.

**T1 — the config overlay loader/writer (`minion-watch/icebox/server/server_config.py`).** Resolve
`.agents.json` + `.agents.local.json` into one config with per-key provenance; reload on
mtime change; `flock`-held, digest-guarded, re-read-before-write, atomically-replaced
write that preserves foreign keys. Generalise `_shared/browser-resolve.py:157-166`'s merge
off the `browser` key rather than writing a fifth reader. **Carries the
`skills/setup/check-config.sh` coordination point from § 3:** add `forgotten` to its `STATE` set,
or a misplaced `server` block becomes committed machine paths.
*Proven by:* a test that puts an unrelated key (`"pm": {...}`) in `.agents.local.json`,
has the writer change `scanRoots`, and asserts the foreign key is **byte-identical**
afterwards; a stale-digest case that raises rather than clobbers; and a two-writer race
that ends with both keys present. No server needed — and this is the task with consumers
beyond the server, since `yolo`, `rwc` and `park` currently perform this invariant by
hand.

**T2 — discovery, footprints and the watermark (`minion-watch/icebox/server/server_registry.py`).**
Two-level scan, footprint detection, `newest()` in ns, union-merge, the forget
predicate. *Proven by:* a fixture of temp repos — one with a claim store, one with only
a park marker, one with none, one made unreachable — where a `git init` appears after
one rescan, the unreachable one stays listed, forget survives two rescans, and creating
a claim dir brings it back. Asserted on function returns, no HTTP. This is the part the
epic's met-when is actually about.

**T3 — the validating route loader (`minion-watch/icebox/server/server_routes/` + the loader in
`minion-watch/icebox/server/iahp_server.py`).** § 8's contract, discovery, and all seven refusals. **Unblocks
the three concurrent parts, so it lands before them and is worth doing standalone even
though it is the smallest task here.** *Proven by:* a fixture directory of deliberately
broken modules — one raising on import, one missing `ROUTES`, one with an unanchored
pattern, one whose handler signature does not match its named groups, two claiming the same
`(method, pattern)`, and an empty directory — where the loader **exits nonzero naming the
file and the reason for every one**, and the server never binds its port. A loader that
merely logs and continues fails this test, which is the whole point.

**T4 — the HTTP layer, pidfile and E15.1's own two route modules
(`minion-watch/icebox/server/iahp_server.py`, `minion-watch/icebox/server/iahp-server.sh`, `server_routes/{config,projects}.py`).**
Request object, loopback bind, `mkdir` single-instance lock, detached start/stop/status,
idempotent `start`, and the nine endpoints as two modules under § 8's contract. *Proven by:*
the § 6 `kill -9` transcript — `curl /health` before and after, pid changed, `PATCH`ed value
still in `.agents.local.json` read with `cat`; plus `/health` returning 200 while a rescan is
mid-flight, and a second `POST /rescan` getting 409 `scan_in_progress`.

**T5 — `minion-watch/icebox/tests/test-server.sh` and `minion-watch/icebox/tests/test-server-routes.sh`.** The suites, plus the
request-counter-by-`PART` if you want the 14-day gate to be applicable (§ Could-not-verify 2).
*Proven by:* `_shared/run-suites.sh` picking both up with no registration edit, and each
failing rather than reporting green when the server is not running — `run-suites.sh`'s own
"EMPTY IS A REFUSAL, NOT A PASS" applied one level down.

Order: **T1 ∥ T2 ∥ T3** (three different files, no shared edits), then T4, then T5. Dispatch
E15.4/E15.6/E15.7 only once T3 has landed. T2 is the risky one and carries the epic's give-up
condition in § 4; T3 is the cheap one that determines whether the next three parts can run in
parallel at all.

---

## 9. E15.5 — the attributed channel

**Scope of this section: the LEDGER is built (`minion-watch/icebox/server/server_sendlog.py`,
`minion-watch/icebox/tests/test-server-sendlog.sh`, 25 assertions green) and the CHANNEL is designed. No send
exists, deliberately.** § E15.5 orders that split — "Build the record first and the send
second. A send that works before the ledger does is the forbidden thing with a nicer
interface, and it will be kept" — and the ledger module carries an AST assertion that it
contains no `send-keys`, so the prohibition is enforced by its own suite rather than by
intent.

`skills/baseline/references/isolation.md` is **not amended**. The draft replacement text is in
§ 9.6 below, unapplied, because the epic makes amending it part of done *if the part lands*
and the part has not landed while no send exists. Amending now would make the doctrine false
in the other direction — advertising a route nobody can take.

### 9.1 Durable session identity

**Decision: `seat_id = sha256(host \0 tmux_server_pid \0 session_id \0 session_created)[:16]`,
with all four components stored in the row beside the digest.**

`isolation.md` demands "a durable identity for the receiving session" and the demand has teeth:
if a ledger row names a session by something mutable, a later audit points at a *different*
session than the one that was written about, which is the attribution failure the whole part
exists to close.

| candidate | why not |
|---|---|
| `session_name` | **Renameable and reusable.** `tmux rename-session` changes it; after a session dies the name is free for the next session. E15.4's own spec says a session qualifies by what is *true* of it, not by a name it was started with. Proven non-identity in the suite: after a rename the old name does not resolve at all. |
| pane pid | pids are recycled. Durable process identity is `(pid, start_time)`, not pid. |
| pane cwd | several sessions share one, and a session can `cd`. `server_sessions.py` already records that tmux's own `#{session_path}` goes stale for exactly this reason. |
| a server-minted UUID in a registry | needs a stored map from id to a mutable name, so it **inherits** the name's mutability, and the map is a cached answer about a live thing — banned by § 4. |
| **resolved cwd, or the git common dir beneath it** | **Not unique per session — measured.** See below; this was proposed and is rejected as the *key* while adopted as a *join field*. |

**The cwd / common-dir proposal, settled by measurement rather than by argument.** It was
proposed that the ledger key on the resolved cwd or the git common dir, on the good ground
that `inventory()` already matches on it, so the ledger and the inventory would agree about
what a session is instead of disagreeing the way a second parser would. That principle is right
and is adopted (below). The key is not, and the reason is countable — of 17 live sessions on
this machine:

| key | collisions |
|---|---|
| git common dir | **4 sessions collapse onto one value** (`infra`, `infra1`, `infra2`, `infra3` → `infrastructure-as-code/.git`), and 2 more onto another (`iahp`, `iahp2` → `iahp-private/.git`). **6 of 17 sessions unaddressable.** |
| exact pane cwd | 0 today — but incidentally, not structurally |

A common dir is shared by **every worktree of one repo**, which is the normal way this library
is used, so the collision is structural rather than bad luck. A ledger row keyed that way
could not say which of four sessions received a send, which is the same attribution failure as
keying on the name, reached through a different door. Exact pane cwd happened to be unique in
that sample, but it is **mutable** — a `cd` moves it, and the staleness of `#{session_path}`
is itself proof that panes move — and one session already reports two distinct pane cwds, so
"the" cwd of a session is not even well defined. An identity that changes when someone `cd`s
cannot anchor a row written an hour earlier.

**So: composite as the key, cwd and `common_dir` recorded as join fields**, which is what
they are actually wanted for — joining a send to its project. This is the same shape as § 7's
resolution for repo identity: one derivation, the stable thing as the row key, the useful-but-
non-unique thing as a field beside it. Both are now asserted live in the suite, which creates
two of its own sessions in one directory and shows they share a `common_dir` and a `cwd` while
`seat_id` still tells them apart.

**The principle behind the proposal is adopted in full: there is now only one parser.**
`server_sendlog.py` reads panes through `server_sessions.list_panes()` instead of running
`tmux list-panes` itself, and takes the representative pane from `Pane.active`, which already
encodes "active window's active pane". A second parse of the same tmux output is exactly how
two components come to disagree. `session_id` is the one field still fetched directly, because E15.4's `Session` does not expose it — a
different query, not a duplicated parse.

**`#{session_path}` is never read for identity, and the suite proves the resolution follows
the pane.** It reports the directory a session was *created* in; after a second window is
opened elsewhere and made active, `session_path` still names the birth directory while the
resolved cwd follows the pane. Keying through `session_path` would attribute a session to the
wrong project, or to none.

Why the four components, each closing a specific hole: `session_id` (`$112`) is tmux's own
handle, immutable for the session's life and **unchanged by a rename**; `session_created`
disambiguates across tmux **server** restarts, after which ids restart from `$0` and `$7` may
name a different session than yesterday; `tmux_server_pid` separates two tmux servers alive at
once on different sockets, where ids collide by construction; `host` because a ledger synced
through apocrypha reaches a second machine, and two machines mint ids independently.

**The digest is a join key, not the evidence.** The components travel in the row so anyone can
*recompute* `seat_id` and verify it; a bare hash would be unauditable. And `name` and `cwd` are
recorded as `name_at_send` / `cwd_at_send` — explicitly context, explicitly not identity. That
naming is load-bearing: it is what stops a future reader from joining on the name because it
happens to be there.

Resolution reads tmux fresh on every call and caches nothing, for § 4's reason: a stored session
table is a cached answer about a live thing, which is the `amux-rs workers list` defect.

### 9.2 The true sender

**Decision: there is no `sender=` parameter. `append()` takes a `Peer`, and a `Peer` can only
be produced by `peer_from_unix_socket()` — which asks the kernel who is on the other end — or
`peer_from_current_process()`. Anything else raises `ForgedSender`.**

A sender field a caller fills in is not attribution; it is a parameter. A peer wanting to
blame someone else passes a different string, and the ledger dutifully records the lie. That
is the part's give-up condition ("the ledger cannot record a sender the caller could not have
forged") and it is a property of the *signature*, not of the caller's manners.

**Measured on this machine 2026-10-03, because the transport decision follows from it rather
than preceding it.** On a UNIX domain socket, macOS answers:

```
getsockopt(SOL_LOCAL=0, LOCAL_PEERPID=0x002,  4)  -> the connecting process's pid
getsockopt(SOL_LOCAL=0, LOCAL_PEERCRED=0x001, 64) -> version, uid, ngroups
```

Both are filled in by the kernel at connect time from the connecting process's own
credentials. The client chooses neither and can override neither. Python exposes no constants
for these, so they are spelled out with the header they came from; verified working on
darwin 25.5.0 / Python 3.14.3.

**This amends § 5, which specified loopback TCP for the whole API.** Loopback TCP offers no
peer-credential equivalent, so on TCP the best a ledger could do is record a *claim* — the
give-up condition, reached by a transport choice rather than by a coding mistake. **So the
send endpoint is served over a UNIX domain socket** at `<git-common-dir>/iahp-server/send.sock`
(filesystem permissions `0700`, which is a second, independent access control TCP also lacks).
The read-only endpoints in § 5 may stay on TCP; the attributed ones may not. A reviewer should
treat a send endpoint on TCP as a defect regardless of what the ledger records.

**Two independent checks, failing for different reasons.** A process-lifetime
`_DERIVATION_TOKEN` catches a `Peer` that was never derived — the *accident* the give-up
condition describes. A re-read of the pid's `lstart=` catches a `Peer` whose pid no longer
names the measured process, which is what a recycled pid looks like. The token's limit is
stated in the module rather than glossed: code inside this interpreter can read a module
global, so the token is a guard against the accident, not a defence against this process
attacking itself. **The unforgeable part is not the token — it is that `pid`, `uid` and
`start_time` come from the kernel and are re-verified.** The token is never serialised, and
the suite asserts its absence from the file: writing it down would both leak it and invite a
reader to think it means something after the process exits.

### 9.3 Record before delivery, and the state nobody may guess

`append()` writes the row and **`fsync`s it** before returning, then the deliverer calls
`settle()`. The fsync is the point, not hygiene: "the record is written before delivery" is
only true if the record is *durable* before delivery, or the crash that interrupts a send
takes the row with it — and an undetectable unattributed send is exactly what the ban exists
to prevent. `flock` serialises writers; `O_APPEND` keeps each line whole.

Outcomes are a closed, declared set — `intended`, `delivered`, `refused`, `failed`,
`abandoned` — declared for `worktree-reap.sh`'s `REAP_CODES` reason: a consumer routes on the
value, so an undeclared one is a silent new branch in somebody else's logic.

**Settlement is a new line; the original is never rewritten.** An audit trail whose rows can
be edited in place is one where the interesting row is the one that was overwritten.
`read_rows()` folds settlements over originals at read time.

**A row left `intended` is reported INDETERMINATE and never resolved.** At startup it means a
send that may or may not have landed; `delivered` would invent an event and `abandoned` would
erase one. `indeterminate()` lists them and `--indeterminate` prints them. Likewise an
unparseable line is kept as `{"unparseable": …}` rather than skipped — a ledger that silently
drops what it cannot read reports a clean history for a corrupted one, the same class of
defect as § 8's silently-skipped module.

**Where it lives: `<git-common-dir>/iahp-sendlog.jsonl`** — a sibling of `iahp-claims` and
`iahp-pm-coord.md`, **not** a file inside `<common>/iahp-server/`. The claim store is the
precedent: a durable, attributed, append-only record in the git common dir, worktree-shared
and never committed. It is deliberately outside the server's runtime directory because § 7
documents `registry.json` there as a cache that is *safe to delete* — and a ledger destroyable
by a documented cache-invalidation step is not a ledger. Deleting this file destroys
attribution and nothing rebuilds it.

### 9.4 Turn-boundary delivery — specified, not implemented

This is a property of the design; no code here enforces it. `isolation.md` requires "delivery
at a turn boundary rather than into a live keystroke stream", and **neither it nor § E15.5
defines the term** — the definition below is mine and should be read as a proposal.

**Detection is a conjunction, both halves read from the machine:**

1. **No descendant process.** The pane's pid has no child beyond the REPL itself — a tool call
   spawns children, so their absence is positive evidence the agent is not mid-turn. Read from
   the process table, never from a stored flag.
2. **Output silence for a debounce window.** The pane has produced no output for *N* ms
   (suggest 750). Guards the gap between two tool calls, where condition 1 is briefly true
   while the turn is very much alive.

**Enforcement: never send while the predicate is false.** The row is appended as `intended`,
the predicate is polled, delivery happens when it goes true, and on timeout the row settles
`abandoned` with **nothing sent**. The queue lives *in the ledger*, not in memory: a pending
delivery the server forgets on restart is an unattributed send waiting to happen.

**The failure mode if the boundary is misjudged, stated plainly because it is the reason to be
conservative.** Keystrokes land mid-tool-call and are consumed by whatever is reading stdin —
possibly a prompt the agent is answering — so the injected text is interpreted as an answer to
a *different question*, silently. Nothing in the receiving session can distinguish it from the
user's own input; that is the original sin the ban names. It is unrecoverable and invisible
from the receiver's side, **which is precisely why the ledger row must exist first**: the
ledger is then the only record that the injection happened at all. A misjudged boundary with a
ledger is a diagnosable incident; without one it is a session that mysteriously did the wrong
thing.

Both halves are heuristics over a REPL this library does not control, so the honest posture is
that the predicate will sometimes be wrong, and the design must make being wrong *survivable*
rather than claim it will not happen. A `--dry-run` that appends the row and settles
`refused: dry run` exercises every path but the keystroke, and should be the default until a
human has watched it land.

### 9.5 Images — the location is the interface, and the retention

**Decision: bytes go to `<git-common-dir>/iahp-server/outbox/<row_id>.<ext>`, the path is
passed to the session, and retention is 7 days *and* settled — `server.imageRetentionDays`,
default 7.**

The epic fixes the interface ("the location is the interface, not the bytes") and demands the
retention be stated. Four decisions:

- **Not `/tmp`.** The epic says `/tmp` clearing on reboot is "a property to rely on
  deliberately or not at all." **This does not rely on it.** An image whose lifetime is "until
  someone reboots" is unpredictable in both directions: gone before the session reads it, or
  resident for a month on a machine that stays up. The runtime dir is pruned on a stated rule
  instead. It is inside the deletable area, which is correct here — the bytes are payload, not
  attribution.
- **Pruning requires age *and* a settled row.** Two conditions, not one: an unsettled row's
  image is still live payload, so age alone must not remove it. `prune_outbox()` is implemented
  and tested; it never touches the ledger.
- **The row stores `image_sha256`.** Retention of bytes is bounded; retention of attribution is
  not. After the file is pruned the ledger still proves *which* image was sent, so an audit
  against a copy held elsewhere remains possible. This is the property that makes a 7-day byte
  window acceptable rather than a loss of evidence.
- **Why not delete immediately after delivery:** the ledger would then assert that an image was
  sent with nothing to check it against during the window when someone would actually look.

### 9.6 DRAFT replacement for `skills/baseline/references/isolation.md` — NOT APPLIED

To be applied **only when a send exists and E15.5 lands.** Two sites need it, not one (§ 9.7).

**Site 1 — replacing the three paragraphs at `isolation.md:41-58`** (from "There is currently
no attributed route" through "...no way to be accountable for either."):

> **There is one attributed route, and it is a server, not a command.** The iahp server's
> `send` endpoint qualifies: it resolves the receiving session to a durable identity derived from
> tmux (`session_id` + `session_created` + server pid + host, never the session *name*, which
> is renameable and reusable); it delivers only at a turn boundary, never into a live keystroke
> stream; and it appends a row to `<git-common-dir>/iahp-sendlog.jsonl` naming the **true**
> sender — pid, uid and start time read from the kernel over a UNIX socket, never a field the
> caller filled in — and `fsync`s that row **before** delivery is attempted. Mechanism:
> `minion-watch/icebox/server/server_sendlog.py`, `docs/e15-server-design.md` § 9.
>
> **`tmux send-keys` run by hand stays refused, and that is not a contradiction.** The server
> uses the same syscall underneath; what was ever forbidden is the *unattributed route*, not
> the mechanism. A bare `send-keys` from a shell cannot satisfy any of the three conditions —
> it has no durable identity for its target, no notion of a turn boundary, and no record of who
> typed. **The test is not which binary is invoked, it is whether the three conditions are
> met.** An agent reaching for `tmux send-keys`, a wrapper script around it, or any route that
> delivers without writing a ledger row first, is doing the forbidden thing.
>
> **Coordinate through disk first; the attributed send is the narrow exception.** The claim
> store and the PM coordination ledger remain the default: they are attributed, durable,
> already there, and a peer reads them when it is ready, which injects nothing into anybody's
> session. The send exists for the case disk cannot serve — a session mid-turn that will not read
> disk until it finishes, where the instruction is time-sensitive. Reaching for a send because
> it is quicker than writing a file is how an attributed channel becomes an unattributed habit.
>
> **One historical caution, because this route has been built before.** amux met this same bar
> and went unused. A channel that qualifies is not thereby justified; `docs/EPICS.md § The amux
> gate` applies to this one too.

**Site 2 — replacing the `Refused` row of the table at `isolation.md:286`:**

> | **Refused** | mutating another session's *live runtime*: its `jobs`, `tasks`, `teams`, `sessions`, its job supervisor, `pkill claude`, and **any send that does not go through the attributed route** | blocked. The **one exception** is the iahp server's `send` endpoint, which carries a durable session identity, turn-boundary delivery and a ledger row naming the true sender — the three conditions spelled out under **Driving or corrupting another live session** above. `tmux send-keys` by hand, or any wrapper that delivers before recording, remains refused |

### 9.7 What is wrong on contact with `isolation.md` as it reads today

Five findings. The first two matter most.

1. **`isolation.md:56` says `tmux send-keys` "stays refused, **and always will**" — and the
   server's send *is* `tmux send-keys` underneath.** There is no other mechanism. So the
   doctrine becomes self-contradictory the moment E15.5 lands unless the amendment separates
   the **mechanism** from the **route**. The epic's own phrasing carries the saving qualifier —
   "that `tmux send-keys` *by hand* stays refused" — but **"by hand" does not appear in
   `isolation.md`**. That gap is the single most likely way this amendment gets written wrongly,
   and § 9.6 states the test as "not which binary is invoked, but whether the three conditions
   are met."
2. **A second site needs amending and the epic names only one.** `isolation.md:286`'s table row
   says "blocked, with **no current exception**". The epic's done-means speaks of "that
   sentence"; fixing only the prose leaves the table contradicting it — precisely the
   "changing a behaviour obliges a sweep of what advertises it" class that E14.3 exists for.
3. **The epic does not acknowledge that this exact channel already failed its own gate.**
   `isolation.md:42-45` records that amux "gave a worker a durable identity and origin-stamped
   messages, which met the bar" and was removed as **unused**. So meeting the three conditions
   is necessary and has already been shown insufficient. E15.5 is the part of E15 most likely
   to be removed at the 14-day gate, and it is the one whose predecessor has a documented zero.
   Worth saying in the epic rather than discovering twice.
4. **"Coordinate through disk, not messages" is stated doctrine** (`isolation.md:52`) and an
   attributed send is a message. Without § 9.6's explicit "disk first, send as the narrow
   exception", E15.5 silently inverts a stated preference.
5. **"Turn boundary" is undefined in both documents.** § 9.4 proposes a definition; it is not
   inherited from anything, and it rests on two heuristics over a REPL this library does not
   control. If the amendment ships citing a turn boundary, something has to say what one is, or
   the condition is unfalsifiable.

---

## 10. E15.8 — remote exposure

**Scope of this section: the AUTH and CACHE decisions, not the exposure itself.** Nothing was
opened, started, bound off loopback, or registered to reach this section — `~/src/freeloadr`
was read, never run, and the server's own loopback bind (§ 5) is unchanged. The rail the epic
sets ("authentication lands in this part or this part does not land") is read here as deciding
the mechanism now and proving it only once something is actually turned on, which is a later
part's job.

### 10.1 What `~/src/freeloadr` actually offers, measured rather than assumed

Three candidate auth surfaces exist in that codebase, and only one of them is the one the epic
describes. Named so the rejection of the other two is evidence, not a preference:

| Surface | Where | Reaches a public (CF-tunneled) URL? | What it checks |
|---|---|---|---|
| `X-API-Key` / `SiteKeyStore` (`engine/internal/auth/sitekey.go`) | `requirePubLANAndAuth`, wired **only** onto `/admin/sites/{site}/...` deploy/list/delete/schedule routes (`engine/internal/server/server.go:574-606`) | **No.** Every route it guards also requires `isLocalRequest()` — LAN or loopback only (`middleware.go:74-90`) — and that LAN gate is independent of a valid key. `isLocalRequest` explicitly treats a request carrying `CF-Connecting-IP` as non-local (`middleware.go` comment, § M7/ADR-024): a CF-tunnel-relayed admin request is **denied by design**, not by omission. | A static per-site key, scoped to one or more site ids. |
| PocketBase user session via `Authorization` header (`extractV2Auth`, `engine/internal/server/fn_v2_invoke.go:1103-1144`; `sdk.Request.Auth`) | Populated for **any** request to a function-invocation route, public or not | **Yes**, but **opt-in per function.** The engine resolves the header into `req.Auth` (`Method: "pb"` only — `apikey`/`oauth` are documented in `sdk/request.go`'s comment but **never constructed anywhere in `engine/`**, confirmed by grep) and hands it to the function **whether or not it is set**. Nothing rejects an unauthenticated call before the function runs. `docs/EXTERNAL-SURFACE.md`'s own table records this verbatim: every `/fn/` route's Auth column reads **"none (function defines its own)."** | A PocketBase user record (login via PB's own `/api/collections/users/auth-refresh`), not a static secret. |
| `sdk.Request.RequireUser()` (`sdk/auth.go`) | Called **inside** function code, never by the engine | Same as above — only as strong as the function that calls it | A session **cookie** (opaque PB session id, or an HS256 JWT against a site-param secret) — a *third*, cookie-keyed identity path, distinct from the header path above and from the vary-token the epic cites |

**The epic's own phrase — "freeloadr's cache spectrum includes an `auth` mode keyed on the
`Authorization` header" — names a *caching* dimension, not an authentication mechanism, and
conflating the two is the trap this section exists to avoid.** `vary: ["auth"]`
(`README.md` § The cache spectrum) only prevents one caller's cached response being served to
another with a *different* `Authorization` value; it enforces nothing about whether a request
without one is let through. That enforcement, if any, is **"function defines its own"** per
the table above — i.e., it does not exist at the engine layer for the public plane, full stop.

**What freeloadr's own production deployment does about this, which is the strongest evidence
in this section.** `docs/EXTERNAL-SURFACE.md` documents the live boundary model (ADR-024) for
this exact codebase, running today on the user's NAS: the engine binds `127.0.0.1` only;
`/admin/*` is **excluded from the Cloudflare tunnel's forwarded paths** (`cloudflared`'s own
`config.yml` ingress list) and is reachable **only via an SSH tunnel** from the operator's own
workstation, where `sshd`'s pubkey auth is the entire authentication story. The doc states the
history plainly: **"Old bearer key reuse — no bearer keys in the new model (replaced by SSH
tunnel for admin)."** The threat model section is explicit that this is a *deliberate
narrowing*, not an oversight: a compromised Cloudflare account or a compromised operator
workstation are the acknowledged residual risks, and both are considered acceptable for a
solo-operator trust boundary — bearer-key-over-CF-tunnel was tried for admin-equivalent risk on
this exact platform and was *retired* in favor of SSH.

### 10.2 Decision 1 — the authentication mechanism: an SSH tunnel to the loopback bind, not a
header check inside a freeloadr function

**Decision: iahp-server is never added to a Cloudflare Tunnel's forwarded-path list. The only
path in is `ssh -L <port>:127.0.0.1:<port> <user>@<host>` (or the equivalent through whatever
zero-inbound-port remote-access transport the operator already uses to reach this machine —
see the open question below), landing on the same loopback bind § 5 already specifies.
Authentication is SSH's own public-key authentication, not an HTTP header the server or a
freeloadr function inspects.**

Chosen over, each with what ruled it out:

- **A custom freeloadr function proxying to iahp-server over `req.HTTP`, gated by
  `req.Auth != nil`.** Rejected because that gate does not exist at the engine layer (§ 10.1) —
  it would be enforcement this design writes and owns inside a Go function compiled against a
  third-party SDK, which is exactly the "authentication as an afterthought bolted onto a
  function" shape the epic's own production deployment moved away from for equivalent risk.
  It also means the entire auth story for steering a session, running a reap, and reading the
  user's real private notes would rest on a hand-written `if req.Auth == nil { return 401 }` in
  new code nobody has reviewed under load, rather than on `sshd`, which already is.
- **The `X-API-Key` / `SiteKeyStore` mechanism.** Rejected outright: it is wired only onto the
  admin **management** plane inside the freeloadr engine itself (deploying/listing/deleting
  *its own* functions), is LAN-gated regardless of key validity, and has no attachment point on
  the public invocation plane at all. Adopting it would mean reimplementing iahp-server's nine
  endpoints *as* freeloadr admin routes, which is not what this part asks for and would make
  freeloadr a second server rather than a tunnel.
- **A new bearer-token scheme invented for this server** (a shared secret compared in
  `iahp_server.py` itself). Rejected on the same evidence as the first bullet, one level more
  directly: freeloadr's own operators tried this shape ("bearer key reuse") for the identical
  risk class and retired it. Inventing a fresh version of the thing just abandoned, inside a
  codebase that already demonstrates the alternative working, is not a reasonable default.

**What this buys, concretely, against the epic's own proof requirement.** "An unauthenticated
request is rejected and the rejection is demonstrated, not asserted" becomes: there is no
publicly routable path to demonstrate a rejection *from*, because no tunnel ingress rule names
this server's host or port. An off-machine `curl` at any public hostname/path that might guess
at it gets whatever `cloudflared` returns for an unmatched ingress rule (its default 404) or a
bare connection failure if no hostname exists for it at all — the same "connection refused"
proof § 5 already relies on for the LAN case, now re-run from off the LAN. "The authenticated
success" is the SSH tunnel landing and a `curl 127.0.0.1:<port>/health` through it returning
200 — authenticated by the operator's SSH key, which is a credential already provisioned for
this exact purpose on this exact machine's admin-equivalent surfaces.

**This is a divergence from the epic's named mechanism, stated rather than hidden.** The epic
frames freeloadr as "the mechanism"; this decision uses freeloadr only as the *evidence* for
the shape of the mechanism (§ 10.1), not as the transport. If the epic's owner wants the server
specifically reachable *through* freeloadr's Cloudflare Tunnel regardless, the honest fallback
is the first rejected option above (a custom proxying function, self-enforcing `req.Auth`), with
its cost stated plainly: new Go code, a PocketBase user account standing in for "the operator,"
and an auth boundary this design would be authoring from scratch rather than reusing one that
already exists and is already trusted for equivalent risk on this user's own infrastructure.

**Open question this section does not resolve, because it is infrastructure the operator
already has or does not, not a freeloadr or iahp-server decision:** what carries the SSH
tunnel itself — a directly port-forwarded `sshd` on this machine's router, or a mesh VPN (e.g.
Tailscale, which also "makes an engine reachable without opening an inbound port" by the same
logic the epic uses to justify a Cloudflare Tunnel, via `tailscale ssh` or a Tailscale-assigned
address instead of a public hostname). Both satisfy this decision identically from
iahp-server's side; which one exists on this machine today is a fact to check, not a design
choice, and is left to whoever proves § 10's demonstration.

### 10.3 Decision 2 — cache policy, endpoint by endpoint

**Every endpoint this design has specified is `no-cache`, with no exceptions.** Walking § 5's
nine endpoints against freeloadr's four-mode spectrum (`immutable` / `ttl` / `revalidate` /
`no-cache`):

| Endpoint | Mode | Why |
|---|---|---|
| `GET /health` | `no-cache` | The canonical liveness answer (`pid`, `uptime_s`, `registry_taken_at`) — the exact shape of the amux `workers list` defect if a cache ever sat in front of it. |
| `GET /config` | `no-cache` | § 3's whole design is "the file is the source of truth on every request, not at startup"; caching the HTTP response reintroduces the staleness § 3 spent three rules eliminating at the file layer. The `digest` field is also a concurrency token for `PATCH` — serving a stale one is serving a token that will spuriously conflict, which is the safe direction but still a correctness leak worth naming. |
| `POST /config/reload` | `no-cache` | A mutation-adjacent report (`changed`, new `digest`); a POST, and not cacheable by HTTP semantics regardless, declared explicitly for defense in depth. |
| `PATCH /config` | `no-cache` | A mutation. A cached 200 replayed to a second caller would assert a write that caller never made. |
| `POST /rescan` | `no-cache` | Liveness-shaped: `registered` / `retained_unreachable` / `skipped_forgotten` describe the machine's state *right now*; a cached response is a cached rescan result reported as fresh, the same defect one layer up. |
| `GET /projects` | `no-cache` | Named explicitly by the epic's own example ("a cached session inventory is a cached liveness answer"). `reachable` is computed live per § 7; caching the envelope caches the live answer inside it. |
| `GET /projects/<key>` | `no-cache` | Same object, narrower scope — same reasoning. |
| `POST /projects/<key>/forget` | `no-cache` | A mutation. |
| `DELETE /projects/<key>/forget` | `no-cache` | A mutation. |

**Nothing here is `immutable`, `ttl`, or `revalidate`-eligible, and that is the honest result
rather than an incomplete table.** Those three modes exist for content that is either genuinely
static (a fingerprinted asset) or tolerant of staleness for a bounded window. This server emits
neither: every response is either live machine state (liveness, the registry, session/claim
data — all explicitly computed fresh per request by §§ 4/7) or the direct result of a write.
**A server with no static output has nothing for freeloadr's caching layer to do** — which is a
second, independent reason (beyond § 10.2's auth finding) that routing this surface through
freeloadr's public/CDN plane buys nothing: the feature that plane exists to provide does not
apply here.

**For parts not yet wired to HTTP** (E15.2's board, E15.4's sessions, E15.6's reap, E15.7's
apocrypha — all pure-logic modules today, per `docs/EPICS.md` and this worktree's own commits):
this table cannot list their eventual paths, because none is theirs to invent here (§ 8 — a
route module is each part's own file). The **rule** that binds them is stated instead, so § 8's
validator or a reviewer can hold a new `ROUTES` entry to it without re-deriving it: *if a
response reflects anything that can change on this machine without that endpoint being called
— a file's content, a process's liveness, a claim, a session, a card's lane — it is `no-cache`.
`immutable`/`ttl`/`revalidate` are for a part that is serving something unconditionally static,
and no part of E15 has proposed one yet.*

### 10.4 Decision 3 — what fails open, enumerated

**If any part of this surface is ever reached without authentication — a misconfigured tunnel
ingress rule, a function that forgets its own `req.Auth` check, or anything else that defeats
§ 10.2 — this is what an unauthenticated caller reaches.** Listed per part, present tense for
what is already built and pure logic, prospective for what the epic has specified but no part
has implemented an HTTP route for yet:

- **E15.1 (config and registry, built, HTTP-live today):** the absolute path of every
  `scanRoots` entry and every managed/registered repo on the machine (`GET /projects`); the
  absolute path of `apocrypha` — i.e., *where the user's private notes live on disk*
  (`GET /config`); the ability to rewrite `scanRoots`/`managed`/`port`/`apocrypha` (`PATCH
  /config`); the ability to trigger a full filesystem scan (`POST /rescan`); the ability to
  hide or restore any project from the inventory (`POST`/`DELETE .../forget`).
- **E15.2 (the board, pure logic today, no route yet):** read access to every task and epic
  title across every managed repo (which may describe unreleased work, security findings, or
  internal plans in their own text) and, via the five mutations this session built, **write**
  access: change any card's priority, rewrite any card's text, delete any card and the lines it
  owns, mark any task complete, reorder any list — in `docs/TODO.md` and `docs/EPICS.md` of
  every managed project.
- **E15.4 (session inventory and lifecycle, per the epic's own text, not this session's work):**
  the list of every live tmux session across every managed project — which is a real-time map
  of what the operator is doing — plus start, rename, and **terminate**, a destructive verb
  against a session that may hold uncommitted work.
- **E15.5 (the attributed channel, designed in § 9, explicitly not built and not exposed):**
  were it ever reachable, the ability to inject keystrokes into a live agent session — remote
  instruction injection into a running tool-using process. § 9.3 already puts this endpoint on
  a UNIX domain socket rather than the TCP surface the rest of the API uses, specifically
  *because* TCP loopback carries no peer-credential check; that same property is why this
  decision does not even consider routing it through a tunnel at all, SSH or otherwise, without
  a dedicated review this section does not attempt.
- **E15.6 (reap, per the epic's own text):** the ability to run the worktree reaper remotely —
  a verb that deletes branches and worktrees across every managed repo based on its own
  liveness/dirty-state judgment, with the user not present to catch a wrong one.
- **E15.7 (apocrypha, built this session, no route yet):** read access to the user's **real**
  private working material — train of thought, decisions, session notes across 35 project
  directories today — and write access, including the ability to overwrite a file an
  unauthenticated write should never have reached, guarded only by the digest check `_shared/
  server_apocrypha.py` already has, which refuses a *stale* write but refuses nothing about
  *who* is writing.

**This list is why the epic's own framing — "an open endpoint that can steer sessions and read
private notes is not a partial success" — is read literally in § 10.2 rather than as rhetoric.**
Every part built so far, and every part specified but not yet built, lands in this list. There
is no low-risk subset of this surface today that would be safe to expose without § 10.2's
mechanism; that is itself evidence for keeping all of it behind the one tunnel rather than
sorting endpoints into a public tier and a private one.

### 10.5 What this section does not decide

No code was written and nothing was started. `~/src/freeloadr` was read, not built or run — the
single binary at `~/src/freeloadr/freeloadr` was never invoked, no `.env` was created, no
`freeloadr init` was run, and no Cloudflare Tunnel exists for this host. The give-up condition
("freeloadr's auth story cannot be established from its own source and docs") was **not**
reached — § 10.1's table is the established story, with file:line citations, and the decision
in § 10.2 follows from it rather than substituting for it.

**What § E15.8 asserts that the code does not fully bear out:** the epic's framing — "freeloadr's
cache spectrum includes an `auth` mode keyed on the `Authorization` header; whatever is chosen,
the measure is a demonstrated rejection" — reads as if the `auth` vary token were itself an
enforcement mechanism. It is not; it is a cache-key dimension layered on top of whatever
enforcement a function chooses to apply, and the engine applies none by default on the public
plane (§ 10.1). The epic is correct that *a* rejection must be demonstrated; it is this
section's finding that the engine does not supply one off the shelf for the plane the epic
describes, which is why § 10.2 chooses a different plane entirely.

### 9.8 Two turn-boundary signals that do not work, and the two that do

§ 9.4 proposed the boundary predicate as "no descendant process AND output silence". **Both
halves were wrong on contact with the machine, and the suite caught one of them by actually
delivering text into a running loop** before the predicate was fixed. Recording the failures
because each is the kind of thing a design assumes and a reader would otherwise re-assume.

| signal | verdict | measurement |
|---|---|---|
| descendant processes | **unusable** | `#{pane_pid}` is the *shell*, not the agent: a real Claude session shows `-zsh` with `claude` as its child, so "no descendants" is never true. Worse, an **idle** Claude session was carrying a benign long-lived `caffeinate` child — so descendant *presence* does not mean mid-turn either. Rescuing it needs an allowlist of benign child names, which is a guess that goes stale. |
| `#{window_activity}` | **unusable** | **Whole-second granularity.** A session emitting once a second reads as "silent for up to 1.9 s" in the window before its next line, so a 1.5 s debounce declared a boundary mid-turn and delivered into a running loop. This was a real mid-turn delivery, found by the suite, not reasoned about. |
| `#{pane_current_command}` | **unusable alone** | Reported `bash` both busy and idle. A non-interactive script runs **without job control**, so it never moves a child into its own process group and tmux's single-command answer cannot see the `sleep`. |
| **the tty's foreground process group** | **works** | `ps -t <tty> -o stat=,comm=`, keeping rows whose state carries `+`. Measured `[bash sleep]` while busy, `[bash]` while waiting on `read`. This is semantically the right question: it is literally *what would consume the keystrokes*. |
| **rendered-pane stability** | **works** | A digest of `capture-pane -p`, sampled twice across the debounce. Three different digests across a busy loop; byte-identical once the session was waiting. No timestamp granularity to defeat it and it is unaffected by whether a client is attached. |

So the predicate is: **nothing but the shell or the REPL in the foreground process group, AND
the rendered pane unchanged across the debounce.** `boundary_state()` therefore *blocks* for
the debounce, because "nothing is being emitted" is a claim about an interval, not an instant.
Debounce default is **2.0 s** — it must exceed the gap between a busy session's outputs.

**Where it still degrades, reported rather than hidden.** For a REPL the foreground conjunct
cannot discriminate — `claude` is foreground whether or not it is thinking — so the answer
rests on pane stability alone, and `Boundary.degraded` says so. A session **thinking without
emitting** for longer than the debounce reads as idle. That is not solved. What makes it
survivable: a conservative debounce, no automatic retry, `dry_run=True` as the default, and
the ledger row existing regardless — a misjudged boundary with a ledger is a diagnosable
incident; without one it is a session that mysteriously did the wrong thing. **The foreground
conjunct is verified for a shell session and unverified for a live Claude session**, because
verifying it would mean driving one of the user's real sessions.

### 9.9 The send, as built

`minion-watch/icebox/server/server_send.py` + `minion-watch/icebox/tests/test-server-send.sh`. **34 assertions, 0 fail**; the
ledger's own suite still 25/0 and `server_sendlog.py` unmodified.

**The three conditions, each a code path rather than a claim.** Durable identity via
`server_sendlog.resolve_seat()`, and an unresolvable target is **refused** — a send with no
identity is the unattributed send the library forbids. Ledger row first, fsynced, sender
derived from the kernel, with no `sender=` parameter anywhere in the module to pass one.
Boundary per § 9.8, which refuses rather than forcing when the boundary never arrives.

**Two rails that are structural, not disciplinary:**

1. **Managed-root membership.** `send_text`/`send_image` take `managed_roots` and refuse any
   target outside them, answered by `server_sessions.inventory()` rather than re-derived. This
   is what makes a misaimed send *impossible* rather than unlikely: the suite passes only its
   own temp directory, so no bug in it can reach a real session, which live in `~/src`.
2. **Re-resolution immediately before delivery.** Between resolving the target and reaching
   the boundary, the session can die and a **new session can take its released name**. The session is
   re-resolved and its `seat_id` compared right before the keystrokes go out; a mismatch
   refuses. Without this, waiting for a boundary is itself the window in which a send lands in
   the wrong session — the exact failure a durable identity was supposed to prevent.

**Delivery is literal.** `send-keys -t … -l -- <text>` then a separate `Enter`. Without `-l`
tmux parses its argument as **key names**, so content containing `C-c` would interrupt the
session instead of delivering two characters; `--` stops a leading `-` being read as a flag. The
submit is a separate explicit `Enter` so it cannot be smuggled inside the payload. Asserted:
`C-c and $(whoami) and -n DELTA` arrives byte-for-byte and the session survives.

**`dry_run` defaults to True.** Every path but the keystroke runs and the row settles
`refused: dry run`. Deliberate, because the boundary predicate is a heuristic over a REPL this
library does not control and the cost of being wrong is an instruction a live agent may act on.

**Proof, from the target's side rather than the sender's.**

- *Two independent records of one event.* The target runs a reader that appends what it reads
  to its own transcript — a file written by the target's process, not by the sender — and the
  ledger row is read back from disk by row id. Both carry the same text; the row also carries
  the session id and the true sender pid.
- *Mid-turn delivery lands after the turn.* The target emits once a second for six seconds,
  then records `turn-ended`, then reads. The send is initiated mid-turn (asserted: the
  predicate reads `False`, foreground `[bash,sleep]`). It waited **6.7 s**, and the target's own
  transcript shows the text arriving **2.05 s after** `turn-ended` — a gap exceeding the
  debounce, which is what distinguishes a genuine wait from text the tty merely buffered. And a
  watcher polling `capture-pane` throughout asserts the text **never appeared in the target's
  rendered pane while it was busy**, which it would have, since a tty echoes what is typed.
- *Refusals, red then green.* An unresolvable target is refused naming that reason. Then the
  dangerous case: a session that **exists** but sits outside every managed root. A raw
  `send-keys` **does** reach it (RED — the danger is real, proven on a session the suite
  created), and `send_text` refuses the same session (GREEN), with nothing arriving.

**The image half.** Bytes are copied to `<git-common-dir>/iahp-server/outbox/send-<ts>-<rand><ext>`
and the **path** is delivered, never the bytes — asserted from the target's transcript. **Not
`/tmp`, and not relying on reboot-clearing**: an image whose lifetime is "until someone reboots"
is unpredictable in both directions. Retention is **7 days AND the row settled**, and it is
enforced rather than documented — the suite ages a file 40 days, prunes, and asserts the file
is gone while `image_sha256` remains in the ledger, so **attribution outlives the bytes**.

**Why the file is named before the row is written.** `prune_outbox()` matches files against the
path their row names. Staging the copy under a temp name and renaming it afterward would let the
row record a path that does not yet match the file on disk, and nothing would ever be pruned:
every image sent would stay on disk forever, which is exactly the disk leak § E15.5 warns about.
Naming the file before the row is written is what keeps the two from being able to disagree.
