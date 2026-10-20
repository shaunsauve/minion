#!/usr/bin/env python3
"""server_usage.py — what this server actually did, counted from its own records.

E15.24 asks for one row per platform: sends, scheduled fires and dashboard reads this
server performed, against a figure a connector reported or the word "unreported".

THE PART'S INSTRUMENT AND THE EPIC'S GATE ARE NOT THE SAME COUNTER, and this module
answers both. E15.24 counts PLATFORMS (Claude, Grok, Codex, Gemini). The amux gate at the
top of docs/EPICS.md § E15 counts PARTS — "fourteen days after a part lands, count the
actions taken through it; a part at zero is removed" — and nothing was counting those. A
per-platform total cannot answer it: every send in this repo is a Claude send, and that
says nothing about whether E15.6's reap preview was ever opened. Both are here because the
mechanism is the same one and building only the named half would leave the gate the whole
epic is bet on with no instrument at all.

WHAT IS COUNTED, AND WHAT IS NOT:

  - Sends come from the send ledger, by the `foreground` the boundary check MEASURED at
    delivery. A row written before that field existed, or one that never reached a
    boundary, is `unattributed` and is SHOWN as such. Dropping it would make the total
    read as complete.
  - Dashboard reads come from the request counter below, which the dispatcher increments
    per part. A read is a request this server served, nothing more.
  - Scheduled fires are COUNTED, from the send-log rows whose `sender.via` is
    `scheduled_fire` (T-SWEEP-4). They used to be a hardcoded `0` beside the sentence
    "no scheduler exists yet — E15.18", which was false twice over: E15.18 was loaded,
    its domain read `live`, and the ledgers this very module reads held real fires. A
    counter that is hardcoded is not a counter, and an explanation that names a condition
    which has ended is worse than none — both make one screen state two contradictory
    truths. A fire is counted per platform by the same MEASURED foreground sends are, so
    a fire into something that is not one of the four platforms is named in
    `fires_into_a_non_platform` rather than dropped: that was exactly where the sweep's
    own evidence went, visible two lines below a column of zeros.
  - A connector figure is `unreported` until connectors exist (E15.20). The page does not
    estimate money and this module does not invent a number to estimate it from.

THE SELF-OBSERVATION RULE. The gate says a part whose only traffic is the server observing
itself counts as zero. This module cannot read intent, so it records what it can measure —
the `source` the caller declared — and reports the split. Judging it stays the reader's
job, which is the honest division: a counter that silently discounted its own traffic
would be a counter nobody could check.
"""

import json
import os
import tempfile
import time
from pathlib import Path
from typing import Dict, List, Optional

import atomic_state
import server_sendlog

# The platforms E15.24 names. docs/DESIGN.md § Usage licenses exactly these plus "any
# connector platform that has reported a figure" — so a foreground that is neither does NOT
# get a row. It is not discarded either: `bash` is a real answer about a real send, and it
# appears in `non_platform_sends` below, named, rather than silently folded into a platform
# row it is not licensed to have.
KNOWN_PLATFORMS = ("claude", "grok", "codex", "gemini")

COUNTER_BASENAME = "usage-counts.json"


def counter_path(runtime_dir) -> Path:
    return Path(runtime_dir) / COUNTER_BASENAME


def _read_counts(path: Path) -> Dict:
    try:
        with open(path) as fh:
            data = json.load(fh)
    except (OSError, ValueError):
        # Missing or corrupt is ABSENT, not fatal — the same rule the registry cache
        # keeps. A usage counter that refuses to start the server is worse than one that
        # has lost its history.
        return {"parts": {}, "since": None}
    if not isinstance(data, dict) or not isinstance(data.get("parts"), dict):
        return {"parts": {}, "since": None}
    return data


def _write_counts(path: Path, data: Dict) -> None:
    """Write the counter file whole, through a temp file and `os.replace`."""
    tmp = tempfile.NamedTemporaryFile("w", dir=str(path.parent), delete=False)
    try:
        json.dump(data, tmp)
        tmp.flush()
        os.fsync(tmp.fileno())
    finally:
        tmp.close()
    os.replace(tmp.name, path)


def record_request(runtime_dir, part: str, source: str = "unknown") -> None:
    """One dispatched request, counted against the part whose route served it.

    Best-effort and never fatal: a counter that can break a request is a counter that
    costs more than it measures. Written whole through a temp file and os.replace so a
    concurrent read never sees half a file.

    **AND COUNTED UNDER A LOCK, because the counter file is SHARED.** It lives in the
    server's runtime directory, which is one directory for every server that serves this
    repository whatever port it is on — and two servers on two ports in one repo is a
    SUPPORTED state (the singleton lock is per-PORT now, so a fixture can run its own
    server without killing the operator's). Read-modify-write with no lock meant two
    servers counting two different parts at once produced a file with ONE of them, and a
    gate that reads the counter would then judge a part that was used as one that was
    not."""
    path = counter_path(runtime_dir)

    def mutate(data: Dict) -> None:
        if data.get("since") is None:
            data["since"] = time.time()
        parts = data["parts"]
        row = parts.get(part)
        if not isinstance(row, dict):
            row = {"total": 0, "by_source": {}, "first_at": time.time(), "last_at": None}
        row["total"] = int(row.get("total", 0)) + 1
        by_source = row.get("by_source")
        if not isinstance(by_source, dict):
            by_source = {}
        by_source[source] = int(by_source.get(source, 0)) + 1
        row["by_source"] = by_source
        row["last_at"] = time.time()
        parts[part] = row

    try:
        atomic_state.update_json(path, mutate, read=_read_counts, write=_write_counts)
    except OSError:
        return


def part_counts(runtime_dir) -> Dict:
    """The gate's instrument: actions per part, with the source split it can be judged on."""
    data = _read_counts(counter_path(runtime_dir))
    return {"since": data.get("since"), "parts": data.get("parts", {})}


def _platform_of(row: Dict) -> Optional[str]:
    """The platform a send went into, from the MEASURED field only.

    Deliberately no fallback to parsing `detail`. The sentence's wording is free to change
    and a count recovered from it would change with it, silently — which is precisely the
    failure a survival gate must not have. An old row has no field and is `unattributed`,
    which is a true statement about what the ledger knows.
    """
    fg = row.get("foreground")
    if not isinstance(fg, str) or not fg:
        return None
    return os.path.basename(fg).lstrip("-").lower()


def _scheduled_fire_rows(repos: Optional[List[str]] = None) -> List[Dict]:
    """Every ledger row a schedule's `fire()` caused, across EVERY ledger this server can
    see — the same population `send_counts()` reads, and for the same reason: a per-SERVER
    number that counts one of N sources is a wrong number, not a smaller one.

    Selected by the one field that distinguishes a fire from an operator's own inject:
    `sender.via`, which `server_sendlog.peer_from_scheduled_fire()` is the sole writer of.
    A manual `/fire` and a schedule's own `time` both write it — both ARE the scheduler
    acting — so nothing here distinguishes them, and this module does not pretend to.
    """
    rows: List[Dict] = []
    for repo in (repos or [None]):
        for row in server_sendlog.read_rows(repo):
            if "unparseable" in row or "orphan_settlement" in row:
                continue
            sender = row.get("sender")
            via = sender.get("via") if isinstance(sender, dict) else None
            if via == server_sendlog.VIA_SCHEDULED_FIRE:
                rows.append(row)
    return rows


def fire_counts(repos: Optional[List[str]] = None) -> Dict:
    """Scheduled fires, split by the platform each one was MEASURED delivered into.

    The split mirrors `send_counts()` exactly — same `_platform_of()`, same
    `KNOWN_PLATFORMS` gate, same three buckets — because a reader comparing the `sends`
    and `fires` columns has to be comparing two answers to the same question.
    """
    per_platform: Dict[str, int] = {}
    non_platform: Dict[str, int] = {}
    unattributed = 0
    total = 0
    for row in _scheduled_fire_rows(repos):
        total += 1
        foreground = _platform_of(row)
        if foreground is None:
            unattributed += 1
            continue
        bucket = per_platform if foreground in KNOWN_PLATFORMS else non_platform
        bucket[foreground] = bucket.get(foreground, 0) + 1
    return {
        "per_platform": per_platform,
        "non_platform": non_platform,
        "unattributed": unattributed,
        "total": total,
    }


def _fires_note(fires: Dict) -> str:
    """The sentence the console prints under the `fires` column (`fires: <this>`).

    It exists because the console prints ONE note for the column, and that note used to
    be "no scheduler exists yet — E15.18" — a condition that had ended while the column it
    annotated stayed hardcoded at zero. So the note says what the column is COUNTED FROM,
    which stays true whatever the number is, and then says what the number currently is.
    A zero that means "nothing has fired yet" and a zero that means "nothing could fire"
    are different answers to the gate, and only one of them is ever true now.
    """
    counted_from = f"counted from send-log rows whose sender.via is {server_sendlog.VIA_SCHEDULED_FIRE}"
    if fires["total"] == 0:
        return (f"{counted_from}; none recorded yet — a schedule fires on its stored time "
                f"or from the fire-now control, and both write the same kind of row")
    elsewhere = sum(fires["non_platform"].values())
    tail = ("" if elsewhere == 0 else
            f", {elsewhere} of them into something that is not one of the four platforms "
            f"(named below)")
    return f"{counted_from}; {fires['total']} recorded{tail}"


def send_counts(repos: Optional[List[str]] = None) -> Dict:
    """Sends per platform, across EVERY ledger this server can see.

    The ledger is per repo — `<git-common-dir>/iahp-sendlog.jsonl`, deliberately, because a
    send is an event in a project's history and belongs beside that project. A per-SERVER
    number therefore has to enumerate the projects and add them up. Reading only the
    server's own repo would undercount: a total that counts one of N sources is not a
    smaller total, it is a wrong one.
    """
    rows: List[Dict] = []
    for repo in (repos or [None]):
        rows.extend(server_sendlog.read_rows(repo))
    delivered: Dict[str, int] = {}
    attempted: Dict[str, int] = {}
    non_platform: Dict[str, int] = {}
    unattributed = 0
    unparseable = 0
    for row in rows:
        if "unparseable" in row:
            unparseable += 1
            continue
        if "orphan_settlement" in row:
            continue
        foreground = _platform_of(row)
        if foreground is None:
            unattributed += 1
            continue
        if foreground not in KNOWN_PLATFORMS:
            # A real send into something that is not a platform. Counted and named rather
            # than given a row it is not licensed to have, or dropped.
            non_platform[foreground] = non_platform.get(foreground, 0) + 1
            continue
        attempted[foreground] = attempted.get(foreground, 0) + 1
        if row.get("outcome") == "delivered":
            delivered[foreground] = delivered.get(foreground, 0) + 1
    return {
        "delivered": delivered,
        "attempted": attempted,
        # Shown, never folded away: a total that quietly excluded these would read as
        # complete.
        "unattributed": unattributed,
        "non_platform": non_platform,
        "unparseable_rows": unparseable,
        "rows_read": len(rows),
    }


def platform_rows(runtime_dir, repos: Optional[List[str]] = None) -> Dict:
    """E15.24's rows. One per platform this server has a name for, plus any platform the
    ledgers actually saw."""
    sends = send_counts(repos)
    fires = fire_counts(repos)
    fires_note = _fires_note(fires)
    reads = part_counts(runtime_dir)
    total_reads = sum(int(p.get("total", 0)) for p in reads["parts"].values())
    rows = []
    for platform in sorted(KNOWN_PLATFORMS):
        rows.append({
            "platform": platform,
            "counted_here": {
                # The ledger rows for this platform that carried a measured foreground.
                "sends": sends["attempted"].get(platform, 0),
                # Of those, the ones whose outcome was `delivered`. Stated, because a
                # number on a page whose population nobody can name is not a measurement.
                "sends_delivered": sends["delivered"].get(platform, 0),
                # Scheduled fires into THIS platform, counted off `sender.via` in the same
                # ledgers the sends above come from (T-SWEEP-4). Was a hardcoded 0.
                "fires": fires["per_platform"].get(platform, 0),
                # RENAMED, which is what the comment here deferred to the console's side
                # ("when that side is free") and what `console/src/api.ts` `PlatformRow`
                # now declares. It was `..._because` for historical reasons and the SENTENCE
                # it held — "no scheduler exists yet — E15.18" — had stopped being true while
                # the column it annotated stayed hardcoded at zero. So the key said
                # `unavailable_because` and carried a counting rule, which is the kind of type
                # an agent reads as an excuse and never re-opens. The value is a sentence
                # either way, because the console prints it verbatim under the column.
                "fires_counted_from": fires_note,
                # The third component § Usage puts inside this row. It is NOT attributable
                # per platform — a read of the project list belongs to no platform — so the
                # row carries the server-wide figure and says that outright: silent omission
                # is worse than a stated limit.
                "dashboard_reads": total_reads,
                "dashboard_reads_scope": "server-wide; a read is not attributable to one platform",
            },
            # No connector can report one yet, and the page prints this word rather than a
            # zero, because "nobody told us" is not "none".
            "reported": None,
            "reported_unavailable_because": "no connector is established yet — E15.20",
        })
    return {
        "platforms": rows,
        "dashboard_reads": sum(int(p.get("total", 0)) for p in reads["parts"].values()),
        "counting_since": reads["since"],
        # The fires total and its own two unattributed buckets, server-wide and stated
        # ONCE rather than repeated per row. Without them a page whose only fires went
        # into a plain shell reads as four zeros and a zero total, which is the same
        # "nothing happened" answer the sweep found sitting there while a fire was in the
        # ledger (T-SWEEP-4).
        "scheduled_fires": fires["total"],
        "fires_into_a_non_platform": fires["non_platform"],
        "fires_without_a_measured_foreground": fires["unattributed"],
        # Two different senses of "not attributed", kept apart because putting a 0 for one
        # next to a table that is all-unknown for the other reads as completeness:
        #   sends_without_a_measured_foreground — the ledger could not say what it went into
        #   sends_into_a_non_platform          — it could, and the answer was not a platform
        "sends_without_a_measured_foreground": sends["unattributed"],
        "sends_into_a_non_platform": sends["non_platform"],
        "unparseable_ledger_rows": sends["unparseable_rows"],
        # WHICH ledgers were read. A total whose population is unstated is a number nobody
        # can check — and this one's population is "the projects the registry knows", which
        # changes with every rescan.
        "ledgers_read": len(repos or [None]),
    }
