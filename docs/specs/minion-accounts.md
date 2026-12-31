# minion keeps its own named logins (E35)

**What this is.** How minion holds its own logins, any number per provider, each one named by the operator ("Claude 1", "Claude 2"). It also covers how the pane says which sessions on this Mac use an account. This is design only. Read it beside `docs/specs/desktop-agent-login.md` and `docs/specs/minion-refresh.md`, which it amends. **seen** means a doc URL, code in `tray/`, or a field name read on this Mac on 2026-12-06 (names only, no values). **unverified** means nobody has tried it.

**Accounts are instances; types are the catalog.** Each row in `accounts.json` is one named login (`id`, `provider`, `name`). What that `provider` id *means* — windows, periods, glance template — is the bundled type catalog, not this file (`docs/specs/minion-plans.md`, `tray/usage/providers.json`). This spec does not grow a second type list.

**Today.** `sources.mjs` reads one login per provider, and it is the CLI's (`claudeLocal` reads the default `~/.claude` keychain item). This Mac has 16 Claude config dirs, and 4 of them hold valid logins. The one minion reads is an expired Pro login, so the glance says "expired" while the operator is signed in on Max.

## The promises
1. minion fetches usage only with logins it made itself. It never reads, writes, renews or deletes a CLI's login to do that. The one thing it copies is a static key the operator ticks at import (MiniMax).
2. The operator can add as many accounts per provider as they like, name each one, rename it, and remove it. The glance and the pane show one row per account: its name with its provider's icon.
3. The pane says which sessions use an account ("Used by `global`, `evo`, `broootab` +4 more"), and flags another minion account holding the same login ("Same login as Claude 2"). The label is words only. Nothing is copied, merged or blocked.
4. An account stays signed in without the operator running a CLI, as long as its provider lets a stored refresh token renew it.
5. The first launch after the upgrade offers to import the logins it finds on this Mac. The operator ticks which ones. An import gives the account its own sign-in, never a shared copy of a CLI's token (operator, 2026-12-06).

## Rules that must always hold
- **R1. Own homes only.** Each account has its own folder, `~/.config/iahp-usage/homes/<account id>/`. Credentials are read from that folder, from the keychain item derived from it, or from `iahp-plan`/`<account id>`. Nothing else. *Amended by E35.19:* a Grok account may also hold one grok.com web session, in the Electron partition `persist:grokweb-<account id>`. minion never reads a cookie's value. It reads only whether the `sso` cookie is present and when it expires, through Electron's session API, and it sends requests from that partition so Chromium attaches the cookies itself.
- **R2. A CLI login is read only for identity and liveness.** Both come from non-secret fields or the CLI's own status command: `.claude.json` `oauthAccount`, `claude auth status`, JWT claims, `auth.json` profile and expiry fields. No CLI token is sent to any network. The one exception is a MiniMax key the operator ticks at import (R10).
- **R3. The id never changes.** An account's id is random, made once, and never derived from its provider or name. Usage held in memory, retry-after hold-backs and the keychain item are all keyed by the id, so renaming an account touches none of them. (This is the rule from the icebox's `server/server_connectors.py`: two accounts on one platform are two rows.)
- **R4. Names are unique and never empty.** Uniqueness is case-insensitive. A new account defaults to `<Provider> <n>`, with the lowest free n.
- **R5. Held state is per account.** `held`, `notBefore` and `forgot` in `refresh.mjs` are keyed by account id. A 429 on one Claude account holds back that account only.
- **R6. One renewal at a time.** Renewal runs inside the fetch step, so it is chained by refresh R1. A refresh token is single-use, so two renewals in flight would sign the account out. Both the new access token and the new refresh token are written before the round goes on.
- **R7. Remove takes away only what minion made.** That means the record, the keychain item hashed from its home, the `iahp-plan` item, and the home folder (moved to the Trash). For Grok it also means the `persist:grokweb-<id>` partition: its storage is cleared (`clearStorageData`), and re-auth clears it too (E35.19).
- **R8. The "Used by" label is computed, never stored.** It is worked out again each time the pane opens or regains focus, so a CLI that has switched accounts is shown as it is now.
- **R9. No credential, account email or token field reaches a page.** Only the id, provider, name, status word, sign-in line and label do, the same rule as the login spec part 5. Usage numbers and reset times, the last-checked time, and a login's expiry time with its renewal state (`renews`, `expires`, `expired`, `key`, `unknown`) may also reach a page: the time is a number read from the stored credential, and the credential itself never leaves the main process (E37, `docs/specs/minion-glance.md`). A login's renewal date and cycle, and Grok's billing period end as a time, may also reach a page (E42, `docs/specs/minion-renewals.md` R8).
- **R10. Import never copies a token that rotates.** A refresh token works once, so a shared copy breaks whichever side renews second. For Claude, ChatGPT, Grok and Gemini, an import creates a new account with its own home and starts that account's own sign-in. Only a static key (MiniMax) is copied, into `iahp-plan`/`<new id>`.
- **R11. Import acts only on ticked rows.** Each import makes exactly one account. If nothing is ticked, nothing is created. The wizard opens on its own once, on the launch that finds `accounts.json` absent; the Import screen is reachable any time from `Import…` in Accounts, and a row already imported reads `added` and cannot be ticked (operator, 2026-12-06, *"I'd like the import config to be a sub-dialog screen of the general config"*; design in `docs/specs/minion-onboarding.md`).
- **R12. A web session is signed in inside minion, never imported (E35.19).** No cookie is read from Chrome, Safari or any other browser profile, and no cookie value is stored by minion's own code. This is promise 1 applied to cookies.

## How minion signs in, per provider
The pane's Add makes the record and its home folder. It then shows the one command that signs that home in. The operator runs it in a terminal, and the pane notices on focus, as it does today. Every command points the vendor's own CLI at minion's home. No vendor gets a new OAuth client.

| Provider | Signs in by | Does the usage endpoint accept it? | Renewal |
|---|---|---|---|
| Claude | `CLAUDE_CONFIG_DIR='<home>' claude auth login` (seen: code.claude.com/docs/en/cli-reference; CLAUDE_CONFIG_DIR moves the config dir: code.claude.com/docs/en/env-vars). It writes keychain `Claude Code-credentials-<sha256(home)[:8]>` (seen: pm's measurement of the 16 dirs). | yes, a full login carries `user:profile` (seen: openclaw/openclaw#4614). **Not `claude setup-token`**: that token is inference-only and the endpoint answers 403 `oauth_scope_insufficient` (seen: same issue, anthropics/claude-code#79360) | minion renews it: POST `platform.claude.com/v1/oauth/token`, JSON `grant_type=refresh_token` with Claude Code's client id. The access token lasts 8 h (unverified, community reverse-engineering). Running the CLI headless does not renew it (seen: anthropics/claude-code#53063). The item is written back with `security add-generic-password -U -X <hex>`, because the JSON holds quotes that `keychainAdd` refuses. |
| ChatGPT | `CODEX_HOME='<home>' codex login` writes `<home>/auth.json` (seen: developers.openai.com/codex/auth). minion first writes `<home>/config.toml` with `cli_auth_credentials_store = "file"`, so the login lands in the file and not in a keyring entry. | yes, the same token as today (seen: `fetch-usage.mjs` `chatgpt`) | already built: `refreshChatgpt` (seen), given the account's file path in place of `codexAuthPath()` |
| Grok | `GROK_HOME='<home>' grok login` writes `<home>/auth.json` (seen: `~/.grok/README.md` "GROK_HOME Override config directory"). The token lasts 7 days (seen: same README). | yes, the same bearer as today (seen: `fetch-usage.mjs` `grok`) | OIDC refresh at the token endpoint of the entry's `oidc_issuer`, with its `oidc_client_id` (fields seen; that the call works is unverified). If it fails, the row says "expired" and repeats the command. |
| Gemini | `GEMINI_CLI_HOME='<home>' gemini`. Credentials land in `<home>/.gemini/oauth_creds.json` (unverified, third-party reports; newer versions may use the keychain). `gemini` is not on this Mac. | the login spec part 7 fork stands: probably 403 (unverified) | none. The row shows what comes back. |
| MiniMax | the pane's plan-key field, saved to keychain `iahp-plan`/`<account id>` (seen: `saveKey`, re-keyed) | yes (seen: `fetch-usage.mjs` `minimax`, working today) | not needed: a key does not expire |

## Account identity (decides "same account")
| Provider | Identity key | Where minion's account gets it | Where a CLI login gets it |
|---|---|---|---|
| Claude | `accountUuid` + `organizationUuid`. A Team seat and a personal Max share an accountUuid (seen: cortexkit/anthropic-auth#994). | `<home>/.claude.json` `oauthAccount` (written by the login) | `~/.claude.json` for `~/.claude`, and `<dir>/.claude.json` for each `~/.claude-domains/<dir>` (fields seen in 16 of 18 dirs) |
| ChatGPT | `chatgpt_user_id` + `chatgpt_account_id` from the id_token claim `https://api.openai.com/auth` | `<home>/auth.json` | `~/.codex/auth.json` (claim names seen) |
| Grok | `user_id` + `team_id` from the auth.json entry | `<home>/auth.json` | `~/.grok/auth.json` (fields seen) |
| Gemini | id_token `sub` | `<home>/.gemini/oauth_creds.json` | `~/.gemini/oauth_creds.json` (`id_token` seen; `sub` is standard OIDC, unverified here) |
| MiniMax | the first 16 hex characters of sha256(key). No profile endpoint is known (unverified). | the saved key, hashed in-process | the key printed by `minimaxLocal()`'s script, hashed. If the script is absent, there is no comparison. |

`.claude.json` is a snapshot taken at login, and it can name a different account than the live token (seen: sirmalloc/ccstatusline#538). Import grouping of a signed-in folder uses `claude auth status` `email` and `orgId` instead of that snapshot. A folder that is not signed in is not an import row. The label never says "both live". A CLI dir is named by its folder name without the `-<8 hex>` suffix (`iahp-ce57e1ed` becomes `iahp`). The default `~/.claude` is shown as `global`.

### The label (E35.3, amended 2026-12-10)
Operator, 2026-12-10: "the 'same account as' doesn't look right for all accounts. Also hovering over the +4 more, etc should show the list of other login/repos. The intent here is to identify other repositories (or global) sessions that use that account." Then: "same account as minimax-key doesn't make sense to me", and "neither does 'same as grok'".

- **Used by (login).** The sessions on this Mac whose login has this account's identity: `global` (the `~/.claude` login) and each `~/.claude-domains/<dir>` folder signed in as it.
- **Used by (use).** Operator, 2026-12-10: "why is minimax used projects not recognized, like ~/src/webapp. Note that repos can use multiple accounts, i.e. the user uses minimax sometimes and it uses that account, other times runs claude code". The repos whose tokens the history charged to this account in the last 30 days are added. A repo is listed under every account it used, so `webapp` can sit under MiniMax and a Claude account. Names are the repo's display name (basename of the repo), never a path. One history read serves the whole pane; if it fails the label is login-only. Grok, codex and gemini gain repos when their logs carry a cwd.
- **Merge and order.** The two sources are one list, de-duplicated by display name (a folder `webapp` and a repo `webapp` are one entry). Order: `global`, then the entry named like the last word of the account name (account "Claude evo", entry `evo`), then the rest by most recent use, then alphabetical. Three names show, the rest fold into "+N more". Names are in code style.
- **codex, grok, gemini.** Their login is their global session, so `global` leads, followed by any repos used.
- **MiniMax.** `minimax-key` is a script that hands out a key, not a session, so it never feeds "Used by". MiniMax is labelled from use only: "Used by `webapp`, `broootab` +5 more".
- **Same login as.** Another minion account of the same provider with the same identity is a real duplicate: "Same login as Claude 2", a separate clause after "Used by". The E35.6 clause "signed in as a different account than `iahp`" is unchanged.
- **No sessions, no label.** An account with no session and no duplicate shows nothing.
- **The popover.** "+N more" is its own focusable control. Hover or focus opens a small styled popover (no native `title`), a two-column table in the same order as the label: the name (semibold) on the left, its `~`-shortened path(s) on the right in monospace (`~/` and the folders dimmed, the last segment in full text; allowed by R9). An entry that is both a login folder and a repo has two lines in one row, each tagged "sessions" or "repo". `global` shows its tool folder (`~/.claude`, `~/.grok`). Hairlines separate rows; a long list scrolls. Esc or blur closes it. It opens below the control and flips above when there is no room. It works in the Accounts row and in the wizard's sign-in cards. The page receives `labelUsers: [{ name, paths: [...] }]`, words only.
- **Every name hovers.** Operator, 2026-12-10: "hovering over all used-by items should show the full path (using ~/.. notation if in the home tree)". Each name in "Used by" (`global`, `evo`, `broootab`) is focusable; hover or focus opens the same popover with that one row (a path outside home stays absolute).
- **Popover format.** Operator, 2026-12-10: "the hover over the +x more should be better formatted, with some syntax highlighting to make it clean and tabular".

## Import at first launch
When `accounts.json` is absent, the app window opens once with an **Import** list above the account rows. Each row shows a provider icon, a proposed name, `live` or `expired`, and a tick box. Live rows start ticked; expired ones start unticked. Import creates the ticked accounts. Each then shows its own sign-in command, exactly as Add does. Once the sign-in lands, the account's identity is compared with the login it came from. A match shows no extra clause; the label reads "Used by `iahp`". A mismatch reads "signed in as a different account than `iahp`". The list then closes for good.

| Provider | Found at | Live means | Proposed name | Import does |
|---|---|---|---|---|
| Claude | `~/.claude` and each `~/.claude-domains/<dir>` that has `oauthAccount` | `CLAUDE_CONFIG_DIR=<dir> claude auth status` reports `loggedIn` and a future `loginExpiresAt`. The JSON is seen (code.claude.com/docs/en/cli-reference, v2.1.318+; this Mac has 2.1.332). Whether the command itself renews the CLI's token is unverified; if it does, the CLI writes its own store, so it stays safe. | `Claude <dir label>` | a new home, then `CLAUDE_CONFIG_DIR='<new home>' claude auth login`. The token is not copied (R10). |
| ChatGPT | `~/.codex/auth.json` | `CODEX_HOME=~/.codex codex login status` exits 0 (unverified, third-party guide) | `ChatGPT` | a new home and `CODEX_HOME='<new home>' codex login`. Not copied: OpenAI rotates the refresh token (seen: comment on `refreshChatgpt`). |
| Grok | `~/.grok/auth.json` | `expires_at` is in the future (field seen) | `Grok` | a new home and `GROK_HOME='<new home>' grok login`. Not copied: the README says tokens auto-refresh through `refresh_token` (seen). |
| Gemini | `~/.gemini/oauth_creds.json` | `expiry_date` is in the future (field seen). On this Mac it expired in February, so the row starts unticked. | `Gemini` | a new home and `GEMINI_CLI_HOME='<new home>' gemini` (unverified). With no `gemini` on PATH (this Mac), the row says so and cannot be ticked. That is the safest option: nothing is created that cannot sign in. |
| MiniMax | the key `minimaxLocal()` prints through the optional `minimax-key` script (seen) | always live; a key does not expire | `MiniMax` | the key is copied into `iahp-plan`/`<new id>` through `saveKey` (seen; it is static, so sharing a copy breaks nothing). No command is needed. |

`~/.config/iahp-usage/accounts.json`, mode 0600, replaces `plans.json`:
```json
{ "version": 2, "accounts": [
  { "id": "k3f9a2c1", "provider": "claude", "name": "Claude 1", "added": "2026-12-06T…Z",
    "identity": { "key": "<accountUuid>/<organizationUuid>", "seen": "2026-12-06T…Z" } } ] }
```
The array's order is the glance order, which is the order the accounts were added. The home folder and the keychain item are derived from the id and the provider, never stored, so they cannot drift. `identity` is a cache for the label and is refilled whenever the home's files change. It holds no secret.

**Migration, at first launch when `accounts.json` is absent.** Each `plans.json` entry `"<p>": "keychain"` becomes one account named after the provider. Its secret stays at `iahp-plan`/`<p>`, recorded as `"keychainAccount": "<p>"`, so no keychain item is renamed. `"local"` entries and missing ones are not migrated. They appear in the Import list, where the operator chooses. `plans.json` is left untouched, so a rollback still works. On this Mac `plans.json` does not exist, so the Import list is the whole upgrade.

## What changes, by file
- **`usage/sources.mjs`.** `PROVIDERS` gains `icon`. New `readAccounts()`, `addAccount(provider, name)`, `renameAccount(id, name)` and `removeAccount(id)` (R3, R4, R7), plus `homeOf(account)` and `claudeService(home)`. `credential(id, source)` becomes `credential(account)`, reading only R1 places. `localStatus` becomes `accountStatus(account)`. New `renewClaude(account)` and `renewGrok(account)`, and `refreshChatgpt(cred, file)`. New `identityOf(account)`, `cliLogins()` (each CLI login with its identity, `live`, and a proposed name), `importLogins(ticked)` (R10, R11) and `sameAs(accounts)` (R2, R8). `saveKey(accountId, value)`. Gone: `readPlans`/`writePlan` (kept only for migration), `forget`, and the four `*Local` readers as credential sources. `minimaxLocal` stays, for identity and for the one-time import of its key.
- **`usage/fetch-usage.mjs` `snapshot()`.** It iterates `readAccounts()`, not `PROVIDERS`. The row is `{ id: account.id, provider, name: account.name, ok, line }`. The fetcher is `fetchers[account.provider](cred, account)`. `Not registered.` goes away, because every account is registered. Each fetcher renews when it sees an expired token, the way `chatgpt` does today.
- **`refresh.mjs`.** `gated` stops being built per provider and becomes one `gate(account, cred)` keyed by `account.id` (R5). `forget(accountId)` is called on key save, on remove, and when an account's home credential changes (a re-login is a new credential, like refresh R7).
- **`main.mjs`.** `registeredRows` and `NOT_REGISTERED` go. `glanceRows` passes `provider`. On first launch with `accounts.json` absent, `whenReady` opens the app window. New IPC handlers: `app-import-offer` and `app-import(ticked ids)`, plus `app-accounts` (replaces `app-status`), `app-add`, `app-rename`, `app-remove`, and `app-save-key(accountId, value)`. Each mutation answers with fresh rows and forgets as above.
- **`glance.html`.** Each row draws the provider icon (16 px, from `tray/icons/<provider>.svg`), then the name, then the line. The empty text becomes "No accounts yet. Open Settings to configure.", where Open Settings is a link that opens the app window.
- **`app.html` and `app-preload.cjs`.** One row per account is a read-only summary: the icon, the name, the status pill, the "Used by" label with its popover, and a chevron. The whole row opens the account page (click, or Enter or Space when focused). A row that needs attention keeps its pill; the fix lives on the page. The row has no rename, key, sign-in or remove control. **Every account-specific edit is on the account page, in its Account card (2026-12-10, operator: "updating or changing keys should be something done in the individual account page along with any other account specific edits")**: Plan key for MiniMax ("Key saved" with Replace key…, which reveals the field with Save and Cancel; the field shows directly when no key is saved; same `saveKey` call), Sign in again… for the other providers (confirmed inline), the Renewal date with Set… or Edit… (opens the renewals editor), and removal: a red trash icon beside the heading's rename pencil (operator, 2026-12-11: "replace this with a red trash icon somewhere suitable") opens an inline "Remove <name>? Yes No" confirm at the foot of the Account card; Yes removes and returns to Accounts. Rename is the heading's field (a name refused by R4 reverts and says why). Above the rows, the Accounts toolbar holds Add…, Rescan and Import…. Add… opens a sheet with a provider picker, a name field prefilled per R4, Cancel and Add.
- **Icons.** The icebox has none. Searched `icebox/**` for svg, png, logo and provider names; it holds only the old `iconTemplate.png`. The icon set is new: monochrome SVGs, from Simple Icons (CC0) where they cover the provider (unverified for MiniMax), or else a letter mark. The icebox's reusable part is the pattern in `server_connectors.py` (R3, and no secret in any read).

## Scenarios
- **Two Claude accounts, "Max" and "Team"; Team answers 429 with `retry-after: 202`.** `notBefore` is set for Team's id only. Clicks show Team's error row (`HTTP 429`, with `held until` and `Checked` on its card) and Max's fresh usage. (amended 2026-12-09, T-SPEC-HELD-429) The 5-minute round asks Max and skips Team until 202 s have passed.
- **A CLI login expires while minion's login is fine.** `~/.claude-domains/iahp-ce57e1ed` lapses. minion never read it, so "Max" keeps showing usage. Its label still reads "Used by `iahp`", because the label is about the account and not about whether the CLI login is live.
- **The operator adds an account that is already in minion.** They add "Claude 3" and sign it in with the same Max account as "Claude 1". After the sign-in, the identity keys match, and each row says "Same login as" the other ("Same login as Claude 3" on Claude 1). Both are kept and both are fetched, each with its own token. Removing one is the operator's call.
- **First launch after the upgrade.** `accounts.json` is absent, so migration runs and finds no `plans.json`. The window opens with the Import list. The live ones are ticked: a Claude folder whose `claude auth status` is logged in (a missing expiry still counts; a past expiry does not) and MiniMax. Folders signed in as the same email and organization are one row. A Claude folder that is not signed in is left out, so a leftover snapshot does not become an account. Other providers' expired rows are unticked, and Gemini cannot be ticked. The operator presses Import. MiniMax shows usage on the next round, because its key was copied. Each Claude account shows its own `claude auth login` command until it is run. Nothing in `~/.claude-domains` changes.
- **Bad: a renewal fails mid-round.** The token endpoint answers 400 or 429. Nothing is written back, and the row says "Login expired. Run: …" with this account's command. Other accounts go on unaffected.

**The test that fails today.** Give `snapshot` two stub Claude accounts. (a) It returns two rows with distinct ids; today it returns one row per provider. (b) After a stub 429 on account A, a round calls B and not A; today the hold-back is keyed `claude`. (c) `credential(account)` for a home with no login returns "not signed in" even when `~/.claude` holds a valid login; today it returns the CLI's token.

## Grok chat limits (E35.19)
**Asked (operator, 2026-12-07).** *"Also track grok bot usage as part of that same credential."* Then *"Grok bot seems to be usage tracked seperately based on my usage checks"*. pm found that `POST https://grok.com/rest/rate-limits` answers 403 `{code:7}` to the CLI's OIDC bearer, and that `cli-chat-proxy.grok.com/v1/billing` carries only the CLI credit pool. **The operator chose:** a "Sign in to grok.com" step on the Grok account, in its own window. The Grok row then shows chat limits beside the CLI pool.

**Read this first: the endpoint may be frozen.** A public client reports that since grok.com moved to a weekly credit cap, `rest/rate-limits` "still answers, but always with full quotas ('50 of 50')". It reads the weekly figure from `GetGrokCreditsConfig` instead (seen: github.com/3Gb3/Ventude/pull/5, merged 2026-11-21). So the build is gated: part T5 below is a live probe, and the chat windows ship only if the probe shows the numbers move. If they do not, the operator question at the end of this section applies.

### Where the web session lives
- One Electron session per Grok account: `session.fromPartition("persist:grokweb-<account id>")`. Its files sit under Electron's `userData/Partitions/`, not in the home folder. The id is the account id (R3), so a rename touches nothing.
- **Rules amended:** R1 (a second credential place for Grok), R7 (remove and re-auth clear the partition) and the new R12 (no import). R9 needs no change, because no cookie value is ever in minion's hands to leak. Only `present` and an expiry time leave the session API.
- **Clearing.** `clearAccount` in `sources.mjs` is pure Node and cannot reach Electron. It gets a `webSession` edge, built like `keychain`: `webSession.clear(account)` does nothing by default, and `main.mjs` sets it to `session.fromPartition(...).clearStorageData()`. Remove and re-auth both go through `clearAccount`, so they cannot drift. Tests swap the edge.

### The sign-in window
- The Grok row in Accounts and the dashboard get a second sign-in line: `grok.com: Sign in…`. It opens a normal window, 480×720, with its own title `Sign in to grok.com — <name>`. It loads `https://grok.com/` in the partition with `contextIsolation`, `sandbox`, no preload and no Node. `setWindowOpenHandler` lets the X, Google and Apple sign-in pop-ups open in the same partition. The user agent is set to the bundled Chromium's string without the `Electron/…` token, because Google refuses sign-in from embedded browsers that announce themselves (unverified for grok.com's flow; seen in general for Google OAuth).
- **How the app knows it finished.** The app watches `ses.cookies.on("changed")` for a cookie named `sso` on `grok.com` that is not being removed, then waits for the window's page to land on `https://grok.com/` and closes the window. The community clients all authenticate with `sso`, usually together with `sso-rw` (seen: github.com/anojndr/grok.com-to-openai, github.com/imjustprism/grok-web-api). **Which of the two grok.com itself needs is unverified**, so `sso` alone counts as signed in. Closing the window by hand runs the same check once.
- **What it says.**

| State | Accounts and dashboard | Card login block (second line) |
|---|---|---|
| `sso` present, expiry in the future | `grok.com signed in · expires 3 Jan` | `grok.com chat · expires 3 Jan` (`clock`) |
| `sso` present, session cookie (no expiry) | `grok.com signed in` | `grok.com chat · signed in` |
| no `sso`, or past its expiry | `grok.com: Sign in…` | `grok.com chat not signed in — Sign in` (link opens the dashboard) |
| last chat call answered 401 or 403 | `grok.com sign-in expired · Sign in again…` | `grok.com sign-in expired — Sign in` |
| last chat call hit a Cloudflare check | `grok.com wants a browser check · Open…` | `grok.com check needed — Open` |

  The expiry is the cookie's `expirationDate`, read in the main process. "Sign in again" opens the same window in the same partition. It does not clear the partition, so Cloudflare's clearance and the device id survive.

### The request
All facts are from public clients. None has been tried from this Mac.

| Fact | Status |
|---|---|
| `POST https://grok.com/rest/rate-limits`, JSON body, authenticated by browser cookies | seen: github.com/steipete/CodexBar/issues/4432 (read from grok.com's public JS) |
| Body `{"requestKind": "DEFAULT", "modelName": "<model>"}` | seen: greasyfork.org/en/scripts/530706-grok/code, github.com/orbitoo/grok_chat_proxy/blob/main/app.py |
| `requestKind` values `DEFAULT`, `REASONING`, `DEEPSEARCH`, `DEEPERSEARCH` | seen: Grok+ userscript (greasyfork 530706); older, unverified for today's site |
| Model names today: the site's modes Auto, Fast, Expert, Heavy. One userscript maps them to `grok-4-auto`, `grok-3`, `grok-4`, `grok-4-heavy`. One router sends `"auto"`. | seen: greasyfork.org/en/scripts/533963-grok-rate-limit-display/code (v6.0.15), github.com/ohld/grok2api/pull/17 (2026-09-30). Which spelling the server takes today is unverified. |
| Response `remainingQueries`, `totalQueries`, `windowSizeSeconds` (e.g. 7200), and `waitTimeSeconds` once used up | seen: greasyfork.org/en/scripts/530706-grok/discussions/297436, discussions.apple.com/thread/256104173 |
| Also `remainingTokens`, `totalTokens`; the web client prefers tokens over queries when both come | seen: CodexBar #4432 (maintainer reading the public JS) |
| Basic accounts get `totalQueries` 7 on `auto` (20 on older accounts) | seen: ohld/grok2api#17 |
| Always answers full since the weekly credit cap | seen as a claim: 3Gb3/Ventude#5. Unverified here. |
| The web client signs its POSTs with `x-statsig-id`. A wrong one gives 401, and reused ones were reported to get 403. | seen: github.com/WormAlien/grok-cookie-mcp ARCHITECTURE.md, github.com/chenyme/grok2api/issues/582. **Whether `rate-limits` needs it is unverified.** |
| grok.com sits behind Cloudflare (`cf_clearance`) and rejects Node's TLS fingerprint | seen: community proxy READMEs (search results for anojndr/grok.com-to-openai, grok-cookie-mcp); unverified here |

**Recommendation: call from the partition, never from Node.** `session.fromPartition("persist:grokweb-<id>").fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body })` (Electron 45 has `ses.fetch`). It runs through Chromium's network stack, so the cookies (`sso`, `cf_clearance`), the TLS fingerprint and the user agent are the ones the operator signed in with. minion never generates or copies an `x-statsig-id`. If the probe (T5) shows `ses.fetch` gets 401/403 because that header is missing, the fallback is a hidden window on `https://grok.com/` in the same partition that runs the request with `webContents.executeJavaScript`. Then the site's own code signs it. That fallback is decided by the probe, not built up front.

**Calls per round.** One POST per mode in a fixed list, `CHAT_MODES = [["auto", "grok-4-auto"], ["fast", "grok-3"], ["expert", "grok-4"], ["heavy", "grok-4-heavy"]]`, all `requestKind: "DEFAULT"`. The list is one constant in `grokweb.mjs`, and T5 settles the spellings. That is four small POSTs per account every 5 minutes, the same cadence the open grok.com tab itself polls at (unverified).

### What becomes windows
- A mode answering with a total above 0 becomes one window keyed `chat <mode>` (`chat auto`, `chat fast`, `chat expert`, `chat heavy`). A mode whose total is 0, or which errors, has no window. Heavy on a plan without it simply does not appear.
- **% left** is `remainingTokens / totalTokens` when both are present, otherwise `remainingQueries / totalQueries`, times 100. Stored as used = `100 − left`, the same as every window (`windows: { "chat auto": [used, resetsAt] }`).
- **Reset.** With `waitTimeSeconds`, `resetsAt = now + waitTimeSeconds`. Otherwise, when something is used, `resetsAt = now + windowSizeSeconds`, which is an upper bound: the window is rolling, so the oldest query comes back sooner. With nothing used, `resetsAt` is null.
- **One row.** The Grok account stays one row. Its windows are `included` (the CLI pool, unchanged) followed by the `chat *` windows in `CHAT_MODES` order. The glance, card and dashboard draw them under glance R3; see that spec's "Grok chat windows".
- **Thresholds** are unchanged (glance R1). **History** is unchanged: the same `plan-YYYY-MM.jsonl` line per round carries the extra keys, and a mode that drops out is a gap (history R2), not a zero.

### Failure modes
| Case | What the row shows | Why |
|---|---|---|
| CLI signed in, grok.com not | `included` bar as today. The card's second login line reads `grok.com chat not signed in — Sign in`. | The CLI pool must never wait on the web |
| grok.com signed in, CLI not | `chat *` bars. The `included` slot is absent, and the card's CLI line reads `Login expired — Sign in`. The row is `ok`. | Today `snapshot` stops at the credential error; for Grok it must go on to the web call |
| Neither | `Not signed in · open to sign in` | As today |
| 401 or 403 with a JSON body | Chat windows absent, web state `expired`. No retry until the next sign-in or 1 h, whichever is first. | A stale session; hammering it helps nothing |
| A Cloudflare check (403 or 503 with an HTML body, or the `cf-mitigated: challenge` header) | Chat windows absent, web state `check`. No retry until the operator opens the window. | Only a person should pass a challenge. minion never tries to solve one. |
| 429 | The 429 answer is held in place of the last chat answer, as refresh R2 and R4 hold a row, (amended 2026-12-09, T-SPEC-HELD-429), keyed `<id>:web` so the CLI pool keeps fetching | R5 per account; the CLI pool is a separate limiter |
| A changed body (200 with no `remaining*`/`total*` pair) | That mode has no window. If every mode is like that, the card says `grok.com chat: unexpected answer`. | No guessing at new field names |
| Every mode reads full, round after round, while the operator chats | Nothing automatic. T5 catches it once, live. | The endpoint may be frozen (Ventude#5). A heuristic that hides a real 100% would be worse. |

### Scenarios
- **Good.** The operator signs in to grok.com in the window. `sso` appears, the window closes, and the row reads `grok.com signed in · expires 3 Jan`. On the next round the glance shows `included 82%` and `auto 64%`. After 5 Expert questions, the card shows `chat · expert 0%` in red with `resets 15:40 · in 1 h 57 m`, taken from `waitTimeSeconds`, and the glance gains an `expert` line (R3, below 20%).
- **Good.** Re-auth on the Grok account clears both the home and the partition. Both sign-in lines come back.
- **Bad.** The `sso` cookie expires overnight. The `included` bar keeps updating, the chat bars stop with a gap in history, and the card reads `grok.com chat not signed in — Sign in`.
- **Bad.** Cloudflare challenges the 5-minute POST. The chat windows drop and Accounts reads `grok.com wants a browser check · Open…`. The operator opens it, passes the check, and the next round fills the bars.
- **Bad.** grok.com renames `remainingQueries`. Every mode lacks a pair, the chat bars drop, and the card reads `grok.com chat: unexpected answer`. The CLI pool is untouched.

### Where the code differs (today → E35.19)
- `sources.mjs` `clearAccount` touches the keychain and the home only → it also calls `webSession.clear(account)`.
- `fetch-usage.mjs` `snapshot` pushes an error row on any credential error → for `grok` it calls the fetcher with the error so the web half can still answer.
- `fetch-usage.mjs` `grok` makes one Node `fetch` → it makes the CLI call (if signed in) and the web calls (if signed in) and merges the windows.
- `parse.mjs` has `parseGrok` for the pool only → new `parseGrokChat(answers)`.
- `loginOf` returns one state → Grok also gets `web: { state, at }` (`signedin`, `expires`, `expired`, `check`, `none`).
- `refresh.mjs` holds per account id → a web 429 holds `<id>:web`.
- No Electron session is used outside the default today → `main.mjs` creates one partition per Grok account and the sign-in window.

### Build (IC tasks)
| # | Task | Files | Check without a sign-in |
|---|---|---|---|
| T1 | Red tests, then `parseGrokChat(answers)` where `answers` is `[{ mode, status, body, headers }]` → `{ windows, web }` | `tray/usage/parse.mjs`, `tray/usage/parse.test.mjs` | Stub bodies: queries only; tokens and queries (tokens win); exhausted with `waitTimeSeconds`; total 0 (no window); empty `{}`; an HTML 403; a JSON 401 |
| T2 | The `webSession` edge; `clearAccount` calls it; `loginOf` gains `web` | `tray/usage/sources.mjs`, `tray/usage/accounts.test.mjs` | Remove and re-auth on a stub Grok account call `webSession.clear` once with that account; a Claude account does not |
| T3 | `grok` fetcher merges both halves; `snapshot` lets Grok through on a credential error; web 429 hold keyed `<id>:web` | `tray/usage/fetch-usage.mjs`, `tray/refresh.mjs`, `tray/usage/snapshot.test.mjs` | Stub web fetch: CLI absent + web ok → row ok with `chat *` only; CLI ok + web 403 → `included` only, web `expired`; both absent → `Not signed in.`; web 429 → CLI still fetched next round |
| T4 | `tray/usage/grokweb.mjs` (new, Electron only): `partitionOf(id)`, `openSignIn(account)`, `webLogin(account)` (`sso` presence and expiry), `chatFetch(account)` over `ses.fetch`, `CHAT_MODES`. `main.mjs`: sets `webSession.clear`, IPC `app-grok-web-signin(id)`, passes `chatFetch` to the fetcher. `IAHP_FAKE_GROKWEB=<json of mode → body>` answers `chatFetch` and reports signed in, for the visual check. | `tray/usage/grokweb.mjs`, `tray/main.mjs`, `tray/app.html`, `tray/app-preload.cjs`, `tray/card.html` | With `IAHP_FAKE_GROKWEB` and `IAHP_FAKE_USAGE`, a screenshot of the glance, card and dashboard shows `included` + `auto` bars, an `expert` red line, and the second login line |
| T5 | **Live probe (operator, once).** The operator clicks `grok.com: Sign in…` on their Grok account and signs in. Then `IAHP_GROKWEB_PROBE=1` logs, per mode, the HTTP status, the field **names**, and `remaining/total`. No cookie and no body text is logged. The operator sends one Expert chat on grok.com and the probe runs again. | `tray/usage/grokweb.mjs` (probe flag) | Pass: one mode's `remaining` dropped by one. Fail: every mode is unchanged at full (endpoint frozen; see the question below), or 401/403 (header needed; build the hidden-window fallback). |

T1–T3 need no Electron and no network. T4 needs Electron but no account. Only T5 needs the operator, and it takes about a minute.

**Operator question, only if T5 finds the endpoint frozen.** Which number is "Grok bot" usage for you?
- (a) the weekly **Grok Bot** meter. xAI's `bot.usage` over `wss://computer-hub.grok.com/v1/tools` reports `usagePercent` and `nextResetAtMs` (seen: github.com/steipete/CodexBar/issues/4633). It may accept the CLI's own bearer (unverified), which would need no web sign-in.
- (b) grok.com's weekly credit share for chat. That is `GetGrokCreditsConfig` (`grok.com/grok_api_v2.GrokBuildBilling/GetGrokCreditsConfig`, gRPC-web). It now requires a browser-held key pair, so it would run from the hidden window (seen: github.com/steipete/CodexBar/blob/main/docs/grok.md).
- (c) stop at the CLI pool.

## Decisions
| Decision | Why | The alternative |
|---|---|---|
| Sign in by pointing the vendor CLI at a minion home | It is the vendor's own flow and needs no new OAuth client. The usage endpoints take exactly these tokens. | An in-app OAuth flow, which means borrowing each CLI's client in a browser window |
| The pane shows the command; the operator runs it in a terminal | It builds the least. A button that opens a terminal is on the login spec's not-built list. | Spawn the CLI from the app, which is unverified without a TTY |
| minion renews Claude, ChatGPT and Grok tokens itself (**operator confirmed 2026-12-06**, overriding the login spec part 8) | No CLI ever runs against minion's homes, so without renewal a Claude account dies within 8 h | No renewal: the operator re-runs the login several times a day |
| Removing one account is built (**operator confirmed 2026-12-06**) | It is the inverse of Add, and it removes one account, not a provider | Accounts could only be added and renamed |
| CLI logins are found in `~/.claude` and `~/.claude-domains/*` | This Mac's launcher puts one config dir per domain there (seen) | Enumerate the keychain: the hash cannot be turned back into a folder name |
| Import is offered at first launch and is ticked by the operator; a rotating token is never copied (**operator, 2026-12-06**; pm reading) | The operator wants separate logins, not shared ones. A copied refresh token breaks whichever side renews second. | Copy the CLI's tokens, which signs one side out at the next renewal |
| Live is decided by the CLI's own status command or an expiry field, never by a network call from minion | R2: no CLI token leaves the machine through minion | A test usage call with the CLI's token, which breaks promise 1 |
| Gemini without a `gemini` CLI cannot be ticked | An account that cannot sign in would be an empty row | Create it anyway and let it show "not signed in" |
| A duplicate account is kept and labelled, not refused | Identity is known only after sign-in. Two tokens get two rate-limit windows. | Refuse the add, which cannot be done before the login exists |
| The identity is cached in `accounts.json`; the label is computed | The label must follow CLI changes (R8). The key holds no secret. | Compute everything live, which means reading files each time the pane draws |
| Grok chat limits come from a grok.com session signed in inside minion (**operator, 2026-12-07**) | `rest/rate-limits` refuses the CLI bearer (403 `{code:7}`, pm), and importing browser cookies breaks promise 1 | Read cookies out of Chrome or Safari, as CodexBar does |
| Chat calls go through the partition's `ses.fetch`, not Node `fetch` (E35.19) | The cookies, the TLS fingerprint and the user agent match the sign-in, which is what Cloudflare checks | Node `fetch` with copied cookies, which Cloudflare rejects and which puts cookie values in our code |
| The chat windows ship only after a live probe shows they move (E35.19) | A public client reports the endpoint frozen at full since 2026-11-21 | Ship on the strength of older public clients |

- **Real targets, once (DEDUP-1).** "Used by" lists a folder once however many names reach it (a link and its target are one repo; the real path's name wins), and a Claude config folder that is a link to one already listed is not a second login folder in the Import list. Logins sharing an identity were already one row ("+N more").

## Proposed, not built
Carried over verbatim from `docs/EPICS.md`. Promote any of these only on the operator's say-so.
- E35: Signing a CLI in or out from the pane · a button that opens a terminal for sign-in.
- E33: showing unregistered agents as `Not registered.` · one-instance-only launch (no `requestSingleInstanceLock` or `second-instance` in `tray/`). Built since, on later asks: a Quit item (`tray/main.mjs:1584`), forgetting an account (the trash icon, `app-remove`, `tray/main.mjs:1072`), a manual refresh button (Rescan, `tray/app.html:757`, `app-rescan` at `tray/main.mjs:1066`), and a "last updated" time (`Last checked`, `tray/app.html:3802`, `tray/card.html:415`).
- Added by this spec: showing an account's email or plan · reordering accounts.
