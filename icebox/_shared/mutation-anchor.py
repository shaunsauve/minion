#!/usr/bin/env python3
"""mutation-anchor — a mutation target that survives a refactor.

THE DEFECT THIS EXISTS TO FIX. `iahp-desktop/tests/test-console-daemon-forget.sh` proves its own
guards by mutating a COPY of `iahp-desktop/server/server_daemons.py`: two of its three mutations
replaced a block of literal prose, and a commit rewrote that file — 233 lines changed —
and moved the text. The suite then correctly refused to report a mutation it had not
applied ("the mutation text appears 0 times"), which is the right behaviour and still a
red suite. The problem is the TARGET, not the refusal.

WHY A LITERAL BLOCK OF PROSE IS THE WRONG TARGET. A mutation anchored on a run of source
text is anchored on three things at once: the exact indentation, the exact wording, and the
exact position of that wording in the file. A refactor changes at least one of them, and
the red-proof then stops proving anything while looking exactly as healthy as before.

WHAT IS ANCHORED HERE INSTEAD, AND WHY IT SURVIVES.

  1. THE FUNCTION NAME. `forget` and `view` are the module's API — the route calls
     `daemons.forget(...)` — so a refactor that renames them renames the public contract,
     and the mutation should be re-pointed on purpose rather than by accident.

  2. THE BEHAVIOUR, as a SHAPE IN THE SYNTAX TREE, not as a run of characters:
       - "the statement that deletes a key from the `daemons` record" — a `del` of a
         subscript whose chain mentions the literal key "daemons";
       - "the branch that refuses a live process" — an `if` whose test calls `_pid_alive`;
       - "the loop that turns orphan records into rows" — a `for` whose body calls
         `_orphan_row`.
     These survive reindentation (the change that broke the old targets), the rewording of
     any message, the introduction of a helper, and the change of the state-write
     mechanism from `_write_state` to `_update_state` — all four of which happened.

WHAT IT DOES NOT SURVIVE, AND WHAT HAPPENS THEN. A rename of `_pid_alive` or
`_orphan_row`, or a rewrite of what "forget" means. Those are semantic changes, and a
mutation anchored on semantics has to be re-aimed when the semantics move. The engine
REFUSES LOUDLY when it cannot find its anchor — a specific message naming the function,
the anchor kind and the number of candidates, and exit 2 — so the failure is "this
red-proof could not run" and never "this red-proof passed". A mutation that no longer
applies is better than a mutation that applies and does nothing; a mutation that applies
and does nothing is WORSE, and refusing is how that is prevented.

THE THREE MUTATIONS, AND WHAT EACH ONE BREAKS.

  forget-keeps-record     `forget()` returns without deleting the record. The row
                          disappears and the page says forgotten, while `start()` still
                          counts the port as taken and the next daemon is allocated
                          somewhere else. Green afterwards would mean the suite cannot
                          see a released port that never went back into the pool.
  forget-ignores-running  the liveness refusal in `forget()` is neutered, so forgetting
                          a live daemon drops the only handle this server has on a pid it
                          started. Green afterwards would mean the suite cannot see an
                          orphaned process.
  gone-rows-hidden        `view()` stops listing a record whose recipe is gone, so the
                          row the operator needs in order to press forget at all vanishes
                          with the port it is holding. Green afterwards would mean the
                          suite cannot see the flow being unreachable.

EXIT CODES: 0 applied · 2 refused (the anchor was not found, was ambiguous, or the
mutated file does not parse). Never a silent success.
"""

from __future__ import annotations

import ast
import sys
from typing import Callable, Dict, List, Optional, Tuple

MUTATION_NOT_FOUND = 2


class MutationError(Exception):
    """A mutation that could not be applied. The message says exactly why."""


# ---------------------------------------------------------------------------
# The anchors
# ---------------------------------------------------------------------------

def _mentions_dict_key(node: ast.AST, key: str) -> bool:
    """Does this expression index something under the literal key `key`?

    `data["daemons"][key]` is a subscript of a subscript; the inner one carries the
    constant "daemons" and the outer one carries the variable key. Looking for the
    constant ANYWHERE in the chain is what makes the anchor independent of the variable
    that holds the record, and of the variable that holds the key.
    """
    for sub in ast.walk(node):
        if (isinstance(sub, ast.Subscript)
                and isinstance(sub.slice, ast.Constant)
                and sub.slice.value == key):
            return True
    return False


def _calls(node: ast.AST, name: str) -> bool:
    """Does this subtree call the function `name`?

    Both spellings count: `f(x)` and `mod.f(x)`. The callee is matched on its LAST name
    component, so the anchor does not care whether the helper is imported into this
    module or reached through one.
    """
    for sub in ast.walk(node):
        if not isinstance(sub, ast.Call):
            continue
        func = sub.func
        if isinstance(func, ast.Name) and func.id == name:
            return True
        if isinstance(func, ast.Attribute) and func.attr == name:
            return True
    return False


# -- the anchor kinds --------------------------------------------------------

def _anchor_delete_of_dict_key(node: ast.AST, key: str) -> bool:
    return isinstance(node, ast.Delete) and _mentions_dict_key(node, key)


def _anchor_if_calling(node: ast.AST, callee: str) -> bool:
    return isinstance(node, ast.If) and _calls(node.test, callee)


def _anchor_for_containing_call(node: ast.AST, callee: str) -> bool:
    return isinstance(node, ast.For) and _calls(node, callee)


# -- the edits ---------------------------------------------------------------

def _edit_neutralize_statement(node: ast.AST) -> str:
    """Replace the statement with `pass`: the behaviour it performed does not happen."""
    return "pass"


def _edit_force_test_false(node: ast.AST) -> str:
    """Replace an `if`'s TEST with `False`: the branch never runs."""
    return "False"


# ---------------------------------------------------------------------------
# The mutation table
# ---------------------------------------------------------------------------

class Mutation:
    def __init__(self, name: str, function: str, anchor: Callable[[ast.AST], bool],
                 edit: str, why: str) -> None:
        self.name = name
        self.function = function
        self.anchor = anchor
        self.edit = edit
        self.why = why

    def find(self, tree: ast.Module) -> List[ast.AST]:
        """Every node in the function's own subtree that this anchor matches."""
        funcs = [n for n in ast.walk(tree)
                 if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef))
                 and n.name == self.function]
        if not funcs:
            raise MutationError(
                f"the function {self.function!r} is not in this module — the mutation's "
                f"anchor is the function's name, and the function was renamed or removed")
        if len(funcs) > 1:
            raise MutationError(
                f"the function {self.function!r} is defined {len(funcs)} times — the "
                f"anchor cannot address one of them")
        out = []
        for node in ast.walk(funcs[0]):
            if node is funcs[0]:
                continue
            if self.anchor(node):
                out.append(node)
        return out


MUTATIONS: Dict[str, Mutation] = {
    "forget-keeps-record": Mutation(
        "forget-keeps-record", "forget",
        lambda n: _anchor_delete_of_dict_key(n, "daemons"),
        "neutralize",
        "`forget()` returns without deleting the record: the row disappears and the page "
        "says forgotten, while `start()` still counts the port as taken and the next "
        "daemon is allocated somewhere else.",
    ),
    "forget-ignores-running": Mutation(
        "forget-ignores-running", "forget",
        lambda n: _anchor_if_calling(n, "_pid_alive"),
        "force-test-false",
        "the liveness refusal in `forget()` is neutered, so forgetting a live daemon drops "
        "the only handle this server has on a pid it started.",
    ),
    "gone-rows-hidden": Mutation(
        "gone-rows-hidden", "view",
        lambda n: _anchor_for_containing_call(n, "_orphan_row"),
        "neutralize",
        "`view()` stops listing a record whose recipe is gone, so the row the operator "
        "needs in order to press forget at all vanishes with the port it is holding.",
    ),
}


# ---------------------------------------------------------------------------
# The surgery
# ---------------------------------------------------------------------------

def _char_col(line: str, byte_col: int) -> int:
    """AST columns are BYTE offsets into the line; a source line is a string.

    The module under mutation contains an em-dash in a message — three bytes in UTF-8 —
    so the two are not the same number, and slicing a str by a byte offset lands in the
    middle of a character.
    """
    prefix = line.encode("utf-8")[:byte_col]
    return len(prefix.decode("utf-8", errors="ignore"))


def _splice(lines: List[str], node: ast.AST, replacement: str) -> List[str]:
    """Replace the source span of `node` with `replacement`, keeping the file's shape.

    A statement that spans several lines becomes `replacement` on the first of them and
    blanks on the rest, with the trailing text of the last line preserved. The
    indentation of the first line is kept, so the result parses in the same block.
    """
    start = node.lineno - 1
    end = node.end_lineno - 1
    head = lines[start][:_char_col(lines[start], node.col_offset)]
    tail = lines[end][_char_col(lines[end], node.end_col_offset):]
    if start == end:
        new = [head + replacement + tail]
    else:
        new = [head + replacement] + [""] * (end - start - 1) + [tail]
    return lines[:start] + new + lines[end + 1:]


def apply_mutation(path: str, name: str) -> str:
    """Apply the named mutation to the file at `path`. Returns a one-line receipt.

    Raises MutationError — with a message that says exactly what was not found — rather
    than returning quietly, because a mutation that did not apply proves nothing and a
    quiet failure is the worst possible outcome for a red-proof.
    """
    if name not in MUTATIONS:
        raise MutationError(f"unknown mutation {name!r} — known: {', '.join(sorted(MUTATIONS))}")
    mutation = MUTATIONS[name]
    try:
        with open(path, "r", encoding="utf-8") as fh:
            source = fh.read()
    except OSError as exc:
        raise MutationError(f"cannot read {path}: {exc}") from exc
    try:
        tree = ast.parse(source)
    except SyntaxError as exc:
        raise MutationError(f"{path} does not parse: {exc}") from exc

    candidates = mutation.find(tree)
    if not candidates:
        raise MutationError(
            f"the {name} mutation could not be applied: no node in {mutation.function}() "
            f"matches its anchor ({mutation.why}) — the behaviour it targets has moved, "
            f"and a red-proof that quietly stopped mutating proves nothing")
    if len(candidates) > 1:
        where = ", ".join(str(getattr(c, "lineno", "?")) for c in candidates)
        raise MutationError(
            f"the {name} mutation could not be applied: its anchor matches "
            f"{len(candidates)} nodes in {mutation.function}() (lines {where}) — it cannot "
            f"address one of them uniquely")

    node = candidates[0]
    lines = source.splitlines(keepends=True)
    if mutation.edit == "neutralize":
        replacement = _edit_neutralize_statement(node)
        target = node
    elif mutation.edit == "force-test-false":
        if not isinstance(node, ast.If):
            raise MutationError(f"the {name} mutation expected an `if` and found {type(node).__name__}")
        target = node.test
        replacement = _edit_force_test_false(target)
    else:
        raise MutationError(f"the {name} mutation asks for an unknown edit {mutation.edit!r}")

    if mutation.edit == "force-test-false":
        # A TEST that spans more than one line, or one that is not the whole condition of
        # its `if`, cannot be replaced by a single word without breaking the statement
        # around it — so the engine refuses rather than producing a file that does not
        # parse. A statement may of course span many lines: replacing the STATEMENT is
        # exactly what the neutralize edit does.
        if target.lineno != target.end_lineno or target.lineno != node.lineno:
            raise MutationError(
                f"the {name} mutation could not be applied: the anchor's condition in "
                f"{mutation.function}() is not a single line on its `if` — the target "
                f"must be re-aimed")
        head = lines[target.lineno - 1][
            _char_col(lines[target.lineno - 1], node.col_offset):
            _char_col(lines[target.lineno - 1], target.col_offset)]
        if head.strip() != "if":
            raise MutationError(
                f"the {name} mutation could not be applied: the anchor's condition in "
                f"{mutation.function}() is not the whole condition of its `if` — the "
                f"target must be re-aimed")

    out = _splice(lines, target, replacement)
    text = "".join(out)
    try:
        ast.parse(text)
    except SyntaxError as exc:
        raise MutationError(
            f"the {name} mutation produced a file that does not parse ({exc}) — the "
            f"mutation was NOT applied") from exc
    with open(path, "w", encoding="utf-8") as fh:
        fh.write(text)
    return (f"{name}: applied to {path} at line {target.lineno} "
            f"(anchor: {mutation.function}() / {mutation.edit})")


def main(argv: List[str]) -> int:
    if len(argv) != 3:
        sys.stderr.write("usage: mutation-anchor.py <file> <mutation-name>\n")
        return MUTATION_NOT_FOUND
    try:
        receipt = apply_mutation(argv[1], argv[2])
    except MutationError as exc:
        sys.stderr.write(f"{exc}\n")
        return MUTATION_NOT_FOUND
    print(receipt)
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
