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

  AN ASSERTION SUITE asserts. `console/tests/*.mjs` and `_shared/console-ui-suite.mjs` are
  these. Their assertion helper takes the kind as its FIRST ARGUMENT — the helper's own
  signature is the declaration, so a suite cannot forget what it meant to say:

      function settle(kind, id, name, settledBy, passed, detail = '', why = '') { ... }
      const ok = (kind, name, detail = '') => { ... }

  A READING SUITE drives the page and records what it read; its WRAPPER turns those readings
  into claims. `_shared/console-*-drive.mjs` are these. The driver declares the kind of the
  claim the suite makes about each reading it hands over:

      const READING_KINDS = {
        upLedger: 'render',      // the console's own word: the panel shows a ledger line
        betaSession: 'harness',  // a name this driver invented, not a reading at all
      }

  The check refuses to guess. A suite whose assertion helper does not take the kind first,
  or whose reading has no declared kind, is a suite this check CANNOT CLASSIFY, and the
  check exits 2 rather than reporting a clean result it did not earn.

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
# A SMALL JAVASCRIPT READER. Comments and string bodies are masked so that a call to
# `ok(` inside a comment is not read as an assertion, and so that a `(` inside a string
# does not move the argument scan.
# ---------------------------------------------------------------------------

def mask_js(src: str) -> str:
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
# THE POPULATION. Every tracked console driver, discovered by git so an untracked file is
# invisible and a new one is picked up without anybody editing a list.
# ---------------------------------------------------------------------------

def git_ls(repo: str, patterns: list[str]) -> list[str]:
    out = subprocess.run(['git', '-C', repo, 'ls-files', '--'] + patterns,
                         capture_output=True, text=True, check=False)
    return [p for p in out.stdout.split('\n') if p.strip()]


def population(repo: str) -> list[str]:
    files = git_ls(repo, ['console/tests/*.mjs', '_shared/console-*-drive.mjs',
                          '_shared/console-ui-suite.mjs'])
    return sorted(files)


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
        mm = re.match(r"\s*['\"]?([A-Za-z_][A-Za-z0-9_]*)['\"]?\s*:\s*['\"]([a-z]+)['\"]", line)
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

    files = listed if listed is not None else population(repo)
    if not files:
        sys.stderr.write('console-claim-settlement: the console population is EMPTY — '
                         'refusing to report a clean result it did not earn\n')
        return 2

    unclassified: list[str] = []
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
                for f in sorted(kinds):
                    if f not in fields and not re.search(
                            r'(?<![\w$])' + re.escape(f) + r'(?![\w$])', masked):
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

    # --- the report
    print('console-claim-settlement: what settles each claim a console suite makes')
    print(f'  population: {len(files)} tracked console driver(s), {len(suites)} of them carry claims')
    print()
    named: list[str] = []
    assertion_suites = [s for s in suites if s['shape'] == 'assertion']
    reading_suites = [s for s in suites if s['shape'] == 'reading']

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
