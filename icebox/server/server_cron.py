#!/usr/bin/env python3
"""server_cron — the five-field cron subset a schedule's `time` is written in.

EXISTS BECAUSE E15.18's `time` WAS A FIELD NOTHING READ. `save()` required it, stored it,
and no code anywhere parsed it: a `*/1 * * * *` schedule sat across three wall-clock minute
boundaries and produced no ledger row while the UI showed the expression under a neutral
label. That is T-SWEEP-3, and it is a silent-lie defect rather than a missing feature —
a field that looks live and is inert.

THE SUBSET, AND WHY IT IS NOT ALL OF CRON. Five fields, `minute hour day-of-month month
day-of-week`, each accepting `*`, a number, a range `a-b`, a comma list of those, and a
step (`*/n` or `a-b/n`). No seconds field, no `@daily`, no `L`/`W`/`#`, no month or weekday
NAMES (`jan`, `mon`) — every one of those is refused with a message that names this subset,
so an expression outside it is a save-time error rather than a schedule that quietly never
runs. The scope is chosen to match what the UI's examples use and to be matchable in plain
code: a library would do the same job, and `docs/DESIGN.md`'s rule about new dependencies
is "ask first", which is not a thing a scheduler's first honest hour may spend.

DAY-OF-MONTH AND DAY-OF-WEEK OR, WHICH IS STANDARD CRON AND SURPRISES PEOPLE. When BOTH are
restricted the day matches if EITHER does, so `0 0 1 * 3` fires on the 1st AND on every
Wednesday. That is what crontab(5) specifies, and a schedule written on the assumption
that it ANDs would fire less often than its author expected — which is exactly the failure
mode this module exists to remove. When only one is restricted the other is `*` and simply
does not narrow anything, so no special case is needed for that half.

LOCAL TIME, AS CRON MEANS IT. `matches()` takes a naive `datetime` and the caller passes
the machine's own local now. A cron that silently ran in UTC while its author wrote it
against a wall clock would fire an hour off, and nothing on the page would say so.

See also:
  _shared/server_schedule.py — stores the `time`, calls `parse()` to refuse what it cannot
                                honour, and calls `matches()` once per minute to fire.
  _shared/server_routes/schedule.py — the HTTP surface whose 400 carries the refusal.
  _shared/test-server-schedule.sh — the matcher table and the end-to-end fire.
"""

from __future__ import annotations

import re
from datetime import datetime
from typing import FrozenSet, NamedTuple, Sequence

# field order, bounds, and the name each is told by in a refusal. The names are what the
# operator reads, so they are spelled the way crontab(5) spells them and not the way the
# code names its variables.
_FIELDS = (
    ("minute", 0, 59),
    ("hour", 0, 23),
    ("day of month", 1, 31),
    ("month", 1, 12),
    ("day of week", 0, 7),
)
FIELD_COUNT = len(_FIELDS)

# Sunday is both 0 and 7 in crontab(5); the matcher normalises 7 to 0 so `0,7` and `7` mean
# the same day rather than one of them being silently dead.
_DOW_SUNDAY_ALIAS = 7

SUPPORTED = ("five space-separated fields — minute hour day-of-month month day-of-week — "
             "each `*`, a number, a range `a-b`, a comma list of those, or a step "
             "(`*/n` or `a-b/n`)")

_ITEM = re.compile(r"^(?P<base>\*|\d+(?:-\d+)?)(?:/(?P<step>\d+))?$")


class CronError(ValueError):
    """The expression is not in the supported subset. The message IS the product: it is
    what the operator reads on the 400, so it names the subset rather than saying "no"."""


class Cron(NamedTuple):
    minutes: FrozenSet[int]
    hours: FrozenSet[int]
    days_of_month: FrozenSet[int]
    months: FrozenSet[int]
    days_of_week: FrozenSet[int]        # 0-6, Sunday already normalised
    dom_restricted: bool
    dow_restricted: bool

    def matches(self, when: datetime) -> bool:
        if when.minute not in self.minutes or when.hour not in self.hours:
            return False
        if when.month not in self.months:
            return False
        # crontab(5): when both day fields are restricted the day matches if EITHER does.
        if self.dom_restricted and self.dow_restricted:
            return (when.day in self.days_of_month
                    or ((when.weekday() + 1) % 7) in self.days_of_week)
        if self.dom_restricted:
            return when.day in self.days_of_month
        if self.dow_restricted:
            return ((when.weekday() + 1) % 7) in self.days_of_week
        return True


def _parse_field(raw: str, index: int) -> "tuple[FrozenSet[int], bool]":
    name, low, high = _FIELDS[index]
    raw = raw.strip()
    if not raw:
        raise CronError(f"the {name} field is empty; {SUPPORTED}")
    values: set = set()
    restricted = False
    for item in raw.split(","):
        item = item.strip()
        if not item:
            raise CronError(f"the {name} field has an empty list entry ({raw!r}); {SUPPORTED}")
        m = _ITEM.match(item)
        if m is None:
            raise CronError(
                f"{raw!r} is not supported in the {name} field "
                f"(only `*`, a number, a range `a-b`, a comma list, and `*/n` or `a-b/n`); "
                f"{SUPPORTED}")
        base = m.group("base")
        step = int(m.group("step")) if m.group("step") is not None else None
        if step is not None and step < 1:
            raise CronError(f"the {name} field has a step of {step} in {item!r}; a step is 1 or more")
        if step is not None and base not in ("*",) and "-" not in base:
            # crontab(5) reads a step on a BARE NUMBER as `n-max/n` — `5/2` there means
            # 5,7,9,...,59. Interpreting it as just `5` would be a schedule that quietly
            # runs once an hour for someone who asked for every other minute from five,
            # which is the exact shape of the bug this module exists to remove. Refused
            # rather than guessed: `5-59/2` is the same schedule, written out.
            raise CronError(
                f"a step on a single number ({item!r}) is not supported, because cron reads "
                f"it as {base}-{{max}}/{step}; write the range out, as {base}-{_FIELDS[index][2]}/{step}")
        if base == "*":
            start, end = low, high
            restricted = restricted or step is not None
        elif "-" in base:
            a, _, b = base.partition("-")
            start, end = int(a), int(b)
            if start > end:
                raise CronError(f"the {name} field has a backwards range {item!r} ({start} > {end})")
            restricted = True
        else:
            start = end = int(base)
            restricted = True
        if start < low or end > high:
            raise CronError(
                f"the {name} field accepts {low}-{high}, and {item!r} is outside it; {SUPPORTED}")
        values.update(range(start, end + 1, step or 1))
    if index == _FIELDS.index(("day of week", 0, 7)):
        if _DOW_SUNDAY_ALIAS in values:
            values.discard(_DOW_SUNDAY_ALIAS)
            values.add(0)
    return frozenset(values), restricted


def parse(expression: str) -> Cron:
    """The expression as a matcher, or `CronError` naming why it is not supported."""
    if not isinstance(expression, str) or not expression.strip():
        raise CronError(f"a schedule needs a time; {SUPPORTED}")
    fields: Sequence[str] = expression.split()
    if len(fields) != FIELD_COUNT:
        raise CronError(
            f"{expression!r} has {len(fields)} field(s), and a cron time has exactly "
            f"{FIELD_COUNT} — minute hour day-of-month month day-of-week; {SUPPORTED}")
    parsed = [_parse_field(f, i) for i, f in enumerate(fields)]
    dom_i = _FIELDS.index(("day of month", 1, 31))
    dow_i = _FIELDS.index(("day of week", 0, 7))
    return Cron(
        minutes=parsed[0][0],
        hours=parsed[1][0],
        days_of_month=parsed[dom_i][0],
        months=parsed[_FIELDS.index(("month", 1, 12))][0],
        days_of_week=parsed[dow_i][0],
        dom_restricted=parsed[dom_i][1],
        dow_restricted=parsed[dow_i][1],
    )


def due(expression: str, when: datetime) -> bool:
    """Is this expression due at this minute? The whole question the scheduler asks."""
    try:
        return parse(expression).matches(when)
    except CronError:
        # A stored expression that no longer parses must not make the scheduler loop
        # forever, and must not fire either. `save()` refuses these, so this is only
        # reachable for a schedule.json edited by hand; refusing to fire is the safe side.
        return False