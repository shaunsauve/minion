# Minion browser reporter

One reporter, two engine packs. Load the pack root unpacked:

- Chromium (Chrome, Brave, Edge, Arc): `apps/chromium`
- Firefox: `apps/firefox` (`about:debugging` → This Firefox → Load Temporary Add-on → `manifest.json`)

Source of truth is `lib/`. After editing it, copy into both packs:

```
bash extension/scripts/pack.sh
```

`bash extension/scripts/pack.sh --check` fails if a packed copy drifted.

Minion's native host is `com.snowcreeksoftware.minion` (`tray/bin/minion install --browser <name>`).
