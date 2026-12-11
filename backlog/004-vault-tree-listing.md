---
id: "004"
title: "List a vault's folders and Markdown notes as a sorted tree"
status: "backlog" # backlog | ready
depends_on: ["003"]
touched_paths:
  - "src-tauri/src/vault/tree.rs"
exclusive_locks: []
---

## User Story
As a Notez user, I want the app to see every Markdown note and folder in my vault, in a predictable order, so that the sidebar can show my vault's structure.

## Acceptance Criteria
All tests are in `src-tauri/src/vault/tree.rs` and use `vault::test_support::TempVault`.

- [ ] `pub fn list_tree(root: &Path) -> Result<Vec<TreeNode>, VaultError>` returns the root's children. The root itself is not included as a node.
- [ ] `pub enum TreeNode { Folder { name: String, path: String, children: Vec<TreeNode> }, Note { name: String, path: String } }` serializes with `#[serde(tag = "kind", rename_all = "lowercase")]`. For example, `serde_json::to_value(Note{name:"a", path:"a.md"})` equals `{"kind":"note","name":"a","path":"a.md"}`. The shape matches `TreeNode` in `src/lib/vault-types.ts`.
- [ ] A note's `name` is the file name without its final `.md` extension (in any case): `Ideas.MD` gives `"Ideas"`. A folder's `name` is its directory name. `path` is vault-relative with `/` separators and keeps the original extension, e.g. `"Projects/Ideas.MD"`.
- [ ] Only files for which `paths::is_note_path` is true are included. `a.txt`, `img.png` and `a.md.bak` are omitted.
- [ ] Any file or folder whose name starts with `.` (e.g. `.git`, `.notez`, `.DS_Store`, `.hidden.md`) is omitted, along with everything under it.
- [ ] Symlinks, whether to files or directories, are omitted and never followed. This test is `#[cfg(unix)]`.
- [ ] Folders are included even when they are empty or contain no notes. Obsidian-style vaults show empty folders.
- [ ] At every level, folders come before notes. Within each group, entries are sorted by `name.to_lowercase()`, with ties broken by the raw `name` byte order. For example, files `b.md`, `A.md`, `a.md` and dirs `Zeta/`, `alpha/` produce `[alpha, Zeta, A, a, b]`.
- [ ] Nested structure works to any depth: `Projects/2026/Q4/plan.md` appears as `Folder Projects > Folder 2026 > Folder Q4 > Note plan`, with `path` `"Projects/2026/Q4/plan.md"`.
- [ ] An empty vault returns `Ok(vec![])`.
- [ ] A missing `root`, or a `root` that is a file, returns `Err(VaultError::NotADirectory(root.display().to_string()))`.
- [ ] An unreadable subdirectory returns `Err(VaultError::Io(_))` rather than panicking. This test is `#[cfg(unix)]`: it sets the mode to `0o000` with `std::os::unix::fs::PermissionsExt`, skips itself when running as root, and restores the mode before the `TempVault` is dropped.

## Technical Notes & Interfaces
- Use only `std::fs::read_dir` and `symlink_metadata`. Do not add `walkdir`.
- Build `path` strings with `paths::to_rel_string`.
- Do not edit `vault/mod.rs`, because story 003 already declares `pub mod tree;`.

## Out of Scope
- Tauri command wrapper and state (story 006).
- File watching, caching, attachments and non-Markdown files.
- Frontend rendering (story 007).
