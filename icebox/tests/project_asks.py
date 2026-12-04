#!/usr/bin/env python3
"""Forwarder — see harness-rung.sh in this directory. project_asks.py is the claim skill's
command and stays in the library; suites execute it by path, so this forwards argv."""
import os
import sys

_LIB = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)),
                                      "..", "..", "_shared", "project_asks.py"))
os.execv(sys.executable, [sys.executable, _LIB] + sys.argv[1:])
