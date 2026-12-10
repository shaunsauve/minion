#!/usr/bin/env python3
"""The shipped chooser: a status item is not the shell window, and a page shot is not the icon."""

import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import shell_l0

WINDOWS = [
    {"pid": 5, "layer": 25, "height": 24, "width": 32, "y": -1080, "x": 10, "id": 2, "owner": "Electron"},
    {"pid": 5, "layer": 25, "height": 24, "width": 32, "y": 0, "x": 100, "id": 1, "owner": "Electron"},
    {"pid": 5, "layer": 0, "height": 760, "width": 1100, "y": 40, "x": 0, "id": 3, "owner": "Electron"},
    {"pid": 5, "layer": 0, "height": 10, "width": 10, "y": 0, "x": 0, "id": 5, "owner": "Electron"},
    {"pid": 9, "layer": 25, "height": 24, "width": 32, "y": 0, "x": 0, "id": 4, "owner": "Slack"},
]


def main():
    icon = shell_l0.choose_status_item(WINDOWS, 5)
    window = shell_l0.choose_shell_window(WINDOWS, 5)
    assert icon["id"] == 1, icon
    assert window["id"] == 3, window
    assert shell_l0.choose_status_item(WINDOWS, 9)["id"] == 4
    assert shell_l0.choose_status_item(WINDOWS, 7) is None
    assert shell_l0.choose_shell_window(WINDOWS, 9) is None
    assert shell_l0.is_status_item(WINDOWS[1])
    assert not shell_l0.is_status_item(WINDOWS[2])

    # The measured tie. The off-screen stand-in is listed first and shares y=0
    # with the icon that is actually on the main menu bar.
    tie = [
        {"pid": 5, "layer": 25, "height": 24, "width": 38, "y": 0, "x": 0, "id": 10, "on_screen": False, "owner": "Electron"},
        {"pid": 5, "layer": 25, "height": 24, "width": 38, "y": -1080, "x": 2021, "id": 11, "on_screen": True, "owner": "Electron"},
        {"pid": 5, "layer": 25, "height": 24, "width": 38, "y": -1080, "x": 101, "id": 12, "on_screen": True, "owner": "Electron"},
        {"pid": 5, "layer": 25, "height": 24, "width": 38, "y": 0, "x": 934, "id": 13, "on_screen": True, "owner": "Electron"},
    ]
    assert shell_l0.choose_status_item(tie, 5)["id"] == 13

    hidden = [
        {"pid": 5, "layer": 25, "height": 24, "width": 38, "y": -1080, "x": 10, "id": 21, "on_screen": False, "owner": "Electron"},
        {"pid": 5, "layer": 25, "height": 24, "width": 38, "y": 0, "x": 50, "id": 20, "on_screen": False, "owner": "Electron"},
    ]
    assert shell_l0.choose_status_item(hidden, 5)["id"] == 20

    # The flag is the window server's own on-screen bit, not a value only this fixture sets.
    full = shell_l0.list_windows(False)
    shown = shell_l0.list_windows(True)
    assert {row["id"] for row in full if row.get("on_screen") is True} == {row["id"] for row in shown}
    assert all(row.get("on_screen") is True for row in shown)
    assert all(isinstance(row.get("on_screen"), bool) for row in full)

    with tempfile.TemporaryDirectory() as tmp:
        good = Path(tmp) / "icon.png"
        good.write_bytes(shell_l0.PNG_MAGIC + b"pixels")
        assert shell_l0.png_ok(good)
        empty = Path(tmp) / "empty.png"
        empty.write_bytes(b"")
        assert not shell_l0.png_ok(empty)
        short = Path(tmp) / "short.png"
        short.write_bytes(shell_l0.PNG_MAGIC)
        assert not shell_l0.png_ok(short)
        page = Path(tmp) / "console-l0" / "page.png"
        page.parent.mkdir()
        page.write_bytes(shell_l0.PNG_MAGIC + b"page")
        assert not shell_l0.png_ok(page)

    probe = Path(__file__).with_name("shell-l0-probe.py").read_text()
    # Guard string: the shell launcher now lives in the minion-watch repo (~/src/minion-watch).
    assert "minion-watch/icebox/tray.archive/cli.mjs" not in probe.split("refusing to launch", 1)[-1]
    assert "subprocess" not in probe
    assert "screencapture" not in probe
    print("shell-l0 test: ok")
    return 0


if __name__ == "__main__":
    sys.exit(main())
