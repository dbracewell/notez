"""Tests for story 001: pinned agent skills installed from ``skills-lock.json``.

These tests are stdlib-only and never touch the network. They verify the
committed tree and run ``scripts/install_skills.py --check`` against temporary
copies of it.
"""

from __future__ import annotations

import hashlib
import json
import re
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parent.parent
LOCK_PATH = REPO_ROOT / "skills-lock.json"
SCRIPT_PATH = REPO_ROOT / "scripts" / "install_skills.py"
ROOTS = (".claude/skills", ".agents/skills")

NODNARB = "nodnarbnitram/claude-code-extensions"
NODNARB_COMMIT = "35e7f7deae689e12b94f9c242b8f59efe0f66476"
VERCEL = "vercel-labs/agent-skills"
VERCEL_COMMIT = "18e8440f8e9eebe072fe1617bf19af957e942a97"

# Table order matters.
EXPECTED_SKILLS: list[dict[str, str]] = [
    {
        "name": "tauri-v2",
        "repo": NODNARB,
        "path": ".claude/skills/tauri-v2",
        "commit": NODNARB_COMMIT,
        "license": "MIT",
    },
    {
        "name": "vite-v8",
        "repo": NODNARB,
        "path": ".claude/skills/vite-v8",
        "commit": NODNARB_COMMIT,
        "license": "MIT",
    },
    {
        "name": "vitest-v4",
        "repo": NODNARB,
        "path": ".claude/skills/vitest-v4",
        "commit": NODNARB_COMMIT,
        "license": "MIT",
    },
    {
        "name": "typescript-v6",
        "repo": NODNARB,
        "path": ".claude/skills/typescript-v6",
        "commit": NODNARB_COMMIT,
        "license": "MIT",
    },
    {
        "name": "react-best-practices",
        "repo": VERCEL,
        "path": "skills/react-best-practices",
        "commit": VERCEL_COMMIT,
        "license": "MIT",
    },
    {
        "name": "composition-patterns",
        "repo": VERCEL,
        "path": "skills/composition-patterns",
        "commit": VERCEL_COMMIT,
        "license": "MIT",
    },
]

EXPECTED_FILE_COUNTS = {
    "tauri-v2": 8,
    "vite-v8": 7,
    "vitest-v4": 7,
    "typescript-v6": 11,
    "react-best-practices": 76,
    "composition-patterns": 14,
}

FORBIDDEN_SUFFIXES = (".sh", ".py", ".js", ".ts", ".exe", ".zip")

# SHA-256 of the pre-existing, non-locked skill files at the start of story 001.
# They must be left untouched by the install.
PREEXISTING_FILES = {
    ".claude/skills/create_story/SKILL.md": (
        "f3116a75b553eb60d87a16a83a65b6981207539a97aa40e399b6acc2b2930058"
    ),
    ".agents/skills/create_story.md": (
        "842760e85aa66d25c3c33cddbf78d9da27bc09b675a4683ee1733d636fa1ca1d"
    ),
}

SHA256_RE = re.compile(r"^[0-9a-f]{64}$")
COMMIT_RE = re.compile(r"^[0-9a-f]{40}$")


# --------------------------------------------------------------------------- #
# Helpers
# --------------------------------------------------------------------------- #


def sha256_file(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def list_files(directory: Path) -> set[str]:
    """Return every file under ``directory`` as a ``/``-separated relative path."""
    return {
        p.relative_to(directory).as_posix()
        for p in directory.rglob("*")
        if p.is_file() or p.is_symlink()
    }


def parse_frontmatter(text: str) -> dict[str, str]:
    """Minimal stdlib-only YAML frontmatter parser.

    Handles top-level ``key: value`` lines, quoted single-line values, and
    multi-line values (plain or ``|``/``>`` block scalars) indented under a key.
    Raises ``ValueError`` when the frontmatter block is missing or unclosed.
    """
    lines = text.splitlines()
    if not lines or lines[0].rstrip() != "---":
        raise ValueError("SKILL.md does not start with a '---' line")
    try:
        end = next(i for i in range(1, len(lines)) if lines[i].rstrip() == "---")
    except StopIteration as exc:
        raise ValueError("frontmatter block is not closed by a '---' line") from exc

    result: dict[str, str] = {}
    current_key: str | None = None
    current_parts: list[str] = []

    def flush() -> None:
        if current_key is not None:
            result[current_key] = _clean_value(" ".join(current_parts))

    for line in lines[1:end]:
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        if line[0] in (" ", "\t"):
            if current_key is not None:
                current_parts.append(line.strip())
            continue
        if ":" not in line:
            continue
        flush()
        key, _, value = line.partition(":")
        current_key = key.strip()
        value = value.strip()
        current_parts = [] if value in ("|", ">", "|-", ">-", "|+", ">+") else [value]
    flush()
    return result


def _clean_value(value: str) -> str:
    value = value.strip()
    if len(value) >= 2 and value[0] == value[-1] and value[0] in ("'", '"'):
        value = value[1:-1].strip()
    return value


def load_lock_or_none() -> Any:
    if not LOCK_PATH.is_file():
        return None
    return json.loads(LOCK_PATH.read_text(encoding="utf-8"))


class LockMixin(unittest.TestCase):
    def lock(self) -> dict[str, Any]:
        data = load_lock_or_none()
        if data is None:
            self.fail(f"{LOCK_PATH.relative_to(REPO_ROOT)} does not exist")
        self.assertIsInstance(data, dict)
        return data  # type: ignore[no-any-return]

    def entries(self) -> list[dict[str, Any]]:
        skills = self.lock().get("skills")
        self.assertIsInstance(skills, list)
        assert isinstance(skills, list)
        return skills


# --------------------------------------------------------------------------- #
# skills-lock.json shape
# --------------------------------------------------------------------------- #


class TestLockFile(LockMixin):
    def test_lock_exists_at_repo_root(self) -> None:
        self.assertTrue(LOCK_PATH.is_file(), "skills-lock.json missing at repo root")

    def test_lock_is_valid_json_object_with_version_1(self) -> None:
        lock = self.lock()
        self.assertEqual(set(lock.keys()), {"version", "skills"})
        self.assertEqual(lock["version"], 1)
        self.assertIsInstance(lock["skills"], list)

    def test_lock_has_exactly_six_entries_in_table_order(self) -> None:
        names = [e.get("name") for e in self.entries()]
        self.assertEqual(names, [s["name"] for s in EXPECTED_SKILLS])

    def test_lock_entry_metadata_matches_table(self) -> None:
        entries = self.entries()
        self.assertEqual(len(entries), len(EXPECTED_SKILLS))
        for entry, expected in zip(entries, EXPECTED_SKILLS):
            with self.subTest(skill=expected["name"]):
                self.assertIsInstance(entry, dict)
                for key, value in expected.items():
                    self.assertIn(key, entry)
                    self.assertIsInstance(entry[key], str)
                    self.assertEqual(entry[key], value)

    def test_lock_commit_is_full_lowercase_sha(self) -> None:
        for entry in self.entries():
            with self.subTest(skill=entry.get("name")):
                self.assertRegex(entry["commit"], COMMIT_RE)

    def test_lock_files_map_is_well_formed(self) -> None:
        for entry in self.entries():
            name = entry.get("name")
            with self.subTest(skill=name):
                files = entry.get("files")
                self.assertIsInstance(files, dict)
                assert isinstance(files, dict)
                self.assertIn("SKILL.md", files)
                for rel, digest in files.items():
                    self.assertIsInstance(rel, str)
                    self.assertNotIn("\\", rel, f"{name}: {rel} uses '\\'")
                    self.assertFalse(rel.startswith("/"), f"{name}: {rel} absolute")
                    self.assertFalse(rel.startswith("./"), f"{name}: {rel}")
                    self.assertNotIn("..", rel.split("/"), f"{name}: {rel}")
                    self.assertIsInstance(digest, str)
                    self.assertRegex(digest, SHA256_RE)

    def test_lock_file_counts_match_pinned_commits(self) -> None:
        counts = {e.get("name"): len(e.get("files") or {}) for e in self.entries()}
        self.assertEqual(counts, EXPECTED_FILE_COUNTS)


# --------------------------------------------------------------------------- #
# Installed tree matches the lock
# --------------------------------------------------------------------------- #


class TestInstalledTree(LockMixin):
    def test_skill_dirs_exist_in_both_roots(self) -> None:
        for entry in self.entries():
            for root in ROOTS:
                with self.subTest(skill=entry["name"], root=root):
                    self.assertTrue((REPO_ROOT / root / entry["name"]).is_dir())

    def test_installed_file_set_equals_lock(self) -> None:
        for entry in self.entries():
            for root in ROOTS:
                skill_dir = REPO_ROOT / root / entry["name"]
                with self.subTest(skill=entry["name"], root=root):
                    self.assertTrue(skill_dir.is_dir(), f"{skill_dir} missing")
                    actual = list_files(skill_dir)
                    expected = set(entry["files"].keys())
                    self.assertEqual(
                        actual,
                        expected,
                        f"missing={sorted(expected - actual)} "
                        f"extra={sorted(actual - expected)}",
                    )

    def test_installed_file_hashes_match_lock(self) -> None:
        for entry in self.entries():
            for root in ROOTS:
                skill_dir = REPO_ROOT / root / entry["name"]
                for rel, digest in entry["files"].items():
                    with self.subTest(skill=entry["name"], root=root, file=rel):
                        path = skill_dir / rel
                        self.assertTrue(path.is_file(), f"{path} missing")
                        self.assertEqual(sha256_file(path), digest)

    def test_claude_and_agents_copies_are_identical(self) -> None:
        for entry in self.entries():
            name = entry["name"]
            a = REPO_ROOT / ROOTS[0] / name
            b = REPO_ROOT / ROOTS[1] / name
            with self.subTest(skill=name):
                self.assertTrue(a.is_dir() and b.is_dir())
                files_a = list_files(a)
                self.assertEqual(files_a, list_files(b))
                for rel in files_a:
                    self.assertEqual(
                        (a / rel).read_bytes(), (b / rel).read_bytes(), rel
                    )

    def test_no_executable_payloads(self) -> None:
        for entry in self.entries():
            for rel in entry["files"]:
                with self.subTest(skill=entry["name"], file=rel):
                    self.assertFalse(rel.lower().endswith(FORBIDDEN_SUFFIXES), rel)
            for root in ROOTS:
                skill_dir = REPO_ROOT / root / entry["name"]
                with self.subTest(skill=entry["name"], root=root):
                    self.assertTrue(skill_dir.is_dir(), f"{skill_dir} missing")
                    bad = sorted(
                        rel
                        for rel in list_files(skill_dir)
                        if rel.lower().endswith(FORBIDDEN_SUFFIXES)
                    )
                    self.assertEqual(bad, [])


# --------------------------------------------------------------------------- #
# SKILL.md frontmatter
# --------------------------------------------------------------------------- #


class TestFrontmatterParser(unittest.TestCase):
    """Sanity-check the stdlib parser itself so frontmatter tests are trustworthy."""

    def test_quoted_single_line(self) -> None:
        fm = parse_frontmatter('---\nname: foo\ndescription: "Does a thing"\n---\nbody')
        self.assertEqual(fm, {"name": "foo", "description": "Does a thing"})

    def test_multiline_indented_description(self) -> None:
        text = "---\nname: bar\ndescription:\n  First line\n  second line.\n---\n"
        fm = parse_frontmatter(text)
        self.assertEqual(fm["name"], "bar")
        self.assertEqual(fm["description"], "First line second line.")

    def test_block_scalar_description(self) -> None:
        text = "---\nname: baz\ndescription: >-\n  Folded text\n---\n"
        self.assertEqual(parse_frontmatter(text)["description"], "Folded text")

    def test_missing_opening_delimiter(self) -> None:
        with self.assertRaises(ValueError):
            parse_frontmatter("# Title\nname: x\n")

    def test_unclosed_block(self) -> None:
        with self.assertRaises(ValueError):
            parse_frontmatter("---\nname: x\ndescription: y\n")


class TestSkillFrontmatter(LockMixin):
    def test_every_installed_skill_md_has_name_and_description(self) -> None:
        for entry in self.entries():
            for root in ROOTS:
                skill_md = REPO_ROOT / root / entry["name"] / "SKILL.md"
                with self.subTest(skill=entry["name"], root=root):
                    self.assertTrue(skill_md.is_file(), f"{skill_md} missing")
                    fm = parse_frontmatter(skill_md.read_text(encoding="utf-8"))
                    self.assertTrue(fm.get("name"), f"{skill_md}: empty name")
                    self.assertTrue(
                        fm.get("description"), f"{skill_md}: empty description"
                    )

    def test_vercel_frontmatter_names_are_left_unmodified(self) -> None:
        expected = {
            "react-best-practices": "vercel-react-best-practices",
            "composition-patterns": "vercel-composition-patterns",
        }
        for name, fm_name in expected.items():
            for root in ROOTS:
                skill_md = REPO_ROOT / root / name / "SKILL.md"
                with self.subTest(skill=name, root=root):
                    self.assertTrue(skill_md.is_file(), f"{skill_md} missing")
                    fm = parse_frontmatter(skill_md.read_text(encoding="utf-8"))
                    self.assertEqual(fm.get("name"), fm_name)


# --------------------------------------------------------------------------- #
# Pre-existing skills untouched
# --------------------------------------------------------------------------- #


class TestPreexistingSkillsUntouched(unittest.TestCase):
    def test_create_story_files_unchanged(self) -> None:
        for rel, digest in PREEXISTING_FILES.items():
            with self.subTest(file=rel):
                path = REPO_ROOT / rel
                self.assertTrue(path.is_file(), f"{rel} missing")
                self.assertEqual(sha256_file(path), digest)

    def test_agents_create_story_is_still_flat_file(self) -> None:
        self.assertFalse((REPO_ROOT / ".agents/skills/create_story").exists())


# --------------------------------------------------------------------------- #
# install_skills.py --check
# --------------------------------------------------------------------------- #


def run_check(*extra: str, cwd: Path | None = None) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [sys.executable, str(SCRIPT_PATH), "--check", *extra],
        check=False,
        capture_output=True,
        text=True,
        cwd=str(cwd) if cwd else None,
        timeout=60,
    )


class TestCheckCommand(LockMixin):
    tmp: Path

    def setUp(self) -> None:
        self.assertTrue(SCRIPT_PATH.is_file(), "scripts/install_skills.py missing")
        self.assertTrue(LOCK_PATH.is_file(), "skills-lock.json missing")
        self._tmpdir = tempfile.TemporaryDirectory()
        self.tmp = Path(self._tmpdir.name)
        shutil.copy2(LOCK_PATH, self.tmp / "skills-lock.json")
        for root in ROOTS:
            src = REPO_ROOT / root
            if src.is_dir():
                shutil.copytree(src, self.tmp / root)

    def tearDown(self) -> None:
        self._tmpdir.cleanup()

    def entry(self, name: str) -> dict[str, Any]:
        for e in self.entries():
            if e["name"] == name:
                return e
        self.fail(f"{name} not in lock")

    def assert_fails_naming(
        self, result: subprocess.CompletedProcess[str], skill: str, rel: str
    ) -> None:
        self.assertEqual(result.returncode, 1, result.stderr)
        lines = [ln for ln in result.stderr.splitlines() if ln.strip()]
        self.assertTrue(lines, "expected at least one line on stderr")
        self.assertTrue(
            any(skill in ln and rel in ln for ln in lines),
            f"no stderr line names both {skill!r} and {rel!r}:\n{result.stderr}",
        )

    # -- happy paths --------------------------------------------------------

    def test_check_passes_on_committed_repo_with_default_root(self) -> None:
        # Run from an unrelated cwd to prove --root defaults to the repo root,
        # not the current directory.
        result = run_check(cwd=self.tmp.parent)
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_check_passes_on_pristine_copy(self) -> None:
        result = run_check("--root", str(self.tmp))
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_check_ignores_unlisted_skill_dirs(self) -> None:
        for root in ROOTS:
            extra = self.tmp / root / "some-unlisted-skill"
            extra.mkdir(parents=True, exist_ok=True)
            (extra / "SKILL.md").write_text("---\nname: x\ndescription: y\n---\n")
            (extra / "helper.py").write_text("print('hi')\n")
        (self.tmp / ".claude/skills/create_story").mkdir(parents=True, exist_ok=True)
        (self.tmp / ".claude/skills/create_story/SKILL.md").write_text("changed\n")
        (self.tmp / ".agents/skills/create_story.md").write_text("changed\n")
        result = run_check("--root", str(self.tmp))
        self.assertEqual(result.returncode, 0, result.stderr)

    # -- missing file -------------------------------------------------------

    def test_check_fails_on_missing_skill_md(self) -> None:
        (self.tmp / ".agents/skills/vite-v8/SKILL.md").unlink()
        result = run_check("--root", str(self.tmp))
        self.assert_fails_naming(result, "vite-v8", "SKILL.md")

    def test_check_fails_on_missing_nested_file(self) -> None:
        files = self.entry("react-best-practices")["files"]
        nested = sorted(rel for rel in files if "/" in rel)
        self.assertTrue(nested, "expected nested files in react-best-practices")
        rel = nested[0]
        (self.tmp / ".claude/skills/react-best-practices" / rel).unlink()
        result = run_check("--root", str(self.tmp))
        self.assert_fails_naming(result, "react-best-practices", rel)

    def test_check_fails_when_whole_skill_dir_missing(self) -> None:
        shutil.rmtree(self.tmp / ".agents/skills/tauri-v2")
        result = run_check("--root", str(self.tmp))
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertIn("tauri-v2", result.stderr)

    # -- extra file ---------------------------------------------------------

    def test_check_fails_on_extra_file(self) -> None:
        (self.tmp / ".claude/skills/vitest-v4/EXTRA.md").write_text("extra\n")
        result = run_check("--root", str(self.tmp))
        self.assert_fails_naming(result, "vitest-v4", "EXTRA.md")

    def test_check_fails_on_extra_nested_file(self) -> None:
        sub = self.tmp / ".agents/skills/typescript-v6/sneaky"
        sub.mkdir(parents=True, exist_ok=True)
        (sub / "payload.sh").write_text("#!/bin/sh\n")
        result = run_check("--root", str(self.tmp))
        self.assert_fails_naming(result, "typescript-v6", "sneaky/payload.sh")

    # -- hash mismatch ------------------------------------------------------

    def test_check_fails_on_appended_byte(self) -> None:
        target = self.tmp / ".claude/skills/composition-patterns/SKILL.md"
        with target.open("ab") as fh:
            fh.write(b"\n")
        result = run_check("--root", str(self.tmp))
        self.assert_fails_naming(result, "composition-patterns", "SKILL.md")

    def test_check_fails_on_modified_file_in_agents_root_only(self) -> None:
        files = self.entry("tauri-v2")["files"]
        rel = max(files)
        target = self.tmp / ".agents/skills/tauri-v2" / rel
        target.write_bytes(target.read_bytes() + b"x")
        result = run_check("--root", str(self.tmp))
        self.assert_fails_naming(result, "tauri-v2", rel)

    def test_check_fails_when_lock_hash_is_wrong(self) -> None:
        lock_path = self.tmp / "skills-lock.json"
        lock = json.loads(lock_path.read_text(encoding="utf-8"))
        lock["skills"][1]["files"]["SKILL.md"] = "0" * 64
        lock_path.write_text(json.dumps(lock, indent=2), encoding="utf-8")
        result = run_check("--root", str(self.tmp))
        self.assert_fails_naming(result, "vite-v8", "SKILL.md")

    # -- missing lock -------------------------------------------------------

    def test_check_fails_when_lock_missing(self) -> None:
        (self.tmp / "skills-lock.json").unlink()
        result = run_check("--root", str(self.tmp))
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertIn("skills-lock.json not found", result.stderr)

    def test_check_fails_when_lock_missing_in_empty_dir(self) -> None:
        with tempfile.TemporaryDirectory() as empty:
            result = run_check("--root", empty)
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertIn("skills-lock.json not found", result.stderr)


if __name__ == "__main__":
    unittest.main()
