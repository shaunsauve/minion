# E24.2 — what to judge, and what is not pixels

Written flow: *"open the board; a registered project is listed; open that project on disk
and the marker is there, and the project's git status is clean."*

## Judged from the frames

- `setup-saved.png` — the operator named one scan root and one managed project and saved.
- `home-registered.png` — the board lists the registered projects: alpha, bravo, charlie-wt.
- `home-after-forget.png` — the same board with the forgotten project gone.

## NOT pixels, and deliberately so

The other half of the flow is a directory and a repository, so it is recorded as files
beside these frames rather than re-rendered:

- `marker.json` — the marker read off disk at registration, verbatim.
- `marker-still-there.json` — a marker that survived the whole journey.
- `git-status.txt` — `git status --porcelain` run in each fixture project.
- `ledger.txt` — the ledger path the marker named, and the file it pointed at.

No frame here is evidence for any of those, and none of those is evidence for a frame.
