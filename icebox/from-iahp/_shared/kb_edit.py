#!/usr/bin/env python3
"""edit — line-level mutations on docs/TODO.md and docs/EPICS.md.

TWO PROHIBITIONS, and they are the whole of E12.2's risk.

1. NEVER TOUCH THE CLAIM STORE. Moving a card to Doing would make this a second
   claimer, and the atomic mkdir in `skills/claim/claim.sh` is the only thing permitted to
   claim. Nothing here opens that directory; `_shared/test-kb.sh` asserts it by AST.

2. REFUSE A STALE WRITE. 45 worktrees of one repo can all edit docs/TODO.md. We hash
   on load and re-hash before writing; a change underneath is a REFUSAL, never a
   merge and never a clobber. Silent last-writer-wins is the defect found in
   pm-coordination.md on 2026-10-01, and this is the same bug in a different file.

WE MUTATE THE ORIGINAL LINE LIST, never a re-render of a parsed model. Round-tripping
markdown through a parser is how unrelated content gets silently reformatted away --
E12.2 names it as the likely blocker. Every line the user did not touch is written
back byte-for-byte because it is the same string object we read.

A TASK IS A BLOCK, NOT A LINE. `- [ ] **T-AVF — ...**` is followed by indented
continuation lines; moving the heading alone would strand its body under a different
task. A card owns from its own line to the line before the next card.
"""
import hashlib, os, re
import kb_board as B


def digest(path):
    if not os.path.isfile(path):
        return ''
    return hashlib.sha256(open(path, 'rb').read()).hexdigest()


def read_lines(path):
    return open(path, errors='replace').read().split('\n')


class Stale(Exception):
    """The file changed under us. The caller reports and re-reads; it never merges."""


def write_lines(path, lines, expect):
    """Atomic-ish write, guarded by the digest we loaded with."""
    if digest(path) != expect:
        raise Stale(f'{os.path.basename(path)} changed on disk — nothing was written')
    tmp = path + '.kb-tmp'
    with open(tmp, 'w') as fh:
        fh.write('\n'.join(lines))
    os.replace(tmp, path)          # os.replace is atomic within a filesystem
    return digest(path)


def block_bounds(lines, start, is_card):
    """[start, end) — the card's own line plus the continuation lines it owns."""
    end = start + 1
    while end < len(lines) and not is_card(lines[end]):
        end += 1
    # trailing blank lines belong to the gap, not the card
    while end - 1 > start and lines[end - 1].strip() == '':
        end -= 1
    return start, end


def _is_task(ln):
    return B.TASK.match(ln) is not None


def _is_part(ln):
    return B.PART.match(ln) is not None


def siblings(lines, is_card):
    """Every card's [start, end) in file order."""
    starts = [i for i, ln in enumerate(lines) if is_card(ln)]
    return [block_bounds(lines, s, is_card) for s in starts]


def move(lines, line_no, direction, kind):
    """Swap a card's block with its neighbour of the SAME KIND in the SAME FILE.

    Returns (new_lines, new_line_no) or raises ValueError when there is no neighbour.
    Cross-kind moves are refused by the caller: in the combined view a task and an
    epic part sit adjacent on screen while living in different files, and claim.sh
    reads order within docs/TODO.md alone -- so moving a task 'above' a part changes
    nothing it can observe. Silently reordering across a boundary that does not exist
    is the one unacceptable option, because the user would watch the card move and
    conclude the priority changed.
    """
    is_card = _is_task if kind == 'task' else _is_part
    blocks = siblings(lines, is_card)
    idx = next((n for n, (s, _) in enumerate(blocks) if s == line_no), None)
    if idx is None:
        raise ValueError('card not found at that line')
    j = idx - 1 if direction == 'up' else idx + 1
    if j < 0 or j >= len(blocks):
        raise ValueError('already at the end of its list')
    a, b = (blocks[j], blocks[idx]) if direction == 'up' else (blocks[idx], blocks[j])
    (a0, a1), (b0, b1) = a, b
    out = lines[:a0] + lines[b0:b1] + lines[a1:b0] + lines[a0:a1] + lines[b1:]
    new_no = a0 if direction == 'up' else a0 + (b1 - b0) + (b0 - a1)
    return out, new_no


def pin(lines, line_no, kind):
    """Move a card to the TOP of its sibling list. Returns (new_lines, new_line_no).

    A PIN IS A POSITION, NOT A MARKER, and that is the whole decision. `claim.sh` reads
    "Unchecked tasks bearing an id, in file order = priority order", so the top of the
    list IS the highest priority and nothing has to learn a new field. A `**PINNED**`
    marker would be a second representation of priority that the claimer ignores: the
    task would sit visibly pinned and be handed out last, which is the
    report-success-do-nothing failure (`skills/baseline/SKILL.md § A Mechanism That Reports
    Success and Does Nothing`). docs/EPICS.md E12.2 rejected the same shape once already.

    Already at the top is a no-op that returns unchanged lines rather than raising --
    pinning a pinned item is an idempotent request, not an error.
    """
    is_card = _is_task if kind == 'task' else _is_part
    blocks = siblings(lines, is_card)
    idx = next((n for n, (s, _) in enumerate(blocks) if s == line_no), None)
    if idx is None:
        raise ValueError('card not found at that line')
    if idx == 0:
        return lines, line_no
    # BUBBLE WITH move(), do not splice directly. A one-shot lift-and-reinsert was the
    # first implementation and it dropped the blank line between cards: block_bounds
    # excludes trailing blanks, so the block carries no separator and reinserting it at
    # the first sibling's start left `- [ ] T-C` and `- [ ] T-A` adjacent and a stray
    # blank at the end. move() keeps the inter-card gap in place by construction
    # (`lines[a1:b0]` stays between the swapped blocks) and is already calibrated for it.
    # N re-parses is the right price for reusing the tested path.
    for _ in range(idx):
        lines, line_no = move(lines, line_no, 'up', kind)
    return lines, line_no


def set_priority(lines, part_line, value):
    """Set or insert `**Priority:** N` within a part's block. Keeps the relational
    form already in use (`1 (pre-empts E5.4/E5.5)`) — a relation survives renumbering
    where a bare integer does not, so whatever the user types is kept verbatim.

    THE KIND CHECK LIVES HERE, not in the callers, and it used to live only in the
    callers. Both of them had it — the TUI key handler and the CLI verb — and this
    function did not, so it was correct twice by coincidence and wrong for the third
    caller anybody wrote. Called with a TASK line it took `block_bounds` against the
    PART predicate, found no `**Priority:**` in the block, and INSERTED one into the
    task list, then returned normally so `act()` reported *"priority applied"*. A
    mechanism that reports success and does the wrong thing
    (`skills/baseline/SKILL.md § A Mechanism That Reports Success and Does Nothing`).

    A task has no Priority field by design: `skills/claim/claim.sh` reads file ORDER as
    priority order, so a `**Priority:**` field on a task is a second representation
    the claimer ignores — exactly what `docs/e15-server-design.md § 8` refuses for
    pinning.
    """
    if not _is_part(lines[part_line]):
        raise ValueError('priority is a field on epic parts only — a task\'s order IS '
                         'its priority, so use pin or move')
    s, e = block_bounds(lines, part_line, _is_part)
    for i in range(s + 1, e):
        m = B.PRIORITY.match(lines[i])
        if m:
            # `[^·\n]+` is greedy and eats the space before the `·` separator, so
            # m.end() is past it and a naive rebuild produced `3· **Stream:**`. Slice
            # from where the captured value's non-space content actually ends.
            val = m.group(1)
            rest = lines[i][m.start(1) + len(val.rstrip()):]
            lines[i] = f'**Priority:** {value}{rest}'
            return lines, i
    lines.insert(s + 1, f'**Priority:** {value}')
    return lines, s + 1


def delete(lines, line_no, kind):
    is_card = _is_task if kind == 'task' else _is_part
    s, e = block_bounds(lines, line_no, is_card)
    return lines[:s] + lines[e:]


def _line_id(body):
    """The id a task body carries, or '' when the line has none.

    The same shapes `kb_board.py` parses — `kb_board.task_id()`, which is the wrapped pair PLUS
    the bare form. This was `ID_BRACK or ID_BOLD` alone, i.e. STRICTER than the reader: a
    line written `- [ ] T001: fix it` parsed as no id here, so `set_text` took the "a line
    with no id has nothing to keep" branch and happily rewrote the text with the id gone.
    The id is what claim.sh and the board find a card by, so a writer that cannot see an
    id is a writer that erases one it should have protected.

    The id lives IN the body, so a writer that replaces the body can erase it without
    noticing — which is what the two calls below guard.
    """
    return B.task_id(body)


# THE ID WITHOUT ITS WRAPPER, which is the form the user is shown and therefore the form
# they type back. `_shared/kb_core.py`'s edit prompt displays `c.text.replace('**', '')`, so
# a bold card reads as `T-FOO - rest` on screen; demanding `**T-FOO - rest**` in return
# refuses the only value the hint ever offered, and getstr cannot prefill the buffer for them
# to edit in place.
_BARE_BOLD = re.compile(r'^(T-[A-Za-z0-9._-]*)[^A-Za-z0-9]')
_BARE_BRACK = re.compile(r'^(T[0-9]+)(?![0-9])')


def _body_id_any(body):
    """The id a body carries, wrapped OR bare. '' when it carries none."""
    for rx in (B.ID_BRACK, B.ID_BOLD, _BARE_BRACK, _BARE_BOLD):
        m = rx.match(body)
        if m:
            return m.group(1)
    return ''


def _rewrap_like(original_body, new_body):
    """Give `new_body` the wrapper `original_body` used, if it has lost it.

    STYLE IS PRESERVED PER LINE rather than normalised to one shape. No tracked file holds a
    `[T042]` task today, but `kb_board.py` still parses them and `skills/todo/SKILL.md` still documents
    that form for new tasks, so rewriting one into bold on an unrelated text edit would change
    a line the user did not ask to change.

    THE BRACKET BRANCH MUST PUT THE BRACKETS BACK. Returning `new_body` untouched here assumed
    a bracket id carries no wrapper, which is wrong -- the brackets ARE the wrapper. A card
    `[T4] rest` edited to the bare `T4 rest` would then be accepted (the id is present) and
    written without brackets, leaving a line neither `ID_BRACK` nor `ID_BOLD` parses: the card
    stops being findable or claimable, which is the id loss this whole guard exists to prevent.

    AND NOTHING IS STRIPPED FROM THE TYPED TEXT. `rstrip('*')` before wrapping silently ate a
    title that legitimately ends in an asterisk (`T-FOO - see footnote*`).
    """
    if B.ID_BRACK.match(original_body):
        if new_body.startswith('['):
            return new_body
        m = _BARE_BRACK.match(new_body)
        return '[%s]%s' % (m.group(1), new_body[m.end(1):]) if m else new_body
    if B.ID_BOLD.match(original_body):
        if not new_body.startswith('**'):
            return '**%s**' % new_body
        # Opened and never closed: close it rather than leaving a dangling marker in the file.
        if not new_body.endswith('**') or len(new_body) < 4:
            return new_body + '**'
    return new_body


def set_text(lines, line_no, new_body, kind):
    """Replace only the card's own line, never its continuation lines.

    A task id lives in the line (`**T-FOO — ...**` or `[T042] ...`). Passing
    plain text used to erase it and return normally, so the card could no
    longer be claimed or found. Refuse that. A line with no id has nothing
    to keep. A part id sits in the `###` prefix, which this function keeps.
    """
    if kind == 'task':
        m = B.TASK.match(lines[line_no])
        if not m:
            raise ValueError('not a task line')
        cid = _line_id(m.group(3))
        if cid:
            # Accepted bare, because bare is what the prompt shows. Only a body carrying a
            # DIFFERENT id is refused -- that is a rename, and renaming a task out from under
            # a claim is how a claimed task becomes unfindable.
            got = _body_id_any(new_body)
            if got != cid:
                raise ValueError(
                    f'refused: new text drops the id {cid} — the id lives in the '
                    f'line, so keep it at the front')
            new_body = _rewrap_like(m.group(3), new_body)
        lines[line_no] = f'{m.group(1)}- [{m.group(2)}] {new_body}'
    else:
        m = B.PART.match(lines[line_no])
        if not m:
            raise ValueError('not a part heading')
        lines[line_no] = f'### {m.group(1)} — {new_body}'
    return lines


def toggle(lines, line_no):
    m = B.TASK.match(lines[line_no])
    if not m:
        raise ValueError('not a task line')
    mark = ' ' if m.group(2).lower() == 'x' else 'x'
    lines[line_no] = f'{m.group(1)}- [{mark}] {m.group(3)}'
    return lines


def owned_lines(path, line_no, kind):
    """The card's own line plus the continuation lines it owns — READ-ONLY.

    THE SAME ANSWER `delete` AND `move` USE, deliberately. E16.4's detail pane has to say
    which lines belong to the selected card, and that question already has exactly one
    implementation here (`block_bounds`). A second one would drift, and the two would
    disagree about what a delete is about to remove — which is the worst possible place
    for two opinions.
    """
    lines = read_lines(path)
    if not (0 <= line_no < len(lines)):
        return []
    s, e = block_bounds(lines, line_no, _is_task if kind == 'task' else _is_part)
    return lines[s:e]
