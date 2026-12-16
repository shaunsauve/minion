# Provider plan catalog

A provider is a JSON card that says what windows it has, how long they last, and which glance template draws them. Adding a window is editing that card, not hunting `parse.mjs`, `sparkspan`, and glance R3.

Stub. Full schema, one filled card per current provider, rules, and the test that fails today follow in the next commit.

**Instances vs types.** Named logins live in `~/.config/iahp-usage/accounts.json`. This catalog is the bundled type list, read once at boot from `tray/usage/providers.json`.
