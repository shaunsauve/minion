# Provider plan catalog

A provider is a JSON card that says what windows it has, how long they last, and which glance template draws them. Adding a window is editing that card, not hunting `parse.mjs`, `sparkspan`, and glance R3.

**Instances vs types.** Named logins (`id`, `provider`, `name`) live in `~/.config/iahp-usage/accounts.json`. That file is the instance list. This catalog is the bundled *type* list: one card per provider id. The operator does not edit it. Path: `tray/usage/providers.json`, read once at boot, same load shape as `extension/lib/sites.json` (H13) via `tray/hub/records.mjs` `SITES`.

## The promises
1. Every provider the app can add is a card in that JSON. The type list is not a JS array in `sources.mjs`.
2. Window keys, periods, class (`short` | `week`), glance-default keys, and which glance template draws the row come from the card.
3. A missing, unreadable, or invalid catalog is a boot failure. The app does not start with an empty type list.
4. Parsers, fetchers, sign-in, keychain, and the MiniMax key stay code. Payload shape is not a template. OAuth URLs, client ids, and endpoints stay code in v1.
5. An unknown payload window (a new Gemini model, an extra Claude week) still draws. The catalog is the known set, not an allowlist that drops extras. Class for an unknown key is the existing `sparkspan` heuristic: `resetsAt` more than one day away is `week`, otherwise `short`.

## Rules that must always hold
- **P1. Bundled, read once.** `tray/usage/sources.mjs` reads `providers.json` at module load (the same `readFileSync` + `JSON.parse` as `records.mjs` `SITES`). `main.mjs` already imports `PROVIDERS` from there; it does not grow a second reader. Tests that import `PROVIDERS` keep doing so.
- **P2. Fail closed.** Missing file, unreadable file, JSON that is not an object, `version` other than `1`, `providers` not a non-empty array, duplicate `id`, a card missing `id` / `name` / `icon` / `glanceTemplate` / `glanceDefault` / `windows`, a `glanceTemplate` other than the three ids below, a window missing `key` / `class` / `label`, `class` other than `short`|`week`, or `periodMs` other than a finite number or `null`: throw. Do not export `[]`. Do not keep a JS fallback table.
- **P3. Live keys stay.** History files are keyed by window name. Cards keep today's keys: `5h`, `week`, `week opus`, `week sonnet`, `included`, `bot`, `chat auto`, `chat fast`, `chat expert`, `chat heavy`, and Gemini model ids as they arrive. Renaming a key orphans history.
- **P4. Glance R3 is the card.** The glance shows that card's `glanceDefault` keys (in card order), plus any other window at level warn or bad (below the yellow line: 20% left unless Appearance moved it). When a multi-group provider emits prefixed keys (`"<group> · <slot>"`) and none of the unprefixed `glanceDefault` keys are present, the glance shows every window whose base slot after `" · "` is in `glanceDefault` (plus any other warn/bad window), shortening the group prefix for the narrow label column (`docs/specs/minion-antigravity.md` AGY3). If none match at all, the first two windows in parse order. The hover card and the dashboard still show every window with its full key. Pointer: `docs/specs/minion-glance.md` R3.
- **P5. Templates are named layouts, not new chrome.** v1 has three ids, the ones already drawn in `tray/glance.html`. Do not invent a fourth.
- **P6. Tiers are not types.** Max/Pro/Team, SuperGrok, ChatGPT `plan_type` do not become cards unless the payload actually changes which windows exist. `plan_type` stays a line prefix in `parseChatgpt`.
- **P7. Skills stay a second table.** `tray/skills/roots.mjs` `MODELS` takes `id` / `name` / `icon` from the catalog (including `antigravity`, amended by E87 / `docs/specs/minion-antigravity.md` AGY11–AGY13 now that its skill roots and global instructions file are verified). `ROOTS` (skill search paths) and `SKILL_ORDER` stay in `roots.mjs`. Do not silently merge `ROOTS` into `providers.json`.
- **P8. Why `tray/usage/providers.json`.** `sources.mjs` is the only boot importer of the type list today; fetchers, accounts, and glance icons already live next to it. `sites.json` is the AI-site list for the extension and the hub, a different noun. An operator-editable copy under `~/.config` is out of v1.

## Glance templates (the three that exist)

| id | Who uses it | What it draws |
|---|---|---|
| `standard-bars` | Claude, MiniMax, ChatGPT, Antigravity | One label / bar / % row per shown window. Labels from the card. |
| `grok-split` | Grok | `included` and `bot` share one `week` period row (two thin bars: Grok and Bot — two meters, not product slices). Each bar is a plain remaining fill. Chat/Build/Other segments are not drawn on the glance; they stay on the account dashboard tile. Extra `chat *` windows are ordinary bars, shown by P4 when low. |
| `gemini-models` | Gemini | Same bar chrome as `standard-bars`. Labels are payload model ids. `glanceDefault` is empty, so P4's "first two windows" clause is the normal glance. |

`GROUP` (`included`/`bot`) in `glance.html` is the grok-split layout (two meters on one `week` row), not a fourth template. `partSegs` is not part of that template; product segments stay on the account dashboard tile. Checking-state skeleton rows must use that account's `glanceDefault`, not a hardcoded `5h`/`week`.

## Where the code differs (today)

These are the hardcoded tables the catalog replaces. They stay until the coder lands `providers.json` (after T-CHART-PACE leaves `sparkspan.mjs` / `app.html`).

| What | Where | What the card takes over |
|---|---|---|
| Type list (`id`, `name`, `icon`) | `tray/usage/sources.mjs` `PROVIDERS` | the card |
| Window keys written into history | `tray/usage/parse.mjs` (Claude buckets, ChatGPT 5h/week, MiniMax 5h/week, Grok `included`/`bot`, Gemini `modelId`, Agy 5h/week/daily) | known keys and labels; parsers still *extract* them |
| Period and class | `tray/sparkspan.mjs` `periodOf` (`5h` 5 h, `/^week/` 7 d, else null), `LONG_KEYS` (`included`, `bot` → class week), `windowClass` heuristic | `periodMs` and `class` on known keys; heuristic stays for extras |
| Pace for Grok meters | `paceMs`: `LONG_KEYS` pace over 7 d | still code in v1 unless the card later grows `paceMs`; class `week` + `periodMs` null means that 7 d pace |
| Glance which windows | `tray/glance.html` `shown()`: `5h` and `week`, else first two; extras when `level !== "ok"` | `glanceDefault` + P4 |
| Glance labels | `LABEL`: `bot` → Grok Bot, `included` → week, strip `week ` | window `label` |
| Grok grouping | `GROUP = { included, bot }` | template `grok-split` |
| Checking skeleton | `["5h", "week"]` hardcoded | `glanceDefault` |
| Skills display names | `tray/skills/roots.mjs` `MODELS` | optional share of id/name/icon; `ROOTS` stay |

`FETCHERS` in `fetch-usage.mjs`, `signin.mjs`, keychain service names, OAuth client ids, and `parse.mjs` field paths stay code.

**Grok glance defaults vs an older glance paragraph.** `docs/specs/minion-glance.md` § Grok chat windows still says the first two windows are `included` and `chat auto`. The running glance groups `included` and `bot` (operator 2026-12-10). The card below follows the running glance: `glanceDefault` is `["included", "bot"]`. Chat modes remain known windows and appear when warn or bad (P4). When the CLI half is signed out, those default keys are absent, so P4 shows the first two payload windows (`chat auto`, `chat fast`).

## JSON schema

Top-level object, not a bare array: a `version` field is what makes an old file a boot failure instead of a silent empty list.

```
{
  "version": 1,                          // required, must be 1
  "providers": [ ProviderCard, ... ]     // required, length ≥ 1, ids unique
}

ProviderCard:
  id              string   // claude | grok | minimax | chatgpt | gemini | antigravity
  name            string   // display name (chatgpt → "Codex")
  icon            string   // filename under tray/icons/ (claude.svg, …)
  glanceTemplate  string   // standard-bars | grok-split | gemini-models
  glanceDefault   string[] // window keys shown even when green; [] = first two payload windows
  windows         Window[] // known set; extras from the payload are still kept

Window:
  key       string              // history key, exact
  periodMs  number | null       // repeating cycle; null = no period we can project
  class     "short" | "week"    // sparkline span and colour class
  label     string              // glance label column (38 pt)
```

`periodMs` for `5h` is `18000000`. For every `week*` key it is `604800000`. For Grok `included` and `bot` it is `null` (billing / bot meter; class `week`). For each `chat *` key it is `7200000` (accounts spec `windowSizeSeconds` 7200). Gemini has no known keys.

## Filled cards (v1)

```json
{
  "version": 1,
  "providers": [
    {
      "id": "claude",
      "name": "Claude",
      "icon": "claude.svg",
      "glanceTemplate": "standard-bars",
      "glanceDefault": ["5h", "week"],
      "windows": [
        { "key": "5h", "periodMs": 18000000, "class": "short", "label": "5h" },
        { "key": "week", "periodMs": 604800000, "class": "week", "label": "week" },
        { "key": "week opus", "periodMs": 604800000, "class": "week", "label": "opus" },
        { "key": "week sonnet", "periodMs": 604800000, "class": "week", "label": "sonnet" }
      ]
    },
    {
      "id": "grok",
      "name": "Grok",
      "icon": "grok.svg",
      "glanceTemplate": "grok-split",
      "glanceDefault": ["included", "bot"],
      "windows": [
        { "key": "included", "periodMs": null, "class": "week", "label": "week" },
        { "key": "bot", "periodMs": null, "class": "week", "label": "Grok Bot" },
        { "key": "chat auto", "periodMs": 7200000, "class": "short", "label": "auto" },
        { "key": "chat fast", "periodMs": 7200000, "class": "short", "label": "fast" },
        { "key": "chat expert", "periodMs": 7200000, "class": "short", "label": "expert" },
        { "key": "chat heavy", "periodMs": 7200000, "class": "short", "label": "heavy" }
      ]
    },
    {
      "id": "minimax",
      "name": "MiniMax",
      "icon": "minimax.svg",
      "glanceTemplate": "standard-bars",
      "glanceDefault": ["5h", "week"],
      "windows": [
        { "key": "5h", "periodMs": 18000000, "class": "short", "label": "5h" },
        { "key": "week", "periodMs": 604800000, "class": "week", "label": "week" }
      ]
    },
    {
      "id": "chatgpt",
      "name": "Codex",
      "icon": "codex.svg",
      "glanceTemplate": "standard-bars",
      "glanceDefault": ["5h", "week"],
      "windows": [
        { "key": "5h", "periodMs": 18000000, "class": "short", "label": "5h" },
        { "key": "week", "periodMs": 604800000, "class": "week", "label": "week" }
      ]
    },
    {
      "id": "gemini",
      "name": "Gemini",
      "icon": "gemini.svg",
      "glanceTemplate": "gemini-models",
      "glanceDefault": [],
      "windows": []
    },
    {
      "id": "antigravity",
      "name": "Antigravity",
      "icon": "antigravity.svg",
      "glanceTemplate": "standard-bars",
      "glanceDefault": ["5h", "week"],
      "windows": [
        { "key": "5h", "periodMs": 18000000, "class": "short", "label": "5h" },
        { "key": "week", "periodMs": 604800000, "class": "week", "label": "week" },
        { "key": "daily", "periodMs": 86400000, "class": "short", "label": "daily" }
      ]
    }
  ]
}
```

Antigravity with more than one group prefixes keys (`Gemini Models · 5h`, `Claude and GPT models · week`). Those prefixed keys are not listed individually here; `sparkspan.mjs` (`periodOf`, `windowClass`, `paceMs`) falls back to the base slot after `" · "` (`5h`, `week`, `daily`) so multi-group windows keep exact periods, classes, and even-pace guides (`docs/specs/minion-antigravity.md` AGY3).

## Scenarios

- **Good: add Claude's extra week.** A new payload bucket `seven_day_haiku` becomes a window. Edit the Claude card: `{ "key": "week haiku", "periodMs": 604800000, "class": "week", "label": "haiku" }`. Glance R3 shows it only when warn or bad. `parse.mjs` still has to *read* the new field; the catalog does not invent parsers.
- **Good: Gemini grows a model.** Payload has `gemini-flash` and `gemini-pro`. The card's `windows` is empty. Both keys land in history. The glance shows the first two (P4). `windowClass` uses the reset heuristic.
- **Good: missing catalog.** Delete `tray/usage/providers.json` and start the app. The process throws at import and never puts an icon in the menu bar. It does not open with zero providers.
- **Bad: a JS fallback `PROVIDERS` after a failed read.** The glance would look empty and look like "no accounts". Fail closed instead (P2).
- **Bad: dropping `week opus` from the Claude card because the operator is on Pro.** History for Max logins that still send that key would still store it (extras), and P4 would still show it when low. The card is not a closed allowlist.

## The test that fails today

Today `PROVIDERS` is a JS array in `tray/usage/sources.mjs`. This still holds:

```
rg -n "export const PROVIDERS = \\[" tray/usage/sources.mjs
node -e "import('./tray/usage/sources.mjs').then(m => console.log(Array.isArray(m.PROVIDERS), m.PROVIDERS.map(p => p.id).join(',')))"
```

After: `sources.mjs` has no array literal; boot reads `tray/usage/providers.json`; the same `node -e` prints `true claude,grok,minimax,chatgpt,gemini,antigravity`. A missing file refuses to start:

```
node -e "import('./tray/usage/sources.mjs')"   # with providers.json moved aside → throw, non-zero
```

Do not run that move against the operator's tree. The coder's unit is: load valid JSON → six ids; load missing/invalid → throw, no `[]`.

Coder waits on T-CHART-PACE (`tray/app.html` `drawChart`, `tray/sparkspan.mjs`). This spec does not sequence that work.

## Decisions
| Decision | Why | Alternative |
|---|---|---|
| Bundled JSON next to `sources.mjs` | One boot importer already; same pattern as `sites.json` | Operator file under `~/.config` (a second catalog that can drift from the build) |
| Fail closed | Empty `PROVIDERS` looks like "no accounts" | Fallback JS table, which is the table we are deleting |
| Three template ids only | They are the layouts `glance.html` already draws | A fourth layout, or data-driving CSS |
| Grok `glanceDefault` = included + bot | Running glance (operator 2026-12-10 grouping) | Glance spec's older "included + chat auto" as the two defaults |
| No OAuth in the card | Freshman test is windows and templates, not sign-in | Data-driving client ids, which would be a second task |
| Antigravity in catalog and `MODELS` | Verified skill roots (`~/.gemini/antigravity-cli/builtin/skills`, `~/.agents/skills`, `~/.gemini/config/skills`) and instructions (`~/.gemini/GEMINI.md`) — amended by E87 AGY11 | Keeping Antigravity excluded from `MODELS` |

## Out of v1
Operator-editable catalog · plugin `catalog.json` · E41 tiles · OAuth/endpoints · `paceMs` on the card · ChatGPT `plan_type` as a type · a live `providers.json` in this commit (the coder writes that file).
