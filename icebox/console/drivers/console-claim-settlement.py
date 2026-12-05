#!/usr/bin/env python3
"""console-claim-settlement — WHAT SETTLES EACH CLAIM A CONSOLE SUITE MAKES.

THE QUESTION. A console tells the operator things about the world: that a daemon is
running, that a project has three sessions, that a port is free. Each of those is a CLAIM,
and a claim needs a witness that is not the thing making the claim. Some claims are
settled by an observation from OUTSIDE the console — the server's own answer, the server's
own state on disk, the machine, a real process. Some rest only on the PAGE'S OWN WORD,
and a claim the page cannot falsify about itself is the defect this check exists to name.

THE VOCABULARY. Four kinds, and a suite says which one at the site where it makes the claim:

  world      the claim is settled by an observation from OUTSIDE the console: the server's own
             answer, the server's own state on disk, the machine, a real process, the OS's own
             tables — or the console's own rendering COMPARED against one of those, which is
             still out of page because the world side of the comparison is the evidence.
  render     the claim is about WHAT THE CONSOLE SHOWS: its wording, a control it offers, a
             row's text, a layout, a status line. No claim about the world is being made, so
             the page is the right and only evidence for it.
  unsettled  the claim is ABOUT THE WORLD — a process, a port, a file, a count, an occurrence,
             a state — and its ONLY evidence is the page's own word or its pixels. This is the
             defect class. It is not a style complaint: the console said a thing and nothing
             outside the console can check whether it is true.
  harness    the claim is about the TEST RIG — the fixture, the driver, the capture directory.
             It is not a claim the console made, and it is neither world nor page.

TWO SHAPES OF SUITE, AND BOTH CARRY THE FACT AT THE SITE.

  AN ASSERTION SUITE asserts. `minion-watch/console/tests/*.mjs` and `minion-watch/console/drivers/console-ui-suite.mjs` are
  these. Their assertion helper takes the kind as its FIRST ARGUMENT — the helper's own
  signature is the declaration, so a suite cannot forget what it meant to say:

      function settle(kind, id, name, settledBy, passed, detail = '', why = '') { ... }
      const ok = (kind, name, detail = '') => { ... }

  A READING SUITE drives the page and records what it read; its WRAPPER turns those readings
  into claims. `minion-watch/console/drivers/console-*-drive.mjs` are these. The driver declares the kind of the
  claim the suite makes about each reading it hands over:

      const READING_KINDS = {
        upLedger: 'render',      // the console's own word: the panel shows a ledger line
        betaSession: 'harness',  // a name this driver invented, not a reading at all
      }

  A WRAPPER is the shell around a driver, and it is where the readings become claims.
  `minion-watch/tests/test-console-*.sh` are these. Its assertion helper takes the kind FIRST and the
  OBSERVATION that settles the claim SECOND — so a wrapper carries the witness at the site
  that makes the claim, and cannot settle a claim about the world with the page's own word
  without the check saying so:

      ok  <kind> <observation> <claim> [detail]
      bad <kind> <observation> <claim> <detail>

  The observation is either one of `page tmux git file server machine rig`, or the NAME OF A
  READING the wrapper takes from its driver — which the check resolves against that
  driver's own READING_KINDS. So a claim about the world that rests on a reading the page
  produced is UNSETTLED, and the check reaches that verdict ON ITS OWN, from the
  declaration, rather than being told. A wrapper that does not carry the kind at all is
  OUTSIDE THE POPULATION and is named as such.

  The check refuses to guess. A suite whose assertion helper does not take the kind first,
  or whose reading has no declared kind, or whose wrapper names no driver, is a suite this
  check CANNOT CLASSIFY, and the check exits 2 rather than reporting a clean result it did
  not earn.

WHAT THE CHECK REPORTS, AND WHY IT IS A CHECK AND NOT A SURVEY. Every claim that is not
`world` is named, with the suite it belongs to, and the suites that carry one are named
together. The list is not kept anywhere else: it is read out of the suites themselves, so it
cannot disagree with them. A hand-maintained list would be a second copy of a fact, and a
second copy is one that will disagree with the first.

EXIT. 0 the classification completed and no suite carries an `unsettled` claim · 1 the
classification completed and at least one `unsettled` claim exists, and the suites are
named · 2 the check could not run, or could not complete the classification — never green.
"""
from __future__ import annotations

import json
import os
import re
import subprocess
import sys

KINDS = ('world', 'render', 'unsettled', 'harness')
PAGE_KINDS = ('render', 'unsettled')
# THE READING KINDS are a different question, and they are objective: where did the READING
# come from? A reading taken from the server's own answer or from a file on disk is `world`;
# one taken out of the page is `page`; one the driver invented — a prompt it sent, a name it
# chose — is `self`, an input to a check rather than evidence of anything.
READING_KINDS = ('world', 'page', 'self')

# THE HELPERS A CONSOLE SUITE ASSERTS WITH. The name is the convention; the FIRST PARAMETER
# being `kind` is the declaration, and a suite that defines one of these without that
# parameter is a suite this check cannot classify.
ASSERT_HELPERS = ('settle', 'ok', 'bad', 'record', 'check', 'assert')
# The names that only an ASSERTION helper has. A suite that defines one of the helpers above
# WITHOUT the kind parameter is caught by these — otherwise `settle` in a capture tool, which
# means "wait for the page to settle", would be read as an assertion helper.
ASSERTION_PARAMS = ('passed', 'claim', 'why', 'ok')

# ---------------------------------------------------------------------------
# THE WRAPPER SHAPE. A wrapper is the SHELL around a driver: it stands the rig up, drives
# the page, and then turns what it read into claims. E23.2 left every wrapper outside the
# population, because a wrapper makes claims of its own and that dispatch could not edit
# them; E23.3 brings them in, and the discipline is the same one the assertion suites got.
#
# A wrapper's assertion helper takes the KIND first and the OBSERVATION second:
#
#     ok  <kind> <observation> <claim> [detail]
#     bad <kind> <observation> <claim> <detail>
#
# The OBSERVATION is what settles the claim — the thing that was looked at. It is either one
# of the names below, or the NAME OF A READING the wrapper takes from its driver, which the
# check resolves against that driver's own READING_KINDS. So a wrapper cannot settle a
# world-claim with the page's own word without the check saying so, and it cannot invent a
# reading the driver never took.
# ---------------------------------------------------------------------------

# THE OBSERVATIONS A WRAPPER MAY NAME. `page` is the console's own word and its pixels; every
# other name is outside the console — the session table, a repository's own state, a file on
# disk, the server's own answer, the OS's own tables, or the rig itself.
OBSERVATIONS = ('page', 'tmux', 'git', 'file', 'server', 'machine', 'rig')
# AND THE TWO THAT CANNOT SETTLE A CLAIM ABOUT THE WORLD: the page's own word, and a name the
# rig invented for itself. A world-claim that rests on either is UNSETTLED — and the check
# reaches that verdict on its own, from the declaration, rather than being told.
NON_SETTLING = ('page', 'self')


# ---------------------------------------------------------------------------
# A SMALL JAVASCRIPT READER. Comments and string bodies are masked so that a call to
# `ok(` inside a comment is not read as an assertion, and so that a `(` inside a string
# does not move the argument scan.
# ---------------------------------------------------------------------------

def mask_js(src: str, keep_strings: bool = False) -> str:
    """Return `src` with comment bodies, string bodies, template text and regex bodies
    replaced by spaces.

    A JS REGEX LITERAL is the hard case, and this repository is full of them: an apostrophe
    inside `/on the operator's behalf/` is not the start of a string, and a masker that
    believes it is swallows the rest of the file — which is how a check stops seeing the
    assertions it exists to grade. A `/` opens a regex when the last significant character
    before it cannot end an expression; otherwise it is division.

    A TEMPLATE LITERAL is the other one: its text is not code, but its `${}` expressions are,
    and a template may hold a nested template inside an expression (`` `${a ? `${b}` : ''}` ``).
    The frames below are that stack — 'tmpl' is a template's text, 'expr' is a `${}` and 'brace'
    is a `{` inside one.
    """
    out = list(src)
    n = len(src)

    def blank(a: int, b: int) -> None:
        for k in range(a, min(b, n)):
            if src[k] != '\n':
                out[k] = ' '

    def regex_end(i: int) -> int:
        j = i + 1
        inclass = False
        while j < n:
            ch = src[j]
            if ch == '\\':
                j += 2
                continue
            if ch == '[':
                inclass = True
            elif ch == ']':
                inclass = False
            elif ch == '/' and not inclass:
                return j
            elif ch == '\n':
                return j
            j += 1
        return n

    def quoted_end(i: int, quote: str) -> int:
        j = i + 1
        while j < n:
            if src[j] == '\\':
                j += 2
                continue
            if src[j] == quote:
                return j
            j += 1
        return n

    # Each frame is (kind, the position of its opening brace). 'tmpl' is a template's
    # text, 'expr' a `${}` inside it and 'brace' a `{` inside that expression.
    frames: list[tuple[str, int]] = []
    prev = ''                   # the last significant CODE character
    i = 0
    while i < n:
        c = src[i]

        # --- a template's TEXT: not code, and the only thing that ends it is a backtick.
        if frames and frames[-1][0] == 'tmpl':
            if c == '\\':
                blank(i, i + 2)
                i += 2
                continue
            if c == '`':
                frames.pop()
                i += 1
                prev = '`'
                continue
            if c == '$' and i + 1 < n and src[i + 1] == '{':
                blank(i, i + 2)
                frames.append(('expr', i + 1))
                i += 2
                prev = '{'
                continue
            blank(i, i + 1)
            i += 1
            continue

        # --- code, wherever it is: an expression inside a template counts as code.
        if c == '/' and i + 1 < n and src[i + 1] == '/':
            j = src.find('\n', i)
            j = n if j < 0 else j
            blank(i, j)
            i = j
            continue
        if c == '/' and i + 1 < n and src[i + 1] == '*':
            j = src.find('*/', i + 2)
            j = n if j < 0 else j + 2
            blank(i, j)
            i = j
            continue
        if c in ('"', "'"):
            j = quoted_end(i, c)
            if not keep_strings:
                blank(i, j + 1)
            i = j + 1
            prev = '"'
            continue
        if c == '`':
            frames.append(('tmpl', i))
            i += 1
            prev = '`'
            continue
        if c == '/' and prev and not (prev.isalnum() or prev in '_$)]'):
            j = regex_end(i)
            blank(i, j + 1)
            i = j + 1
            prev = '/'
            continue
        if c == '{':
            frames.append(('brace', i))
            i += 1
            prev = '{'
            continue
        if c == '}':
            if frames and frames[-1][0] == 'brace':
                frames.pop()
            elif frames and frames[-1][0] == 'expr':
                # THE BRACES OF A TEMPLATE EXPRESSION ARE NOT ARGUMENT-LEVEL BRACES. Left
                # visible in the mask they make the argument scan think the call ended there,
                # and a call whose FIRST argument is a template comes apart at the template's
                # own `${}` — which is how an assertion stops being classified.
                _, at = frames.pop()
                blank(at, at + 1)
                blank(i, i + 1)
            i += 1
            prev = '}'
            continue
        if not c.isspace():
            prev = c
        i += 1
    return ''.join(out)


def split_args(src: str, open_paren: int) -> list[str]:
    """Split the argument list of a call whose `(` is at `open_paren`."""
    masked = mask_js(src)
    depth, i, start = 1, open_paren + 1, open_paren + 1
    parts: list[str] = []
    n = len(src)
    while i < n:
        c = masked[i]
        if c in '([{':
            depth += 1
        elif c in ')]}':
            depth -= 1
            if depth == 0:
                parts.append(src[start:i])
                return parts
        elif c == ',' and depth == 1:
            parts.append(src[start:i])
            start = i + 1
        i += 1
    return parts


def call_sites(src: str, name: str) -> list[tuple[int, list[str]]]:
    """Every call to `name(...)`, with its split arguments."""
    masked = mask_js(src)
    sites = []
    for m in re.finditer(r'(?<![\w$.])' + re.escape(name) + r'\s*\(', masked):
        if is_definition(masked, m.start()):
            continue
        op = masked.index('(', m.start())
        args = split_args(src, op)
        sites.append((m.start(), args))
    return sites


def helper_params(src: str, name: str) -> list[str] | None:
    """The parameters of a helper definition, or None when it is not a function.

    Two shapes are recognised, because the repository uses both: `function settle(...)` and
    `const ok = (...) => {`. A bare `name(` is NOT a definition — that is a call.
    """
    masked = mask_js(src)
    pat = re.compile(r'(?:async\s+)?(?:function\s+' + re.escape(name) + r'\s*\()'
                     r'|(?:const|let|var)\s+' + re.escape(name) + r'\s*=\s*(?:async\s*)?\(')
    for m in pat.finditer(masked):
        args = split_args(src, masked.index('(', m.start()))
        return [a.strip() for a in args]
    return None


def is_definition(masked: str, name_start: int) -> bool:
    """True when the identifier at `name_start` is a definition rather than a call."""
    head = masked[max(0, name_start - 80):name_start]
    if re.search(r'(?:function\s+|const\s+|let\s+|var\s+)\s*$', head):
        return True
    return bool(re.search(r'=\s*$', head)) and not re.search(r'\.\s*$', head)


def first_param(src: str, name: str) -> str | None:
    """The first parameter of a helper definition, or None when it is not a function."""
    params = helper_params(src, name)
    if not params:
        return None
    return params[0]


def literal_kind(arg: str) -> str | None:
    """The kind token in an argument, if it is one."""
    m = re.fullmatch(r"\s*['\"]([A-Za-z_]+)['\"]\s*", arg or '')
    return m.group(1) if m else None


# ---------------------------------------------------------------------------
# A SMALL SHELL READER. The wrappers are bash, and their assertions live in the shell
# rather than in JavaScript — so the check reads them the same way it reads the JS: the
# fact is carried at the site that makes the claim, and the site's shape IS the
# declaration.
# ---------------------------------------------------------------------------

def shell_scan(src: str):
    """The tokens of a shell file, and a mask of the same length.

    The tokens are ('word'|'op'|'comment', text, start, end). The MASK blanks every
    character that is inside a string or a comment, and leaves everything else — so a
    reader can find `ok` as a COMMAND rather than as a word in a message, and the length
    is unchanged so positions still line up.

    A SHELL READER THAT GETS THE QUOTING WRONG IS A READER THAT MISSES CLAIMS, and these
    files are full of the case that does it: `X="$(python3 -c "...")"` — a double-quoted
    word whose command substitution opens a SECOND round of quoting. A reader that treats
    the first `"` as the end of the string loses the whole rest of the file, and the claims
    after it are then invisible to the check that exists to name them.

    So the quoting is read the way the shell reads it: a quoted string is a WORD, and the
    quoting inside it — including a command substitution's own quoting — is consumed as a
    unit.
    """
    n = len(src)
    out = list(src)
    tokens: list[tuple] = []

    def blank(a: int, b: int) -> None:
        for k in range(max(0, a), min(b, n)):
            if src[k] != '\n':
                out[k] = ' '

    def consume_quoted(i: int, q: str) -> int:
        """Consume the quoted string whose opening quote is at i. Returns the index after
        the closing quote."""
        if q == "'":
            j = src.find("'", i + 1)
            j = n if j < 0 else j
            blank(i + 1, j)
            return (j + 1) if j < n else n
        j = i + 1
        while j < n:
            c = src[j]
            if c == '\\':
                blank(j, j + 2)
                j += 2
                continue
            if c == '"':
                blank(i + 1, j)
                return j + 1
            if c == '$' and src.startswith('$(', j):
                j = consume_subst(j)
                continue
            if c == '$' and src.startswith('${', j):
                k = src.find('}', j)
                k = n if k < 0 else k
                blank(j, k + 1)
                j = k + 1
                continue
            if c == '`':
                j = consume_backtick(j)
                continue
            blank(j, j + 1)
            j += 1
        blank(i + 1, n)
        return n

    def consume_subst(i: int) -> int:
        """Consume the `$( ... )` whose `$(` is at i."""
        j = i + 2
        depth = 1
        while j < n:
            c = src[j]
            if c == '\\':
                j += 2
                continue
            if c == "'":
                j = consume_quoted(j, "'")
                continue
            if c == '"':
                j = consume_quoted(j, '"')
                continue
            if c == '$' and src.startswith('$(', j):
                j = consume_subst(j)
                continue
            if c == '`':
                j = consume_backtick(j)
                continue
            if c == '(':
                depth += 1
                j += 1
                continue
            if c == ')':
                depth -= 1
                j += 1
                if depth == 0:
                    blank(i, j)
                    return j
                continue
            j += 1
        blank(i, n)
        return n

    def consume_backtick(i: int) -> int:
        """Consume the back-quoted command whose backtick is at i."""
        j = i + 1
        while j < n:
            c = src[j]
            if c == '\\':
                j += 2
                continue
            if c == '`':
                blank(i, j + 1)
                return j + 1
            if c == '$' and src.startswith('$(', j):
                j = consume_subst(j)
                continue
            j += 1
        blank(i, n)
        return n

    i = 0
    while i < n:
        c = src[i]
        if c == '#' and (i == 0 or src[i - 1].isspace()):
            j = src.find('\n', i)
            j = n if j < 0 else j
            blank(i, j)
            tokens.append(('comment', src[i:j], i, j))
            i = j
            continue
        if c.isspace():
            i += 1
            continue
        if c in ';|&()<>':
            if c == '&' and src.startswith('&&', i):
                tokens.append(('op', '&&', i, i + 2))
                i += 2
                continue
            if c == '|' and src.startswith('||', i):
                tokens.append(('op', '||', i, i + 2))
                i += 2
                continue
            if c == '>' and src.startswith('>>', i):
                tokens.append(('op', '>>', i, i + 2))
                i += 2
                continue
            if c == '<' and src.startswith('<<', i):
                # A HERE-DOCUMENT. The body is not code, and the shell never parses it, so
                # it is skipped whole: a python program inside one may contain anything at
                # all, including the word `ok`. The delimiter may be QUOTED — `<<'EOF'` is
                # the common form — and the quotes are not part of the delimiter.
                m = re.match(r"<<-?\s*['\"]?([A-Za-z_][A-Za-z0-9_]*)['\"]?", src[i:])
                if m:
                    delim = m.group(1)
                    eol = src.find('\n', i)
                    eol = n if eol < 0 else eol
                    k = eol + 1
                    while k <= n:
                        e2 = src.find('\n', k)
                        e2 = n if e2 < 0 else e2
                        if src[k:e2].strip() == delim:
                            blank(i, e2)
                            tokens.append(('op', '<<heredoc', i, e2))
                            i = e2
                            break
                        if e2 >= n:
                            blank(i, n)
                            i = n
                            break
                        k = e2 + 1
                    continue
            tokens.append(('op', c, i, i + 1))
            i += 1
            continue
        # A WORD: bare parts, quoted parts and command substitutions, ending at whitespace
        # or an operator.
        start = i
        while i < n:
            c = src[i]
            if c.isspace() or c in ';|&()<>':
                break
            if c == '\\':
                i += 2
                continue
            if c in ('"', "'"):
                i = consume_quoted(i, c)
                continue
            if c == '$' and src.startswith('$(', i):
                i = consume_subst(i)
                continue
            if c == '`':
                i = consume_backtick(i)
                continue
            i += 1
        tokens.append(('word', src[start:i], start, i))
    return tokens, ''.join(out)


def unquote(word: str) -> str:
    """The text of a shell word, without the quotes that held it."""
    w = word.strip()
    if len(w) >= 2 and w[0] in ('"', "'") and w[-1] == w[0]:
        return w[1:-1]
    return w


def shell_call_sites(src: str):
    """Every `ok ...` / `bad ...` command in a shell file, with its arguments.

    A command word is one that stands where a command can stand: at the start of a line,
    after `;`, after `&&` or `||`, after `|`, after `(`, or after a keyword. The helper
    DEFINITION (`ok() { ... }`) is not a call, and neither is the word `ok` inside a quoted
    message.
    """
    tokens, mask = shell_scan(src)
    # The arguments of a call are read off the TOKEN stream, not off the text: the text
    # cannot say where one word ends and the next begins when a word carries a command
    # substitution with spaces in it.
    by_start = {}
    for idx, t in enumerate(tokens):
        by_start.setdefault(t[2], idx)
    sites = []
    for m in re.finditer(r'(?<![\w$])(ok|bad)(?![\w$])', mask):
        name = m.group(1)
        after = m.end()
        if after < len(mask) and mask[after] == '(':
            continue                      # the definition, not a call
        if after < len(mask) and not mask[after].isspace():
            continue                      # `okand`, `bad-thing`: not this word
        # THE POSITION MUST BE ONE A COMMAND CAN STAND IN. The LINE is what counts: a call
        # that opens a line is a command, and a call after `then`, `else` or `&&` is a
        # command too. What is not a command position is the middle of an argument list.
        line_head = mask[:m.start()].rsplit('\n', 1)[-1].rstrip()
        if line_head:
            last = re.split(r'[\s;&|()]', line_head)[-1]
            if last and last not in ('then', 'do', 'else', 'elif', 'if', 'while', 'until',
                                     '{', '!', 'time', 'in', 'esac'):
                continue
        idx = by_start.get(m.start())
        if idx is None:
            continue
        words = []
        j = idx + 1
        while j < len(tokens) and tokens[j][0] == 'word':
            words.append((tokens[j][1], tokens[j][2], tokens[j][3]))
            j += 1
            if len(words) >= 4:
                break
        sites.append((name, words, m.start()))
    return sites


# ---------------------------------------------------------------------------
# THE POPULATION. Every tracked console driver, discovered by git so an untracked file is
# invisible and a new one is picked up without anybody editing a list.
# ---------------------------------------------------------------------------

def git_ls(repo: str, patterns: list[str]) -> list[str]:
    out = subprocess.run(['git', '-C', repo, 'ls-files', '--'] + patterns,
                         capture_output=True, text=True, check=False)
    return [p for p in out.stdout.split('\n') if p.strip()]


def population(repo: str) -> list[str]:
    files = git_ls(repo, ['minion-watch/console/tests/*.mjs',
                          'minion-watch/console/drivers/console-*-drive.mjs',
                          'minion-watch/console/drivers/console-ui-suite.mjs'])
    return sorted(files)


def wrapper_population(repo: str) -> list[str]:
    """Every tracked console wrapper, discovered by git so an untracked file is invisible."""
    return sorted(git_ls(repo, ['minion-watch/tests/test-console-*.sh']))


def wrapper_driver(src: str) -> str | None:
    """The driver a wrapper reads its readings from, as the wrapper declares it.

    The wrapper says which driver it drives; the check then resolves every reading name
    the wrapper rests a claim on against THAT driver's own READING_KINDS. A wrapper that
    names no driver, or names one that does not exist, is a wrapper this check cannot
    read — and it says so rather than guessing.
    """
    m = re.search(r'^\s*DRIVER\s*=\s*["\']?([^"\'\s#]+)["\']?\s*$', src, re.M)
    return m.group(1) if m else None


def read_kinds(src: str) -> dict[str, str]:
    """The READING_KINDS map a reading suite declares."""
    m = re.search(r'READING_KINDS\s*=\s*\{', mask_js(src))
    if not m:
        return {}
    masked = mask_js(src)
    open_brace = masked.index('{', m.start())
    depth, i, start = 0, open_brace, open_brace + 1
    body = ''
    while i < len(masked):
        c = masked[i]
        if c == '{':
            depth += 1
        elif c == '}':
            depth -= 1
            if depth == 0:
                body = src[start:i]
                break
        i += 1
    kinds = {}
    for line in body.split('\n'):
        line = line.split('//')[0]
        mm = re.match(r"\s*['\"]?([A-Za-z0-9_][A-Za-z0-9_-]*)['\"]?\s*:\s*['\"]([a-z]+)['\"]", line)
        if mm:
            kinds[mm.group(1)] = mm.group(2)
    return kinds


def recorded_fields(src: str) -> list[str]:
    """The fields a driver records into its `record` bag."""
    masked = mask_js(src)
    return sorted(set(re.findall(r'(?<![\w$.])record\.([A-Za-z_][A-Za-z0-9_]*)\s*=', masked)))


def claim_text(args: list[str], helper: str) -> str:
    """The human claim of an assertion, for the report."""
    idx = 1 if len(args) > 1 else 0
    if len(args) > idx:
        t = re.sub(r'\s+', ' ', args[idx].strip())
        t = t.strip("'\"`")
        return t[:96]
    return ''


def claim_key(helper: str, args: list[str]) -> str:
    """The key of the claim a call makes.

    The kind is the FIRST argument, so the claim's own name is the second: the id for
    `settle` and `record`, the id or the claim for `ok` and `bad`. `ok(...)` and `bad(...)`
    are the two branches of ONE assertion, so they share a key, and the two branches'
    names differ only by a trailing detail, so a prefix relation merges them.
    """
    idx = 1 if len(args) > 1 else 0
    first = args[idx].strip() if len(args) > idx else ''
    if len(first) > 1 and first[0] in "'\"`" and first[-1] in "'\"`":
        first = first[1:-1]
    return first


def _prefix_related(a: str, b: str) -> bool:
    """True when one name is the other plus a tail — the two branches of ONE assertion.

    `A1` and `A10` are not related: the tail has to begin at a word boundary, or every
    short id would swallow the next one.
    """
    short, long = (a, b) if len(a) <= len(b) else (b, a)
    if short == long:
        return True
    if not long.startswith(short):
        return False
    tail = long[len(short):]
    return bool(tail) and not (tail[0].isalnum() or tail[0] == '_')


def merge_branches(claims: list[dict]) -> list[dict]:
    """One claim per assertion, not one per branch.

    `if (cond) ok(id, claim, detail) else bad(id, claim, why)` is ONE assertion written in
    two branches. Counting the branches twice would inflate every number the check prints
    and print the same claim twice, so the branches are merged by name — and two branches
    that disagree about the kind are a disagreement about the fact, which is reported.
    """
    families: dict[str, list[dict]] = {}
    for c in claims:
        families.setdefault(c['family'], []).append(c)
    out: list[dict] = []
    for family, group in families.items():
        used = [False] * len(group)
        for i, a in enumerate(group):
            if used[i]:
                continue
            used[i] = True
            merged = a
            for j, b in enumerate(group):
                if used[j] or i == j:
                    continue
                if _prefix_related(a['key'], b['key']):
                    used[j] = True
                    if b['kind'] != a['kind']:
                        raise ValueError(
                            f'the two branches of one assertion disagree about its settlement: '
                            f'{a["key"]!r} is {a["kind"]}, {b["key"]!r} is {b["kind"]}')
                    if len(b['claim']) > len(merged['claim']):
                        merged = dict(merged, claim=b['claim'])
            out.append(merged)
    return out


def merge_wrapper_claims(claims: list[dict]) -> list[dict]:
    """One claim per assertion, not one per branch.

    `ok <kind> <observation> "the claim"` and `bad <kind> <observation> "the claim" -- the
    same claim text — are ONE assertion written in two branches. Two branches that
    disagree about the settlement are a disagreement about the fact, and they are
    reported rather than counted twice.
    """
    families: dict[str, list[dict]] = {}
    for c in claims:
        families.setdefault(c['key'], []).append(c)
    out: list[dict] = []
    for key, group in families.items():
        kinds = {c['kind'] for c in group}
        if len(kinds) > 1:
            raise ValueError(
                f'the two branches of one assertion disagree about its settlement: '
                f'{key!r} is {sorted(kinds)}')
        out.append(group[0])
    return out


def driver_kinds(repo: str, files: list[str], driver: str) -> dict[str, str] | None:
    """The READING_KINDS map of the driver a wrapper declares, or None when it cannot be read.

    The driver is looked for in the population first — so the red-proof's scratch copy is
    read from the copy — and in the repository next, so a wrapper whose driver is not
    itself a driver (a capture tool, say) can still be read.
    """
    for rel in files:
        if os.path.basename(rel) == driver and not rel.endswith('.sh'):
            try:
                src = open(os.path.join(repo, rel), encoding='utf-8').read()
            except OSError:
                continue
            kinds = read_kinds(src)
            if kinds:
                return kinds
    path = os.path.join(repo, 'minion-watch', 'console', 'drivers', driver)
    if os.path.isfile(path):
        try:
            src = open(path, encoding='utf-8').read()
        except OSError:
            return None
        return read_kinds(src)
    return None


# ---------------------------------------------------------------------------

def main() -> int:
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    flags = [a for a in sys.argv[1:] if a.startswith('--')]
    repo = os.path.abspath(args[0] if args else os.getcwd())
    # `--files` names the population outright. The red-proof needs it: it hands the check a
    # SCRATCH COPY of the console drivers — a copy that is not a git checkout, because the
    # whole point is that the working tree is never edited.
    listed = None
    for f in flags:
        if f.startswith('--files='):
            listed = [l.strip() for l in open(f.split('=', 1)[1]).read().split('\n') if l.strip()]
    if listed is None:
        if not os.path.isdir(os.path.join(repo, '.git')) and \
           not os.path.isfile(os.path.join(repo, '.git')):
            sys.stderr.write('console-claim-settlement: not a git checkout\n')
            return 2

    files = listed if listed is not None else (population(repo) + wrapper_population(repo))
    if not files:
        sys.stderr.write('console-claim-settlement: the console population is EMPTY — '
                         'refusing to report a clean result it did not earn\n')
        return 2

    unclassified: list[str] = []
    outside: list[str] = []
    suites: list[dict] = []
    counts = {k: 0 for k in KINDS}
    reading_counts = {k: 0 for k in READING_KINDS}

    for rel in files:
        path = os.path.join(repo, rel)
        try:
            src = open(path, encoding='utf-8').read()
        except OSError as exc:
            unclassified.append(f'{rel}: unreadable ({exc})')
            continue

        entry = {'suite': rel, 'claims': [], 'shape': None}

        # --- shape C: a wrapper. It is read in its own pass, below, because a shell file
        # and a JavaScript file do not share a grammar and a reader that tried both would
        # read neither.
        if rel.endswith('.sh'):
            continue

        # --- shape A: an assertion suite
        assert_helpers = []
        for h in ASSERT_HELPERS:
            params = helper_params(src, h)
            if params is None:
                continue
            if params and params[0] == 'kind':
                assert_helpers.append(h)
                continue
            # A helper that is CALLED like an assertion but does not declare the kind is a
            # suite this check cannot classify, and saying so is the point. The test for
            # "called like an assertion" is that it is called with an argument after the
            # first: `settle()` in a capture tool waits for the page, and `settle(probe)` in
            # the UI suite waits for a probe, and neither carries a claim.
            calls = call_sites(src, h)
            if any(len(args) >= 2 for _, args in calls):
                unclassified.append(
                    f'{rel}: the assertion helper `{h}` does not take the settlement kind as its '
                    f'first parameter — this check cannot classify its claims')

        if assert_helpers:
            entry['shape'] = 'assertion'
            raw_claims = []
            for h in assert_helpers:
                for _, args in call_sites(src, h):
                    if not args:
                        unclassified.append(f'{rel}: a call to `{h}()` has no arguments')
                        continue
                    kind = literal_kind(args[0])
                    if kind is None:
                        unclassified.append(
                            f'{rel}: a call to `{h}(...)` does not name a settlement kind as its '
                            f'first argument — this check cannot classify it')
                        continue
                    if kind not in KINDS:
                        unclassified.append(
                            f'{rel}: `{h}(...)` names the settlement kind {kind!r}, which is not one '
                            f'of {"/".join(KINDS)}')
                        continue
                    raw_claims.append({'kind': kind, 'helper': h,
                                       'family': 'ok' if h in ('ok', 'bad') else h,
                                       'key': claim_key(h, args),
                                       'claim': claim_text(args, h)})
            try:
                entry['claims'] = merge_branches(raw_claims)
            except ValueError as exc:
                unclassified.append(f'{rel}: {exc}')
                entry['claims'] = raw_claims
            for c in entry['claims']:
                counts[c['kind']] += 1

        # --- shape B: a reading suite
        kinds = read_kinds(src)
        fields = recorded_fields(src)
        if kinds or fields:
            if not kinds:
                unclassified.append(
                    f'{rel}: the driver records {len(fields)} reading(s) and declares no settlement '
                    f'kind for them — this check cannot classify them')
            else:
                entry['shape'] = 'reading'
                masked = mask_js(src)
                for f in fields:
                    if f not in kinds:
                        unclassified.append(
                            f'{rel}: the reading `{f}` has no declared settlement kind — this check '
                            f'cannot classify it')
                # THE DECLARED NAME MUST NAME A READING THE DRIVER TAKES, and a reading may
                # be recorded under a key that appears only inside a STRING — a tag like
                # `90-worktrees-reapable`. So the search is made over the source with its
                # COMMENTS masked and its strings left visible: a name in a comment is not
                # a reading, and a name in a string is.
                visible = mask_js(src, keep_strings=True)
                for f in sorted(kinds):
                    if f not in fields and not re.search(
                            r'(?<![\w$])' + re.escape(f) + r'(?![\w$])', visible):
                        unclassified.append(
                            f'{rel}: the settlement kind declared for `{f}` names a reading the '
                            f'driver never takes — the declaration and the driver disagree')
                    k = kinds[f]
                    if k not in READING_KINDS:
                        unclassified.append(
                            f'{rel}: the reading `{f}` is declared {k!r}, which is not one of '
                            f'{"/".join(READING_KINDS)}')
                        continue
                    entry['claims'].append({'kind': k, 'helper': 'reading', 'family': 'reading',
                                            'key': f, 'claim': f})
                    reading_counts[k] += 1

        if entry['claims']:
            suites.append(entry)

    # --- shape C: THE WRAPPERS. The shell around each driver, where the readings the
    # driver brought become claims. A wrapper names the OBSERVATION that settles each of
    # its claims, and the check resolves a reading name against the driver's own
    # READING_KINDS — so a claim about the world that rests on a reading the PAGE produced
    # is UNSETTLED, and the check reaches that verdict on its own rather than being told.
    for rel in [f for f in files if f.endswith('.sh')]:
        path = os.path.join(repo, rel)
        try:
            src = open(path, encoding='utf-8').read()
        except OSError as exc:
            unclassified.append(f'{rel}: unreadable ({exc})')
            continue

        sites = shell_call_sites(src)
        if not sites:
            outside.append(rel)
            continue

        declared: list[str | None] = []
        for name, words, _ in sites:
            if not words:
                declared.append(None)
                continue
            first = unquote(words[0][0])
            declared.append(first if first in KINDS else None)
        if all(d is None for d in declared):
            # A wrapper that does not carry the kind is a wrapper the discipline has not
            # reached. It is NOT judged, and it is NOT silently skipped: it is named.
            outside.append(rel)
            continue
        if any(d is None for d in declared):
            unclassified.append(
                f'{rel}: some of its assertions name a settlement kind and some do not — '
                f'this check cannot classify them')
            continue

        driver = wrapper_driver(src)
        if driver is None:
            unclassified.append(
                f'{rel}: the wrapper declares no DRIVER — this check cannot tell which '
                f'readings it may rest a claim on')
            continue
        # `DRIVER=none` is a wrapper that reads no readings at all — the gate's own
        # wrapper, which drives the check rather than a driver. Its observations are all
        # direct, and there is nothing to resolve.
        dk = {} if driver == 'none' else driver_kinds(repo, files, driver)
        if dk is None:
            unclassified.append(
                f'{rel}: the driver it declares ({driver}) is not in the population and cannot '
                f'be read — this check cannot resolve the readings it rests claims on')
            continue

        raw_claims = [(name, words) for name, words, _ in sites]
        claims = []
        for name, words in raw_claims:
            kind = unquote(words[0][0])
            observation = unquote(words[1][0]) if len(words) > 1 else ''
            claim = unquote(words[2][0]) if len(words) > 2 else ''
            if not observation:
                unclassified.append(
                    f'{rel}: an assertion names no observation — the thing that settles it is '
                    f'the fact this check exists to read')
                continue
            origin = None
            if observation not in OBSERVATIONS:
                origin = dk.get(observation)
                if origin is None:
                    unclassified.append(
                        f'{rel}: the observation {observation!r} is neither one of the known '
                        f'observations ({"/".join(OBSERVATIONS)}) nor a reading {driver} took '
                        f'— this check cannot classify the claim')
                    continue
            # THE VERDICT THE CHECK REACHES ON ITS OWN. A claim about the world whose
            # settlement is the page's own word — or a name the rig invented for itself —
            # is not settled at all, whatever the call site says it is.
            effective = kind
            if kind == 'world' and (observation in NON_SETTLING or
                                    (origin is not None and origin in NON_SETTLING)):
                effective = 'unsettled'
            claims.append({'kind': effective, 'declared': kind, 'helper': name,
                           'family': 'wrapper', 'key': claim, 'claim': claim,
                           'observation': observation, 'origin': origin or observation})
        try:
            merged = merge_wrapper_claims(claims)
        except ValueError as exc:
            unclassified.append(f'{rel}: {exc}')
            merged = claims
        entry = {'suite': rel, 'claims': merged, 'shape': 'wrapper',
                 'driver': driver}
        for c in merged:
            counts[c['kind']] += 1
        suites.append(entry)

    # --- the report
    print('console-claim-settlement: what settles each claim a console suite makes')
    n_js = len([f for f in files if not f.endswith('.sh')])
    n_sh = len([f for f in files if f.endswith('.sh')])
    print(f'  population: {n_js} tracked console driver(s) and {n_sh} wrapper(s); '
          f'{len(suites)} of them carry claims')
    print()
    named: list[str] = []
    assertion_suites = [s for s in suites if s['shape'] == 'assertion']
    reading_suites = [s for s in suites if s['shape'] == 'reading']
    wrapper_suites = [s for s in suites if s['shape'] == 'wrapper']

    print('  THE ASSERTION SUITES — the console\'s own claims, and what settles each of them.')
    print()
    for s in assertion_suites:
        page_claims = [c for c in s['claims'] if c['kind'] in PAGE_KINDS]
        unsettled = [c for c in s['claims'] if c['kind'] == 'unsettled']
        tally = {k: sum(1 for c in s['claims'] if c['kind'] == k) for k in KINDS}
        print(f'    {s["suite"]}  ' + '  '.join(f'{k}={tally[k]}' for k in KINDS if tally[k]))
        if page_claims:
            print(f'        resting on the page\'s own word ({len(page_claims)}):')
            for c in page_claims:
                mark = 'UNSETTLED' if c['kind'] == 'unsettled' else 'render   '
                print(f'          {mark}  {c["claim"]}')
        if unsettled:
            named.append(s['suite'])

    if wrapper_suites:
        print()
        print('  THE WRAPPERS — the shell around each driver, where the readings the driver')
        print('  brought become claims. A wrapper names the OBSERVATION that settles each claim,')
        print('  and the check resolves a reading name against the driver\'s own READING_KINDS:')
        print('  a claim about the world that rests on a reading the PAGE produced is UNSETTLED,')
        print('  and the check reaches that verdict on its own rather than being told.')
        print()
        for s in wrapper_suites:
            page_claims = [c for c in s['claims'] if c['kind'] in PAGE_KINDS]
            unsettled = [c for c in s['claims'] if c['kind'] == 'unsettled']
            tally = {k: sum(1 for c in s['claims'] if c['kind'] == k) for k in KINDS}
            obs = {}
            for c in s['claims']:
                obs[c['observation']] = obs.get(c['observation'], 0) + 1
            print(f'    {s["suite"]}  ' + '  '.join(f'{k}={tally[k]}' for k in KINDS if tally[k]) +
                  '  |  settled by: ' +
                  '  '.join(f'{o}={n}' for o, n in sorted(obs.items())))
            if page_claims:
                print(f'        resting on the page\'s own word ({len(page_claims)}):')
                for c in page_claims:
                    mark = 'UNSETTLED' if c['kind'] == 'unsettled' else 'render   '
                    print(f'          {mark}  [{c["observation"]}] {c["claim"]}')
            if unsettled:
                named.append(s['suite'])

    if outside:
        print()
        print(f'  OUTSIDE THE POPULATION — {len(outside)} wrapper(s) whose assertions do not carry')
        print('  the kind at the site that makes the claim. They are NOT judged, and they are NOT')
        print('  silently skipped: the discipline has not reached them yet, and this is the list.')
        for o in outside:
            print(f'    {o}')

    if reading_suites:
        print()
        print('  THE READING SUITES — the readings each driver hands its wrapper. A reading suite')
        print('  makes no claim of its own: its WRAPPER turns these readings into claims, and the')
        print('  wrapper is outside this check\'s population. So these are REPORTED, not judged —')
        print('  a suite whose wrapper settles its claim against tmux, git or the file on disk is')
        print('  not a suite that rests on the page\'s word; it is a suite whose DRIVER brings the')
        print('  page\'s word and whose WRAPPER brings the witness.')
        print()
        for s in reading_suites:
            tally = {k: sum(1 for c in s['claims'] if c['kind'] == k) for k in READING_KINDS}
            print(f'    {s["suite"]}  ' +
                  '  '.join(f'{k}={tally[k]}' for k in READING_KINDS if tally[k]))

    print()
    if unclassified:
        print('  COULD NOT CLASSIFY — the check refuses to report a clean result it did not earn:')
        for u in unclassified:
            print(f'    {u}')
        print()
        print(f'  {counts["world"]} world · {counts["render"]} render · '
              f'{counts["unsettled"]} unsettled · {counts["harness"]} harness  |  readings: ' +
              '  '.join(f'{k}={reading_counts[k]}' for k in READING_KINDS if reading_counts[k]))
        return 2

    print(f'  {counts["world"]} world · {counts["render"]} render · '
          f'{counts["unsettled"]} unsettled · {counts["harness"]} harness  |  readings: ' +
          '  '.join(f'{k}={reading_counts[k]}' for k in READING_KINDS if reading_counts[k]))
    print()
    if named:
        print('  SUITES THAT CARRY A CLAIM RESTING ON THE PAGE\'S OWN WORD:')
        for n in named:
            print(f'    {n}')
        print()
        print('  A claim marked UNSETTLED is about the WORLD and the page is the only evidence for')
        print('  it. Nothing outside the console can check whether it is true. That is the defect')
        print('  this check exists to name — the claim has to be settled out of page, or the console')
        print('  has to stop making it.')
        return 1

    print('  No suite carries an unsettled claim: every world-claim the console suites make is')
    print('  settled by an observation from outside the console.')
    return 0


if __name__ == '__main__':
    sys.exit(main())
