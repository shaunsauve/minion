# Harness session extras (T-HARNESS-SESSION, T-SESSIONS-NAME, E81)

**What this is.** An AI session stays the same few facts on every harness. When that harness also keeps its own record of the session, Minion shows those extras on that session. A harness with no such record shows none. Design only. **seen** means a path and field names read on this Mac on 2026-12-27 (names and short titles only). **unverified** means nobody has checked it.

**Asked (operator, 2026-12-27).** *"can minion include its its session details if its part of harness constructs, such as grok projects. Each harness seems to have its own ontology, so this is something that should be considered an auxiliary set of representations that don't port to every agent session"*

**Rename, same day (operator screenshot of the Agents list).** The user-visible list is **Sessions**. Hidden page **Agent** → **Session**. Plugin id stays `agents`. Activity stays Activity. Glance title stays Activity.

**Decided already (do not re-open).** Universal AI session does not grow required fields. New noun **harness extras**: optional bag keyed by harness id. Missing bag = no extra UI. First slice **Grok**, surface = Activity **Session page** only (today’s agent page). Grok’s session-folder grouping is **not** Minion Project. Subagents stay nested (AG3). AG7: no prompt text, no chat, no args with secrets. Glance / MCP / Phone: Proposed, not built. Claude / Codex / Gemini bags: Proposed, not built.

## The promises
1. The Sessions list and the Session page use those words. Plugin id `agents`, topic ids `agents` / `agent`, Activity, and the glance title Activity stay.
2. A Grok AI session whose folder holds extras shows them on that Session page. A Claude (or Codex, Gemini, MiniMax) session shows no Grok fields and no empty extras card.
3. Grok’s grouping folder is labelled as Grok’s. It is never drawn as Minion Project.
4. Nested Grok subagents appear as extras of the parent session. They are not a second Minion agent (AG3).
5. No prompt, no chat, no `last_recap`, no subagent `prompt` reaches the page (AG7).

## Rules that must always hold
- **HS1. The AI session does not grow.** Required session facts stay harness, place, working/idle, account, model, AI session id, times. Harness extras are an optional bag `extras: { harness, … }` on that session. Absent bag, or a bag whose harness has no reader: the page draws no extras block.
- **HS2. Keyed by harness id.** The bag’s `harness` is the same id AG-PLACE uses (`grok`, `claude`, …). A Claude session never carries a Grok bag. A Grok field that is missing is omitted; it is never filled with `""`, `—`, or a Claude stand-in.
- **HS3. Read the harness folder, write nothing.** Grok extras come from `~/.grok/sessions/<url-encoded cwd>/<id>/` (and that account’s `GROK_HOME` / `homes/<id>` the same way AG4 already searches). Minion does not copy them into userData, history, or `projects.json`. No new file under userData.
- **HS4. Surface is the Session page.** First slice draws extras on the hidden topic `agent` (label **Session**). Not the Sessions list, not Activity overview, not the glance, not MCP `activity`, not Phone.
- **HS5. Grok project is Grok’s grouping.** The parent folder name under `~/.grok/sessions/` is URL-encoded cwd (**seen**: `%2FUsers%2Fuser%2Fsrc%2Fminion` → `/Users/user/src/minion`). The page labels it **Grok project** and shows the decoded path (`~`-shortened). Minion Project stays the git place / `projects.json` name already on the page.
- **HS6. Subagents stay nested.** Grok writes `<session>/subagents/<id>/meta.json` (**seen**, 241 folders on the example session). The Session page lists them under that session. A sibling folder whose `summary.json` has `session_kind: "subagent"` is the same child, not a second Sessions row. AG3 still nests a child process under its parent.
- **HS7. AG7 holds on extras.** Allowed Grok strings: `generated_title`, `last_turn_summary` (Grok’s own short turn note), `git_root_dir`, grouping path, subagent `description` / `subagent_type` / `status` / `effective_model_id`. Forbidden: `chat_history.jsonl`, `events.jsonl`, `system_prompt.txt`, `last_recap`, `prompt` on `meta.json`, tool args, `updates.jsonl` bodies.
- **HS8. Read-only, same roots as AG4.** The Session page (or the plugin round that feeds it) reads `summary.json` and `subagents/*/meta.json`. It never writes those files (AG1). History `grokJob` stays a token scan: it may keep reading `summary.json` for `info.cwd` / `grok_home` / `info.id` only.
- **HS9. Missing extras are silence.** No `summary.json`, unreadable JSON, or a field absent: omit that row. Do not invent a title from the session id. `last_turn_summary` is absent on most Grok sessions (**seen**: 3 of 281 under the minion grouping on 2026-12-27); omit the row, do not show a blank.
- **HS10. Rename is labels only.** Topic id `agents`, hidden id `agent`, plugin id `agents`, glance `topic: "agents"`, call names `openAgents` / `tmuxAgents` stay. Visible: sidebar **Sessions**, list page title **Sessions**, hidden topic **Session**, back link **Sessions**, Activity **All sessions ›**, project-page card **Sessions**, New-schedule Project source **Sessions**. Activity heading **Activity** and glance title **Activity** stay. Chart copy **Agents working** / **Top agents** stay (Activity’s overview, not the list name).

## Grok extras (first slice)

Each promised field was read on this Mac on 2026-12-27 unless marked **unverified**.

| Page label | Source | Example (seen) |
|---|---|---|
| Title | `summary.json` `generated_title` (same text as `session_summary` on the example) | `Minion glance bars, In use heading, site shot` at `~/.grok/sessions/%2FUsers%2Fuser%2Fsrc%2Fminion/01a2876b-c691-7890-8517-e4e686753323/summary.json` |
| Last turn | `summary.json` `last_turn_summary` when present | `` `main` @ d940ade pushed; nothing to dispose `` on that same file. Absent on 278 of 281 sessions in that grouping. |
| Grok project | parent folder of the session dir, URL-decoded | `%2FUsers%2Fuser%2Fsrc%2Fminion` → `/Users/user/src/minion` |
| Git root | `summary.json` `git_root_dir` when present | `/Users/user/src/minion/` on the example. Missing on 4 of 281; omit. History already refuses this field for repo keying (`minion-history.md`); showing it as Grok’s path is a different use. |
| Subagents | `<session>/subagents/<id>/meta.json` | 241 folders on the example. Fields used: `subagent_id`, `subagent_type` (`ic-researcher`), `description` (`Amend glance short-spark spec`), `status` (`cancelled`), `effective_model_id` (`grok-4.6`). Never `prompt`. |

Not in the first slice (Proposed, not built): `last_recap`, `head_branch`, `head_commit`, `git_remotes`, `agent_name`, `num_messages`, `num_chat_messages`, `reasoning_effort`, `sandbox_profile`.

Claude contrast (**seen**): `~/.claude/projects/-Users-user-src-minion/b035255e-4727-4f89-820a-e084b703cf20.jsonl` is a transcript file, not a session folder with `summary.json`. First record keys include `sessionId`, `type`; no `generated_title`, no `last_turn_summary`. Codex (**seen** layout only): `~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl`. Those harnesses have no Grok bag.

## Session page layout (picked)
A **Grok** card after Details, only when `extras.harness === "grok"` and at least one HS field is present. Rows: Title, Last turn, Grok project, Git root, then a nested Subagents table (type, description, status, model). Details keeps today’s universal rows (Harness, Project, AI session id, …). Claude Session pages keep today’s Details and draw no Grok card.

Alternative left on the table: extra rows inside Details. Rejected so a Claude page cannot grow empty Grok labels.

## Scenarios
- **Good: Grok session with extras.** Open the Session page for the Grok run matched to `01a2876b-c691-7890-8517-e4e686753323`. The Grok card shows title `Minion glance bars, In use heading, site shot`, last turn `` `main` @ d940ade pushed; nothing to dispose ``, Grok project `~/src/minion`, git root `~/src/minion/`, and nested subagents including `ic-researcher` / `Amend glance short-spark spec`. Details still shows Minion Project and AI session id. The word Project on Details is Minion’s; Grok project is only on the Grok card.
- **Good: Claude session.** Open a Claude Session page. No Grok card. No Title / Last turn / Grok project rows. Details unchanged.
- **Good: Grok session with no last turn.** `generated_title` shows; Last turn row is absent.
- **Good: rename.** Sidebar reads **Sessions**. Opening a row opens **Session**. Back reads **Sessions**. Activity still reads **Activity**. Glance title still **Activity**. Project page card **Sessions**. New-schedule source button **Sessions**.
- **Bad: empty Grok fields on Claude.** A Claude page showing Title — or Grok project —. HS1 / HS2 fail.
- **Bad: Grok project drawn as Minion Project.** Details Project becomes the encoded folder or the Grok label replaces the git place. HS5 fails.
- **Bad: subagent prompt on the page.** Any `meta.json` `prompt` text. HS7 fails.
- **Bad: subagent as its own Sessions row.** A `session_kind: "subagent"` folder listed as a top-level session. HS6 / AG3 fail.
- **Bad: extras on the glance or MCP.** First slice does not put the bag there.

## The test that fails today
Live (or a sandbox that can read the real Grok home): open Activity → Session for a Grok run whose matched log is

`/Users/user/.grok/sessions/%2FUsers%2Fuser%2Fsrc%2Fminion/01a2876b-c691-7890-8517-e4e686753323/summary.json`

That file holds `generated_title` `Minion glance bars, In use heading, site shot`, `last_turn_summary` `` `main` @ d940ade pushed; nothing to dispose ``, `git_root_dir` `/Users/user/src/minion/`, and the session folder holds nested `subagents/` (241 `meta.json` files). After the build, the Session page shows those extras on a Grok card, labelled Grok project for the decoded grouping folder, and a Claude Session page shows none of them.

**Red today.** `tray/plugins/agents/agent.js` Details draws Harness, Project, Folder, Account, Model, AI session id, Log folder — never `generated_title`, `last_turn_summary`, `git_root_dir`, or Grok subagent `meta.json`. `rg generated_title tray/plugins/agents tray/history/logs.mjs` is empty. `tray/history/logs.mjs` `grokJob` reads `summary.json` for `info.cwd`, `grok_home`, and `info.id` to charge tokens from `usage.json` / `updates.jsonl`. `tray/plugins/agents/logs.mjs` Grok match reads `summary.json` for `info.cwd`, `created_at`, `current_model_id` only. Sidebar topic label is still **Agents** (`tray/plugins/agents/package.json`).

Rename red (T-SESSIONS-NAME, separate coder): `package.json` topics `label: "Agents"` / `"Agent"`; `page.html` `<title>Agents</title>`; `agent.html` back link `Agents`; `activity.html` `All agents ›`; `tray/app.html` `#pvAgentsTitle` `Agents`; `tray/plugins/scheduler/editor.html` `#srcAgents` `Agents`.

No unit suite this task.

## Where the code differs today
- Session page (`tray/plugins/agents/agent.html`, `agent.js`): universal Details only. No extras bag, no Grok card.
- Match (`tray/plugins/agents/logs.mjs` Grok branch, `match.mjs`): uses `summary.json` as the log path and model; does not keep title, last turn, git root, grouping, or nested `subagents/`. Claude in-process `subagents/*.jsonl` are a different layout (models while working).
- History (`tray/history/logs.mjs` `grokJob`): tokens from `usage.json` / `updates.jsonl`; `summary.json` is cwd and account only.
- Labels: plugin topics **Agents** / **Agent**; list title **Agents**; project card **Agents**; schedule source **Agents**.

## Decisions
| Decision | Why | Alternative |
|---|---|---|
| Optional bag keyed by harness, AI session unchanged | Operator: extras do not port to every session | Grow the universal session with Grok fields, empty on Claude |
| First slice Grok, Session page only | Operator surface; glance / MCP / Phone out | Draw extras on the Sessions list or glance |
| Grok card after Details | Missing bag = no extra UI; Claude page stays as today | Extra rows inside Details |
| Label **Grok project** | Operator: Grok’s grouping is not Minion Project | Reuse the word Project |
| Subagent rows from nested `meta.json`, never `prompt` | AG3 + AG7; `prompt` is **seen** on the example meta | Show sibling `session_kind: subagent` folders as agents |
| Omit `last_turn_summary` when absent | Present on 3 of 281 sessions in the minion grouping | Always show the row |
| Read at view/round time, no userData copy | HS3; no new persisted Minion state | Cache extras in the plugin store |
| Rename labels only; ids stay `agents` | T-SESSIONS-NAME; consent and hashes stay | Rename the plugin id |

## Proposed, not built
Claude / Codex / Gemini extras bags · glance · MCP `activity` carrying extras · Phone · Grok `last_recap` / git branch / commit · extras on the Sessions list.

## Freshman test
Extras hang off one AI session. A Claude session has none. The list of those sessions is labelled Sessions.
