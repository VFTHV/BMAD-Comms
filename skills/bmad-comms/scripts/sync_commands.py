#!/usr/bin/env python3
"""Expose global commands from ~/.agents/commands as ~/.claude/commands symlinks.

`~/.agents/commands` is the single source of truth for global slash commands.
Claude Code only discovers commands under `~/.claude/commands`, so this script
creates missing `<name>.md` symlinks there. It never overwrites existing
non-symlink files or symlinks that point elsewhere; those are reported as
warnings/conflicts for the user to resolve.

Usage:
  sync_commands.py            # link missing commands, report conflicts
  sync_commands.py --dry-run  # show what would be linked, change nothing
  sync_commands.py --check    # report missing/conflicting commands; exit 1 if any
"""

from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path

DEFAULT_AGENTS_DIR = Path.home() / ".agents" / "commands"
DEFAULT_CLAUDE_DIR = Path.home() / ".claude" / "commands"


def sync_commands(
    agents_dir: str | os.PathLike | None = None,
    claude_dir: str | os.PathLike | None = None,
    *,
    dry_run: bool = False,
    check_only: bool = False,
) -> dict:
    agents_path = Path(agents_dir or DEFAULT_AGENTS_DIR).expanduser()
    claude_path = Path(claude_dir or DEFAULT_CLAUDE_DIR).expanduser()
    result: dict = {
        "agents_dir": str(agents_path),
        "claude_dir": str(claude_path),
        "linked": [],
        "would_link": [],
        "ok": [],
        "missing": [],
        "conflicts": [],
        "identical": [],
        "stale": [],
        "errors": [],
    }
    if not agents_path.is_dir():
        result["errors"].append(f"commands source directory not found: {agents_path}")
        return result
    if not check_only and not dry_run:
        try:
            claude_path.mkdir(parents=True, exist_ok=True)
        except OSError as exc:
            result["errors"].append(f"cannot create {claude_path}: {exc}")
            return result

    for src in sorted(agents_path.glob("*.md")):
        if not src.is_file():
            continue
        src_real = src.resolve()
        dst = claude_path / src.name
        if os.path.islink(dst) or dst.exists():
            if dst.is_symlink():
                try:
                    target = Path(os.path.realpath(dst))
                except OSError:
                    target = None
                if target == src_real:
                    result["ok"].append(src.name)
                else:
                    result["conflicts"].append(
                        (src.name, f"symlink points to {os.readlink(dst)}")
                    )
            else:
                same = False
                try:
                    same = dst.read_bytes() == src.read_bytes()
                except OSError:
                    same = False
                if same:
                    result["identical"].append(
                        (src.name, "existing non-symlink copy has identical content; not replaced")
                    )
                else:
                    result["conflicts"].append(
                        (src.name, "existing non-symlink copy differs (stale); not overwritten")
                    )
            continue

        if check_only:
            result["missing"].append(src.name)
        elif dry_run:
            result["would_link"].append(src.name)
        else:
            try:
                os.symlink(str(src_real), str(dst))
                result["linked"].append(src.name)
            except FileExistsError:
                result["conflicts"].append((src.name, "appeared while syncing; not overwritten"))
            except OSError as exc:
                result["errors"].append(f"failed to link {src.name}: {exc}")

    if claude_path.is_dir():
        agents_real = str(agents_path.resolve()) + os.sep
        for entry in sorted(claude_path.iterdir()):
            if entry.is_symlink():
                target = os.path.realpath(entry)
                if target.startswith(agents_real) and not os.path.exists(target):
                    result["stale"].append((entry.name, f"dangling symlink -> {os.readlink(entry)}"))
    return result


def print_report(
    result: dict,
    *,
    dry_run: bool = False,
    check_only: bool = False,
    show_identical: bool = True,
) -> int:
    for error in result.get("errors", []):
        print(f"error: {error}", file=sys.stderr)
    for name in result.get("linked", []):
        print(f"linked {name} -> {result['agents_dir']}/{name}")
    for name in result.get("would_link", []):
        print(f"would-link {name} -> {result['agents_dir']}/{name}")
    for name in result.get("missing", []):
        print(f"missing {name} (not linked in {result['claude_dir']})")
    for name, detail in result.get("conflicts", []):
        print(f"WARN {name}: {detail}")
    if show_identical:
        for name, detail in result.get("identical", []):
            print(f"WARN {name}: {detail}")
    for name, detail in result.get("stale", []):
        print(f"WARN stale {name}: {detail}")
    if not result.get("linked") and not result.get("would_link") and not result.get("missing"):
        shown_identical = show_identical and result.get("identical")
        if not result.get("conflicts") and not result.get("stale") and not result.get("errors") and not shown_identical:
            in_sync = len(result.get("ok", [])) + len(result.get("identical", []))
            print(f"commands in sync ({in_sync})")
    if result.get("errors"):
        return 2
    if check_only and (
        result.get("missing") or result.get("conflicts") or result.get("identical") or result.get("stale")
    ):
        return 1
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Symlink ~/.agents/commands/*.md into ~/.claude/commands/"
    )
    parser.add_argument(
        "--agents-dir",
        default=str(DEFAULT_AGENTS_DIR),
        help="Source directory for global commands (default: ~/.agents/commands)",
    )
    parser.add_argument(
        "--claude-dir",
        default=str(DEFAULT_CLAUDE_DIR),
        help="Claude Code commands directory (default: ~/.claude/commands)",
    )
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument(
        "--dry-run",
        action="store_true",
        help="Report what would be linked without changing anything",
    )
    mode.add_argument(
        "--check",
        action="store_true",
        help="Report missing/conflicting commands and exit nonzero if action is needed",
    )
    args = parser.parse_args()
    result = sync_commands(
        args.agents_dir,
        args.claude_dir,
        dry_run=args.dry_run,
        check_only=args.check,
    )
    return print_report(result, dry_run=args.dry_run, check_only=args.check)


if __name__ == "__main__":
    raise SystemExit(main())
