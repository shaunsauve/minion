# minion appearance: window colours, bar levels and pinned repo colours (E45)

**Asked (operator, 2026-12-10).** *"have an appearance config section. Allows selection of colors for week or subweek usage lines. Allows what levels switch to red or yellow bar indicators. Customize project colors, i.e preset certain repo names to be a specific color in graphs, like static ips (if its found it uses it, but otherwise reserves the color)"*.

**Built in** `tray/appearance.mjs` (pure: levels, cleaning, colour assignment, dark variant), wired by `tray/main.mjs`, shown in the Appearance topic of the Settings window (`tray/app.html`) and applied live by `tray/app.html` and `tray/card.html`. Settings live in `appearance.json` in the user-data folder. Tests: `tray/appearance.test.mjs`, `tray/repofocus.test.mjs`.

## Rules
- **R1 Usage lines.** Two colours, **Week** and **5h and other short windows** (the classes of `windowClass`), set `--win-week` and `--win-short` in the dashboard chart, the hover card and their legends. Unset (default) keeps the built-in light and dark tokens. One picked colour serves both modes; when it is under 3:1 against the dark surface (`#2a2a2a`) the dark mode uses a lighter shade (the colour mixed toward white in 4% steps until it reaches 3:1), and the pane says so. Reset returns a line to its default.
- **R2 Levels.** "Yellow below N% left" and "Red below M% left", whole numbers 1 to 99 with M < N (defaults 20 and 10). Strict on the unrounded number, as before. They drive every level: `levelOf` in `appearance.mjs` (re-exported by `refresh.mjs`) is computed in main for the glance rows, the card payload (and its band lines), and the hub's `usage` and `whoami` answers; the dashboard uses the same function copy for tiles, Grok's grouped meters, the chart bands and their axis labels. The glance and dashboard bar tick moves to the yellow line. They are separate from the alert thresholds in Notifications. An invalid pair in a stored file falls back to 20 and 10 together; the pane refuses it with a message.
- **R3 Pinned repo colours.** A list of {repo name, colour}. Names match case-insensitively; the pane suggests names from `repos.json` (names only).
  - A pinned repo always has its pinned colour in every chart and table where it appears.
  - Unpinned repos take the palette (`--s-1` to `--s-6`) in rank order, skipping any palette colour within RGB distance 48 (of 441) of a pinned colour in light or dark. A pinned colour is reserved even when its repo is not in the range shown.
  - Rank still decides which unpinned repos are series: only those in the top 6 get a colour, and fewer when pins reserved palette colours; the rest are Other.
  - **A pinned repo is never folded into Other.** Whatever its rank, it is its own series in its pinned colour, stacked after the ranked ones. Other holds only unpinned repos. With a focus on repos (E43 follow-up) a focused pinned repo keeps its colour; an unpinned one past the top keeps Other's grey.
  - A pin in the top 6 uses its rank slot, so the palette colours the remaining top-ranked unpinned repos.
- **R4 Live update.** Changes are saved and sent to every window; the dashboard and card redraw at once, open glance rows and an open card are rebuilt with the new levels at once.
- **R5 What crosses (glance R9).** Hex colours, whole numbers and repo names only. Main cleans everything (`cleanAppearance`); pages accept only lower-case `#rrggbb` when building CSS.

## Not verified here
Electron was not launched: the native colour picker, the IPC round trip and live redraw of the real glance window were checked only in headless Chrome with a stubbed preload.
