#!/usr/bin/env python3
"""server_board — the pure-logic half of E15.2: render the kanban board for a
named project and route its five mutations (priority, text, removal,
completion, reorder) through `kb/board.py` and `kb/edit.py`, UNCHANGED.

THE CENTRAL RULE THIS MODULE EXISTS TO HOLD: this calls `kb`'s functions, it
never re-derives what they answer. `kb/kb.py`'s `visible()`, `badges()` and
`layout()` are the ONE place a card's lane is decided -- `kb --show` and
anything built here must report the same lane for every card, by construction
rather than by agreement. A second layout implementation that happens to
agree today is the defect this part names as its own likely blocker.

Writes land in `docs/TODO.md` and `docs/EPICS.md`, through `kb/kb.py`'s own
`act()` / `act_move()` / `act_toggle()` -- which already refuse a stale write
(via `kb/edit.py`'s digest guard) and already carry a card's continuation
lines with it. This module writes no file itself, and every mutation's
return value is `kb`'s OWN message string, `REFUSED ...` prefix included on a
stale write -- passed through rather than re-wrapped in a second convention.

See also:
  kb/board.py - parses docs/TODO.md, docs/EPICS.md and the claim store into
                Card objects; reused unchanged, never reimplemented.
  kb/kb.py    - visible()/badges()/layout() decide lane and display; act() /
                act_move() / act_toggle() are the five mutations' actual
                writers, reused unchanged. The interactive terminal board
                (T-KB-TWO-FRONT-ENDS) is gone; this module never depended on
                it -- it always called the library functions directly.
  kb/edit.py  - the digest()/Stale/os.replace contract kb.py's act* functions
                already apply; this module never touches it directly.
  docs/e15-server-design.md § 2 - the flat sys.path-insertion constraint this
                module is bound by (`kb/` is not a package).
"""
import os
import sys

_KB_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "kb")
if _KB_DIR not in sys.path:
    sys.path.insert(0, _KB_DIR)
import board as B    # noqa: E402
import edit as E      # noqa: E402
import kb as K         # noqa: E402


def _seen(repo):
    """The digest-at-parse-time map kb.py's own cli()/reload_all() compute --
    the ONE place staleness is decided, never re-derived here. Reading it
    fresh on every call (never cached on this module) is what makes the
    staleness guard meaningful: a wrapper that cached `seen` across calls
    would defeat kb/edit.py's own refusal by construction, not by bug."""
    return {f: E.digest(os.path.join(repo, f)) for f in ("docs/TODO.md", "docs/EPICS.md")}


def _resolve(repo, cid, view="combined"):
    """Fresh cards and the matching digest map, then the one named card --
    same sequence kb.py's own cli() uses. Raises ValueError (from
    kb.find_card) if `cid` does not resolve to exactly one card.
    """
    abs_repo, tasks, parts, held, unparsed = B.load(repo)
    seen = _seen(abs_repo)
    cards = K.visible(view, tasks, parts)
    card = K.find_card(cards, cid)
    return abs_repo, card, seen


def render(repo, view="combined"):
    """The board for `repo`, as data -- composed from `kb`'s own
    `visible()`/`badges()`/`layout()`, never re-deriving which lane a card is
    in or what its badge/priority reads.

    Returns {'repo': <resolved repo path>, 'view': view,
             'lanes': {lane: [<card dict>, ...] for each of kb.LANES},
             'unparsed': <count of unparsed epic headings>}
    card dict: id, kind, lane, text, priority (the badge string, '' if none),
               holder, since, path (repo-relative), line (0-indexed),
               raw_id (what the LINE wrote), collides_with (the sibling cards
               carrying the same raw_id).

    THE LAST TWO ARE THE AMBIGUITY, CARRIED AS DATA (T-SWEEP-13). `id` for a colliding
    line is a positional `T001@TODO.md:12`, which reads as an ordinary qualified id to
    anyone who has not read `kb/board.py`'s `_identify()` — and the write on that same
    raw `T001` is refused precisely BECAUSE two cards carry it, so the board already
    treats the collision as real while rendering it as unremarkable. A panel cannot mark
    a row from `id` alone, and re-deriving the rule in TypeScript would be a second
    answer to a question the parser has already answered (see `_shared/server_board.py`'s
    own module rule about not re-deriving kb's). `collides_with` is `[]` on a card whose
    id is unique and on a line that wrote none, so a panel branches on emptiness rather
    than on parsing the id.
    """
    abs_repo, tasks, parts, held, unparsed = B.load(repo)
    cards = K.visible(view, tasks, parts)
    badge = K.badges(cards)
    lanes = {}
    for lane in K.LANES:
        # Same call shape as kb.py's own show(): view is passed as 'combined'
        # because layout() filters by `lane` alone -- cards are already
        # narrowed to the requested view by visible() above, matching kb.py
        # exactly rather than re-deriving a reason to pass something else.
        col, _page, _top, _cur = K.layout(cards, "combined", lane, 0, 10 ** 6)
        lanes[lane] = [
            {
                "id": c.cid,
                "kind": c.kind,
                "lane": c.lane,
                "text": c.text,
                "priority": badge.get((c.path, c.line), ""),
                "holder": c.holder,
                "since": c.since,
                "path": os.path.relpath(c.path, abs_repo),
                "line": c.line,
                # kb's own answer, copied not computed: `kb/board.py` `_identify()` is
                # the single place that knows which cards share a written id.
                "raw_id": c.raw_id,
                "collides_with": list(c.collides_with),
            }
            for c in col
        ]
    return {"repo": abs_repo, "view": view, "lanes": lanes, "unparsed": len(unparsed)}


def set_priority(repo, cid, value):
    """An epic part's `**Priority:**` field, via `kb.act(..., 'priority', ...)`.

    The kind check lives in `kb/edit.py` `set_priority()`, which raises on a
    task line. This caller still checks first so the HTTP path returns the
    same sentence the CLI prints. The message is copied from `kb/kb.py`'s
    `prio` verb.

    Returns kb's own message string, including a `REFUSED ...` prefix on a
    stale write.

    AND ON THIS ONE, which is composed here rather than by kb. A refusal over HTTP is a 200
    whose message begins `REFUSED` -- that prefix is the only thing that distinguishes a
    declined write from a completed one, because the status code is 200 either way. Without it
    the console rendered this refusal as an ordinary status sentence: the write did not happen,
    nothing on screen said so in the page's own vocabulary, and the card kept no sign of it.
    kb's terminal prints the bare sentence because a human reading a terminal has the context;
    a client parsing a string does not.
    """
    abs_repo, card, seen = _resolve(repo, cid)
    if card.kind != "part":
        return "REFUSED priority is a field on epics only — for a task, u/d IS its priority"
    return K.act(abs_repo, card, "priority", value, seen)


def set_text(repo, cid, value):
    """A card's own line, via `kb.act(..., 'text', ...)`. Returns kb's own
    message string.
    """
    abs_repo, card, seen = _resolve(repo, cid)
    return K.act(abs_repo, card, "text", value, seen)


def remove(repo, cid):
    """A card and the continuation lines it owns, via
    `kb.act(..., 'delete', ...)`. Returns kb's own message string.
    """
    abs_repo, card, seen = _resolve(repo, cid)
    return K.act(abs_repo, card, "delete", None, seen)


def complete(repo, cid):
    """Toggle a task's checkbox, via `kb.act_toggle()`. Returns kb's own
    message string.
    """
    abs_repo, card, seen = _resolve(repo, cid)
    return K.act_toggle(abs_repo, card, seen)


def reorder(repo, cid, direction, view="combined"):
    """Move a card up or down within its own file and kind, via
    `kb.act_move()`. Returns kb's own message string, including the
    combined-view cross-kind-move hint it already produces.
    """
    abs_repo, card, seen = _resolve(repo, cid, view)
    return K.act_move(abs_repo, card, direction, view, seen)
