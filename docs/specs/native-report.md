# Native report

The contract on the native-messaging port to Minion's host `com.snowcreeksoftware.minion`. Both engine packs speak this. Minion's host and Browser plugin are the other side; this file does not change them.

**seen** (2026-12-15): `docs/specs/minion-hub.md` native-messaging, H4–H13; `tray/hub/host.mjs` (`callerOk`, `--browser`); `tray/plugins/browser/core.mjs` tab allow-list; `extension/lib/` reporter 0.5.0.

## Promises

1. One port per loaded profile. The reporter hellos with `installId` and then sends replace-only snapshots of that profile. It does not open a network socket.
2. A snapshot names the profile, the open non-incognito http(s) tabs, each tab's status (Chromium may include `debugAttached` when a debugger is already on that tab — R11), and that **profile's jar metadata** (one row per `(name, domain, path)`, including hosts with no open tab). Tabs stay `p.tabs`. Cookie **values** never appear. Cookie **names** may appear (search keys). "Tab with cookie Z" is a Minion **join**, not a field on the jar row.
3. Identical snapshots are not sent. Quiet profiles send only the heartbeat. A closed browser is stale on Minion's timer, not because we poll.
4. Existing behaviour stays: usage windows, signed-in booleans for `sites.json` hosts, click-to-send page, `{op:"open"}` → `tabs.create` in this profile. Usage `windows` are named `5h` and `week` when that host reports. Both rows are present; a missing 5h quota is still a `5h` entry with no reset (not omitted, not 0%). The 5h reset/quota point is only set when the site actually has a 5h quota (`waitTimeSeconds`), never invented from `windowSizeSeconds`.
5. Field names on the wire never match hub H7's credential-key regex. The jar object is `jar`.

## Always-hold rules

- **R1. Native only.** `connectNative("com.snowcreeksoftware.minion")` is the only egress. No `fetch` to the open web except the existing AI-site usage parsers (numbers only) and no other host.
- **R2. Subject is the install.** Every snapshot carries `subj: "profile:<installId>"` (BR1). Browser brand is `src` from the host's `--browser`, never from the payload.
- **R3. No values.** A jar entry has `name`, `domain`, `path`, `expires` (unix seconds or omitted if session-cookie in the engine's sense), `secure`, `httpOnly`, `sameSite`, `bytes` (approximate). It has no `value` and no tab `host`. Building the entry drops the engine's value field before JSON.stringify. Dedup key is `(name, domain, path)` — one row even if many tabs share the cookie. `domain`/`path` are the cookie's, not a tab URL.
- **R4. No H7 key names.** Keys matching `cookie|token|secret|password|authorization|bearer|session|key` (case-insensitive) are forbidden on every object we send, including nested jar entries. Do not name fields `cookies`, `cookieName`, `sessionId`.
- **R5. URLs are origin+path.** Tab `host` + `path` only. No query, fragment, or `user@`. Titles clipped (≤ 120) and credential-blanked. Page-send URL the same.
- **R6. Incognito is absent.** Those windows are not in the snapshot. There is no "incognito: false" flag to get wrong.
- **R7. Unknown is not empty.** If `cookies.getAll` fails or is not granted, omit `jar` or send `jarUnknown: true` — never `jar: []`. If the snapshot would exceed the hub cap (16 KB today), send summaries first (`jarCount`, `jarBytes`, `jarMaxExpires`) and omit `jar` — do not truncate names, do not send a clipped list that looks complete. If summaries still overflow, skip this send (unknown). Empty `tabs: []` remains a real answer ("none open") when the tabs API succeeded.
- **R8. Evented.** Tab/window changes debounce on the order of 5 s. Cookie changes debounce longer (10–30 s). Snapshot jar with **one** profile-grain `cookies.getAll` (no `url`; not once per open tab). No periodic full-jar `getAll`. Heartbeat ~5 min. Skip if unchanged.
- **R9. Shared payload, per-engine glue.** Message JSON is identical from both packs. Chromium vs Firefox differ only in how the background starts and how the browser identifies itself to the host (origin vs gecko id).
- **R10. Open stays in-profile.** `{op:"open", reqId, url}` in; `{reqId, ok, tabId, windowId}` out. https only, ≤ 2000 characters. No cookie is read to open.
- **R11. Debugger occupancy is observed, never taken.** Chromium may set `debugAttached: true` on a tab when `chrome.debugger.getTargets` (or equivalent) already reports a debugger attached to that `tabId`. Never call `debugger.attach`, `debugger.sendCommand`, or watch CDP. Firefox omits the field — do not send `false`, do not fake. Omit when unknown (same as `crashed`). Field name is `debugAttached` (R4/H7: not `debugger`, not `session`). Which-agent attribution and remote-debugging-present are out of this slice.
  - *Amended 2026-12-24:* superseded for granted tabs by `docs/specs/agent-proxy.md` AP10; passive reporting still never attaches.

## Shared vs per-engine

| Shared (`lib/`) | Per-engine (`apps/chromium/`, `apps/firefox/`) |
|-----------------|-----------------------------------------------|
| Snapshot shape, debounce, skip-identical, heartbeat | Manifest: Chromium `key` + `service_worker`; Firefox gecko `minion@snowcreeksoftware.com` + `background.scripts` |
| installId, hello, link keep-alive | `connectNative` exists on both; caller argv is the **host's** problem |
| Tab list + status mapping from the tabs/windows API | Engine-specific status flags if one API lacks a field → omit (unknown), do not invent. Chromium: `debugAttached` from `debugger.getTargets` (no attach). Firefox: omit the field |
| Jar metadata: one profile `cookies.getAll` minus values, dedup `(name, domain, path)` | Host permissions / `cookies` permission declared on that pack's manifest |
| Sanitizers (H7 keys, JWT/email titles, path strip) | Pack copy of `lib/` into the loadable root |
| sites.json signed-in checks, usage parsers, page-send, open | Firefox unsigned-add-on-dies-on-restart: install constraint, not a payload fork |

Minion still writes one `com.snowcreeksoftware.minion.json` per **brand** (chrome, arc, brave, edge, firefox) because each Chromium brand has its own NativeMessagingHosts folder. That is not a third engine pack.

## Payload (v1 snapshot)

One native message, one hub write, kind the plugin already owns or a sibling the hub will accept from `ext:` (Minion H4/P12 leftover if today's `browser.tabs` allow-list cannot grow in place).

```
{
  kind: "browser.tabs",
  subj: "profile:<installId>",
  p: {
    tabs: [
      {
        host, path, title, active,
        audible, muted, discarded, pinned,
        loading,           // true while status is "loading"
        crashed,           // only if the API says so; else omit
        debugAttached,     // Chromium only; true iff getTargets (or equivalent, no attach) says a debugger is attached to this tabId; omit if false, unknown, or Firefox
        groupId,           // omit if none
        windowId, tabId,
        focused,           // window focused
        windowState        // "normal" | "minimized" | "fullscreen" when known
      }
    ],
    more?,                 // count of tabs omitted after the cap (40 today)
    jar: [
      {
        name, domain, path, expires, secure, httpOnly, sameSite, bytes
      }
    ],
    jarUnknown?,           // true if the cookies API did not answer
    jarCount?, jarBytes?, jarMaxExpires?  // summaries first when names would exceed the cap; omit `jar` then
  }
}
```

`p.jar` is the **profile** cookie picture, not a per-tab copy. One row per `(name, domain, path)`, including cookies whose host has no open tab. No tab `host` on a row — that field would glue the jar to `p.tabs`. MCP must not dump this array to agents; name/expiry/presence queries and "tab with cookie Z" joins are Minion's. The Browsers page may show it.

`debugAttached` is tab **status** (F001), not a second occupancy product. True only when Chromium `chrome.debugger.getTargets` (or equivalent that does **not** call `debugger.attach`) reports `attached` for a target with that `tabId`. Omit when not attached, when getTargets fails or is missing, and on Firefox — never `false`. Join by `tabId`; ignore worker/other targets with no tab. Sample on the existing snapshot path (tab debounce + heartbeat), not a new poll and not a CDP subscription. Minion still drops extra tab fields until its allow-list grows — still send the field.

Hello, usage, page, `browser.signin` stay as in extension 0.4.0.

## Good scenarios

- **Two Chrome profiles.** Each hellos a different `installId`. Minion shows two rows. Reloading the unpacked pack in the same profile keeps the id (Chromium `key` / gecko id unchanged).
- **Tab opens.** Within a few seconds of debounce, Minion's picture includes that host+path and status. A second event that does not change the snapshot produces no send.
- **Name search, no values.** The snapshot's `jar` has `{name:"__Secure-next-auth.session-token", domain, path, expires, …}` and no `value` and no tab `host`. An agent asks Minion "does this profile have an unexpired cookie named Y" — Minion answers yes/no. "Tab with cookie Z" is Minion joining `p.jar` to `p.tabs` by domain. The reporter never sees the MCP call.
- **Login, no tab.** A named cookie exists for a host with no open tab. It still appears in `p.jar`. That is why `browser_open` can piggyback.
- **Cookies API down.** `jar` omitted, `jarUnknown: true`. Agents must not treat that as signed-out.
- **Firefox.** Same JSON. Host `callerOk` uses gecko id `minion@snowcreeksoftware.com`. After restart of **release** Firefox, the unsigned add-on is gone; Developer Edition / signed unlisted still hellos.
- **Idle.** No tab or cookie events: only the ~5 min heartbeat. Browser CPU attributable to the reporter stays negligible vs a 1 Hz snapshot.
- **Open.** Minion sends `{op:"open", url:"https://claude.ai/new"}` down the link; this profile opens it; `{ok:true, tabId, windowId}` returns. No jar row is included in that reply.
- **Debugger already on a Chromium tab.** `getTargets` lists `{tabId: 12, attached: true}` (and maybe workers with no tab). The snapshot tab with `tabId: 12` has `debugAttached: true`. Sibling tabs without an attached target omit the field.
- **Firefox tab status.** Same JSON shape otherwise; no tab carries `debugAttached` (not `false`).
- **Unknown attach.** Chromium `getTargets` throws, permission missing, or the target has no `tabId`: field omitted. Agents must not read omit as "no agent".

## Bad scenarios

- **Value leak.** Any stringify of an engine cookie object that still has `value`. Refuse in `lib/` before postMessage. Red: a fixture cookie `{name:"a", value:"secret"}` must yield a jar row without `value` and a JSON.stringify that does not contain `secret`.
- **H7 key.** Payload with `"cookies":[]` or `"session":true`. Hub refuses the whole record; Minion stores nothing. Red: unit test of the sanitizer rejects those keys.
- **Empty jar on failure.** Probe threw, reporter sent `jar:[]`. Agents conclude signed-out. Forbidden by R7.
- **Query string.** `path` contains `?code=`. Hub H7 URL check refuses. Strip before send.
- **Incognito included.** Never. If the tabs API returns them, drop them.
- **Truncate over cap.** Sending a clipped `jar` that looks complete. Summaries first; if still over, skip (unknown).
- **Per-tab jar.** `cookies.getAll({url})` per open tab, or a `host` field on each jar row naming a tab. Duplicates the same auth cookie and drops a login with no tab open. Forbidden.
- **Network egress.** `fetch("https://…")` other than existing usage parsers. N001.
- **Polling the jar.** Alarm calling `cookies.getAll` for every host every 5 min. N002.
- **Brand folder.** A send that differs because the browser is Brave vs Chrome. Forbidden; only `src` from the host names the brand.
- **We attach.** Any `debugger.attach`, `debugger.sendCommand`, or CDP watch to learn occupancy. Steals the tab from the agent already driving it. Forbidden by R11.
- **Fake occupancy.** Firefox (or Chromium unknown) sending `debugAttached: false`. Omit, same as `crashed`. `false` is a lie that "we looked and nobody is there."
- **H7 occupancy names.** Field `debugger`, `session`, or `debugSession` on a tab. Hub may refuse the record (`session`); use `debugAttached`.

## Tests (fail today, pass after)

Each mechanism's first red is:

| Mechanism | Test that fails today | Passes after |
|-----------|----------------------|--------------|
| Two pack roots | `test -d apps/chromium -a -d apps/firefox -a -d lib` — **now passes** (gitkeep). Next: `test -f apps/chromium/manifest.json -a -f apps/firefox/manifest.json` | Pack manifests exist with `key` / gecko id |
| Shared reporter | `node` import of `lib/` snapshot helper — no module | Fixture builds p.tabs + profile p.jar |
| Profile jar grain | No sanitizer | Fixture: two tabs sharing a cookie + one cookie with no tab → one jar row, no `host` on the row, the no-tab cookie present |
| No values (R3) | No sanitizer to run; Minion's current extension never sends jar | Fixture: input cookie with `value`, output JSON has no value |
| H7 keys (R4) | No sanitizer | Fixture: key `cookies` thrown; key `jar` accepted |
| Unknown ≠ empty (R7) | No sanitizer | Fixture: cookies API throws → `jarUnknown: true`, no `jar:[]` |
| Path strip (R5) | No sanitizer | Fixture: url with `?`/`#`/`user@` → path-only or drop tab |
| Cheap (R8) | No reporter; A3's red-proof (1 Hz snapshot) is the bar | Instrument: idle profile sends heartbeat only |
| Firefox restart | No Firefox pack | Documented: unsigned add-on absent after restart; not a product bug |
| Native connect | No `connectNative` in this repo | Hello reaches a stub host; wrong origin/id does not (host already tests this in Minion) |
| `debugAttached` (R11) | **Fails today:** `rg -n 'debugAttached' lib/snapshot.js` is empty; `tabRecord` (~106–135) never sets the field. `rg debugger lib/` has no matches. `node tests/snapshot-contract.mjs` is green because it does not yet assert this. | After coder: `buildP` / `tabRecord` sets `debugAttached: true` only when a getTargets-shaped list has `{tabId, attached: true}` for that tab; omits when attached is false, list missing, or empty. Probe asserts that; `keysOk` still passes. `rg 'debugger\\.(attach|sendCommand)' lib/ apps/` stays empty. Firefox pack still has no `debugger` permission. |

## Where the code differs

`lib/snapshot.js` `tabRecord` (~106–135) builds host/path/title/status (`crashed` true-only) and never sets `debugAttached`. `lib/background.js` `reportSnapshot` queries tabs/windows/jar only — no `debugger.getTargets`. Chromium `apps/chromium/manifest.json` has no `debugger` permission. Firefox pack has none and must keep none. Compare to Minion `extension/background.js` v0.4.0: also no attach flag; do not copy an attach.

## Minion leftovers (not done here)

- **BR3 / H13:** plugin and hub still refuse tabs whose host is not in `sites.json`. All-tab reporting will not show until Minion accepts those hosts.
- **Field allow-list:** `core.mjs` keeps only `host,path,title,active`. Status, `jar`, and `debugAttached` are extra keys → refused today. Still send them.
- **Which-agent / occupancy UI:** Minion leftover + FUTURE. This slice is the boolean only. Remote-debugging-present on the browser is out.
- **H4 / plugin kinds:** if `jar` cannot ride on `browser.tabs`, Minion must accept a new kind from the native door. This spec prefers growing `browser.tabs` so one snapshot replaces one picture.
- **Firefox native-host path:** `~/Library/Application Support/Mozilla/NativeMessagingHosts/` — hub spec **not seen**. `minion install --browser firefox` must create `com.snowcreeksoftware.minion.json` with `allowed_extensions: ["minion@snowcreeksoftware.com"]`.
- **Agent name search:** yes/no against the profile jar, or matching tabs via **join** (jar row + tab host under that domain), never a jar dump on MCP. Hub H8 wrap still applies.
- **Unsigned Firefox dies on restart:** operator constraint; AMO unlisted or Developer Edition. This repo does not sign.
