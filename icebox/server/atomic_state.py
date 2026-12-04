#!/usr/bin/env python3
"""atomic_state — the ONE place that knows how a shared server state file is locked.

THE DEFECT THIS EXISTS TO PREVENT, stated once so no module has to rediscover it: a lock
held only for the WRITE does not make a read-modify-write safe. Two writers can both read
the same base, both build on it, and both write — and the second write discards whatever
the first one added. The write is atomic (a reader never sees half a file) and the file
is still WRONG. A union merge does not save it either: the union merges into whatever the
reader saw, and if what the reader saw is stale, the union is stale too.

WHILE THIS WAS NOT REACHABLE, IT WAS NOT A DEFECT. The server's singleton lock was one per
REPOSITORY, so two servers could never run at once in one repo and the write path was
unreachable from two writers. It is now PER-PORT (`<runtime>/lock.<port>/pid`), because the
shared lock meant a fixture stopping "its own" server killed the operator's server and two
servers on two ports could not coexist. Concurrent servers are a SUPPORTED state now, so
every shared state file has to be correct under concurrency, and the place that gets it
wrong is the one nobody re-reads.

THE LOCK IS A SIBLING FILE, `<path>.lock`, and it is the SAME sibling for every writer of
one data file — one lock per data file, never two. `flock` follows the inode, and every
writer here ends in `os.replace`, which swaps the inode the data file points at out from
under any lock held on the data file itself; a lock on the data file's own inode stops
protecting anything the moment the first writer finishes. The sibling's own inode never
changes, so every writer serialises on the same object for ever.

THE READ IS INSIDE THE LOCK, and that is the whole point of the module. `update_json()`
takes the lock, THEN reads, THEN lets the caller mutate, THEN writes — one critical
section over the whole cycle, so a second writer cannot read a base the first writer is
about to change.

WHAT THIS MODULE DOES NOT DO: it does not know what any of these files contain, and it does
not know how any of them are formatted. `read` and `write` are the CALLER's functions, so
each state file keeps its own shape, its own default-on-corrupt behaviour and its own bytes
on disk. What they share is the LOCK, and there is exactly one implementation of it.

See also:
  iahp-desktop/server/server_registry.py - the registry cache; the read-modify-write that was the
                                first casualty of concurrent servers becoming legal.
  iahp-desktop/server/server_config.py   - .agents.local.json, which already did this correctly
                                (its `_atomic_update_local` is the precedent).
  iahp-desktop/server/server_daemons.py  - the daemon record file.
"""

from __future__ import annotations

import fcntl
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Callable, Dict

__all__ = ["lock_path_for", "locked", "update_json"]


def lock_path_for(path) -> str:
    """The lock file that guards `path`: a SIBLING, `<path>.lock`.

    A lock ON the data file's own inode stops protecting anything the moment that inode is
    replaced — and `os.replace` is how every writer here keeps a reader from seeing half
    a file. The sibling's inode never changes, so every writer of one data file serialises
    on the same object, for ever, without any of them having to agree on anything else."""
    return str(path) + ".lock"


@contextmanager
def locked(path, lock_path=None):
    """The exclusive lock over one state file, held for as long as the block runs.

    The lock is released on the way out even when the body raises, because a lock left
    held by a crashed writer is a server that can never write that file again — a worse
    failure than the race this prevents.

    `flock` is advisory and follows the OPEN FILE DESCRIPTION, so two writers in the SAME
    process (the request thread and the background watcher, say) serialise correctly too:
    each opens its own descriptor, and the second blocks until the first lets go. That is
    also why no caller may take this lock TWICE — a second `locked()` on the same file from
    the same thread would wait on itself for ever.

    `lock_path` says WHERE the lock file is, for the one case where it is not beside the
    data file: a definition that lives at a PROJECT ROOT, whose lock lives in the server's
    runtime directory instead, because a lock is a concurrency artefact and a lock in the
    operator's working tree is a file they never asked for in a directory they version
    (docs/DESIGN.md § Schedule, "WHERE THE LOCK FOR A PROJECT-ROOT FILE LIVES"). The
    override changes WHERE the lock is; it never removes one. The default — the sibling —
    stays the rule for every other state file, so there is still exactly ONE
    implementation of this discipline."""
    target = str(lock_path) if lock_path is not None else lock_path_for(path)
    p = Path(target)
    p.parent.mkdir(parents=True, exist_ok=True)
    with open(target, "a+") as lockfh:
        fcntl.flock(lockfh, fcntl.LOCK_EX)
        try:
            yield
        finally:
            fcntl.flock(lockfh, fcntl.LOCK_UN)


def update_json(path, mutate: Callable[[Dict], Any],
                read: Callable[[Any], Dict],
                write: Callable[[Any, Dict], None],
                lock_path=None) -> Any:
    """THE ONLY sanctioned read-modify-write on a shared JSON state file.

    `mutate` receives the dict `read` just loaded — the FRESH one, read under the lock —
    and changes it in place. Whatever it does not touch is written back unchanged, which is
    the foreign-key-preservation property `iahp-desktop/server/server_config.py`'s `_atomic_update_local`
    established.

    `mutate`'s return value is returned to the caller, so a caller that needs to know what
    it found (the entry it removed, the refusal it raised) gets it without a second read.
    A `mutate` that RAISES leaves the file untouched: the write below it never runs.

    `read` and `write` are the caller's, because each state file has its own shape, its own
    default-when-corrupt behaviour and its own bytes on disk. What they share is the lock,
    and there is exactly one implementation of it.

    `lock_path` is the same override `locked()` takes, passed through: a data file whose
    lock does not live beside it still goes through THIS function, so it still gets the
    read inside the lock, the mutate inside the lock and the write inside the lock."""
    with locked(path, lock_path=lock_path):
        data = read(path)
        result = mutate(data)
        write(path, data)
        return result
