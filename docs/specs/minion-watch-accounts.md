# minion-watch keeps its own named logins (E35)

**What this is.** How minion-watch holds its own logins, any number per provider, each one named by the operator ("Claude 1", "Claude 2"). It also covers how the pane marks a login that is the same account as a CLI login on this Mac. This is design only. Read it beside `docs/specs/desktop-agent-login.md` and `docs/specs/minion-watch-refresh.md`, which it amends. **seen** means a doc URL, code in `minion-watch/tray/`, or a field name read on this Mac on 2026-12-06 (names only, no values). **unverified** means nobody has tried it.

**Today.** `sources.mjs` reads one login per provider, and it is the CLI's (`claudeLocal` reads the default `~/.claude` keychain item). This Mac has 16 Claude config dirs, and 4 of them hold valid logins. The one minion-watch reads is an expired Pro login, so the glance says "expired" while the operator is signed in on Max.

## The promises
1. minion-watch fetches usage only with logins it made itself. It never reads, writes, renews or deletes a CLI's login to do that. The one thing it copies is a static key the operator ticks at import (MiniMax).
2. The operator can add as many accounts per provider as they like, name each one, rename it, and remove it. The glance and the pane show one row per account: its name with its provider's icon.
3. The pane marks an account that is the same account as a CLI login on this Mac ("same account as `iahp`, `broootab`") or as another minion-watch account. The mark is a label only. Nothing is copied, merged or blocked.
4. An account stays signed in without the operator running a CLI, as long as its provider lets a stored refresh token renew it.
5. The first launch after the upgrade offers to import the logins it finds on this Mac. The operator ticks which ones. An import gives the account its own sign-in, never a shared copy of a CLI's token (operator, 2026-12-06).

## Rules that must always hold
- **R1. Own homes only.** Each account has its own folder, `~/.config/iahp-usage/homes/<account id>/`. Credentials are read from that folder, from the keychain item derived from it, or from `iahp-plan`/`<account id>`. Nothing else.
- **R2. A CLI login is read only for identity and liveness.** Both come from non-secret fields or the CLI's own status command: `.claude.json` `oauthAccount`, `claude auth status`, JWT claims, `auth.json` profile and expiry fields. No CLI token is sent to any network. The one exception is a MiniMax key the operator ticks at import (R10).
- **R3. The id never changes.** An account's id is random, made once, and never derived from its provider or name. Usage held in memory, retry-after hold-backs and the keychain item are all keyed by the id, so renaming an account touches none of them. (This is the rule from the icebox's `server/server_connectors.py`: two accounts on one platform are two rows.)
- **R4. Names are unique and never empty.** Uniqueness is case-insensitive. A new account defaults to `<Provider> <n>`, with the lowest free n.
- **R5. Held state is per account.** `held`, `notBefore` and `forgot` in `refresh.mjs` are keyed by account id. A 429 on one Claude account holds back that account only.
- **R6. One renewal at a time.** Renewal runs inside the fetch step, so it is chained by refresh R1. A refresh token is single-use, so two renewals in flight would sign the account out. Both the new access token and the new refresh token are written before the round goes on.
- **R7. Remove takes away only what minion-watch made.** That means the record, the keychain item hashed from its home, the `iahp-plan` item, and the home folder (moved to the Trash).
- **R8. The same-account label is computed, never stored.** It is worked out again each time the pane opens or regains focus, so a CLI that has switched accounts is shown as it is now.
- **R9. No credential, account email or token field reaches a page.** Only the id, provider, name, status word, sign-in line and label do, the same rule as the login spec part 5. Usage numbers and reset times, the last-checked time, and a login's expiry time with its renewal state (`renews`, `expires`, `expired`, `key`, `unknown`) may also reach a page: the time is a number read from the stored credential, and the credential itself never leaves the main process (E37, `docs/specs/minion-watch-glance.md`).
- **R10. Import never copies a token that rotates.** A refresh token works once, so a shared copy breaks whichever side renews second. For Claude, ChatGPT, Grok and Gemini, an import creates a new account with its own home and starts that account's own sign-in. Only a static key (MiniMax) is copied, into `iahp-plan`/`<new id>`.
- **R11. Import acts only on ticked rows.** Each import makes exactly one account. If nothing is ticked, nothing is created. The wizard opens on its own once, on the launch that finds `accounts.json` absent; the Import screen is reachable any time from `Import…` in Accounts, and a row already imported reads `added` and cannot be ticked (operator, 2026-12-06, *"I'd like the import config to be a sub-dialog screen of the general config"*; design in `docs/specs/minion-watch-onboarding.md`).

## How minion-watch signs in, per provider
The pane's Add makes the record and its home folder. It then shows the one command that signs that home in. The operator runs it in a terminal, and the pane notices on focus, as it does today. Every command points the vendor's own CLI at minion-watch's home. No vendor gets a new OAuth client.

| Provider | Signs in by | Does the usage endpoint accept it? | Renewal |
|---|---|---|---|
| Claude | `CLAUDE_CONFIG_DIR='<home>' claude auth login` (seen: code.claude.com/docs/en/cli-reference; CLAUDE_CONFIG_DIR moves the config dir: code.claude.com/docs/en/env-vars). It writes keychain `Claude Code-credentials-<sha256(home)[:8]>` (seen: pm's measurement of the 16 dirs). | yes, a full login carries `user:profile` (seen: openclaw/openclaw#4614). **Not `claude setup-token`**: that token is inference-only and the endpoint answers 403 `oauth_scope_insufficient` (seen: same issue, anthropics/claude-code#79360) | minion-watch renews it: POST `platform.claude.com/v1/oauth/token`, JSON `grant_type=refresh_token` with Claude Code's client id. The access token lasts 8 h (unverified, community reverse-engineering). Running the CLI headless does not renew it (seen: anthropics/claude-code#53063). The item is written back with `security add-generic-password -U -X <hex>`, because the JSON holds quotes that `keychainAdd` refuses. |
| ChatGPT | `CODEX_HOME='<home>' codex login` writes `<home>/auth.json` (seen: developers.openai.com/codex/auth). minion-watch first writes `<home>/config.toml` with `cli_auth_credentials_store = "file"`, so the login lands in the file and not in a keyring entry. | yes, the same token as today (seen: `fetch-usage.mjs` `chatgpt`) | already built: `refreshChatgpt` (seen), given the account's file path in place of `codexAuthPath()` |
| Grok | `GROK_HOME='<home>' grok login` writes `<home>/auth.json` (seen: `~/.grok/README.md` "GROK_HOME Override config directory"). The token lasts 7 days (seen: same README). | yes, the same bearer as today (seen: `fetch-usage.mjs` `grok`) | OIDC refresh at the token endpoint of the entry's `oidc_issuer`, with its `oidc_client_id` (fields seen; that the call works is unverified). If it fails, the row says "expired" and repeats the command. |
| Gemini | `GEMINI_CLI_HOME='<home>' gemini`. Credentials land in `<home>/.gemini/oauth_creds.json` (unverified, third-party reports; newer versions may use the keychain). `gemini` is not on this Mac. | the login spec part 7 fork stands: probably 403 (unverified) | none. The row shows what comes back. |
| MiniMax | the pane's plan-key field, saved to keychain `iahp-plan`/`<account id>` (seen: `saveKey`, re-keyed) | yes (seen: `fetch-usage.mjs` `minimax`, working today) | not needed: a key does not expire |

## Account identity (decides "same account")
| Provider | Identity key | Where minion-watch's account gets it | Where a CLI login gets it |
|---|---|---|---|
| Claude | `accountUuid` + `organizationUuid`. A Team seat and a personal Max share an accountUuid (seen: cortexkit/anthropic-auth#994). | `<home>/.claude.json` `oauthAccount` (written by the login) | `~/.claude.json` for `~/.claude`, and `<dir>/.claude.json` for each `~/.claude-domains/<dir>` (fields seen in 16 of 18 dirs) |
| ChatGPT | `chatgpt_user_id` + `chatgpt_account_id` from the id_token claim `https://api.openai.com/auth` | `<home>/auth.json` | `~/.codex/auth.json` (claim names seen) |
| Grok | `user_id` + `team_id` from the auth.json entry | `<home>/auth.json` | `~/.grok/auth.json` (fields seen) |
| Gemini | id_token `sub` | `<home>/.gemini/oauth_creds.json` | `~/.gemini/oauth_creds.json` (`id_token` seen; `sub` is standard OIDC, unverified here) |
| MiniMax | the first 16 hex characters of sha256(key). No profile endpoint is known (unverified). | the saved key, hashed in-process | the key printed by `minimaxLocal()`'s script, hashed. If the script is absent, there is no comparison. |

`.claude.json` is a snapshot taken at login, and it can name a different account than the live token (seen: sirmalloc/ccstatusline#538). The label says "same account". It never says "both live". A CLI dir is labelled by its folder name without the `-<8 hex>` suffix (`iahp-ce57e1ed` becomes `iahp`). The default `~/.claude` is labelled `default`.

## Import at first launch
When `accounts.json` is absent, the app window opens once with an **Import** list above the account rows. Each row shows a provider icon, a proposed name, `live` or `expired`, and a tick box. Live rows start ticked; expired ones start unticked. Import creates the ticked accounts. Each then shows its own sign-in command, exactly as Add does. Once the sign-in lands, the account's identity is compared with the login it came from. A match reads "same account as `iahp`". A mismatch reads "signed in as a different account than `iahp`". The list then closes for good.

| Provider | Found at | Live means | Proposed name | Import does |
|---|---|---|---|---|
| Claude | `~/.claude` and each `~/.claude-domains/<dir>` that has `oauthAccount` | `CLAUDE_CONFIG_DIR=<dir> claude auth status` reports `loggedIn` and a future `loginExpiresAt`. The JSON is seen (code.claude.com/docs/en/cli-reference, v2.1.318+; this Mac has 2.1.332). Whether the command itself renews the CLI's token is unverified; if it does, the CLI writes its own store, so it stays safe. | `Claude <dir label>` | a new home, then `CLAUDE_CONFIG_DIR='<new home>' claude auth login`. The token is not copied (R10). |
| ChatGPT | `~/.codex/auth.json` | `CODEX_HOME=~/.codex codex login status` exits 0 (unverified, third-party guide) | `ChatGPT` | a new home and `CODEX_HOME='<new home>' codex login`. Not copied: OpenAI rotates the refresh token (seen: comment on `refreshChatgpt`). |
| Grok | `~/.grok/auth.json` | `expires_at` is in the future (field seen) | `Grok` | a new home and `GROK_HOME='<new home>' grok login`. Not copied: the README says tokens auto-refresh through `refresh_token` (seen). |
| Gemini | `~/.gemini/oauth_creds.json` | `expiry_date` is in the future (field seen). On this Mac it expired in February, so the row starts unticked. | `Gemini` | a new home and `GEMINI_CLI_HOME='<new home>' gemini` (unverified). With no `gemini` on PATH (this Mac), the row says so and cannot be ticked. That is the safest option: nothing is created that cannot sign in. |
| MiniMax | the key `minimaxLocal()` prints through the dotfiles `minimax-key` script (seen) | always live; a key does not expire | `MiniMax` | the key is copied into `iahp-plan`/`<new id>` through `saveKey` (seen; it is static, so sharing a copy breaks nothing). No command is needed. |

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
- **`glance.html`.** Each row draws the provider icon (16 px, from `tray/icons/<provider>.svg`), then the name, then the line. The empty text becomes "No accounts yet. Double-click the icon to add one."
- **`app.html` and `app-preload.cjs`.** One row per account shows the icon, an editable name (rename on Enter or blur; a name refused by R4 reverts and says why), the status word, the sign-in command (or the key field for MiniMax), the label "same account as …", and Remove. Below the rows: a provider picker, a name field prefilled per R4, and Add.
- **Icons.** The icebox has none. Searched `minion-watch/icebox/**` for svg, png, logo and provider names; it holds only the old `iconTemplate.png`. The icon set is new: monochrome SVGs, from Simple Icons (CC0) where they cover the provider (unverified for MiniMax), or else a letter mark. The icebox's reusable part is the pattern in `server_connectors.py` (R3, and no secret in any read).

## Scenarios
- **Two Claude accounts, "Max" and "Team"; Team answers 429 with `retry-after: 202`.** `notBefore` is set for Team's id only. Clicks show Team's `HTTP 429` line and Max's fresh usage. The 5-minute round asks Max and skips Team until 202 s have passed.
- **A CLI login expires while minion-watch's login is fine.** `~/.claude-domains/iahp-ce57e1ed` lapses. minion-watch never read it, so "Max" keeps showing usage. Its label still reads "same account as `iahp`", because the label is about the account and not about whether the CLI login is live.
- **The operator adds an account that is already in minion-watch.** They add "Claude 3" and sign it in with the same Max account as "Claude 1". After the sign-in, the identity keys match, and both rows say "same account as Claude 1/3". Both are kept and both are fetched, each with its own token. Removing one is the operator's call.
- **First launch after the upgrade.** `accounts.json` is absent, so migration runs and finds no `plans.json`. The window opens with the Import list. The live ones are ticked: the Claude dirs whose `claude auth status` is live, and MiniMax. Expired rows are unticked, and Gemini cannot be ticked. The operator unticks two Claude dirs that are the same Max account and presses Import. MiniMax shows usage on the next round, because its key was copied. Each Claude account shows its own `claude auth login` command until it is run. Nothing in `~/.claude-domains` changes.
- **Bad: a renewal fails mid-round.** The token endpoint answers 400 or 429. Nothing is written back, and the row says "Login expired. Run: …" with this account's command. Other accounts go on unaffected.

**The test that fails today.** Give `snapshot` two stub Claude accounts. (a) It returns two rows with distinct ids; today it returns one row per provider. (b) After a stub 429 on account A, a round calls B and not A; today the hold-back is keyed `claude`. (c) `credential(account)` for a home with no login returns "not signed in" even when `~/.claude` holds a valid login; today it returns the CLI's token.

## Decisions
| Decision | Why | The alternative |
|---|---|---|
| Sign in by pointing the vendor CLI at a minion-watch home | It is the vendor's own flow and needs no new OAuth client. The usage endpoints take exactly these tokens. | An in-app OAuth flow, which means borrowing each CLI's client in a browser window |
| The pane shows the command; the operator runs it in a terminal | It builds the least. A button that opens a terminal is on the login spec's not-built list. | Spawn the CLI from the app, which is unverified without a TTY |
| minion-watch renews Claude, ChatGPT and Grok tokens itself (**operator confirmed 2026-12-06**, overriding the login spec part 8) | No CLI ever runs against minion-watch's homes, so without renewal a Claude account dies within 8 h | No renewal: the operator re-runs the login several times a day |
| Removing one account is built (**operator confirmed 2026-12-06**) | It is the inverse of Add, and it removes one account, not a provider | Accounts could only be added and renamed |
| CLI logins are found in `~/.claude` and `~/.claude-domains/*` | This Mac's launcher puts one config dir per domain there (seen) | Enumerate the keychain: the hash cannot be turned back into a folder name |
| Import is offered at first launch and is ticked by the operator; a rotating token is never copied (**operator, 2026-12-06**; pm reading) | The operator wants separate logins, not shared ones. A copied refresh token breaks whichever side renews second. | Copy the CLI's tokens, which signs one side out at the next renewal |
| Live is decided by the CLI's own status command or an expiry field, never by a network call from minion-watch | R2: no CLI token leaves the machine through minion-watch | A test usage call with the CLI's token, which breaks promise 1 |
| Gemini without a `gemini` CLI cannot be ticked | An account that cannot sign in would be an empty row | Create it anyway and let it show "not signed in" |
| A duplicate account is kept and labelled, not refused | Identity is known only after sign-in. Two tokens get two rate-limit windows. | Refuse the add, which cannot be done before the login exists |
| The identity is cached in `accounts.json`; the label is computed | The label must follow CLI changes (R8). The key holds no secret. | Compute everything live, which means reading files each time the pane draws |

## Proposed, not built
Carried over verbatim from `docs/EPICS.md`. Promote any of these only on the operator's say-so.
- E35: Signing a CLI in or out from the pane · a button that opens a terminal for sign-in.
- E33: a Quit item on the icon menu · forgetting/unregistering an agent · showing unregistered agents as `Not registered.` · one-instance-only launch · a manual refresh button · a "last updated" time.
- Added by this spec: showing an account's email or plan · reordering accounts.
