#!/usr/bin/env python3
"""Install or verify the pinned agent skills listed in ``skills-lock.json``.

Usage:
    python3 scripts/install_skills.py --check [--root DIR]
    python3 scripts/install_skills.py --install [--root DIR]

``--check`` is offline: it verifies that ``R/<name>/`` for each root ``R`` in
``.claude/skills`` and ``.agents/skills`` holds exactly the files listed in the
lock, with matching SHA-256 hashes. ``--install`` clones each upstream repo at
the pinned commit, copies the skill folder into both roots, then runs the check.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any

LOCK_NAME = "skills-lock.json"
ROOTS = (".claude/skills", ".agents/skills")
DEFAULT_ROOT = Path(__file__).resolve().parent.parent
COMMIT_RE = re.compile(r"^[0-9a-f]{40}$")
REPO_RE = re.compile(r"^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$")


def validate_name(name: object) -> str | None:
    """Return an error if ``name`` is not a single safe path component."""
    if (
        not isinstance(name, str)
        or name in ("", ".", "..")
        or "/" in name
        or "\\" in name
        or Path(name).is_absolute()
    ):
        return f"invalid skill name {name!r}"
    return None


def validate_path(path: object) -> str | None:
    """Return an error if ``path`` is not a relative path without ``..``."""
    if not isinstance(path, str) or not path:
        return f"invalid skill path {path!r}"
    parts = path.replace("\\", "/").split("/")
    if path.startswith(("/", "\\")) or Path(path).is_absolute() or ".." in parts:
        return f"invalid skill path {path!r}"
    return None


def validate_entry(entry: dict[str, Any]) -> list[str]:
    errors: list[str] = []
    for err in (validate_name(entry.get("name")), validate_path(entry.get("path"))):
        if err:
            errors.append(err)
    commit = entry.get("commit")
    if not isinstance(commit, str) or not COMMIT_RE.match(commit):
        errors.append(f"invalid commit {commit!r}")
    repo = entry.get("repo")
    if not isinstance(repo, str) or not REPO_RE.match(repo) or ".." in repo:
        errors.append(f"invalid repo {repo!r}")
    return errors


def skill_target(root: Path, skills_root: str, name: str) -> Path:
    """Return ``root/skills_root/name``, refusing anything that escapes it."""
    base = (root / skills_root).resolve()
    target = root / skills_root / name
    if target.resolve().parent != base:
        raise ValueError(f"skill name {name!r} escapes {skills_root}")
    return target


def sha256_file(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def list_files(directory: Path) -> set[str]:
    return {
        p.relative_to(directory).as_posix()
        for p in directory.rglob("*")
        if p.is_file() or p.is_symlink()
    }


def load_lock(root: Path) -> dict[str, Any] | None:
    lock_path = root / LOCK_NAME
    if not lock_path.is_file():
        return None
    data: dict[str, Any] = json.loads(lock_path.read_text(encoding="utf-8"))
    return data


def check(root: Path) -> list[str]:
    """Return a list of problems; empty when the tree matches the lock."""
    lock = load_lock(root)
    if lock is None:
        return [f"{LOCK_NAME} not found in {root}"]

    errors: list[str] = []
    for entry in lock.get("skills", []):
        name = entry.get("name")
        name_err = validate_name(name)
        if name_err:
            errors.append(name_err)
            continue
        assert isinstance(name, str)
        expected: dict[str, str] = entry["files"]
        for skills_root in ROOTS:
            try:
                skill_dir = skill_target(root, skills_root, name)
            except ValueError as exc:
                errors.append(str(exc))
                continue
            if not skill_dir.is_dir():
                errors.append(f"{skills_root}/{name}: skill directory missing")
                continue
            actual = list_files(skill_dir)
            for rel in sorted(set(expected) - actual):
                errors.append(f"{skills_root}/{name}: missing file {rel}")
            for rel in sorted(actual - set(expected)):
                errors.append(f"{skills_root}/{name}: extra file {rel}")
            for rel in sorted(actual & set(expected)):
                path = skill_dir / rel
                if path.is_symlink() or not path.is_file():
                    errors.append(
                        f"{skills_root}/{name}: unexpected symlink or non-file {rel}"
                    )
                elif sha256_file(path) != expected[rel]:
                    errors.append(f"{skills_root}/{name}: hash mismatch {rel}")
    return errors


def run_check(root: Path) -> int:
    errors = check(root)
    for err in errors:
        print(err, file=sys.stderr)
    if errors:
        return 1
    print("skills OK")
    return 0


def install(root: Path) -> int:
    lock = load_lock(root)
    if lock is None:
        print(f"{LOCK_NAME} not found in {root}", file=sys.stderr)
        return 1

    entries: list[dict[str, Any]] = lock.get("skills", [])
    problems = [
        f"skill entry {i}: {err}"
        for i, entry in enumerate(entries)
        for err in validate_entry(entry)
    ]
    if not problems:
        for entry in entries:
            for skills_root in ROOTS:
                try:
                    skill_target(root, skills_root, entry["name"])
                except ValueError as exc:
                    problems.append(str(exc))
    if problems:
        for err in problems:
            print(err, file=sys.stderr)
        return 1

    with tempfile.TemporaryDirectory() as tmp:
        clones: dict[tuple[str, str], Path] = {}
        for entry in entries:
            key = (entry["repo"], entry["commit"])
            if key not in clones:
                dest = Path(tmp) / str(len(clones))
                url = f"https://github.com/{entry['repo']}.git"
                subprocess.run(
                    ["git", "clone", "--quiet", "--filter=blob:none", url, str(dest)],
                    check=True,
                )
                subprocess.run(
                    ["git", "-C", str(dest), "checkout", "--quiet", entry["commit"]],
                    check=True,
                )
                clones[key] = dest
            clone_root = clones[key].resolve()
            src = clones[key] / entry["path"]
            if not src.resolve().is_relative_to(clone_root) or not src.is_dir():
                print(
                    f"{entry['name']}: path {entry['path']!r} is not a directory "
                    f"inside {entry['repo']}",
                    file=sys.stderr,
                )
                return 1
            for skills_root in ROOTS:
                target = skill_target(root, skills_root, entry["name"])
                if target.is_symlink() or target.is_file():
                    target.unlink()
                elif target.exists():
                    shutil.rmtree(target)
                shutil.copytree(src, target, symlinks=True)

    return run_check(root)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--check", action="store_true", help="verify installed skills")
    mode.add_argument("--install", action="store_true", help="install pinned skills")
    parser.add_argument(
        "--root", type=Path, default=DEFAULT_ROOT, help="repo root (default: this repo)"
    )
    args = parser.parse_args(argv)
    root: Path = args.root.resolve()
    if args.install:
        return install(root)
    return run_check(root)


if __name__ == "__main__":
    sys.exit(main())
