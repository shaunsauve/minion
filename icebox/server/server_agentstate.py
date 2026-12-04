#!/usr/bin/env python3
"""server_agentstate — E19.3a's per-agent live state, read from the machine and never
derived: model, reasoning effort, branch, last message, prompt, and a token sum.

READ-ONLY, ABSOLUTELY. Every function here opens a transcript with mode "r" and nothing
else; there is no write, truncate, append or rename anywhere in this file. A transcript
belongs to a session that is very likely mid-write while this module reads it, and a
console that edited one would corrupt a live session's own record of itself.

THE JOIN IS A HEURISTIC AND THE PAYLOAD SAYS SO. There is **no pid -> sessionId binding**
for a foreground session: argv carries no id, the environment carries no `CLAUDE_SESSION_ID`,
and `lsof` shows the process holding **no handle at all** on its own transcript (measured —
docs/EPICS.md § E19.3a). Attribution is therefore cwd + newest mtime, and it **refuses
rather than guesses**: when the newest transcript carrying that cwd is older than
`max_age_s`, the answer is a named absence, not the stale file. The threshold is
calibrated by the measured gap — a live session 107s old against a next candidate 147,292s
old — so DEFAULT_MAX_AGE_S sits inside that gap with ~2 orders of magnitude of head room
each way rather than at its edge: an hour's idle session is still that session, and yesterday's
file is not.

**`CLAUDE_CONFIG_DIR` IS PER-DOMAIN, AND THAT IS THE TRAP.** Measured: 8 of 8 live sessions
carry one, none uses `~/.claude`, and a naive `~/.claude` read finds a transcript 1,196
hours stale where the live one is 107 seconds old. So the directory slug is **not**
re-derived: every `*/projects/*/` directory under every config root is globbed and matched
on the **`cwd` field recorded inside the records** — a recorded fact, read from the file,
not an implementation of Claude Code's own naming scheme.

**TOKENS ARE A SUM AND ONLY A SUM, DEDUPED ON `message.id`.** One measured session: 863
assistant records carrying 610 distinct `message.id`, the 253 extras byte-identical in
`usage` — a naive sum reads **41% high**. And the obvious dedup is also wrong: `uuid` is
unique *per record* (measured 0 duplicated uuids against 253 duplicated message ids), so
"count distinct uuids" passes any distinct-ids assertion while still charging every copy.
`_dedup_key()` is the single place that choice lives, which is what lets the suite mutate
it and prove the assertion catches the difference. Only the four top-level `usage` counters
are summed: `usage.iterations` is per-request internal accounting and summing it beside
the totals double-counts the same tokens.

**ONE FIELD IS NAMED ABSENT RATHER THAN APPROXIMATED.** Claude Code's own token totals are
not obtainable: measured on one session, the main transcript reconstructs 257,909,506
cache-read, main plus all 16 sidechain files 831,983,788, and Claude Code's own
`cost-state` says 402,755,742. None of the three reconstructions equals it, so the payload
serves the transcript sum labelled as exactly that and returns a named absence for the
tool's figure. Inferring tokens from message length would look right and be wrong, which is
the one outcome this epic exists to prevent.

EVERY FIELD IS A VALUE OR A NAMED ABSENCE — never a blank, and never a blank where a zero
belongs. Every one carries `read_at` AND `source_path`, so the page shows where a number
came from and the operator can open that file.

SCOPE. This module reads Claude Code transcripts. grok/opencode sessions (9 of 17 live panes
here) are not served by it — the epic names `~/.grok/active_sessions.json` as the reader
for those, which is a different module. A session with no matching transcript gets a named
absence, which is the honest answer rather than a second reader bolted on here.

See also:
  docs/EPICS.md § E19.3a              - the design, the measurements, the trap.
  iahp-desktop/server/server_sessions.py          - owns the pane -> cwd chain this module reads
                                        through, and is never re-derived here.
  iahp-desktop/tests/test-server-agentstate.sh   - this module's suite, including the two mutants.
"""

from __future__ import annotations

import json
import os
import subprocess
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Dict, Iterator, List, NamedTuple, Optional, Sequence, Tuple, Union

import server_sessions

StrPath = Union[str, "os.PathLike[str]"]

# Six hours. Chosen from the measured gap (live session 107s, next candidate 147,292s) with
# room on both sides: long enough that a session idle while a human thinks still answers for
# itself, short enough that yesterday's transcript is a refusal rather than a number. The
# caller may pass its own; it is a parameter, not a constant, precisely because that
# calibration is a judgement a test has to be able to exercise from both sides.
DEFAULT_MAX_AGE_S = 21600.0

# How much of each candidate transcript is read while deciding whether it belongs to this
# cwd. The head because a session records its cwd from its first record; the tail because a
# session that `cd`s mid-session leaves its newest record carrying a different cwd than the
# oldest, and the pane's live cwd matches whichever it is sitting in now. Bounded so
# attribution stays a stat-per-file cost, not a full parse of every transcript on the box.
HEAD_RECORDS = 24
TAIL_BYTES = 16384

# A model name that is not a model. Measured: 6 records in one session end in `<synthetic>`
# — placeholder records, not the model that answered. The last REAL model wins.
_SYNTHETIC_MODEL = "<synthetic>"

# The named absences. One catalogue, so a page can style/branch on the code without parsing
# prose, and so every absence in this module is greppable by name. The prose is the human
# sentence; the code is the contract.
ABSENCE = {
    "no_pane_cwd": (
        "the session has no live pane whose cwd this module can read, so there is nothing "
        "to attribute a transcript to"
    ),
    "no_config_dir": (
        "no Claude config directory holding a projects/ tree was found — CLAUDE_CONFIG_DIR "
        "is per-domain, and none of the roots this machine would search exist"
    ),
    "no_transcript_for_cwd": (
        "no transcript under any config dir records this session's cwd as its own"
    ),
    "transcript_too_old": (
        "the newest transcript for this cwd is older than the staleness threshold, so it is "
        "refused rather than served — attribution is cwd + newest mtime and there is no pid "
        "-> sessionId binding to check it against"
    ),
    "unreadable_transcript": (
        "the newest matching transcript could not be read as JSONL"
    ),
    "no_model_field": (
        "no assistant record in this transcript carries a real message.model (the "
        "<synthetic> placeholder is not one)"
    ),
    "no_effort_field": (
        "no assistant record carries a non-null effort or perTurnEffort; a null on the "
        "last record is not rendered as a value"
    ),
    "no_usage": (
        "no assistant record in this transcript carries a message.usage block"
    ),
    "tail_truncated": (
        "the final record is truncated mid-write, so the newest message is not knowable — "
        "serving the previous one as current is the lie this refuses"
    ),
    "no_last_message": (
        "no assistant record carries a text block to serve as the last message"
    ),
    "no_typed_prompt": (
        "no user record carries promptSource 'typed'; a session's first user record can be "
        "a system blob, which is not a prompt"
    ),
    "prompt_index_out_of_range": (
        "the requested prompt index is outside the range of typed prompts in this transcript"
    ),
    "not_a_git_worktree": (
        "the session's cwd is not inside a git worktree, so there is no branch to read; the "
        "transcript's own gitBranch field is not used because it was measured alternating "
        "50x mid-session"
    ),
    "tool_token_totals_not_obtainable": (
        "Claude Code's own token figure is not reconstructible from the transcript: "
        "measured on one session the main transcript sums 257,909,506 cache-read, main "
        "plus all 16 sidechain files 831,983,788, and Claude Code's own cost-state says "
        "402,755,742. None of the three equals the others, so the number is named absent "
        "rather than approximated"
    ),
}

# The four top-level usage counters, and only those. `usage.iterations` restates the same
# request's tokens per internal iteration and `usage.cache_creation` restates the 5m/1h
# split; summing either beside the totals charges the same tokens twice, which is the same
# class of defect as summing duplicate records.
USAGE_KEYS = (
    "input_tokens",
    "output_tokens",
    "cache_creation_input_tokens",
    "cache_read_input_tokens",
)


class Field(NamedTuple):
    """One answer, always shaped. `kind` is "value" or "absent" and nothing else, so a page
    never has to guess whether `value` is meaningful. `reason` is "" on a value and the
    named-absence code plus its prose on an absence — never a blank, so an unanswered field
    is visibly unanswered rather than indistinguishable from a zero. `source_path` and
    `read_at` are on BOTH shapes: the page shows where a number came from whether or not
    there was one."""
    name: str
    kind: str
    value: Optional[str]
    detail: Dict
    reason: str
    source: str
    source_path: str
    read_at: str


class Attribution(NamedTuple):
    """Which transcript, and how sure. `searched` is the denominator — how many candidate
    files the walk actually considered — so "no transcript for this cwd" is reported
    against the population it searched rather than as a bare no."""
    path: Optional[str]
    age_s: Optional[float]
    searched: int
    reason: str


class Transcript(NamedTuple):
    path: str
    records: List[dict]
    unparsed: int
    tail_truncated: bool


class AgentState(NamedTuple):
    session: str
    cwd: str
    joined: bool
    transcript: str
    attribution: str
    attribution_age_s: Optional[float]
    attribution_searched: int
    pane_command: str
    read_at: str
    fields: Dict[str, Field]

    def as_payload(self) -> Dict:
        """The JSON-ready body, and the ONLY supported way to serialise this.

        Nested NamedTuples have to become dicts: `json.dumps` serialises a tuple as a JSON
        array, so handing a caller `self._asdict()` straight returns each field as an
        unnamed eight-element list in declaration order — a shape at a surface that a
        consumer cannot read without re-deriving what position 3 means (baseline § Data
        structures at the boundary: "a cryptic positional structure in a public schema is a
        violation").
        """
        body = self._asdict()
        body["fields"] = {name: field._asdict() for name, field in self.fields.items()}
        return body


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def _config_roots(home: Optional[StrPath] = None) -> List[Path]:
    """Every place a per-domain Claude config directory could be, not one of them guessed.

    `~/.claude` plus each `~/.claude-domains/*/` — measured 8 of 8 live sessions carry a
    per-domain one and none uses `~/.claude` — plus `CLAUDE_CONFIG_DIR` when this process
    itself has one. A caller passing explicit `roots` bypasses this entirely, which is how
    the suite points the whole module at a fixture.
    """
    base = Path(home) if home is not None else Path.home()
    roots: List[Path] = []
    env = os.environ.get("CLAUDE_CONFIG_DIR")
    if env:
        roots.append(Path(env))
    roots.append(base / ".claude")
    domains = base / ".claude-domains"
    try:
        roots.extend(sorted(p for p in domains.iterdir() if p.is_dir()))
    except OSError:
        pass  # no per-domain root here is a normal machine, not a failure
    out: List[Path] = []
    seen = set()
    for r in roots:
        try:
            key = str(r.resolve())
        except OSError:
            key = str(r)
        if key not in seen:
            seen.add(key)
            out.append(r)
    return out


def _iter_candidates(roots: Sequence[StrPath]) -> List[Tuple[float, Path]]:
    """Every `<root>/projects/*/*.jsonl`, newest mtime first.

    Every `*/projects/*/` directory is globbed rather than one config dir chosen, and the
    directory SLUG is never parsed — it is not the join key. Ordering by mtime is what makes
    "the newest transcript carrying this cwd" a single walk rather than a comparison over
    the whole population.
    """
    found: List[Tuple[float, Path]] = []
    for root in roots:
        projects = Path(root) / "projects"
        try:
            project_dirs = sorted(projects.iterdir())
        except OSError:
            continue
        for project_dir in project_dirs:
            try:
                entries = list(project_dir.iterdir())
            except OSError:
                continue
            for entry in entries:
                if entry.suffix != ".jsonl" or not entry.is_file():
                    continue
                try:
                    found.append((entry.stat().st_mtime, entry))
                except OSError:
                    continue  # vanished between iterdir and stat; not a candidate
    found.sort(key=lambda item: item[0], reverse=True)
    return found


def _read_lines(path: StrPath, head: Optional[int] = None, tail: Optional[int] = None
                ) -> Iterator[str]:
    """Open READ-ONLY and yield lines. `head` stops after N lines; `tail` seeks to the end
    first and yields only the final N bytes' worth. Never mode "a", never "w", never "r+" —
    this file has no code path that can write a transcript."""
    with open(str(path), "r", encoding="utf-8", errors="replace") as fh:
        if tail is not None:
            fh.seek(0, os.SEEK_END)
            size = fh.tell()
            fh.seek(max(0, size - tail), os.SEEK_SET)
        count = 0
        for line in fh:
            if head is not None and count >= head:
                return
            count += 1
            yield line


def _parse(line: str) -> Optional[dict]:
    line = line.strip()
    if not line:
        return None
    try:
        rec = json.loads(line)
    except ValueError:
        return None
    return rec if isinstance(rec, dict) else None


def _cwds_in(path: StrPath) -> set:
    """The `cwd` values this transcript records about itself — head first, tail only if the
    head did not answer.

    Matched on the field INSIDE the records rather than on the directory name, because the
    directory slug is Claude Code's own naming scheme and re-implementing it is how a
    `~/.claude` read ends up 1,196 hours stale (module docstring). The tail is consulted
    only when the head missed: a session that `cd`s mid-session leaves its newest record
    carrying a different cwd than the oldest, and the pane's live cwd matches whichever it
    is sitting in now — but reading the tail of every candidate on the machine turns a
    200ms miss into a 400ms one for no answer. A truncated final line simply yields no
    record; that is a cwd question, not a message question.
    """
    seen = set()
    for line in _read_lines(path, head=HEAD_RECORDS):
        rec = _parse(line)
        if rec and isinstance(rec.get("cwd"), str):
            seen.add(rec["cwd"])
    if seen:
        return seen
    for line in reversed(list(_read_lines(path, tail=TAIL_BYTES))):  # last complete first
        rec = _parse(line)
        if rec is not None and isinstance(rec.get("cwd"), str):
            seen.add(rec["cwd"])
            break
    return seen


def attribute(cwd: StrPath, roots: Sequence[StrPath],
              max_age_s: float = DEFAULT_MAX_AGE_S) -> Attribution:
    """The newest transcript that records `cwd` as its own, or a refusal that names itself.

    Walks the candidates newest-first and stops at the FIRST cwd match, which is the
    newest match by construction. That match is then held to the staleness threshold:
    refusing here rather than serving is the whole point, because a stale file is not a
    smaller answer, it is a different session's answer.

    `max_age_s` is a parameter so the suite can prove the guard both ways — serve the same
    fixture with the threshold neutralized and watch the refusal disappear.
    """
    if not roots:
        return Attribution(path=None, age_s=None, searched=0, reason="no_config_dir")
    candidates = _iter_candidates(roots)
    now = time.time()
    for mtime, path in candidates:
        try:
            cwds = _cwds_in(path)
        except OSError:
            continue  # unreadable: not a match, and not evidence of one
        if str(cwd) not in cwds:
            continue
        age = now - mtime
        if age > max_age_s:
            # Everything below this point in the walk is older still, so no other match
            # for this cwd can be fresher. The refusal is decided, not provisional.
            return Attribution(
                path=str(path), age_s=age, searched=len(candidates),
                reason="transcript_too_old",
            )
        return Attribution(path=str(path), age_s=age, searched=len(candidates), reason="")
    return Attribution(path=None, age_s=None, searched=len(candidates),
                       reason="no_transcript_for_cwd")


def read_transcript(path: StrPath) -> Transcript:
    """One read-only pass over the whole transcript.

    `tail_truncated` is True when the LAST non-empty line does not parse — the signature of
    a file being appended to as it is read. It is not a nuisance flag: it means the newest
    record is not knowable, which is what makes "the last message" unanswerable while
    leaving the token sum merely incomplete.
    """
    records: List[dict] = []
    unparsed = 0
    tail_truncated = False
    pending = ""
    for line in _read_lines(path):
        if not line.strip():
            continue
        rec = _parse(line)
        if rec is None:
            unparsed += 1
            pending = line
            continue
        pending = ""
        records.append(rec)
    if pending:
        tail_truncated = True
    return Transcript(path=str(path), records=records, unparsed=unparsed,
                      tail_truncated=tail_truncated)


def _dedup_key(record: dict) -> Optional[str]:
    """The identity a duplicate usage is charged against — `message.id`, and NOTHING ELSE.

    `uuid` looks like the obvious choice and is the trap the whole field is built around:
    it is unique per RECORD (measured 0 duplicated uuids against 253 duplicated message ids
    in one session), so deduplicating on it passes every distinct-ids assertion while still
    charging every copy — 41% high. This function exists as its own named line so the suite
    can mutate exactly it and prove the total assertion catches the difference.
    """
    message = record.get("message")
    if isinstance(message, dict):
        mid = message.get("id")  # MUTANT-TARGET: the dedup key, and the only one
        if isinstance(mid, str) and mid:
            return mid
    return None


def _text_of(message: object) -> str:
    """The human-readable text of a message, whatever shape its content took. Real records
    carry content as a bare string OR as a block list; a block list mixes text with
    tool_use and thinking, and only `type == "text"` is a message (a thinking block's text
    lives under `thinking`, a tool call under `input`)."""
    if not isinstance(message, dict):
        return ""
    content = message.get("content")
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        parts = [b.get("text", "") for b in content
                 if isinstance(b, dict) and b.get("type") == "text"]
        return "\n".join(p for p in parts if isinstance(p, str) and p)
    return ""


def _message_of(record: dict) -> Optional[dict]:
    message = record.get("message")
    return message if isinstance(message, dict) else None


def _value(name: str, value: str, source: str, source_path: str, read_at: str,
           detail: Optional[Dict] = None) -> Field:
    return Field(name=name, kind="value", value=value, detail=detail or {}, reason="",
                 source=source, source_path=source_path, read_at=read_at)


def _absent(name: str, code: str, source: str, source_path: str, read_at: str,
            detail: Optional[Dict] = None) -> Field:
    return Field(name=name, kind="absent", value=None, detail=detail or {},
                 reason=f"{code}: {ABSENCE[code]}", source=source,
                 source_path=source_path, read_at=read_at)


def _model_field(records: Sequence[dict], path: str, read_at: str) -> Field:
    model = None
    synthetic = 0
    for rec in records:
        if rec.get("type") != "assistant":
            continue
        message = _message_of(rec)
        if message is None:
            continue
        name = message.get("model")
        if isinstance(name, str) and name and name != _SYNTHETIC_MODEL:
            model = name  # last REAL model wins; a later <synthetic> never overwrites it
        elif name == _SYNTHETIC_MODEL:
            synthetic += 1
    detail = {"synthetic_records": synthetic}
    if model is None:
        return _absent("model", "no_model_field", "transcript", path, read_at, detail)
    return _value("model", model, "transcript", path, read_at, detail)


def _effort_field(records: Sequence[dict], path: str, read_at: str) -> Field:
    effort = None
    source_key = None
    effort_null_on_last = False
    for rec in records:
        if rec.get("type") != "assistant":
            continue
        # Tracked on its own from the resolved value: the last record can resolve through
        # the perTurnEffort fallback while its own `effort` is null, and the page needs to
        # know that rather than be handed the string "null" in place of a value.
        effort_null_on_last = rec.get("effort") is None
        for key in ("effort", "perTurnEffort"):
            val = rec.get(key)
            if isinstance(val, str) and val:
                effort = val
                source_key = key
                break
    detail = {"source_key": source_key, "effort_null_on_last": effort_null_on_last,
              "assistant_records": sum(1 for r in records if r.get("type") == "assistant")}
    if effort is None:
        return _absent("reasoning_effort", "no_effort_field", "transcript", path, read_at,
                       detail)
    return _value("reasoning_effort", effort, "transcript", path, read_at, detail)


def _tokens_field(records: Sequence[dict], path: str, read_at: str,
                  tail_truncated: bool) -> Tuple[Field, Field]:
    """(the transcript sum, the named absence for the tool's own figure).

    Deduplicated on `message.id`. A record with NO message.id cannot be a duplicate of
    anything (there is nothing to compare), so it is counted once — dropping it would
    under-count, which is the same defect as the 41% over-count pointed the other way, and
    `records_without_id` names how many records that decision covered.
    """
    totals = {k: 0 for k in USAGE_KEYS}
    seen: set = set()
    duplicates = 0
    without_id = 0
    counted = 0
    with_usage = 0
    for rec in records:
        if rec.get("type") != "assistant":
            continue
        message = _message_of(rec)
        if message is None:
            continue
        usage = message.get("usage")
        if not isinstance(usage, dict):
            continue
        with_usage += 1
        key = _dedup_key(rec)
        if key is None:
            without_id += 1
        elif key in seen:
            duplicates += 1
            continue  # byte-identical usage already charged under this message.id
        else:
            seen.add(key)
        counted += 1
        for k in USAGE_KEYS:
            val = usage.get(k)
            if isinstance(val, int) and not isinstance(val, bool):
                totals[k] += val
    total = sum(totals.values())
    detail = dict(totals)
    detail.update({
        "total": total,
        "records_with_usage": with_usage,
        "distinct_message_ids": len(seen),
        "duplicate_records_skipped": duplicates,
        "records_without_message_id": without_id,
        "tail_truncated": tail_truncated,
        "measures": "sum of top-level usage counters over distinct message.id, main "
                    "transcript only (sidechain files are separate and are not summed)",
    })
    source = "transcript:sum(usage)"
    if counted == 0:
        return (_absent("tokens", "no_usage", source, path, read_at, detail),
                _absent("tokens_tool_reported", "tool_token_totals_not_obtainable", source,
                        path, read_at))
    return (_value("tokens", str(total), source, path, read_at, detail),
            _absent("tokens_tool_reported", "tool_token_totals_not_obtainable", source,
                    path, read_at))


def _last_message_field(records: Sequence[dict], path: str, read_at: str,
                        tail_truncated: bool) -> Field:
    detail = {}
    if tail_truncated:
        return _absent("last_message", "tail_truncated", "transcript", path, read_at, detail)
    for rec in reversed(records):
        if rec.get("type") != "assistant":
            continue
        text = _text_of(_message_of(rec))
        if not text.strip():
            continue  # a tool call or a thinking block is not a message
        detail = {"chars": len(text), "timestamp": rec.get("timestamp")}
        return _value("last_message", text, "transcript", path, read_at, detail)
    return _absent("last_message", "no_last_message", "transcript", path, read_at, detail)


def _typed_prompts(records: Sequence[dict]) -> List[str]:
    """User records whose `promptSource` is `typed`, in file order.

    The selector exists because a session's first user record is often NOT a prompt: on one
    measured transcript the first typed prompt was preceded by a `<task-notification>`
    blob carrying `promptSource: "system"`, and tool_result records carry no promptSource
    at all. Taking "the first user record" would serve the blob as the session's opening
    ask.
    """
    prompts: List[str] = []
    for rec in records:
        if rec.get("type") != "user" or rec.get("promptSource") != "typed":
            continue
        text = _text_of(_message_of(rec))
        if text.strip():
            prompts.append(text)
    return prompts


def _prompt_field(records: Sequence[dict], path: str, read_at: str,
                  prompt_index: int) -> Tuple[Field, int]:
    prompts = _typed_prompts(records)
    detail = {"typed_prompts": len(prompts), "index": prompt_index,
              "selector": "0 = first typed prompt, -1 = last"}
    if not prompts:
        return _absent("prompt", "no_typed_prompt", "transcript", path, read_at, detail), 0
    try:
        idx = prompt_index if prompt_index >= 0 else len(prompts) + prompt_index
    except TypeError:
        return _absent("prompt", "prompt_index_out_of_range", "transcript", path, read_at,
                       detail), len(prompts)
    if not 0 <= idx < len(prompts):
        detail["index"] = prompt_index
        return _absent("prompt", "prompt_index_out_of_range", "transcript", path, read_at,
                       detail), len(prompts)
    detail["chars"] = len(prompts[idx])
    detail["resolved_index"] = idx
    return _value("prompt", prompts[idx], "transcript", path, read_at, detail), len(prompts)


def _git_branch(cwd: StrPath, read_at: str) -> Field:
    """The branch, from git, at the session's LIVE cwd.

    The transcript's own `gitBranch` field was measured alternating 50x mid-session, so it
    is not consulted. `git -C <pane cwd>` is the authority because the pane's cwd is what
    the session is actually sitting in right now.
    """
    try:
        proc = subprocess.run(
            ["git", "-C", str(cwd), "rev-parse", "--abbrev-ref", "HEAD"],
            capture_output=True, text=True, timeout=5,
        )
    except (OSError, subprocess.SubprocessError):
        return _absent("branch", "not_a_git_worktree", "git rev-parse", str(cwd), read_at)
    branch = proc.stdout.strip() if proc.returncode == 0 else ""
    if not branch:
        return _absent("branch", "not_a_git_worktree", "git rev-parse", str(cwd), read_at)
    detail = {"detached": branch == "HEAD", "argv": f"git -C {cwd} rev-parse --abbrev-ref HEAD"}
    return _value("branch", branch, "git rev-parse", str(cwd), read_at, detail)


def _fields_for_transcript(transcript: Transcript, read_at: str, prompt_index: int,
                           cwd: StrPath) -> Dict[str, Field]:
    path = transcript.path
    records = transcript.records
    truncated_detail = {"unparsed_records": transcript.unparsed,
                        "tail_truncated": transcript.tail_truncated}
    fields = {
        "model": _model_field(records, path, read_at),
        "reasoning_effort": _effort_field(records, path, read_at),
        "branch": _git_branch(cwd, read_at),
        "last_message": _last_message_field(records, path, read_at,
                                            transcript.tail_truncated),
    }
    tokens, tool_tokens = _tokens_field(records, path, read_at, transcript.tail_truncated)
    tokens.detail.update(truncated_detail)
    tool_tokens.detail.update(truncated_detail)
    fields["tokens"] = tokens
    fields["tokens_tool_reported"] = tool_tokens
    prompt, _count = _prompt_field(records, path, read_at, prompt_index)
    prompt.detail.update(truncated_detail)
    fields["prompt"] = prompt
    return fields


def _all_absent(code: str, source: str, source_path: str, read_at: str,
                prompt_index: int) -> Dict[str, Field]:
    """Every field answered, all of them absent, when there is no transcript to read.
    Silence would be the defect: the page must be able to say "this session answered nothing"
    rather than render six blank rows indistinguishable from six zeros."""
    fields = {
        "model": _absent("model", code, source, source_path, read_at),
        "reasoning_effort": _absent("reasoning_effort", code, source, source_path, read_at),
        "branch": _absent("branch", code, source, source_path, read_at),
        "last_message": _absent("last_message", code, source, source_path, read_at),
        "tokens": _absent("tokens", code, source, source_path, read_at),
        "prompt": _absent("prompt", code, source, source_path, read_at,
                          {"index": prompt_index}),
    }
    fields["tokens_tool_reported"] = _absent(
        "tokens_tool_reported", "tool_token_totals_not_obtainable", source, source_path,
        read_at)
    return fields


def agent_state(session: str = "", cwd: Optional[StrPath] = None,
                roots: Optional[Sequence[StrPath]] = None,
                max_age_s: float = DEFAULT_MAX_AGE_S, prompt_index: int = 0,
                pane_command: str = "") -> AgentState:
    """One session's live agent state, read now.

    `cwd` given, the whole module works against it — which is how the suite drives a
    fixture without a tmux session. `cwd` omitted, it is resolved through server_sessions,
    which owns the pane table and is never re-derived here.

    `joined` is False whenever no transcript was served, and every field is then a named
    absence naming WHICH refusal it was. A payload is never half-joined: either the session
    has a transcript within the threshold and its fields are values, or the reason it does
    not is named on every field.
    """
    read_at = _now_iso()
    if roots is None:
        roots = _config_roots()
    cwd_str = str(cwd) if cwd is not None else ""
    if not cwd_str:
        for pane in server_sessions.list_panes():
            if pane.session == session:
                cwd_str = pane.cwd
                break
    if not cwd_str:
        path = "<unresolved>"
        return AgentState(
            session=session, cwd="", joined=False, transcript="",
            attribution="refused: no pane cwd to attribute a transcript to",
            attribution_age_s=None, attribution_searched=0, pane_command=pane_command,
            read_at=read_at,
            fields=_all_absent("no_pane_cwd", "pane cwd", path, read_at, prompt_index),
        )

    joined = attribute(cwd_str, roots, max_age_s)
    # Branch on the REASON, never on `path is None`: the staleness guard returns the path it
    # found along with its refusal, so a path-present check would serve the very file the
    # guard just rejected.
    if joined.reason:
        return AgentState(
            session=session, cwd=cwd_str, joined=False, transcript=joined.path or "",
            attribution=f"refused: {joined.reason}",
            attribution_age_s=joined.age_s, attribution_searched=joined.searched,
            pane_command=pane_command, read_at=read_at,
            fields=_all_absent(joined.reason, "transcript lookup", joined.path or cwd_str,
                              read_at, prompt_index),
        )
    try:
        transcript = read_transcript(joined.path)
    except OSError:
        return AgentState(
            session=session, cwd=cwd_str, joined=False, transcript=joined.path,
            attribution="refused: unreadable_transcript",
            attribution_age_s=joined.age_s, attribution_searched=joined.searched,
            pane_command=pane_command, read_at=read_at,
            fields=_all_absent("unreadable_transcript", "transcript", joined.path, read_at,
                              prompt_index),
        )

    fields = _fields_for_transcript(transcript, read_at, prompt_index, cwd_str)
    attribution = "cwd + newest mtime (heuristic: no pid -> sessionId binding exists)"
    if joined.age_s is not None:
        attribution += f"; transcript is {joined.age_s:.0f}s old"
    return AgentState(
        session=session, cwd=cwd_str, joined=True, transcript=joined.path,
        attribution=attribution, attribution_age_s=joined.age_s,
        attribution_searched=joined.searched, pane_command=pane_command, read_at=read_at,
        fields=fields,
    )


def from_session(session: str, prompt_index: int = 0,
                 max_age_s: float = DEFAULT_MAX_AGE_S) -> AgentState:
    """`agent_state` for a tmux session name, resolving the pane cwd through server_sessions
    and reading the pane's live foreground command so the page can show what the session is
    actually running (9 of 17 live panes here are grok/opencode, not claude — this module
    reads claude transcripts and says so by answering nothing for the others)."""
    cwd = ""
    command = ""
    try:
        for pane in server_sessions.list_panes():
            if pane.session == session:
                cwd = pane.cwd
                break
    except server_sessions.TmuxUnavailable:
        pass  # no pane table: every field answers with the named absence instead
    if cwd:
        try:
            proc = subprocess.run(
                ["tmux", "display-message", "-p", "-t", session, "#{pane_current_command}"],
                capture_output=True, text=True, timeout=5,
            )
            if proc.returncode == 0:
                command = proc.stdout.strip()
        except (OSError, subprocess.SubprocessError):
            command = ""
    return agent_state(session, cwd=cwd or None, max_age_s=max_age_s,
                       prompt_index=prompt_index, pane_command=command)