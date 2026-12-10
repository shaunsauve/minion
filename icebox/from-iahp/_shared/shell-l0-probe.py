#!/usr/bin/env python3
"""Probe for the shell-l0 rung.

Side-effect free: it does not launch the shell, does not install anything,
and does not capture. It reads the window list. A menu-bar status icon that
is already on screen is a layer-25 window; seeing one is the instrument.
With --pictures, it also checks the two files from the one launch.
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import shell_l0


def main(argv):
    # Guard string: the shell launcher now lives in the minion-watch repo (~/src/minion-watch); kept as-is so this guard's behavior does not change.
    if any("minion-watch/icebox/tray.archive/cli.mjs" in arg for arg in argv):
        print("shell-l0 probe: refusing to launch the shell", file=sys.stderr)
        return 2
    pictures = []
    args = argv[1:]
    if args[:1] == ["--pictures"]:
        pictures = args[1:]
        if len(pictures) != 2:
            print("shell-l0 probe: --pictures needs an icon path and a window path", file=sys.stderr)
            return 2
    elif args:
        print(f"shell-l0 probe: unknown arguments {args}", file=sys.stderr)
        return 2

    windows = shell_l0.list_windows(on_screen_only=True)
    items = [w for w in windows if shell_l0.is_status_item(w)]
    print(f"shell-l0 probe: status-items={len(items)} launched-shell=no")
    if not items:
        print("shell-l0 probe: no on-screen menu-bar status item window", file=sys.stderr)
        return 3
    for path in pictures:
        if not shell_l0.png_ok(path):
            print(f"shell-l0 probe: not a picture of the shell: {path}", file=sys.stderr)
            return 1
        print(f"shell-l0 probe: picture {path}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
