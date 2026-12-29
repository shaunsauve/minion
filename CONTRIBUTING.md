# Contributing

Minion is early. Issues and small pull requests are welcome; for anything larger, open an
issue first so we can agree on the shape before you spend the time.

Development is [shaunsauve/minion](https://github.com/shaunsauve/minion): extra branches and in-flight changes live there. [snowcreeksoftware/minion](https://github.com/snowcreeksoftware/minion) is the advertised public snapshot (last release only). Open issues and PRs on `shaunsauve/minion`.

## Set up

```
git clone https://github.com/shaunsauve/minion.git
cd minion/tray
npm ci
node --test        # the test suite
npm start          # run the app from source
```

Requires macOS and a current Node.js LTS. `npm start` / `just run` use Electron 45
(macOS 13+). The Monterey DMG is a separate recipe (`npm run dist:macos12`); do not
install Electron 43 into `tray/node_modules`. Spec: `docs/specs/minion-packaging.md`.

## Pull requests

- One change per pull request, with a message that says what changed and why.
- Run `cd tray && node --test` before you push; CI runs the same command.
- Test fixtures must be synthetic: no real accounts, tokens, emails, names or home paths.
  Use `os.homedir()`, `~/src/<made-up-name>` or `/elsewhere/...`.
- Never commit credentials, screenshots of real account data, or logs from your own machine.

## Layout

See the table in the README. Developer notes: `docs/release/DEVELOPER-NOTES.md`.

By contributing you agree your work is released under the MIT license in `LICENSE`.
