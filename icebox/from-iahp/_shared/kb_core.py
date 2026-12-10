#!/usr/bin/env python3
"""kb_core — the board's lane, badge, layout and mutation core, over docs/EPICS.md,
docs/TODO.md and the claim store.

See also:
  _shared/kb_board.py - parses docs/TODO.md, docs/EPICS.md and the claim store into cards.
  _shared/kb_edit.py  - the line-level mutations, and `owned_lines()` behind a card's
                        continuation lines.
  server_board.py (in the minion-watch repo (~/src/minion-watch)) - the console's Board panel and the HTTP board route; imports this
                module directly and reuses visible()/badges()/layout()/act()/act_move()/
                act_pin()/act_toggle() unchanged rather than re-deriving them
                (T-KB-TWO-FRONT-ENDS: one core, so a change here changes the HTTP surface
                too, which is the reason it lives in the server's own directory).

LIVES IN `_shared/` BECAUSE THE SERVER OWNS IT. This used to be `kb/kb.py`, the core behind
a terminal CLI, and `kb/` was not a package — `docs/e15-server-design.md § 2` records the
flat sys.path-insertion constraint that forced, and the server had to import a CLI's private
directory to reach its own board. The core outlived the CLI; so the directory went, and this
one moved (2026-10-15, in two commits: the move, then the retirement).

THE TERMINAL FRONT-ENDS ARE BOTH GONE, in two steps. The interactive curses board was retired
first (T-KB-TWO-FRONT-ENDS, 2026-10-11): the console's Board panel already covered every verb
it offered except `pin`/`add`, and neither was a real gap — `pin` is repeated move-up, and
`add` was deliberately never a board verb, because creation is `/todo`'s job and a raw text
box would skip the distillation step. Then the one-shot `kb` CLI went with `kb/` itself
(2026-10-15), leaving the console's Board panel and this library as one front end and one
core. **So this module is now a LIBRARY, not a program.** It has no `__main__`, no
`argparse` and no `print()`: every line it runs is reached through `server_board.py` in the minion-watch repo (~/src/minion-watch),
which is what makes `visible()`/`badges()`/`layout()` the one place a card's lane is decided
rather than one of several. What the CLI used to print survives here as the return values
`act*` hand back — the `REFUSED ...` prefix, `already at the end of its list`, `appears 2
times` — because the HTTP route renders those strings verbatim.

TWO PROHIBITIONS (E12.2), enforced in `_shared/kb_edit.py` and asserted by
`_shared/test-edit.sh`: the board never touches the claim store — the mkdir in
`skills/claim/claim.sh` is the only thing permitted to claim — and it REFUSES a stale write rather
than merging or clobbering.
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kb_board as B
import kb_edit as E

LANES = ('backlog', 'doing', 'done')
NO_ID = '(no id)'

MIN_TEXT = 4        # the least text worth keeping beside an id — below it, drop the suffix
TEXT_FOR_PAD = 20   # show() widens past the id floor by this much, so titles get room


def visible(view, tasks, parts):
    if view == 'todos':  return list(tasks)
    if view == 'epics':  return list(parts)
    return list(tasks) + list(parts)


def badges(cards):
    """Pure: the priority badge each card displays, keyed by (path, line).

    A TASK'S BADGE IS ITS RANK, and the rank is a claim about what `skills/claim/claim.sh next`
    will hand out — not a number this board invents. claim.sh reads *"unchecked tasks
    bearing an id, in file order = priority order"*, so rank is the position in exactly
    that list and a pinned task reads 1. That is also the number `act_move()`/`act_pin()`
    change,
    which is the point: showing that a card moved without showing what rank it reached
    would leave the board's own editing verb with no visible subject
    (`skills/baseline/SKILL.md § A Mechanism That Reports Success and Does Nothing`).

    AN EPIC PART GETS ITS `**Priority:**` FIELD AND NO RANK, because its order inside
    docs/EPICS.md is read by no script — a rank there would be a number with no referent.
    The `P` prefix is also the no-colour channel for kind: a bare number is a task, `P<n>`
    is a part, true with or without colour.

    Done cards carry no badge at all. A completed task has no position in claim order, and
    the width it would spend is width the DONE lane needs for its ids.
    """
    out = {}
    # `claim_id(c.text)`, NOT `c.cid`. The badge is a claim about what claim.sh will hand
    # out, so it is keyed on the id claim.sh can actually read — a card whose line carries
    # only a BARE id is still a real, clickable card (board.py `_identify` gave it one) and
    # still gets no rank, because ranking it would print a position the claimer cannot
    # honour. Keying this on `c.cid` instead would have handed a rank to every id-less
    # line in the file, which is the "reports success and does nothing" shape.
    opens = sorted((c for c in cards
                    if c.kind == 'task' and c.lane != 'done' and B.claim_id(c.text)),
                   key=lambda c: (c.path, c.line))
    for n, c in enumerate(opens, 1):
        out[(c.path, c.line)] = str(n)
    for c in cards:
        if c.kind == 'part' and c.lane != 'done' and c.priority:
            out[(c.path, c.line)] = 'P' + c.priority.split()[0].strip('·,').strip()
    return out


def widths(cards, badge, lane):
    """Pure: (id column width, badge column width) for one lane.

    THE LANE HAS THE WHOLE WIDTH — one list is shown at a time (`show()` stacks all
    three), so there is nothing to allocate between lanes. What this returns is the two
    field widths a card line is laid out from, which `label()` and `id_floor()` both need
    and neither should re-derive.
    """
    col = [c for c in cards if c.lane == lane]
    idw = max((len(c.cid or NO_ID) for c in col), default=len(NO_ID))
    bw = max((len(badge.get((c.path, c.line), '')) for c in col), default=0)
    return idw, bw


def id_cols(tag, bw):
    """Columns a card line spends before its title: held glyph, badge column, the whole id.

    ONE SUM, so a second copy of the arithmetic cannot drift from this one — the id is what
    `id_floor()` protects and the one thing `label()` never truncates.
    """
    return 1 + (bw + 1 if bw else 0) + len(tag)


def id_floor(cards, badge, lane):
    """The narrowest WIDTH that carries every id in this lane in full. 0 for an empty lane.

    THE FLOOR IS THE LONGEST ID PRESENT, NEVER A CONSTANT. This repo's longest id is 27
    characters; a repo carrying a 40-character id would need more room. `show()` never
    refuses on this — stdout is not a fixed width — it widens past the floor instead
    (see `show()`); this function is the one answer both callers share.
    """
    col = [c for c in cards if c.lane == lane]
    if not col:
        return 0                            # nothing to cut; `(empty)` is the whole list
    _idw, bw = widths(cards, badge, lane)
    return max(id_cols(c.cid or NO_ID, bw) for c in col) + 2


def layout(cards, view, lane, cursor, height, rows=None):
    """Pure: (full column, the page rows carry, top offset, clamped cursor) for one lane.

    Kept terminal-shaped (`height`, `cursor`) because `server_board.py` (in the minion-watch repo (~/src/minion-watch)) and
    `show()` both call it the same way the retired interactive board did — a renderer
    asking for a page is a renderer asking for a page, whether it draws cells or returns
    JSON.
    """
    col = [c for c in cards if c.lane == lane]
    rows = max(1, rows if rows is not None else height - 6)
    top = 0
    if col:
        cursor = max(0, min(cursor, len(col) - 1))
        if cursor >= rows:
            top = cursor - rows + 1
    return col, col[top:top + rows], top, cursor


def label(c, width, badge='', idw=0, bw=0):
    """A card's one line.

    A task's body already begins with its bold id, so this strips it before building the
    line — otherwise the id prints twice (`T-ONE T-ONE — first task.`).

    THE ID IS WHAT NEVER GIVES WAY. Width is spent in this order: held glyph, badge, the
    whole id, then as much text as is left. `idw` pads the id into an aligned column while
    there is room to spare and is dropped when there is not, because an aligned column of
    ids with four characters of title each is a worse board than a ragged one with twenty.

    SO `width` IS THE TITLE'S BUDGET AND NOT THE ID'S, and the return may be wider than it:
    `tag in label(...)` holds at EVERY width.
    """
    tag = c.cid or NO_ID
    txt = c.text.replace('**', '').strip()
    if c.cid and txt.startswith(c.cid):                 # drop the repeated id
        txt = txt[len(c.cid):].lstrip('—- :').strip()
    held = '@' if c.holder else ' '
    field = f'{badge:>{bw}} ' if bw else ''
    head = f'{held}{field}{tag.ljust(max(idw, len(tag)))} '
    room = width - len(head)
    if room <= 0:
        # THE ID IS NOT PART OF THE BUDGET. Truncating it as a last resort (`head[:width]`)
        # would let two tasks whose ids share a long prefix render as the SAME string at a
        # narrow width, with nothing on screen marking either as cut. `width` is a budget
        # for the TITLE, so this returns the whole prefix even when that is wider than
        # `width` — which makes `tag in label(...)` an invariant at every width.
        return head
    extra = ''
    if c.holder and len(f' <{c.holder}>') + MIN_TEXT <= room:
        extra = f' <{c.holder}>'
    return (head + txt[:room - len(extra)] + extra)[:width]


def find_card(cards, cid):
    """A card by its id, or a ValueError naming what was there instead.

    Case-insensitive and exact: a prefix match would make a pin of `T-A` ambiguous the
    moment `T-AVF` exists, and silently acting on the wrong card is worse than refusing.

    MATCHES ON EITHER IDENTITY. `kb_board.py` mints a positional `cid` for a line that wrote
    no id, or wrote an id twice, so the id the operator READS off the board may be that
    one rather than the written id — and a `complete` on `TODO.md:12` has to reach that
    card. The
    written `raw_id` is matched too, and that is what keeps a write on a duplicate id a
    REFUSAL: two cards carry `T001`, so pinning `T001` still raises "appears 2 times"
    instead of quietly picking one, while each positional identity resolves to exactly the
    card the operator clicked.
    """
    q = (cid or '').lower()
    hit = [c for c in cards if q in ((c.cid or '').lower(), (c.raw_id or '').lower())]
    if len(hit) == 1:
        return hit[0]
    if not hit:
        known = ', '.join(sorted(c.cid for c in cards if c.cid)[:8])
        raise ValueError(f'no card with id {cid!r}. First few ids: {known}')
    raise ValueError(f'{cid!r} appears {len(hit)} times — fix the duplicate id first')


def show(cards, width=100):
    """All three lists as plain text, stacked.

    SHARES visible()/layout()/label()/badges() with `server_board.py` (in the minion-watch repo (~/src/minion-watch)) rather than
    re-deriving them. So the rank printed here is the rank the console's Board panel shows,
    and both are the position claim.sh reads — two renderings, one answer.
    """
    out = []
    badge = badges(cards)
    for lane in LANES:
        col, _rows, _top, _cur = layout(cards, 'combined', lane, 0, 10 ** 6)
        idw, bw = widths(cards, badge, lane)
        # THE SAME FLOOR, MET BY WIDENING RATHER THAN BY REFUSING, and the asymmetry is the
        # point: stdout is not 80 columns wide. A pager or an editor wraps a long line
        # without losing a character of it, so there is nothing here to protect the id
        # from and no screen to put a refusal on.
        w = max(width, id_floor(cards, badge, lane) + TEXT_FOR_PAD)
        out.append(f'{lane.upper()}  ({len(col)})')
        for c in col:
            out.append(f'  {label(c, w - 2, badge.get((c.path, c.line), ""), idw, bw)}')
        out.append('')
    return '\n'.join(out).rstrip() + '\n'


def _path(repo, card):
    return card.path


def _as_parsed(repo, seen, path):
    """The digest from when these cards were parsed — not from a moment ago."""
    rel = os.path.relpath(path, repo)
    return seen.get(rel, E.digest(path))


def act_move(repo, card, direction, view, seen):
    """u/d may only reorder within one file's list.

    In the combined view a task and an epic part sit adjacent while living in different
    files, and claim.sh reads order within docs/TODO.md alone — so moving a task 'above' a
    part changes nothing it can observe. Refusing and saying why is the only honest option:
    the caller would otherwise see the card move and conclude the priority changed.
    """
    path = _path(repo, card)
    d = _as_parsed(repo, seen, path)
    # CHECK STALENESS FIRST. A peer inserting a line above the cursor shifts card.line, so
    # without this check `E.move()` raises "card not found at that line" — the wrong cause
    # reaches the caller, with a combined-view hint attached to an error that has nothing to
    # do with the view. The file is never corrupted; explaining itself wrongly is its own
    # defect.
    if E.digest(path) != d:
        return f'REFUSED — {os.path.basename(path)} changed on disk. Reload and retry.'
    try:
        lines = E.read_lines(path)
        out, _ = E.move(lines, card.line, direction, card.kind)
        E.write_lines(path, out, d)
        return f'moved {card.cid or "item"} {direction}'
    except E.Stale as e:
        return f'REFUSED — {e}. Reload and retry.'
    except ValueError as e:
        # The combined-view hint belongs ONLY to the no-neighbour case, which is the one
        # a cross-kind move produces.
        if view == 'combined' and 'end of its list' in str(e):
            return f'{e} — in combined view u/d steps past its own kind only'
        return str(e)


def act(repo, card, what, value=None, seen=None):
    path = _path(repo, card)
    d = _as_parsed(repo, seen or {}, path)
    if E.digest(path) != d:
        return f'REFUSED — {os.path.basename(path)} changed on disk. Reload and retry.'
    try:
        lines = E.read_lines(path)
        if what == 'delete':
            lines = E.delete(lines, card.line, card.kind)
        elif what == 'priority':
            lines, _ = E.set_priority(lines, card.line, value)
        elif what == 'text':
            lines = E.set_text(lines, card.line, value, card.kind)
        E.write_lines(path, lines, d)
        return f'{what} applied to {card.cid or "item"}'
    except E.Stale as e:
        return f'REFUSED — {e}. Reload and retry.'
    except ValueError as e:
        # A writer refusal (`set_text` dropping an id, `set_priority` on a
        # task) must read as a refusal to every caller, including the HTTP
        # route, which treats a normal return as success.
        return f'REFUSED — {e}'


def act_pin(repo, card, seen=None):
    """Pin = move to the top of its own list. Same staleness contract as act_move,
    and the same reason: `claim.sh` reads file order, so the top of the list is the
    highest priority and no marker is involved (`_shared/kb_edit.py` pin)."""
    path = _path(repo, card)
    d = _as_parsed(repo, seen or {}, path)
    if E.digest(path) != d:
        return f'REFUSED — {os.path.basename(path)} changed on disk. Reload and retry.'
    try:
        lines = E.read_lines(path)
        out, _ = E.pin(lines, card.line, card.kind)
        if out == lines:
            return f'{card.cid or "item"} is already at the top'
        E.write_lines(path, out, d)
        return f'pinned {card.cid or "item"} to the top of {os.path.basename(path)}'
    except E.Stale as e:
        return f'REFUSED — {e}. Reload and retry.'
    except ValueError as e:
        return str(e)


def act_toggle(repo, card, seen=None):
    path = _path(repo, card)
    d = _as_parsed(repo, seen or {}, path)
    if E.digest(path) != d:
        return f'REFUSED — {os.path.basename(path)} changed on disk. Reload and retry.'
    try:
        lines = E.read_lines(path)
        E.write_lines(path, E.toggle(lines, card.line), d)
        return f'toggled {card.cid or "item"}'
    except E.Stale as e:
        return f'REFUSED — {e}. Reload and retry.'
    except ValueError as e:
        return str(e)
