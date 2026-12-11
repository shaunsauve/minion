# Contributing

Minion is early. Issues and small pull requests are welcome; for anything larger, open an
issue first so we can agree on the shape before you spend the time.

## Set up

```
git clone https://github.com/shaunsauve/minion.git
cd minion/tray
npm ci
node --test        # the test suite
npm start          # run the app from source
```

Requires macOS and a current Node.js LTS.

## Pull requests

- One change per pull request, with a message that says what changed and why.
- Run `cd tray && node --test` before you push; CI runs the same command.
- Test fixtures must be synthetic: no real accounts, tokens, emails, names or home paths.
  Use `os.homedir()`, `~/src/<made-up-name>` or `/elsewhere/...`.
- Never commit credentials, screenshots of real account data, or logs from your own machine.

## Layout

See the table in the README. `icebox/` is archived reference code that nobody runs; do not
build on it.

By contributing you agree your work is released under the MIT license in `LICENSE`.
