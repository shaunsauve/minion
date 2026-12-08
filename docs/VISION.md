<!-- Carved from iahp VISION.md at 67033ef0 on 2026-12-08 -->

# Vision — minion-watch

  library surface (`kb`) is a standalone terminal program so every runtime gets the same tool.
  **minion-watch is a separate operator surface**, not that library: one click on the
  menu-bar icon is a quick glance at the usage quotas of the agents registered and logged in
  through the app; a double click opens the app itself, which does very little — a settings
  pane to set up and register each of Claude, ChatGPT, Gemini, Grok and MiniMax. Usage comes
  from each provider's own API and refreshes every 5 minutes. It is not the eleven-domain
  console in a window. It is minion-watch: `minion-watch/` (`docs/specs/minion-watch.md`),
  built fresh in `minion-watch/tray/`, with the previous desktop tree archived at
  `minion-watch/icebox/tray.archive/` for function reuse. `docs/EPICS.md` E33 is the epic.
