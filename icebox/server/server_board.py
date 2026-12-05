#!/usr/bin/env python3
"""server_board — the pure-logic half of E15.2: render the kanban board for a
named project and route its five mutations (priority, text, removal,
completion, reorder) through `_shared/kb_board.py` and `_shared/kb_edit.py`,
UNCHANGED.

THE CENTRAL RULE THIS MODULE EXISTS TO HOLD: this calls the board core's functions,
it never re-derives what they answer. `_shared/kb_core.py`'s `visible()`,
`badges()` and `layout()` are the ONE place a card's lane is decided -- `show()` and
anything built here must report the same lane for every card, by construction rather
than by agreement. A second layout implementation that happens
to agree today is the defect this part names as its own likely blocker.

Writes land in `docs/TODO.md` and `docs/EPICS.md`, through `_shared/kb_core.py`'s own
`act()` / `act_move()` / `act_toggle()` -- which already refuse a stale write
(via `_shared/kb_edit.py`'s digest guard) and already carry a card's continuation
lines with it. This module writes no file itself, and every mutation's
return value is the core's OWN message string, `REFUSED ...` prefix included on a
stale write -- passed through rather than re-wrapped in a second convention.

See also:
  _shared/kb_board.py - parses docs/TODO.md, docs/EPICS.md and the claim store into
                Card objects; reused unchanged, never reimplemented.
  _shared/kb_core.py  - visible()/badges()/layout() decide lane and display; act() /
                act_move() / act_toggle() are the five mutations' actual
                writers, reused unchanged. Both it and board.py used to live in
                `kb/` beside a terminal CLI; they are here because the SERVER OWNS
                the core, not the CLI.
  _shared/kb_edit.py  - the digest()/Stale/os.replace contract kb_core.py's act*
                functions already apply; this module never touches it directly.
  docs/e15-server-design.md § 2 - the flat sys.path-insertion constraint this
                module is bound by (`_shared/` is not a package).
"""
import os
import sys

_SHARED_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "_shared")
if _SHARED_DIR not in sys.path:
    sys.path.insert(0, _SHARED_DIR)
import kb_board as B    # noqa: E402
import kb_edit as E     # noqa: E402
import kb_core as K     # noqa: E402


def _seen(repo):
    """The digest-at-parse-time map, computed fresh -- the ONE place
    staleness is decided, never re-derived by each caller. Reading it fresh
    on every call (never cached on this module) is what makes the staleness
    guard meaningful: a wrapper that cached `seen` across calls would defeat
    kb_edit.py's own refusal by construction, not by bug.

    THE RETIRED `kb` CLI COMPUTED THIS MAP TOO, once, in a one-shot
    invocation it could not have gone stale inside. That is exactly why this
    module must not inherit the habit: an HTTP board can hold a card across a
    browser session, and the window between its read and its write is real."""
    return {f: E.digest(os.path.join(repo, f)) for f in ("docs/TODO.md", "docs/EPICS.md")}


def _resolve(repo, cid, view="combined"):
    """Fresh cards and the matching digest map, then the one named card --
    the same sequence the board core itself performs. Raises ValueError
    (from kb_core.find_card) if `cid` does not resolve to exactly one card.
    """
    abs_repo, tasks, parts, held, unparsed = B.load(repo)
    seen = _seen(abs_repo)
    cards = K.visible(view, tasks, parts)
    card = K.find_card(cards, cid)
    return abs_repo, card, seen


def render(repo, view="combined"):
    """The board for `repo`, as data -- composed from the core's own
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
    anyone who has not read `_shared/kb_board.py`'s `_identify()` — and the write on that same
    raw `T001` is refused precisely BECAUSE two cards carry it, so the board already
    treats the collision as real while rendering it as unremarkable. A panel cannot mark
    a row from `id` alone, and re-deriving the rule in TypeScript would be a second
    answer to a question the parser has already answered (see `minion-watch/server/server_board.py`'s
    own module rule about not re-deriving the core's). `collides_with` is `[]` on a card whose
    id is unique and on a line that wrote none, so a panel branches on emptiness rather
    than on parsing the id.
    """
    abs_repo, tasks, parts, held, unparsed = B.load(repo)
    cards = K.visible(view, tasks, parts)
    badge = K.badges(cards)
    lanes = {}
    for lane in K.LANES:
        # Same call shape as kb_core.py's own show(): view is passed as 'combined'
        # because layout() filters by `lane` alone -- cards are already
        # narrowed to the requested view by visible() above, matching kb_core.py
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
                # the core's own answer, copied not computed: `kb_board.py` `_identify()` is
                # the single place that knows which cards share a written id.
                "raw_id": c.raw_id,
                "collides_with": list(c.collides_with),
            }
            for c in col
        ]
    return {"repo": abs_repo, "view": view, "lanes": lanes, "unparsed": len(unparsed)}


def set_priority(repo, cid, value):
    """An epic part's `**Priority:**` field, via `K.act(..., 'priority', ...)`.

    The kind check lives in `kb_edit.py` `set_priority()`, which raises on a
    task line. This caller still checks first so the HTTP path returns the
    same sentence the CLI prints. The message is copied from `kb_core.py`'s
    `prio` verb.

    Returns the core's own message string, including a `REFUSED ...` prefix on a
    stale write.

    AND ON THIS ONE, which is composed here rather than by kb. A refusal over HTTP is a 200
    whose message begins `REFUSED` -- that prefix is the only thing that distinguishes a
    declined write from a completed one, because the status code is 200 either way. Without it
    the console rendered this refusal as an ordinary status sentence: the write did not happen,
    nothing on screen said so in the page's own vocabulary, and the card kept no sign of it.
    A terminal prints the bare sentence because a human reading a terminal has the context;
    a client parsing a string does not.
    """
    abs_repo, card, seen = _resolve(repo, cid)
    if card.kind != "part":
        return "REFUSED priority is a field on epics only — for a task, u/d IS its priority"
    return K.act(abs_repo, card, "priority", value, seen)


def set_text(repo, cid, value):
    """A card's own line, via `K.act(..., 'text', ...)`. Returns the core's own
    message string.
    """
    abs_repo, card, seen = _resolve(repo, cid)
    return K.act(abs_repo, card, "text", value, seen)


def remove(repo, cid):
    """A card and the continuation lines it owns, via
    `K.act(..., 'delete', ...)`. Returns the core's own message string.
    """
    abs_repo, card, seen = _resolve(repo, cid)
    return K.act(abs_repo, card, "delete", None, seen)


def complete(repo, cid):
    """Toggle a task's checkbox, via `K.act_toggle()`. Returns the core's own
    message string.
    """
    abs_repo, card, seen = _resolve(repo, cid)
    return K.act_toggle(abs_repo, card, seen)


def reorder(repo, cid, direction, view="combined"):
    """Move a card up or down within its own file and kind, via
    `K.act_move()`. Returns the core's own message string, including the
    combined-view cross-kind-move hint it already produces.
    """
    abs_repo, card, seen = _resolve(repo, cid, view)
    return K.act_move(abs_repo, card, direction, view, seen)
