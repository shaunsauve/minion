# Minion on Android: a read-only companion that the Mac serves over the local network (MOB)

**What it is.** An Android app, **Minion**, that shows on the phone what the menu-bar app shows on the Mac: how much of each plan is left (Usage) and which agents are running and whether they are working (Activity). It also notifies the operator when something needs attention: a plan window turns yellow or red or is used up, or an agent's AI session ends (finished, stopped or cut short). The phone talks to one place only, the operator's own Mac, which serves it through a built-in plugin called **Phone** that is off until the operator turns it on and pairs a phone by scanning a QR code. There is no Minion cloud. The phone cannot change anything on the Mac.

**Asked (operator, 2026-12-14).** *"we have the browser extension, but we also want the companion app for android as another project ~/src/minion-mobile"*.

**Decided before design (operator, via pm).** v1 is read-only. The Mac serves the phone directly over the local network, off by default, paired by QR (addresses, port, certificate fingerprint, one-time secret) for a long-lived per-device token, each phone listed and revocable. Away from home it works over whatever makes the Mac reachable (for example Tailscale). No message text, prompts, file contents, tokens, cookies or credentials ever cross. Phone: Kotlin + Jetpack Compose, min SDK 29, package `com.snowcreeksoftware.minion`, repo `~/src/minion-mobile`.

**Builds on.** `minion-modules.md` (no module imports another; the Service link), `minion-plugins.md` (P1–P13, consent, the Activity plugin and its Recently ended), `minion-alerts.md` (R1–R4: when a window "turns yellow"), `minion-usage.md` U8 (pace words), `minion-hub.md` (H7's secret checks; its promise 3, which this spec narrows, below). Words are ONTOLOGY.md's: provider, account, agent, harness, AI session. Never bare "session". **unverified** marks a platform behaviour nobody has checked on this Mac or a real phone.

## Words used here
- **Phone**: the built-in Minion plugin (id `phone`) that serves paired phones. **The app**: the Android app.
- **Paired phone**: a phone holding a device token the Mac issued and has not revoked.
- **Snapshot**: one answer to "what is the state now" (Usage, and Activity when it answers).
- **Event**: one thing worth a notification, decided on the Mac, numbered in order (`seq`).

## The promises
1. With Phone off (the default), nothing on the Mac listens on a network port, exactly as today.
2. A paired phone sees each account's windows (% left, reset, even pace) and, when Activity is on, the running agents and the AI sessions that ended in the last 24 h.
3. The phone is told, without the operator opening the app, when a window turns yellow or red or is used up, and when an agent's AI session finishes, stops or is cut short.
4. The phone can only read. No request it can make changes an account, an agent, a setting or a file on the Mac.
5. Only numbers, states, times, and names the operator gave (account names, project names) leave the Mac. Never a path, a prompt, log text, an AI session id, a token, a cookie, an email or a credential.
6. Only a phone the operator paired, from the Mac's own screen, can read anything; turning a phone off in Settings cuts it off at its next request.
7. When Activity is off, crashed or slow, the phone shows Usage as usual and no error.

## Rules that must always hold
- **CP1. Off means no port.** Phone is a built-in plugin with `defaultEnabled: false`. Until it is turned on, no process listens. Turning it off (or quitting Minion) ends its process, and the host's P5 cleanup closes the port without relying on the plugin's code.
- **CP2. Turning on is the consent, in plain words.** The P7 popup lists: "Serve your plan usage and agents to phones you pair, on your network", "Read your plan usage", "Ask Activity which agents are running", "Show notifications". A version that adds a permission is off again until agreed (P7).
- **CP3. TLS only, certificate pinned.** One listener, HTTPS with a self-signed certificate (ECDSA P-256, 10 years) made on first turn-on and kept in `plugin-data/phone/` (key file 0600). No plain-HTTP listener, not even a redirect. The app accepts the Mac only by the SHA-256 fingerprint it scanned, never by a certificate authority or a hostname.
- **CP4. Every request but pairing carries a device token.** `Authorization: Bearer <token>`. The Mac stores only `sha256(token)` per device and compares in constant time. No token, a wrong one or a revoked one: `401` and nothing else, the same body for all three.
- **CP5. The pairing secret is one use, five minutes, and only while the sheet is open.** 128 random bits. Closing the pairing sheet, five minutes passing, one successful pair or five wrong tries (from anywhere) ends it. There is never a standing way to pair.
- **CP6. Read-only by construction.** The server has four routes (below). The only state they change is the device list (pair adds one; unpair removes the caller) and each device's `lastSeen`. No route takes an account id, a pid, a path or a command.
- **CP7. Built from an allow list, checked again.** Every `/v1/state` and `/v1/events` response is assembled field by field from the table in "Data that crosses". Before sending, the hub's H7 checks run over it (keys matching `cookie|token|secret|password|authorization|bearer|session|key`, JWT-shaped strings, `@`-addresses), and a hit drops that value and logs it, never sends it. Field names are chosen so the key check never matches a legitimate field (a window's id is `window`, not `key`). The pairing answer, which must carry the token, is the one route outside this check and carries nothing else.
- **CP8. Absent is ordinary.** Phone asks Activity through a service with a 2 s timeout. "Not available", a timeout and an error are the same answer: `activity: null`. Usage never waits for it. The app draws Usage alone and hides the Activity tab, with one quiet line on the Usage tab: "Activity is off on your Mac" only when the Mac says Activity is not running (not on a timeout).
- **CP9. The Mac decides events; the phone only shows them.** Crossings and endings are decided on the Mac each round and appended to an event log with a rising `seq`. The app asks for events after the last `seq` it showed, so a missed poll loses nothing and a repeated poll repeats nothing. A `seq` the app has already shown is never shown twice, even across reinstalling the app's data (the cursor is reset to "now" on pairing, so a new phone gets no backlog).
- **CP10. Once per level per period.** Usage events follow alerts R1–R4 exactly: strict on the unrounded % left against Appearance's yellow and red lines, once for yellow and once for red per `resetsAt`, the deeper one only when a reading is already past both, fresh signed-in readings only, web windows never. Plus **used up** (0% left) once per period. Phone keeps its own state (`plugin-data/phone/alert-state.json`), so the Mac's own notification switches and mutes do not change what the phone is told; the app's switches do (CP14).
- **CP11. An ending is an event once, and only if seen ending.** When Activity starts answering, its current Recently ended list is the baseline and makes no events. After that, each AI session that newly appears there makes one `agent.ended` event with its class (`finished`, `stopped`, `cut short`; `unknown` makes none).
- **CP12. Stale says so.** Every snapshot carries `asOf` per part (usage, activity). The app shows "as of 14:02" when a part is older than 2 minutes, and "Your Mac has not answered since 14:02" when the last request failed. It never draws an old number as if it were new.
- **CP13. Bounded.** Per device: 60 requests a minute. Failed tokens or pairing tries: 10 a minute per remote address, then that address gets `429` for 1 minute. Request bodies at most 4 KB; responses at most 256 KB. The event log keeps 48 h or 500 events, whichever is fewer.
- **CP14. The phone keeps little, and keeps it to itself.** The app stores the Mac's name, addresses, port, fingerprint, its token (encrypted with an Android Keystore key), the last snapshot, the event cursor and its own switches. It is excluded from Android backup and device transfer (`dataExtractionRules`, `allowBackup="false"`). Unpair, or uninstall, erases it all. It sends no analytics and contacts no host but the paired Mac's addresses.
- **CP15. Lock screen shows nothing private.** Notifications are `VISIBILITY_PRIVATE` with a public version "Minion: a plan is running low" / "Minion: an agent stopped". Account and project names appear only when the phone is unlocked.

## The Mac side

**Placement: a built-in plugin, `tray/plugins/phone/`, off by default.** Reasons, against making it a core feature in main beside the hub:
- **The exposure is isolated.** The only network listener in Minion runs in its own supervised `utilityProcess` (P4, P8). A parser bug or a hung TLS handshake costs that process, never the menu bar, the refresh round or the hub. The hub keeps its promise that the main process binds no port (hub H1).
- **Off-by-default, consent and turn-off already exist.** P7's popup is exactly the "do you want this on your network" moment, and P5 closes the port on turn-off or crash with no code of Phone's running. A core feature would rebuild both.
- **Absent is ordinary by shape.** Phone reaches Activity through a service, as `minion-modules.md` anticipated ("later `contributes.services`"); Usage comes from the host. Neither plugin imports the other.
- **The cost, stated:** the framework gains two permissions and one link kind. (1) **`usage: "read"`** (new). `accounts: "read"` today gives `{id, provider, name, launchEnv, dirs}` and no usage at all (`tray/main.mjs:747-750`), and its `launchEnv`/`dirs` are paths Phone must never send. Widening `accounts: "read"` would hand numbers to every plugin that already has it without asking again, so it is a new permission, worded "Read your plan usage". It gives `minion.usage.now()` and a `usage.changed` event each round, carrying exactly the Usage rows in "Data that crosses" with `level`, pace and window class already worked out in main (`tray/sparkspan.mjs:147` `paceLeft`, `windowClass`; Appearance's lines), so no plugin re-derives them or imports core code. (2) **`serve: "lan"`** (new), worded "Serve to phones you pair, on your network": the host refuses `net`/`tls` listening it can see only as consent (P6's honesty: a plugin is Node; promise 6 of the plugin spec still holds). (3) **Services** (new link kind, below).

**The service Activity provides.** Activity's manifest adds `contributes.services: [{"name": "activity.now", "timeout": 2000}]` and answers with `minion.services.answer("activity.now", fn)`. Phone's manifest names what it asks: `permissions.services: ["activity.now"]` ("Ask Activity which agents are running"). Phone calls `minion.services.ask("activity.now")`, which the host routes to whichever running, enabled plugin declared it, never by plugin id. The answer is a JSON object the host passes through Phone's CP7 allow list; Activity already holds the data (`tray/plugins/agents/index.mjs:165` `last`, and the ended list at `:163`). Activity strips before it answers: no `cwd`, no `resume` (`ended.mjs:26` builds a command holding the AI session id and the login folder), no args, no model, no pid. Where Activity's project is a `~/…` path (`ended.mjs:57`, `tilde(cwd)` when no repo or project matched), it sends only the last folder name.

**Settings: the Phone page.** A topic in the app window's sidebar (the plugin's page):
- **Status line**: "Serving on 192.168.1.20, 100.101.7.3 · port 51823" or "Off". The port is picked once from 49152–65535 at first turn-on and kept (shown, changeable).
- **Pair a phone** opens the pairing sheet (below).
- **Paired phones**: one row each: the name the phone sent (editable here), paired date, last seen ("2 min ago", "never"), and **Remove**. Remove takes effect at once (CP4) and drops the phone's open connections.
- **Notifications sent to phones**: none here. What the phone notifies is chosen on the phone (CP14); the Mac always records every event.

**Each round.** On `usage.changed` and on each `activity.now` answer (every 30 s while any phone polled in the last 2 minutes, else every 60 s; paused on `sleep`), Phone updates its snapshot and appends any new events (CP10, CP11) to `plugin-data/phone/events.jsonl` (trimmed to CP13's bound on start and hourly).

**macOS.** The first listen may raise the application firewall's "accept incoming network connections?" prompt for Minion when the firewall is on (**unverified**, and whether it names Minion or the helper process). A sleeping Mac serves nothing; that is stated in the app, not worked around.

## The phone side

**Shape.** One activity, Compose, two tabs:
- **Usage** (always): one card per account, provider icon and the operator's name for it; one bar per window with its label ("5h", "week", "Grok Bot"), % left, the colour from the Mac's yellow and red lines (`levels` in the snapshot, so phone and Mac agree), the reset as relative time ("in 40 min") with the exact time on long-press, and the pace pill in U8's words (**Using fast**, **On track**, **Room to spare**, **Used up**) with an icon, never colour alone. An account whose last reading was not fresh shows its state word (signed out, error, held) instead of a number.
- **Activity** (only when `activity` is not null): running agents, newest first: provider icon, project name and worktree short id (`minion · a7e7`), harness, **working** / **idle**, Active %. Under it, **Recently ended** (24 h): cut short first, then stopped, then "N finished" folded.
- A header names the Mac and "as of" per CP12. Pull to refresh.

**Freshness while open.** A request on open and every 10 s while the app is in the foreground (working-now cadence, `docs/specs/minion-live.md`; was AG6).

**Notifications while closed: WorkManager, not a long-lived connection (decided here).** A `PeriodicWorkRequest` every 15 minutes with a "network connected" constraint fetches `/v1/events` and the snapshot, then posts a notification per new event (two channels: **Plan usage**, **Agents**; more than three at once collapse into one summary). Why not a connection held open: without a cloud push service, a connection that survives the app closing needs a foreground service with a permanent notification, a declared type Android 14+ will accept for this (`dataSync` is capped at 6 h a day on Android 15; `specialUse` needs a Play review justification), and the battery of a socket kept awake through Doze. For a read-only glance app that is the wrong trade.

**The latency the operator gets.** App open: about 10 s. App closed, phone in use or charging: usually within 15 minutes, sometimes 30 (WorkManager is inexact). Phone idle, unplugged, screen off for a while (Doze): Android batches work into maintenance windows, so a note can be an hour or more late. Mac asleep or unreachable: nothing until it is reachable, then everything from the last 48 h arrives once (CP9, CP13). The app's settings say this in one sentence: "Alerts can be up to 15 minutes late, longer when your phone is idle."

**The app's switches** (on the phone, stored locally): Plan usage alerts (yellow, red, used up; each on by default), Agent alerts (cut short and stopped on, finished off by default, since most AI sessions finish), mute per account. Android 13+ asks `POST_NOTIFICATIONS` the first time an alert switch is on.

**Reaching the Mac.** The app tries the addresses from the last snapshot in order (every snapshot carries the Mac's current addresses), then the ones from pairing, remembering the one that answered. All fail: CP12's message, and "Scan again" re-reads a QR code to update the address without a new token (the fingerprint must match).

## Pairing and security

**The pairing sheet (on the Mac).** **Pair a phone** shows a QR code, a 5-minute countdown and a Cancel. The QR holds one link:
`minion-pair:1?n=<Mac name>&a=<addr>,<addr>&p=<port>&fp=<sha256 hex of the certificate>&s=<secret, base32>`.
Addresses are the Mac's non-loopback IPv4 addresses and any Tailscale `100.x` address, plus `<host>.local`. The same link is offered as text to copy, for a phone without a camera.

**On the phone.** **Pair with your Mac** opens the camera (CameraX with an on-device barcode reader; nothing is downloaded). The app connects to the first address that answers, checks the certificate's fingerprint against `fp` before sending anything, then `POST /v1/pair {secret, name}` where `name` is the phone's model ("Pixel 9"), editable. The Mac answers `{deviceId, token}` (256 random bits), closes the sheet and lists the phone. The app stores the token encrypted (CP14). Anything that fails says which: "That code has expired. Show a new one on your Mac." / "This is not the Mac you scanned." (fingerprint) / "Your Mac did not answer at any of its addresses. Is the phone on the same network?"

**Routes, all HTTPS (CP3), all JSON.**
| Route | Needs | Does |
|---|---|---|
| `POST /v1/pair` | the live secret | issues a token (CP5) |
| `GET /v1/state` | token | the snapshot |
| `GET /v1/events?after=<seq>` | token | events after `seq`, oldest first, at most 100; `gap: true` when `seq` is older than the log keeps |
| `DELETE /v1/device` | token | the phone unpairs itself |

Anything else: `404`. No CORS headers, so no web page can read an answer; a page cannot present a token anyway.

**Agent peer.** `minion mcp` over stdio is the agent peer of `GET /v1/state` and `GET /v1/events` (hub spec T-MCP-SURFACE): the same facts, not a replacement for this plugin, and not a hub TCP port. Pairing, device tokens and unpair stay Phone-only.

**What the security rests on.** The token (256 bits, only its hash on the Mac) and the pinned certificate (so a machine on the same Wi-Fi cannot pose as the Mac or read the traffic). It does not rest on the network being private. What it does not protect against: anyone who can run code as the operator on the Mac (they can read `plugin-data/phone/` as they can read everything else, plugin spec promise 6), or someone holding the unlocked phone.

## Data that crosses (the whole list)

**`GET /v1/state`**
- `mac`: `name` (the Mac's computer name, as macOS shows it in Sharing), `minion` (version), `addresses` (as in the QR), `levels` `{warn, bad}` (Appearance's lines).
- `usage`: `asOf`, `accounts[]`: `id` (the account id, opaque), `provider`, `name` (the operator's name for it), `state` (`fresh`, `held`, `error`, `signedOut`, `checking`), `windows[]`: `window` (its id: `5h`, `week`, `included`), `label`, `left` (number, unrounded), `resetsAt` (ms or null), `level` (`ok`, `warn`, `bad`), `class` (`short`, `week`), `paceLeft` (number or null), `pace` (`usingFast`, `onTrack`, `roomToSpare`, `usedUp`, or null).
- `activity`: `null`, or `asOf`, `stale` (boolean), `running` (boolean: false means Activity said it is not running), `agents[]`: `id` (8 hex characters of a hash of pid and start time; opaque, stable while it runs), `provider`, `harness`, `project` (name only), `worktree` (short id or null), `state` (`working`, `idle`; null when the host's last round is unknown, never idle), `active` (whole percent over the last 24 h, or since it started), `startedAt`; `ended[]`: `id` (same hash scheme), `provider`, `harness`, `project`, `worktree`, `class` (`finished`, `stopped`, `cut short`, `unknown`), `endedAt`.

**`GET /v1/events`**: `events[]`: `seq`, `at`, and one of: `{kind: "usage.level", account, accountName, window, label, level, left, resetsAt}`, `{kind: "usage.usedUp", account, accountName, window, label, resetsAt}`, `{kind: "agent.ended", agent, provider, harness, project, worktree, class}`.

**Never crosses.** Paths of any kind (cwd, `~/…`, login folders, `dirs`, `launchEnv`), AI session ids, resume commands, process ids, command lines and args, model names, log text or prompts, token counts, account identity (emails, org ids, plan ids), token or login expiry, keychain anything, browser profiles, tabs and browser logins, hub records and notes, projects' folders, history beyond "now". Adding a field is a change to this spec first, then to CP7's allow list and its test.

## Scenarios
- **Good: first pair at home.** The operator turns Phone on (one popup, four lines), opens Pair a phone, scans with the app. Two seconds later the Usage tab shows three accounts; the Mac lists "Pixel 9, last seen now".
- **Good: a plan runs low at lunch.** At 12:10 Claude evo's 5h window drops to 18%. The Mac logs `usage.level warn` at 12:10. The phone, in a pocket, runs its work at 12:21 and shows "Claude evo: 5h at 18% left. Resets 15:10 (in 2 h 49 m)". At 12:40 it reaches 9%; the 12:51 run shows the red one. Nothing more until 15:10.
- **Good: Activity is off.** The operator turned Activity off. The snapshot has `activity: null, running: false`; the app shows Usage and "Activity is off on your Mac"; no Activity tab, no error.
- **Good: away, on Tailscale.** The phone is on mobile data with Tailscale on. The `192.168.` addresses fail fast, `100.101.7.3` answers with the pinned certificate, and the app remembers it.
- **Good: an agent is cut short.** A Claude Code agent in `minion` (worktree `a7e7`) loses its terminal mid-tool-call. Activity's next ended scan (within 30 s, `tray/plugins/agents/index.mjs:16`) classes it cut short; the phone shows "minion · a7e7 was cut short" at its next run.
- **Bad: the phone was off all weekend.** On Monday the app asks for events after `seq` 1840; the log starts at 2011. It gets `gap: true` and the events it has, shows one summary "Some alerts from while your phone was away were missed", and the current snapshot.
- **Bad: a stranger on café Wi-Fi.** Someone scans the Mac's port and sends requests. No token: `401`; after 10 tries a minute, `429`. They cannot pair: no sheet is open.
- **Bad: someone poses as the Mac.** A machine on the network answers at the Mac's old address with its own certificate. The fingerprint does not match; the app sends nothing, not the token, and shows "This is not your Mac".
- **Bad: a lost phone.** The operator removes it on the Mac. Its next request gets `401`; the app shows "This phone was removed from your Mac" and erases its token and snapshot.
- **Bad: Activity hangs.** `activity.now` takes 5 s. At 2 s Phone answers with the last Activity part marked `stale: true` if it is under 2 minutes old, else `activity: null`. Usage is unaffected.
- **Bad: a project with no repo.** An agent runs in `~/Downloads/tmp`. Activity calls its project `~/Downloads/tmp`; the phone gets `tmp`.

## The tests that fail today
- (a) `tray/plugins/manifest.test.mjs`: a manifest with `usage: "read"`, `serve: "lan"` and `services: ["activity.now"]` validates and describes in CP2's words; today each is "unknown permission" (`tray/plugins/manifest.mjs:16`).
- (b) `tray/plugins/host.test.mjs`: `services.ask("activity.now")` with no provider running returns "not available" within the timeout; with a provider that never answers, at 2 s; a plugin without `services` consent is refused.
- (c) `tray/plugins/phone/server.test.mjs` (plain node, a test certificate): `/v1/state` without a token, with a wrong one and with a revoked one gives identical `401`s; pairing with an expired, used or sixth-wrong secret fails; with Activity absent the answer has `usage` and `activity: null`.
- (d) `tray/plugins/phone/allow.test.mjs`: a fixture Activity answer carrying `cwd`, `resume`, `pid`, `model` and an `@` in a project name comes out with none of them; every key in a fixture snapshot is in the "Data that crosses" list.
- (e) `tray/plugins/phone/events.test.mjs` (fake clock): alerts R1–R4 cases give the same crossings as `tray/alerts.test.mjs`; Recently ended present at start makes no events; a new cut short makes one; `after=` returns each event once.
- (f) In `~/src/minion-mobile`: a JVM test that a server certificate with a different fingerprint is refused before any request body is written; an instrumented test that the token is absent from the backup rules' output.

## What v1 does not do (Proposed, not built)
- Steer an agent, answer it, send a prompt, resume an AI session, or copy its resume command.
- Edit, add or sign in accounts; anything touching the keychain.
- A Minion relay or cloud push (which would bring alerts to seconds when the app is closed); a long-lived foreground connection as an opt-in "instant alerts" switch.
- A home-screen widget (Glance API) and Wear OS.
- History charts (24 h / 7 d) on the phone, token counts, Projects.
- Several Macs in one app (the data model keeps one Mac per pairing so this can be added).
- Reset alerts (alerts R6) and working-to-idle alerts.
- iOS.

## Open questions, with a recommendation each
1. **Placement: plugin or core?** Recommend the plugin (above). If the operator prefers fewer framework additions, the fallback is core-in-main with Activity reached through the existing `hubOps` (`tray/plugins/host.mjs:113`), giving up process isolation.
2. **Notify when an agent goes from working to idle ("waiting for you")?** That is the more useful "finished" for a running agent, but it fires on every turn. Recommend: not in v1; next, as a phone switch off by default, only for idle lasting over 2 minutes.
3. **Other harnesses' endings.** Recently ended reads Claude Code only; Codex's `task_complete`/`turn_aborted` look usable. Recommend: the phone shows whatever Activity classes; extending ended.mjs is Activity's work, not Phone's.
4. **Finding the Mac when its address changes.** Recommend the snapshot's `addresses` plus "Scan again" for v1; no Bonjour advertisement (it would announce Minion to everyone on the network). Revisit if DHCP changes prove common.
5. **Making the certificate.** Node can make the key pair but not an X.509 certificate without an ASN.1 writer; `tray/package.json` has no dependencies. Recommend a small hand-written DER writer for one self-signed certificate (about 100 lines, tested against `openssl x509 -text`), not a dependency and not `exec: ["openssl"]`.
6. **Android 16 local network permission.** Android is adding a runtime permission for local-network connections (**unverified** which API level enforces it). Recommend targeting it from the start: ask it during pairing, with the reason in one line.
7. **Active over which span?** Recommend the last 24 h (or since start), Activity's 24 h range, so the number matches the Mac's agent page at 24 h.
8. **Does the hub's promise 3 ("Nothing listens on a TCP port") still read true?** Recommend amending it to "The hub listens on no TCP port; only the Phone plugin does, when turned on", and the ONTOLOGY "Hub" entry likewise, in the same change that builds Phone.

## Rules this amends
- Hub promise 3 and H1, and ONTOLOGY "Hub, is not": they stay true of the hub; Minion as a whole gains one opt-in listener (question 8).
- Plugin spec permission vocabulary: adds `usage: "read"`, `serve: "lan"`, `services: [names]`; adds `contributes.services` and `minion.services.answer` / `ask` (P13: a spec change, made here).
- `minion-modules.md` "Where the code differs": the first plugin-to-plugin service.

## Where the code differs (2026-12-14)
Built: `tray/plugins/phone/` (server, pairing, devices, event log, allow list, certificate, QR, Settings page), the `usage` and `serve` permissions, `contributes.services` with `answer`, `call` and `has`, `tray/plugins/usage.mjs`, and Activity's `activity.now`. The phone app is `~/src/minion-mobile`. Differences from the text above:
- The call is `minion.services.call`, not `ask`.
- `activity` is `{running:false}` when Activity is off, null when it does not answer, and the last answer marked stale for 2 minutes.
- A `usage.usedUp` event replaces a red `usage.level` when a reading is already at 0; both carry `provider`.
- Opening Phone baselines the ended AI sessions in memory, so endings during a restart gap make no events. Readings already low when Phone starts are logged on its first round; a phone paired after starts past them by `seq`.
- The port is changeable on the page; phones then need Scan again. The Mac's name is its hostname.
- Phone also asks for `notify`, to show "A phone was paired".
- Unverified on real hardware: a camera scanning the QR, the macOS firewall prompt, Tailscale addresses.

## Settled 2026-12-14 (from building the phone side)

- **Activity off vs not available.** `activity: {"running": false}` when the Activity plugin is off; `activity: null` when Phone asked and got no answer (timeout or error). The phone says "Activity is off on your Mac" only for the first.
- **Types.** Every time (`asOf`, `at`, `startedAt`, `endedAt`, `resetsAt`) is epoch milliseconds, a number. Every percent (`left`, `paceLeft`, `active`, `levels.warn`, `levels.bad`) is a number 0–100.
- **Pairing failures.** `/v1/pair` answers 410 when the code expired or was already used, 403 when the secret is wrong, 429 when rate limited. Nothing else.
- **The event cursor at pairing.** The pair answer and `/v1/state` both carry `seq`, the newest event number now; the phone starts its cursor there, so pairing shows no backlog.
- **`usage.level` events** carry `provider` beside the account name.
- **Addresses.** The snapshot's address list is numeric IPs first; a `.local` name, if given, is tried last.
