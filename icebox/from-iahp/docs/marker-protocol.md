<!-- Extracted from iahp:skills/claim/SKILL.md at c7a44389, 2026-12-10 -->
## Act on the marker — one call, before the worker loop

**Every project registered with an iahp server carries `.iahp/marker.json`, and this is the one
call that acts on it.** `skills/AGENTS.md § What to do now` names the file; this is what to do about
what it says. Run it **first, from the project's root**, and it either answers `no marker`
(exit 3 — nothing to do, move on) or prints the two asks, the other sessions' blocks already
read off disk, and the commands below.

```bash
python3 _shared/project_asks.py brief    # run from the project root; `_shared/` is this library's
```

`_shared/` resolves the way every other reference in this library resolves — from the install
this skill was loaded out of — so an agent that cannot place it has already placed the skill.

**Why a call and not a paragraph.** `docs/EPICS.md § E24.3` names the failure this is built
against: *"a skill that reads the marker and then does nothing, because the marker's asks are
prose and the skill is allowed to ignore prose."* Baseline's rule is that an unenforced rule
something else **relies on** is a different kind of problem from one nobody relies on. The
operator's request is "the skills act on it", so the acting part has a body:
`_shared/project_asks.py`, whose `brief` / `post` / `daemon` / `ask` / `status` verbs are the whole
of the mechanism, and each is an invocation below rather than a name. Rewriting this paragraph
changes nothing an agent can skip.

**Ask one — the ledger.** The path is the marker's `ledger` field, which is
`<git common dir>/iahp-pm-coord.md`: one file for the whole codebase, so every worktree and
every session reads the same one. Read it before acting and post your own block before acting.

```bash
python3 _shared/project_asks.py post \
  --session "$IAHP_WORKER_ID" --doing "<what you are about to do>" \
  --touched "<files or areas>" --handing "<what you leave for the next session>"
```

It prints the other sessions' blocks **before** it writes, because the read is half the ask.
Re-posting with the same `--session` refreshes your block in place rather than appending a
second one. `skills/pm/SKILL.md § CD1` already carries the same file for pm, under a narrower
condition — this is that rule, unconditionally, for anyone in a registered project.

**Ask two — the daemon.** `daemon.json` goes at the **project root** (not in `.iahp/`, not in
the skill), takes `{"daemons": [{"id", "command": [<strings>], "cwd", "watch"}]}` where
`command` is an argv **list** and `{port}` in it becomes a free port, and iahp re-reads the file
on every request — so writing it is the whole registration. The operator then gets Start, Stop,
Restart, Inject and a log tail for it on the Servers screen.

```bash
python3 _shared/project_asks.py daemon --id <name> --command '["<argv>", "{port}"]' \
  --cwd . --watch <path>
```

**No library skill ships a `daemon.json`, and none should.** `server_daemons.discover()` reads a
skill's recipe beside its own `SKILL.md` in *this* repo, and a placeholder there would put a row
on the operator's board for a process nobody runs. A project registers through the managed-project
route instead, which is why this section tells you where the file goes.

**Read what the command prints about `origin`.** Discovery is fed the server's own registry —
`server.managed` **∪** every project a scan found — so a `daemon.json` at the root of any
registered project is listed, whether the operator declared it or a scan root merely contained
it. (Until E25.1 it was fed `server.managed` alone, which meant a scanned-only project carried
a marker whose ask could never succeed; `T-DAEMON-DISCOVERY-MANAGED-ONLY`, fixed by
the `servable_projects` function in `server_daemons.py`, in the minion-watch repo (~/src/minion-watch).) What `origin` now tells you is how long the
project survives: `declared` is kept even when unreachable, `discovered` is kept only while a
scan still finds it. If `daemon` says the recipe is not listed, the recipe or the registration
is at fault — never the mode of discovery. Ask again at any time with
`python3 _shared/project_asks.py status`, which reads the recipe and asks the server what it
lists without writing anything.

**And the third command — `ask` — which acts on a daemon rather than registering one.** It is
not one of the marker's two asks; it is what an agent can do once this project HAS a daemon, and
an agent working in a registered project can reach it knowing nothing but its own working
directory: not the server's port, not the daemon's `<path>::<id>` key, not the route, and holding
no credential.

```bash
python3 _shared/project_asks.py ask --id <name> --verb restart \
  --why "<one line the operator will read on Servers>" --session "$IAHP_WORKER_ID"
```

It writes ONE request file into `<project>/.iahp/requests/` — beside the marker, and covered by
the same `.git/info/exclude`, so asking dirties nothing in `git status`. The server settles it on
the loop it already runs and writes the receipt **back into the same file**: `acting` before the
verb, then `done`, `refused` or `failed`. **A request is settled exactly once** — the presence of
`settled` IS the state, so the file is a record rather than a timer, there is nothing to reset on
a server restart, and a daemon cannot be restarted for ever by a request left behind on purpose.
Read the answers with `python3 _shared/project_asks.py status --id <name>`, which prints every
request this project has made with the server's own words beside it; the Servers screen shows the
same block.

**THE SERVER DECIDES WHICH VERBS AN AGENT MAY CARRY — not this tool, and not this paragraph.**
`AGENT_VERBS` is `restart, stop`; `forget` and `start` are refused, each with its own reason
rather than a shared "not allowed", because a message that says the same thing for both teaches an
agent that the rule is a list instead of a reason. One question decides all four — *whose fact
does the effect change?* `restart` and `stop` change a fact about the daemon you named, and an
ordinary start from the same recipe undoes it. `forget` gives the port to whatever is allocated
**next**, so an agent naming its own daemon would be deciding what a *different* daemon binds to,
and it deletes the output, which no start brings back. `start` is the one verb that marks a daemon
as one the server should bring back after the server itself restarts, and a process enrolled in
that lifetime outlives the session that asked for it. `restart` is itself refused on a daemon that
is not running, so it cannot become a back door to `start`. **So `--verb forget` is written
anyway and refused by iahp** — `project_asks.py ask` has no client-side allowlist on purpose, since
a tool that declined would mean the server never saw the request and the sentence you read was the
tool's manners rather than iahp's rules, with nothing left to test. The full argument is in the
comment above `AGENT_VERBS` in `server_daemons.py`, in the minion-watch repo (~/src/minion-watch).

**AND IT IS A FILE THE SERVER NOTICES RATHER THAN A CALL THE AGENT MAKES, BECAUSE THIS SERVER HAS
NO WAY TO AUTHENTICATE ONE.** A loopback POST that mutates a supervisor is indistinguishable from
any other loopback POST: any process on this machine can send one, and there is no token, session
or origin to check that it was the operator — so a route would be an unauthenticated
supervisor-control surface, and the agent would have to read the marker for the port and
`GET /daemons` for the key to call it, which is the two-step knowledge this whole section exists to
remove. The file needs neither an address nor a secret: iahp reads the directory it **found the
request in** and builds the daemon key from there beside the `id`, never from a field inside the
file, so a request can only ever name a daemon in its own project — structurally, with no allowlist
and no check to forget.

**In a linked worktree there is no `.iahp/` of your own** — the marker is written at the
registered path, and `git rev-parse --git-common-dir` means your worktree is the same
repository. `project_asks.py` falls back to the primary checkout's marker and says where it read
it from, which is why the command above runs from wherever you are.

