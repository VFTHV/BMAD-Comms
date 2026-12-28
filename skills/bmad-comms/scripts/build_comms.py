#!/usr/bin/env python3
"""Build the single-file chat page from the split sources in scripts/comms/ (BC-047).

The chat UI is authored as small files:

    comms/index.html        page shell with include directives
    comms/partials/*.html   markup, one file per area of the page
    comms/css/*.css         styles, one file per area
    comms/js/*.js           script, one file per concern, in load order

A directive is a line of its own:

    <!-- @include partials/header.html -->      paste the file as is
    <!-- @include css/base.css indent=2 -->     paste it, indenting each line

Paths are relative to the file that holds the directive, and included files may
hold directives themselves. The JS files are pasted inside one IIFE in
index.html, so they share one scope exactly like the old single file did, and
the built page needs no module loader or server: it still opens from file://.

setup_comms.py calls build_page() and writes the result to
<BRIDGE_DIR>/comms.html after filling in the __PLACEHOLDERS__.

Run it directly to print the built page, or check that a page matches:

    python3 build_comms.py > /tmp/x.html
    python3 build_comms.py --check path/to/comms.html
"""

from __future__ import annotations

import argparse
import os
import re
import sys

SCRIPTS_DIR = os.path.dirname(os.path.abspath(__file__))
SOURCE_DIR = os.path.join(SCRIPTS_DIR, "comms")
INDEX = os.path.join(SOURCE_DIR, "index.html")
DIRECTIVE = re.compile(r"^(?P<lead>\s*)<!-- @include (?P<path>\S+)(?: indent=(?P<indent>\d+))? -->\s*$")
MAX_DEPTH = 8


def _read(path: str) -> str:
    with open(path, encoding="utf-8") as fh:
        return fh.read()


def _expand(path: str, depth: int = 0) -> list[str]:
    if depth > MAX_DEPTH:
        raise ValueError(f"includes nested too deeply at {path}")
    base = os.path.realpath(SOURCE_DIR)
    out: list[str] = []
    for line in _read(path).splitlines():
        match = DIRECTIVE.match(line)
        if not match:
            out.append(line)
            continue
        target = os.path.realpath(os.path.join(os.path.dirname(path), match.group("path")))
        if not target.startswith(base + os.sep):
            raise ValueError(f"include outside {SOURCE_DIR}: {match.group('path')}")
        pad = " " * int(match.group("indent") or 0)
        for inner in _expand(target, depth + 1):
            out.append(pad + inner if inner.strip() else inner)
    return out


def build_page(index: str = INDEX) -> str:
    """Return the full chat page (or another page under comms/, such as the
    hub's comms/hub/index.html, BC-083) with every include pasted in."""
    return "\n".join(_expand(index)) + "\n"


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n", 1)[0])
    parser.add_argument("--check", metavar="HTML", help="Exit 1 if HTML differs from the build")
    args = parser.parse_args()
    page = build_page()
    if args.check:
        same = _read(args.check) == page
        print("match" if same else "differs", file=sys.stderr)
        return 0 if same else 1
    sys.stdout.write(page)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
