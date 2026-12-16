# Toolbar glance

The contract for the toolbar **popup card** (UC18 / E6). Both engine packs. Not a native-messaging payload and not a second Minion — Minion's Browsers page stays the full glance. Wire still must not use a key named `session` (hub H7).

**seen** (2026-12-15): `lib/background.js` `api.action.onClicked` (~315) sends `{kind:"page"}`; Chromium and Firefox `manifest.json` `action` has `default_title` only (no `default_popup`). Chrome cannot have both `action.onClicked` and `default_popup`. Snapshot/usage/signin already run on the reporter tick (`docs/specs/native-report.md`).

## Promises

1. Toolbar click opens a short **popup card for this profile**. It does not send a page.
2. The card shows a pocket copy of what this profile already reports: last **usage** windows, **occupancy** on Chromium (already-sampled `debugAttached` / `getTargets` — not `--remote-debugging-port`), **jar row count** (never values, never names on this card), and **signed-in** on `sites.json` hosts. "Known sessions" is those signed-in flags plus attached-tab count — no field named `session`.
3. **Send this page** is a **button** on the card (UC8). Same send as today (origin+path, title, selection; http(s) only). Purpose gesture, not automatic.
4. Firefox **omits** the occupancy / CDP line. Do not send `false` or `0` as if we looked. Do not attach a debugger.
5. Opening the card is cheap (N002): read an **already-built** glance snapshot. Do not `cookies.getAll` on open. Do not re-fetch usage parsers on open.

## Always-hold rules

- **G1. Popup is the click.** Both packs declare `action.default_popup`. There is no `api.action.onClicked`. Send lives on the button.
- **G2. This profile only.** The card is the instance loaded in this browser profile. It is not Minion's Browsers page, not other profiles, not which-agent.
- **G3. Read, do not probe.** Popup open asks the background for the last glance object written when a snapshot / usage / sign-in tick already ran. `cookies.getAll`, `debugger.attach`, and usage `fetch` are forbidden on that path. If the object is missing (worker just woke, never built), the card shows **unknown**, not zeros (`unknown-is-a-state`). Persist the small glance object in `storage.local` so a slept worker still has it — counts and flags only, never cookie values, never the full `jar` array.
- **G4. Jar is a count.** The card shows `jarCount` (row count of `(name, domain, path)`), or "unknown" when `jarUnknown`. It does not list names or values.
- **G5. Occupancy is sampled, never taken.** Chromium line is the count of tabs in the last snapshot with `debugAttached: true` (from `getTargets` on the snapshot tick — native-report R11). Omit the line when getTargets was missing or failed. Firefox omits the line. Never `debugger.attach` / `sendCommand`. Not "this browser was launched with `--remote-debugging-port`".
- **G6. No `session` key.** Glance object, popup DOM, runtime messages, and any native send from the button must not use a JSON key matching hub H7 (`cookie|token|secret|password|authorization|bearer|session|key`). Signed-in stays `signedIn`. Attached count stays `attachedCount` or a visible line, not `session`.
- **G7. Signed-in is last known page check.** Hosts from `sites.json` plus the existing `checkSignin` result. A host with no check yet is omitted or unknown — not "signed out".
- **G8. Usage is last collected windows.** Same numbers the alarm already sends (`kind: "usage"`). A host with no last window is omitted, not 0%. The card always shows **5h** and **week** for a host that reported. Missing 5h quota still shows the 5h row (unknown or used% with no reset) — never hide it, never 0% as a stand-in, never a 5h quota point (`reset` / wait) unless a 5h quota exists.
- **G9. Shared card, per-engine occupancy.** Same popup files in `lib/`, copied by the pack step. Firefox pack still has no `debugger` permission. Occupancy UI branches on "field present in glance", not on a brand string.

## Glance object (not on the native port)

Written when the reporter already builds a snapshot (and when usage / sign-in ticks land). Popup reads it. Not a hub record.

```
{
  at,                 // when this glance was written
  jarCount?,          // omit if jarUnknown
  jarUnknown?,        // true if cookies API did not answer
  attachedCount?,     // Chromium only; omit on Firefox and when getTargets unknown
  signedIn: [ { host, signedIn } ],   // last known; skip hosts never checked
  usage: [ { host, windows } ]        // last collected; skip hosts with no windows
}
```

No `session`, `cookies`, or `jar` array. `windows` is the existing usage shape (name → `[used, resetIso|null]`).

Runtime: popup `sendMessage` `{op:"glance"}` → that object or empty/unknown. `{op:"sendPage"}` (or equivalent without H7 names) runs today's page send for the active tab. Opening the popup must not call `sendPage`.

## Good scenarios

- **Click the toolbar.** Popup opens. No `{kind:"page"}` native message. Card shows last jar count, last usage windows, last signed-in hosts. Chromium also shows attached-tab count when the last snapshot had `debugAttached`.
- **Send button.** Operator clicks Send. Same as today's onClicked: http(s) origin+path, title, selection; badge on the tab. Non-web tab: refuse with the existing badge why, still no auto-send on open.
- **Firefox.** Same card minus the occupancy line. Manifest has `default_popup`. No `debugAttached` in the glance object.
- **Worker slept.** Glance object is in `storage.local` from the last tick. Popup shows it. No `getAll`.
- **Never built.** No glance object yet. Card says unknown (not "0 cookies", not "signed out", not "0 attached").
- **Jar unknown.** Cookies API failed on the last tick. Card says cookie count unknown, not 0.

## Bad scenarios

- **Click sends.** Toolbar click posts `{kind:"page"}` because `onClicked` is still registered or because popup open triggers send. Forbidden (G1, UC8).
- **getAll on open.** Popup or glance handler calls `cookies.getAll`. Violates N002 / G3.
- **We attach.** Any `debugger.attach` to fill occupancy. Forbidden (R11 / G5).
- **Fake occupancy.** Firefox (or Chromium unknown) showing "0 attached" or "CDP off". Omit the line.
- **Values or names on the card.** Cookie values or a jar name list. Count only (G4).
- **Key `session`.** Glance JSON, message, or DOM data attribute named session. H7 if it ever rides the native port; forbidden here anyway (G6).
- **Second Minion.** Popup lists other profiles, drives tabs, or opens a network service.
- **Usage refetch.** Popup open hits grok.com / other parsers. Use last windows (G8).

## Tests (fail today, pass after)

| Mechanism | Test that fails today | Passes after |
|-----------|----------------------|--------------|
| Popup is the click | Opening the toolbar does not show the card; click sends the page. `rg default_popup apps/chromium/manifest.json apps/firefox/manifest.json` is empty. `rg 'action.onClicked' lib/background.js` hits ~315. | Both manifests set `action.default_popup`. `onClicked` is gone from `lib/background.js`. Click opens the card; no page send until the button. |
| Send is a button | No popup, so no button. Send is the icon click. | Button on the card runs the existing page-send path. Open without click does not send. |
| Cheap open (N002) | N/A (no popup). After coder: a glance handler that calls `cookies.getAll` is a fail. | Glance read is storage / last object only. Probe or review: no `getAll` on `{op:"glance"}`. |
| Firefox omit | N/A. | Firefox glance omits `attachedCount`; card has no occupancy line. Chromium may set `attachedCount` from last snapshot only. |
| No session key | N/A. | Glance object and popup messages pass the same H7 key check as snapshots (`keysOk` / no `session`). |

**The test that fails today (product):** load either pack, click the toolbar — the current page is sent (or refused with a badge) and no card appears. After: the card appears; the page is sent only from the button.

## Where the code differs

- `lib/background.js` ~303–328: `api.action.onClicked` sends `{kind:"page"}`. No glance object, no `storage.local` glance, no runtime `glance` handler. `lastSent` is the last native `p` JSON (tabs + jar), dropped when the worker sleeps — not a popup-safe summary.
- `lib/background.js` `reportUsage` / `checkSignin`: send to Minion; do not keep a glance-sized cache for the card (signin `lastSignin` is in-memory only).
- `apps/chromium/manifest.json` and `apps/firefox/manifest.json` `action`: `default_title` "Send this page to Minion", no `default_popup`.
- No `lib/popup.html` (or equivalent) in the tree.

After coder: popup files live in `lib/` and pack.sh copies them; both manifests point `default_popup` at that page; background writes/reads the glance object on the existing snapshot/usage/signin ticks; send is a message from the popup.

## Not this spec

Native snapshot shape, jar grain, `debugAttached` sampling, `{op:"open"}` — `docs/specs/native-report.md`. Minion Browsers page and occupancy glance UI (UC17) — Minion leftover. Acceptance criteria — `/qa`.
