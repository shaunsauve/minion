# How each agent is logged in and authorized (E33.4, part 1)

**What this is.** The written answer to the first dispatch of E33.4: for each of the five agents,
which usage endpoint the archived fetcher calls, what credential that endpoint accepts, where that
credential comes from on this Mac today, and therefore which way the settings pane should offer to
log in. It is design only. No code is written here, and nothing in the app changes by reading it.

**How to read the measurements.** Every fact about this Mac has the command that produced it beside
it, and no command printed a secret — only field names, expiry times and status codes. Measured on
2026-12-05.

---

## 0. The one finding that decides the shape

**Four of the five usage endpoints accept only the subscription login token that the vendor's own
command-line tool stores. A pasted API key cannot read them.** Only MiniMax takes a key.

| Agent | Does an API key read its usage? | Why |
|---|---|---|
| Claude | no | the endpoint sits under `/api/oauth/` and wants a Claude Code OAuth token |
| ChatGPT | no | the endpoint is ChatGPT's own backend, not the API; a key has no subscription quota behind it |
| Gemini | no | the endpoint is Google Code Assist's internal route; it wants a `cloud-platform` OAuth token |
| Grok | no | the endpoint is the Grok CLI's private proxy; it wants the CLI's bearer |
| MiniMax | **yes** | it is an ordinary open-platform API call with a plan key |

So for four agents the pane cannot offer "paste a key", and offering its own sign-in window would
mean running each vendor's login on the app's behalf. The pane's job for those four is to **detect
the login this Mac already has, say whether it is live, and name the one command that renews it.**
For MiniMax the pane offers the key field.

---

## 1. Per agent: endpoint, credential, where it lives today

### Claude (Anthropic)

- **Endpoint:** `GET https://api.anthropic.com/api/oauth/usage`, called with the OAuth token as a
  bearer, the header `anthropic-beta: oauth-2025-04-20` and a `User-Agent: claude-code/<version>`
  (`icebox/tray.archive/usage/fetch-usage.mjs`, the `claude` function).
- **Credential:** a Claude Code subscription OAuth access token. Nothing else is accepted.
- **Where it lives today:** the macOS keychain, service `Claude Code-credentials`, account `user`,
  JSON field `claudeAiOauth.accessToken` (`icebox/tray.archive/usage/sources.mjs`, `claudeLocal`).
- **On this Mac:** the item is present, `subscriptionType` is `pro`, and `expiresAt` is
  **2026-12-01T23:42:45Z — four days expired**.
  `security find-generic-password -s "Claude Code-credentials" -a user -w` piped into a script that
  prints field names and `expiresAt` only.
- **The archive never looks at `expiresAt`.** It reports Claude as signed in whatever the date says.

### ChatGPT (OpenAI)

- **Endpoint:** `GET https://chatgpt.com/backend-api/wham/usage`, with the token as a bearer, the
  header `originator: codex_cli_rs` and, when known, `ChatGPT-Account-ID` (`fetch-usage.mjs`, `chatgpt`).
- **Credential:** the Codex CLI's ChatGPT OAuth access token.
- **Where it lives today:** `~/.codex/auth.json`, fields `tokens.access_token`, `tokens.account_id`,
  `tokens.refresh_token`; `auth_mode` is `chatgpt` (`sources.mjs`, `chatgptLocal`).
- **On this Mac:** the access token's `exp` claim is **2026-03-07T04:23:13Z — nine months expired**,
  and `last_refresh` is 2026-02-25. The refresh token is present and opaque (not a JWT), so its own
  expiry cannot be read.
- **The archive already knows how to renew this one:** `refreshChatgpt` in `sources.mjs` posts the
  refresh token to `https://auth.openai.com/oauth/token` with the client id read out of the token,
  and writes the new tokens back to `~/.codex/auth.json`.

### Gemini (Google)

- **Endpoint:** `POST https://cloudcode-pa.googleapis.com/v1internal:retrieveUserQuota` with an
  empty JSON body (`fetch-usage.mjs`, `gemini`).
- **Credential:** a Google OAuth access token carrying the `cloud-platform` scope.
- **Where it lives today:** `~/.gemini/oauth_creds.json`, field `access_token`, with `expiry_date`
  and `refresh_token` beside it (`sources.mjs`, `geminiLocal`).
- **On this Mac:** `expiry_date` is **2026-02-25T05:27:48Z — nine months expired**. The archive
  notices this one, so today's failure happens before any request leaves the machine.
- **There is a problem bigger than the expiry — see the fork in part 7.**

### Grok (xAI)

- **Endpoint:** `GET https://cli-chat-proxy.grok.com/v1/billing?format=credits`, with the token as a
  bearer and `x-grok-client-version: 1.0.70` (`fetch-usage.mjs`, `grok`).
- **Credential:** the Grok CLI's own bearer token.
- **Where it lives today:** `~/.grok/auth.json`, in one entry keyed
  `https://auth.x.ai::<client id>`, field `key`, with `expires_at` and `refresh_token` beside it
  (`sources.mjs`, `grokLocal`).
- **On this Mac:** `expires_at` is **2026-12-04T00:07:52Z — expired about forty hours before the
  E33.3 run**.
- **The archive reads `expires_at` and throws it away.** `grokLocal` returns no `expired` flag, so
  the app believes Grok is signed in and sends a dead token.

### MiniMax

- **Endpoint:** `GET https://www.minimax.io/v1/token_plan/remains`, falling back to
  `https://www.minimax.io/v1/api/openplatform/coding_plan/remains`, with the key as a bearer
  (`fetch-usage.mjs`, `minimax`).
- **Credential:** a MiniMax **plan** key — the M Plan / Coding Plan key from the console's Plan
  Details. Public reports agree a pay-as-you-go key does not answer this endpoint.
- **Where it lives today:** keychain service `minimax-mplan`, read and printed by
  `~/.minion/minimax-key` (which also honours `$MINIMAX_API_KEY` and
  `~/.config/minimax/api-key`). The archive calls that script **by absolute path**
  (`sources.mjs`, `minimaxLocal`). This is the one agent that returns usage on this Mac today.

---

## 2. The login method the pane offers, per agent

The three candidates were: reuse this Mac's CLI login, run a sign-in inside the app, or paste a key
into the keychain. The choice per agent follows from part 0.

| Agent | Method | What the pane shows and does |
|---|---|---|
| Claude | reuse this Mac's CLI login | status word; when not live, the line "start `claude` and sign in" |
| ChatGPT | reuse this Mac's CLI login | status word; when not live, the line "run `codex login`" |
| Gemini | **undecided — see part 7** | the pane lists it, but a fresh sign-in may still not produce usage |
| Grok | reuse this Mac's CLI login | status word; when not live, the line "run `grok login`" |
| MiniMax | paste a key into the keychain | status word; a password field and a Save button for the plan key |

**Why not a sign-in inside the app, for the four.** Each of those logins is an OAuth flow owned by
the vendor's CLI. Doing it from the app means either registering our own application with four
vendors or borrowing the CLI's client identity — brittle, and beyond "a settings pane". Reading the
login the CLI already wrote is the same thing the archive does today and costs the operator one
command they already know.

**Why a key field for MiniMax.** It is the only endpoint that takes a key, `saveKey` in `sources.mjs`
already stores it in the keychain and records it, and the alternative — the local path — depends on a
script outside this repo at a hardcoded absolute path, so a Mac without that script would report "no
login" forever. The field must say **plan key**, not "API key", or the operator will paste a
pay-as-you-go key and get nothing.

---

## 3. Why today fails, and whether the chosen method fixes it

| Agent | Today's failure | Cause | Fixed by the method? |
|---|---|---|---|
| Claude | `HTTP 429` | rate limit on the usage endpoint (measured below) | partly — a fresh sign-in is reported to open a new rate-limit window; the refresh cadence must also respect `retry-after` |
| ChatGPT | login expired | access token nine months old | yes, if the refresh token still works — unconfirmed; `codex login` replaces both |
| Gemini | login expired | token nine months old, caught before any request | **no** — see part 7 |
| Grok | `HTTP 401` | bearer expired about forty hours earlier, and the app never checked | yes — `grok login` writes a new bearer |
| MiniMax | none | — | already working |

**Claude's 429, measured.** One request with the stored token on 2026-12-05 at 16:21Z:

```
HTTP 429
retry-after: 202
{"type": "rate_limit_error", "message": "Rate limited. Please try again later."}
```

So it is a rate limit on the usage endpoint itself, not a login failure, and the server asked for a
202-second pause — under four minutes, which a five-minute refresh (E33.5) respects. Public reports
add three things: the endpoint is undocumented; each newly issued access token gets a fresh
rate-limit window of only a handful of requests; and the `User-Agent: claude-code/<version>` header
makes the limit more generous. The archive sends `claude-code/2.0.32`, an old version string.

What is **not** settled: the token in the keychain is four days expired, yet the server answered
"rate limited" rather than "unauthorized". Whether an expired token is what trips the limit is
unknown, so the pane must not read a 429 as "signed in".

---

## 4. What "registered" means once the pane exists

- **The record:** `~/.config/iahp-usage/plans.json`, written mode 0600, shaped
  `{ "<agent id>": "local" | "keychain" }`. A missing key means `local`.
- **The secret:** never in that file. Keys live in the macOS keychain under service `iahp-plan`,
  account = the agent id (`sources.mjs`, `SERVICE`).
- **On this Mac today:** that file does not exist and no `iahp-plan` keychain item exists, so all
  five agents are read as `local`.
- **For the four CLI-login agents**, "registered" is *a login exists on this Mac*. The pane writes
  nothing; signing in with the CLI is the registration.
- **For MiniMax**, "registered" is the plans.json entry `"minimax": "keychain"` plus the keychain
  item, both written by the pane's Save.
- **How it reaches the glance:** `snapshot()` builds one row per agent, and a row is dropped only
  when its line is exactly `Not registered.` — which happens only when the source is `local`, no
  local login was found, and there is no plans.json entry. So an agent that has just been signed in,
  or a MiniMax key just saved, is in the glance **the next time the icon is clicked**. No timer, no
  restart, no extra wiring.

---

## 5. Constraints kept

- **No credential is ever drawn.** The pane shows status words and one line of instructions. The
  only field that takes a secret is MiniMax's, it is a password field, and its value goes to the main
  process and straight into `security add-generic-password`; it is never stored in the page, never
  sent back, never logged. Nothing but status crosses the page boundary — the same rule the glance
  already follows.
- **No server, no port 4247.** The fetchers keep running in the main process; the page asks over
  Electron's own channel. Nothing is started and no port is opened.
- **No restyling of the archive** and no new dependency: the window is the Electron already present
  in `icebox/tray.archive/node_modules`.

---

## 6. The smallest build for E33.4

1. **Double-click opens the app.** In `tray/main.mjs`, `tray.on("double-click")` hides
   the glance and opens one ordinary window (`app.html` + `app-preload.cjs`), one row per agent.
   Electron's `Tray` emits `double-click` on macOS and Windows, not on Linux — a known limit, not
   designed around. On macOS the first click of a double-click may open the glance first; the build
   must check the order and hide the glance when the window opens.
2. **One status call.** The main process answers a single request with, per agent, its name, a
   status word and the one line that says how to sign in — built from `readPlans()`, `localStatus()`
   and each credential's expiry. No secret is in the answer.
3. **MiniMax's key field.** A password input and a Save button that calls the existing `saveKey`.
4. **Status refreshes itself.** It is computed when the window opens and again whenever the window
   regains focus, so a sign-in done in a terminal shows up without a button.
5. **Expiry honesty in `sources.mjs`.** `localStatus` must report `expired` for Claude
   (`claudeAiOauth.expiresAt`), Grok (`expires_at`) and Codex (the token's `exp` claim). Today it
   reports "ready" for Claude and Grok no matter how old the token is, which is why a dead Grok
   token reached the network as a 401 instead of being named as expired. This changes one thing
   visible in the glance: a dead login now says "Login on this Mac is expired…" instead of an HTTP
   code.

Nothing else. Anything not in this list is in part 8.

---

## 7. The one fork: Gemini

The operator asked for all the frontier labs to be logged in and able to check usage. For Gemini,
logging in may not be enough.

- Public reports from June 2026 say Google ended Gemini CLI sign-in for consumer accounts and moved
  them to the Antigravity CLI. The quota endpoint above is reported to answer
  `403 SUBSCRIPTION_REQUIRED` for a Gemini CLI token **and** for an Antigravity token, and Google
  has told callers to use only the official Antigravity app and CLI.
- This Mac looks like it has already made that move: there is no `gemini` on `PATH`, there is an
  `agy` at `/usr/local/bin/agy`, and `~/.gemini/antigravity-cli/` holds state with logs as recent as
  2026-12-03. The Gemini token in `~/.gemini/oauth_creds.json` has been expired since February.
- **Not confirmed on this account.** The stored token is expired, so a live call would prove
  nothing, and no sign-in was attempted. The claims above are other people's reports.

The three ways out are a product choice, not a technical one, so it is left open: leave Gemini out
of the pane for now; keep the Gemini row with the CLI-login method and let it show the 403; or build
a second Gemini fetcher that runs `agy` and reads its output, which is a new fetcher rather than a
settings pane, and which Google has asked people not to do.

---

## 8. Proposed, not built

Promote any of these only on the operator's say-so: a Sign in button that opens a terminal and runs
the vendor CLI's login (no `Terminal`/`osascript` launch in `tray/`) · a Gemini fetcher that shells
out to `agy` (the Gemini fetcher is an HTTPS call, `tray/usage/fetch-usage.mjs:148`; `agy` is spawned
only for the separate Antigravity provider, `:159`) · one instance only (no
`requestSingleInstanceLock` or `second-instance` in `tray/`) · showing unregistered agents in the
glance.

Built since this list was written: a sign-in flow inside the app (`createSignIn`,
`tray/usage/signin.mjs:54`; `app-signin-start`, `tray/main.mjs:1103`) · renewing tokens inside the
app (refresh-token grants, `tray/usage/sources.mjs:351` Claude, `:376`, `:399`) · forgetting an
account (`app-remove`, `tray/main.mjs:1072`) · a manual refresh button (Rescan, `tray/app.html:757`,
`app-rescan` at `tray/main.mjs:1066`) · a "last updated" time (`Last checked`, `tray/app.html:3802`,
`tray/card.html:415`) · a Quit item (`tray/main.mjs:1584`).

---

## 9. Decisions

| Decision | Why | The alternative |
|---|---|---|
| Reuse this Mac's CLI login for Claude, ChatGPT and Grok | their endpoints take only that token; it is what the archive already reads | in-app OAuth: four vendor registrations, or borrowing each CLI's client identity |
| Paste a key for MiniMax | the only endpoint that takes a key; storage already exists; the local path is a hardcoded script outside this repo | keep calling the optional key script: breaks on any Mac that lacks it |
| Say "plan key" in the MiniMax field | a pay-as-you-go key does not answer the endpoint | "API key": the operator pastes the wrong one and sees nothing |
| Status refreshes on open and on focus | a sign-in happens in a terminal, so the pane must notice without a button | a refresh button: already on the not-built list for the glance |
| `localStatus` learns Claude's, Grok's and Codex's expiry | otherwise the pane says "signed in" for a dead login, which is how Grok's 401 happened | leave it: the pane's central promise would be false for two agents |
| No retry loop for Claude's 429 | the server's `retry-after` was 202 s and the refresh cadence is five minutes | a retry loop: more requests against an endpoint that is already refusing them |

---

## 10. Unconfirmed

- Whether Claude's 429 is caused by the four-day-expired token, by the endpoint's own limit, or by
  both. Measured: 429 with `retry-after: 202`; not measured: the same call with a fresh token.
- Whether a nine-month-old Codex refresh token still works. Not tested, because a successful refresh
  rotates the token and a careless test would sign the operator's Codex CLI out.
- Whether a freshly issued Grok bearer works with the archive's headers. Other tools also send
  `X-XAI-Token-Auth: xai-grok-cli`; the archive does not.
- Whether `claude` in-session `/login` or `claude setup-token` is the one that rewrites the keychain
  item the fetcher reads. The build should check, because the pane names the command.
- Whether this Google account is a consumer account (the 403 case) or a Code Assist one. Not
  tested, and not testable with the expired token.
- Everything in part 7 about Gemini: it is other people's reports, read on 2026-12-05.
- The claim that an API key cannot read the four subscription endpoints: it rests on the endpoints
  being OAuth-only routes plus public reports; no key was tried.

**Update 2026-12-15 (operator: "does this work with antigravity ...").** The third way out is now built, as a separate provider rather than a Gemini fetcher: Antigravity reads `agy usage --json`, the official CLI and not the token, which Google's terms prohibit using directly. See `minion-usage.md`, "Antigravity as a provider". The Gemini row is unchanged.
