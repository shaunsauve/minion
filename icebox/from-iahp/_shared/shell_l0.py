"""Windows for the shell-l0 rung.

A menu-bar status icon on this machine is a window: layer 25, about 24px
tall, owned by the app. The shell's own window is a different window of the
same process. Both are captured by window id. Nothing here launches the
shell, installs a tool, or posts a global event.
"""

import ctypes
import subprocess
from ctypes import c_bool, c_char_p, c_double, c_int64, c_uint32, c_void_p

STATUS_LAYER = 25
STATUS_MAX_HEIGHT = 40
SHELL_MIN_EDGE = 200
PNG_MAGIC = b"\x89PNG\r\n\x1a\n"
UTF8 = 0x08000100
SINT64 = 4
DOUBLE = 13

_cg = ctypes.CDLL("/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics")
_cf = ctypes.CDLL("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation")

_cg.CGWindowListCopyWindowInfo.argtypes = [c_uint32, c_uint32]
_cg.CGWindowListCopyWindowInfo.restype = c_void_p
_cf.CFArrayGetCount.argtypes = [c_void_p]
_cf.CFArrayGetCount.restype = c_int64
_cf.CFArrayGetValueAtIndex.argtypes = [c_void_p, c_int64]
_cf.CFArrayGetValueAtIndex.restype = c_void_p
_cf.CFDictionaryGetValue.argtypes = [c_void_p, c_void_p]
_cf.CFDictionaryGetValue.restype = c_void_p
_cf.CFStringGetCString.argtypes = [c_void_p, c_char_p, c_int64, c_uint32]
_cf.CFStringGetCString.restype = c_bool
_cf.CFStringCreateWithCString.argtypes = [c_void_p, c_char_p, c_uint32]
_cf.CFStringCreateWithCString.restype = c_void_p
_cf.CFNumberGetValue.argtypes = [c_void_p, c_int64, c_void_p]
_cf.CFNumberGetValue.restype = c_bool
_cf.CFRelease.argtypes = [c_void_p]
_ON_TRUE = c_void_p.in_dll(_cf, "kCFBooleanTrue").value


def _sym(name):
    return c_void_p.in_dll(_cg, name).value


def _cfstr(text):
    return _cf.CFStringCreateWithCString(None, text.encode(), UTF8)


def _cstr(ref):
    if not ref:
        return ""
    buf = ctypes.create_string_buffer(512)
    if not _cf.CFStringGetCString(ref, buf, 512, UTF8):
        return ""
    return buf.value.decode("utf-8", "replace")


def _num(ref):
    if not ref:
        return None
    whole = c_int64()
    if _cf.CFNumberGetValue(ref, SINT64, ctypes.byref(whole)):
        return int(whole.value)
    real = c_double()
    if _cf.CFNumberGetValue(ref, DOUBLE, ctypes.byref(real)):
        return real.value
    return None


def _on_screen(ref):
    """kCGWindowIsOnscreen is present and true only for an on-screen window.

    The full window list omits the key for every other window. That omission
    is the off-screen bit, and it matches the on-screen-only list.
    """
    return bool(ref) and ref == _ON_TRUE


_KEYS = {
    "owner": _sym("kCGWindowOwnerName"),
    "name": _sym("kCGWindowName"),
    "id": _sym("kCGWindowNumber"),
    "pid": _sym("kCGWindowOwnerPID"),
    "bounds": _sym("kCGWindowBounds"),
    "layer": _sym("kCGWindowLayer"),
    "onscreen": _sym("kCGWindowIsOnscreen"),
}
_BX = _cfstr("X")
_BY = _cfstr("Y")
_BW = _cfstr("Width")
_BH = _cfstr("Height")


def list_windows(on_screen_only=False):
    """Every window the window server will name. on_screen_only hides a window
    that has not been shown; the shell's window is created that way."""
    option = 1 if on_screen_only else 0
    array = _cg.CGWindowListCopyWindowInfo(option, 0)
    if not array:
        return []
    try:
        count = _cf.CFArrayGetCount(array)
        rows = []
        for index in range(count):
            info = _cf.CFArrayGetValueAtIndex(array, index)
            bounds = _cf.CFDictionaryGetValue(info, _KEYS["bounds"])
            rows.append({
                "owner": _cstr(_cf.CFDictionaryGetValue(info, _KEYS["owner"])),
                "name": _cstr(_cf.CFDictionaryGetValue(info, _KEYS["name"])),
                "id": _num(_cf.CFDictionaryGetValue(info, _KEYS["id"])),
                "pid": _num(_cf.CFDictionaryGetValue(info, _KEYS["pid"])),
                "layer": _num(_cf.CFDictionaryGetValue(info, _KEYS["layer"])),
                "x": _num(_cf.CFDictionaryGetValue(bounds, _BX)) if bounds else None,
                "y": _num(_cf.CFDictionaryGetValue(bounds, _BY)) if bounds else None,
                "width": _num(_cf.CFDictionaryGetValue(bounds, _BW)) if bounds else None,
                "height": _num(_cf.CFDictionaryGetValue(bounds, _BH)) if bounds else None,
                "on_screen": _on_screen(_cf.CFDictionaryGetValue(info, _KEYS["onscreen"])),
            })
        return rows
    finally:
        _cf.CFRelease(array)


def is_status_item(window):
    height = window.get("height")
    return window.get("layer") == STATUS_LAYER and height is not None and height <= STATUS_MAX_HEIGHT


def choose_status_item(windows, pid):
    """The shell's menu-bar icon: its own layer-25 window, on the main menu bar
    when one is on screen. A copy on another display is the same icon."""
    items = [w for w in windows if w.get("pid") == pid and is_status_item(w) and w.get("id")]
    if not items:
        return None

    def rank(window):
        # An explicit on-screen icon beats an explicit off-screen one before y.
        # A missing flag stays on today's y ranking, so a fixture that never
        # says is unchanged. Every live row carries the flag.
        on = window.get("on_screen")
        if on is True:
            screen = 0
        elif on is False:
            screen = 2
        else:
            screen = 1
        y = window.get("y")
        y = 10**9 if y is None else y
        return (screen, 0 if y >= 0 else 1, abs(y))

    return sorted(items, key=rank)[0]


def choose_shell_window(windows, pid):
    """The shell's window, not its menu-bar icon and not a helper's tiny surface."""
    candidates = []
    for window in windows:
        if window.get("pid") != pid or is_status_item(window) or not window.get("id"):
            continue
        width = window.get("width") or 0
        height = window.get("height") or 0
        if width >= SHELL_MIN_EDGE and height >= SHELL_MIN_EDGE:
            candidates.append(window)
    if not candidates:
        return None
    return max(candidates, key=lambda w: (w.get("width") or 0) * (w.get("height") or 0))


def capture_window(window_id, path):
    """Window-id capture. -x is silent, -o drops the shadow, -l does not activate."""
    subprocess.run(
        ["screencapture", "-x", "-o", f"-l{window_id}", path],
        check=True,
    )


def png_ok(path):
    """A non-empty PNG that is not a console-l0 page capture."""
    if path is None or "console-l0" in str(path).replace("\\", "/"):
        return False
    try:
        with open(path, "rb") as handle:
            head = handle.read(8)
            rest = handle.read(1)
    except OSError:
        return False
    return head == PNG_MAGIC and rest != b""
