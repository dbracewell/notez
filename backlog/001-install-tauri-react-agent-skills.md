---
id: "001"
title: "Install pinned Tauri v2 + React/TS agent skills"
status: "ready" # backlog | ready
depends_on: []
touched_paths:
   - "skills-lock.json"
   - "scripts/install_skills.py"
   - "tests/test_skills_install.py"
   - ".claude/skills/tauri-v2/"
   - ".claude/skills/vite-v8/"
   - ".claude/skills/vitest-v4/"
   - ".claude/skills/typescript-v6/"
   - ".claude/skills/react-best-practices/"
   - ".claude/skills/composition-patterns/"
   - ".agents/skills/tauri-v2/"
   - ".agents/skills/vite-v8/"
   - ".agents/skills/vitest-v4/"
   - ".agents/skills/typescript-v6/"
   - ".agents/skills/react-best-practices/"
   - ".agents/skills/composition-patterns/"
exclusive_locks: []
---

## User Story

As a developer building a Tauri v2 desktop app with a React + TypeScript (Vite) frontend, I want a curated, pinned set of agent skills installed in this repo for both Claude Code (`.claude/skills/`) and other agents (`.agents/skills/`), so that coding agents follow current Tauri v2, Vite, Vitest, TypeScript and React practices, and anyone can reproduce the install.

## Selected Skills (discovery already done: install exactly these)

| Install name           | Upstream repo                          | Upstream path                  | Pinned commit                              | License |
| ---------------------- | -------------------------------------- | ------------------------------ | ------------------------------------------ | ------- |
| `tauri-v2`             | `nodnarbnitram/claude-code-extensions` | `.claude/skills/tauri-v2`      | `35e7f7deae689e12b94f9c242b8f59efe0f66476` | MIT     |
| `vite-v8`              | `nodnarbnitram/claude-code-extensions` | `.claude/skills/vite-v8`       | `35e7f7deae689e12b94f9c242b8f59efe0f66476` | MIT     |
| `vitest-v4`            | `nodnarbnitram/claude-code-extensions` | `.claude/skills/vitest-v4`     | `35e7f7deae689e12b94f9c242b8f59efe0f66476` | MIT     |
| `typescript-v6`        | `nodnarbnitram/claude-code-extensions` | `.claude/skills/typescript-v6` | `35e7f7deae689e12b94f9c242b8f59efe0f66476` | MIT     |
| `react-best-practices` | `vercel-labs/agent-skills`             | `skills/react-best-practices`  | `18e8440f8e9eebe072fe1617bf19af957e942a97` | MIT     |
| `composition-patterns` | `vercel-labs/agent-skills`             | `skills/composition-patterns`  | `18e8440f8e9eebe072fe1617bf19af957e942a97` | MIT     |

## Acceptance Criteria

- [ ] `skills-lock.json` exists at the repo root and is a JSON object `{"version": 1, "skills": [...]}`. `skills` holds exactly the 6 entries in the table above, in table order. Each entry has the string keys `name`, `repo`, `path`, `commit`, `license`, with values equal to the table's. `commit` matches `^[0-9a-f]{40}$`.
- [ ] Each entry also has a `files` object that maps every file's path, relative to the skill folder and using `/` separators, to the lowercase hex SHA-256 of that file's bytes at the pinned commit. `files` includes `SKILL.md`.
- [ ] For every lock entry and for each root `R` in `[".claude/skills", ".agents/skills"]`, the directory `R/<name>/` exists. Its set of files (recursive, relative paths) equals the keys of `files` exactly: nothing missing and nothing extra. Each file's SHA-256 equals the value in the lock.
- [ ] As a result, `.claude/skills/<name>/` and `.agents/skills/<name>/` are byte-for-byte identical for all 6 skills.
- [ ] Every installed `SKILL.md` starts with a YAML frontmatter block, delimited by a `---` line at the top and a closing `---` line. The block contains a non-empty `name:` and a non-empty `description:`. A test parses this with a stdlib-only line parser. `description` may be a quoted single-line string or a multi-line value indented under `description:`, as in `composition-patterns`.
- [ ] No installed skill directory contains files ending in `.sh`, `.py`, `.js`, `.ts`, `.exe` or `.zip`. Every upstream skill in the table is markdown/JSON only. This test guards against future lock edits that would pull in executable payloads.
- [ ] `python3 scripts/install_skills.py --check` exits `0` when the installed files match `skills-lock.json`. It exits `1` and prints at least one line to stderr naming the skill and the relative file path when any of these holds: a file is missing, a file is extra, or a hash differs. Test this with a temp copy of the tree, for example by deleting `.agents/skills/vite-v8/SKILL.md` or appending a byte to a file. The `--root <dir>` argument, which defaults to the repo root, points the check at that copy.
- [ ] `python3 scripts/install_skills.py --check --root <dir>` exits `1` with the stderr message `skills-lock.json not found` when `<dir>/skills-lock.json` is missing.
- [ ] The existing skill `.claude/skills/create_story/SKILL.md` and the existing file `.agents/skills/create_story.md` are unchanged after install. `--check` ignores skill directories that are not listed in the lock.

## Technical Notes & Interfaces

- **Tests:** `tests/test_skills_install.py` uses Python 3 stdlib `unittest` only (`json`, `hashlib`, `pathlib`, `subprocess`, `tempfile`, `shutil`). Run it with `python3 -m unittest discover -s tests`. The tests must not touch the network. They verify the committed tree and run `install_skills.py --check` against temp copies.
- **Installer:** `scripts/install_skills.py` uses the stdlib only and has two modes:
   - `--check [--root DIR]` verifies the tree, offline. This is the mode the tests run.
   - `--install [--root DIR]`: for each lock entry, `git clone --filter=blob:none` the repo into a temp dir, `git checkout <commit>`, then copy `<path>/` into both `R/<name>/` (replacing any existing dir of that name). After copying, it runs `--check`. This mode needs network access and is **not** covered by unit tests.
- **Generating the lock:** the Green agent creates `skills-lock.json` by cloning each repo at the pinned commit and hashing the files. It then runs `--install` once and commits the installed files. Tests compare against the committed result.
- The upstream folder name is the install name. Note that frontmatter `name:` differs for the two Vercel skills (`vercel-react-best-practices`, `vercel-composition-patterns`). Leave upstream content unmodified, because the hashes depend on it.
- Expected file counts at the pinned commits: `tauri-v2` 8, `vite-v8` 7, `vitest-v4` 7, `typescript-v6` 11, `react-best-practices` 76, `composition-patterns` 14. If the counts don't match, stop and report; do not substitute another commit.

## Out of Scope

- Scaffolding the Tauri app itself (`src-tauri/`, `package.json`, `vite.config.ts`). That needs a separate story with the `lockfile` lock.
- Moving or converting the existing flat `.agents/skills/create_story.md` into directory form.
- Adding other skills, an auto-update command, or a CI workflow.
- Editing upstream skill content, including renaming frontmatter `name:` fields.
- Installing `dchuk/claude-code-tauri-skills` (it has no license file) or `NikolaKaplin/tauri-react-skills` (it is very new and unproven). Both were rejected during discovery.
