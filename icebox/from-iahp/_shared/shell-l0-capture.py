#!/usr/bin/env python3
"""Capture one shell's menu-bar icon and its window by window id.

The caller has already started the shell. This process does not launch it,
does not activate a window, and does not post a global event.
"""

import argparse
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import shell_l0


def wait_for(pid, timeout):
    deadline = time.time() + timeout
    icon = None
    window = None
    seen = []
    while True:
        rows = shell_l0.list_windows(on_screen_only=False)
        seen = [w for w in rows if w.get("pid") == pid]
        icon = shell_l0.choose_status_item(rows, pid)
        window = shell_l0.choose_shell_window(rows, pid)
        if icon and window:
            return icon, window, seen
        if time.time() >= deadline:
            return icon, window, seen
        time.sleep(0.2)


def main(argv):
    parser = argparse.ArgumentParser(description="capture the shell icon and window by id")
    parser.add_argument("--pid", type=int, required=True)
    parser.add_argument("--icon", required=True)
    parser.add_argument("--window", required=True)
    parser.add_argument("--timeout", type=float, default=20)
    args = parser.parse_args(argv[1:])

    icon, window, seen = wait_for(args.pid, args.timeout)
    print(f"shell-l0 capture: pid={args.pid} windows={len(seen)}")
    for row in seen:
        print(
            "shell-l0 window:"
            f" id={row.get('id')} layer={row.get('layer')}"
            f" x={row.get('x')} y={row.get('y')}"
            f" w={row.get('width')} h={row.get('height')}"
            f" name={row.get('name')!r}"
        )
    if not icon:
        print("shell-l0 capture: no menu-bar status item for this pid", file=sys.stderr)
        return 1
    if not window:
        print("shell-l0 capture: no shell window for this pid", file=sys.stderr)
        return 1

    Path(args.icon).parent.mkdir(parents=True, exist_ok=True)
    Path(args.window).parent.mkdir(parents=True, exist_ok=True)
    shell_l0.capture_window(icon["id"], args.icon)
    shell_l0.capture_window(window["id"], args.window)
    if not shell_l0.png_ok(args.icon) or not shell_l0.png_ok(args.window):
        print("shell-l0 capture: screencapture did not write both pictures", file=sys.stderr)
        return 1
    print(f"shell-l0 capture: icon id={icon['id']} path={args.icon}")
    print(f"shell-l0 capture: window id={window['id']} path={args.window}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
