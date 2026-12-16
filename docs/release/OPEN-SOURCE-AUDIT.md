# Open-source readiness audit

Repository `shaunsauve/minion` (currently private), audited 2026-12-11 before it goes public.
Scope: the full history of every ref (`git log --all -p`, 580 commits, 4,966 distinct paths,
about 41 MB of patch text) plus the current tree. Secret values are never printed here.

This file is itself internal. It names the operator's other projects; do not publish it.

## Verdict

**History safe to publish as-is, on the question of secrets.** No live credential, token, key
or cookie appears in any commit. The pack is 3.35 MiB with no large binary. What publishing
exposes instead is personal and internal context, listed below as non-blocking findings. The
operator should read findings P1 to P3 and decide whether they mind. If they do, the remedy
is a fresh history (a new public repo from a cleaned tree), not a secret rotation. See
section 4.

History was not rewritten.

## 1. Secrets

**Live secrets found: 0.**

Method: pattern scan of every added line in every commit for `sk-`, `xai-`, `ghp_/gho_/ghs_`,
`AKIA`, `-----BEGIN ... PRIVATE`, JWT (`eyJ...`.`...`), Google `AIza`, Slack `xox`, and
key/token/secret/password/bearer/authorization/cookie assignments to a 16+ character string;
40+ hex and 60+ base64-looking runs; and a scan of all 4,966 historical path names for
`.env`, `*.pem`, `*.key`, `*.p12`, `credentials`, `auth*.json`, cookies, `.sqlite`, `.db`,
`.har`, archives and media.

| # | Pattern | File | Commit(s) | Verdict |
|---|---|---|---|---|
| S1 | `sk-` | `docs/ACCEPTANCE.md` | 2bfb994, f725d5a | False positive: `task-ask-...` inside a test-name slug. |
| S2 | `sk-` | `docs/captures/e251-launch-*/**/daemon-launch.json` (8 files) | 83abbec | False positive: same slug. |
| S3 | `AKIA` | `docs/ACCEPTANCE.md` | f725d5a | Placeholder: AWS's published documentation example key (ends `EXAMPLE`), a sample in prose. |
| S4 | `-----BEGIN ... PRIVATE KEY-----` | `docs/ACCEPTANCE.md`; `tray/skills/uses.mjs`, `tray/skills/ledger.mjs`, `tray/app.html`, `docs/specs/minion-skills.md` | 5e1057f, 5b7339b, f2b33c4, 93bce03, 2f5e617, a307496, 6b31a56, 6d31fae, 00edc1a, 78a7312 | Not a key: the header string sits in the skills scanner's redaction patterns and in prose describing them. |
| S5 | JWT `eyJ` | `tray/hub/records.test.mjs` | 7239a51, 19b3902 | Synthetic: HS256 header, `sub` 1234, dummy signature, used to test redaction. |
| S6 | secret-looking assignment | `tray/skills/*`, `tray/hub/*` tests | various | Fixture strings such as `operator-pasted-token`, `SUPERSECRET-TOKEN`: obviously fake. |
| S7 | long base64/hex | `docs/captures/e242-marker-*`, `e26-ui*` | many | Hashes and ids in test-run JSON, not credentials. |
| S8 | long base64 | `extension/apps/chromium/manifest.json` | multiple | The extension `key` field is a **public** key (pins the Chromium extension id). Not secret. |

Credential-bearing paths: none ever committed. `.gitignore` already excludes `.env*`, keys,
`.netrc`, `.npmrc`, `credentials.json` and `.freeloadr/`; no historical path matches any of
them. The app reads logins from the user's own home at runtime and never stores them in the repo.

## 2. Personal and internal data

None of this is a credential. Severity is about privacy and embarrassment, not security.

| # | Finding | Where | Notes |
|---|---|---|---|
| P1 | **Operator's personal email is the author and committer of all 581 commits** | commit metadata | Unavoidable if history is published as-is; changing it needs a history rewrite. |
| P2 | Two of the operator's mailbox addresses (one at a company domain) and the names of three account profiles (two are company names) | `docs/EPICS.md` (from f725d5a) | At HEAD in `docs/EPICS.md` (4 lines), `docs/TODO.md` (2), `RESUME.md` (1). |
| P3 | Names of the operator's other repositories | `docs/EPICS.md`, `docs/specs/minion-accounts.md`, `docs/specs/minion-skills.md`, `docs/e15-server-design.md`, `tray/usage/sources.mjs` (comment), `icebox/**` | Test fixtures already cleaned, see section 5. |
| P4 | Operator's GitHub login and org mapping | `docs/TODO.md`, `RESUME.md`, `docs/EPICS.md` | Already public through the repo URL. |
| P5 | Operator's home path (`/Users/user`) | 5,193 added lines in history; 421 files under `docs/captures/`, plus `icebox/tests`, `icebox/server`, `tray/usage/sources.mjs` | Username only; no other person's name. |
| P6 | Hosting and publishing internals | `docs/e15-server-design.md` (26 lines), `docs/EPICS.md`, `docs/ACCEPTANCE.md`, `website/PUBLISHING.md`, `.gitignore` | Describes Snow Creek's publishing tool and procedure, the public site, and the ignored `.freeloadr/` config path. No keys. |
| P7 | Machine names, customer names, session-log excerpts | none found | Searched hostnames (`*.local`, `*-MacBook*`), `hostname` output, transcripts, `sessionId`, `.jsonl`. `agents.local.json` appears often in captures; it is a config file name. No other person's real name appears. |
| P8 | Screenshots in `website/pages/assets/` | 8 images | Viewed. All show sample data (`atlas`, `webapp`, `api`, generic skill names); no real accounts. The skills screenshot predates the current tile labels. |

## 3. Large and noisy history

- **No large binary.** Packfile 3.35 MiB. Largest blobs are text: `docs/EPICS.md` (about 440 KB per revision, rewritten many times) and `docs/ACCEPTANCE.md` (about 485 KB).
- Binaries ever committed: the website screenshots (about 0.9 MB), brand icons and logos, provider SVGs. All intended for public.
- Media under `docs/captures/` is gitignored and absent from history.
- **Noise, not risk:** `docs/captures/` is 4,483 tracked files (22 MB at HEAD), 408 run folders of test output from the earlier console era. Clutter for a stranger, and the source of most of P5.

## 4. As-is or fresh history

Publish as-is if the operator accepts P1 and P2. It keeps the 580-commit story at no cost.

Publish from a fresh history if P1 or P2 matter. A new public repository started from the cleaned
tree, under a noreply identity, removes the author email, the company profile names, the 22 MB of
captures and the 440 KB documents rewritten hundreds of times, at the cost of the commit log. I
recommend it only if P2 bothers the operator; nothing else forces it. Either way, clean HEAD first
(section 5), so the new root starts tidy.

## 5. Current tree (HEAD)

**Fixed in this change (test fixtures only):**
- `tray/usage/identity.test.mjs`, `tray/usage/import.test.mjs`, `tray/history/store.test.mjs`: another repo's name used as a fixture is now `webapp`.
- `tray/alerts.test.mjs`, `tray/usage/identity.test.mjs`: two fixture login names replaced with `work` and `aside` (`aside` keeps the alphabetical order the test relies on).

**Found, left unchanged (outside what I may edit):**
- `tray/usage/sources.mjs` lines 252 and 631: hardcoded `/Users/user/src/dotfiles/bin/minimax-key`. Functional code, and it points at the operator's personal path; should use `os.homedir()` or be removed before release. The comment at line 643 names a fixture login.
- `docs/EPICS.md`, `docs/TODO.md`, `docs/e15-server-design.md`, `docs/specs/minion-accounts.md`, `docs/specs/minion-skills.md`: P2, P3, P6 content.
- `RESUME.md`: P2 and P4 content.
- `icebox/tests/*.sh`, `icebox/server/*.py`, `icebox/tray.archive/policy.test.mjs`, `icebox/from-iahp/README.md`: home paths, `human:<operator>` ids, other-repo names in archived code.
- `website/PUBLISHING.md`, `website/pages/index.html`: publishing procedure and Snow Creek links (the links are wanted).
- `docs/captures/**`: 421 files with the home path.
- `tray/package.json` `build.appId` is `com.iahp.minion.app`, and `iahp` appears in user-facing paths by design (frozen names, now in `docs/release/DEVELOPER-NOTES.md`).

**Test suite:** `cd tray && node --test` passes except `hub/install.test.mjs` ("install --browser
replaces a symlink..."), which fails only because it runs from a linked git worktree (the CLI
refuses there by design). Environmental, unrelated to these edits; it should pass from the primary checkout.

## 6. Agent and process scaffolding

| Path | What it is | Public repo should... |
|---|---|---|
| `AGENTS.md`, `CLAUDE.md`, `GEMINI.md` (153 bytes each) | Pointers into the operator's private skill library | **Not carry.** Meaningless to a stranger. (No `CODEX.md` or `.claude/` is tracked.) |
| `.agents.json` | Agent-team config: landing branch, PM rules, init state | **Not carry.** |
| `.media-assets` | Evidence-store marker | **Not carry.** |
| `RESUME.md` | Session hand-off snapshot | **Not carry.** Holds P2 and P4 content. |
| `ONTOLOGY.md` | Glossary of nouns | **Carry**; reads as project documentation. |
| `justfile` | Dev recipe | Carry. |
| `docs/EPICS.md`, `docs/ACCEPTANCE.md`, `docs/TODO.md`, `docs/USER-JOURNEY.md`, `docs/FEATURES.md`, `docs/console-audit.md`, `docs/e15-server-design.md` | Internal planning and process, iahp-era | **Not carry** (they also hold P2, P3, P6). |
| `docs/specs/`, `docs/ARCHITECTURE.md`, `docs/DESIGN.md`, `docs/REQUIREMENTS.md`, `docs/PROJECT.md`, `docs/VISION.md`, `docs/CONCEPTS.md` | Product specs and design | **Carry** specs and ARCHITECTURE; the rest optional. |
| `docs/captures/` | Test-run evidence | **Not carry.** |
| `icebox/` | Dead reference code | **Not carry**, or carry with its README as an archive. |
| `docs/release/` | This audit, developer notes | Carry the notes; keep the audit internal. |

**Options for keeping them out**

1. `.gitattributes` `export-ignore`: only affects `git archive` and release tarballs. The files
   still show on GitHub, so it hides nothing.
2. Separate branch: keep the full tree on a private branch and publish `main` without those paths.
   The internal objects stay in the same repository's history, and two trees must be kept in sync by hand.
3. **A public repository started from a filtered or fresh history** (`git filter-repo` with path
   globs, or an orphan root) that omits the "Not carry" rows. This repository stays private as the
   working copy.

**Recommendation: option 3.** Only a separate public repository fixes P1, P2, P3, P6 and the
capture noise together; `export-ignore` hides nothing on GitHub and a branch shares the same
object database. If the operator would rather keep one repository, add `export-ignore` for the
"Not carry" paths as a minimum so release tarballs are clean, and accept that GitHub shows them.

## Public files added

`LICENSE` (MIT, Snow Creek Software), `README.md` (rewritten; the old maintainer notes moved to
`docs/release/DEVELOPER-NOTES.md`), `CONTRIBUTING.md`, `SECURITY.md`, `.github/workflows/test.yml`,
and `tray/package.json` metadata (author, license, repository, homepage, bugs; `private: true` kept).
