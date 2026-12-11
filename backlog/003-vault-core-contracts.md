---
id: "003"
title: "Add vault core: error type, safe path resolution, shared TS contracts"
status: "backlog" # backlog | ready
depends_on: ["002"]
touched_paths:
  - "src-tauri/src/lib.rs"
  - "src-tauri/src/vault/mod.rs"
  - "src-tauri/src/vault/error.rs"
  - "src-tauri/src/vault/paths.rs"
  - "src-tauri/src/vault/tree.rs"
  - "src-tauri/src/vault/notes.rs"
  - "src-tauri/src/vault/test_support.rs"
  - "src/lib/vault-types.ts"
  - "src/lib/vault-types.test.ts"
exclusive_locks: ["shared_types"]
---

## User Story
As a Notez developer, I want one vetted way to turn a vault-relative path from the webview into a filesystem path, plus a shared error and data contract between Rust and TypeScript. Then the tree, note I/O and UI stories can be built in parallel without path-traversal bugs or mismatched shapes.

## Acceptance Criteria

### `VaultError` (`src-tauri/src/vault/error.rs`, unit tests in-file)
- [ ] `pub enum VaultError { NoVaultOpen, NotADirectory(String), NotFound(String), OutsideVault(String), NotAMarkdownFile(String), Io(String) }` derives `Debug, Clone, PartialEq, Eq`.
- [ ] `Display` produces exactly:
  - `"No vault is open"`
  - `"Not a directory: {0}"`
  - `"Not found: {0}"`
  - `"Path is outside the vault: {0}"`
  - `"Not a Markdown file: {0}"`
  - `"I/O error: {0}"`
- [ ] `serde_json::to_value(VaultError::NotFound("a.md".into()))` equals `{"kind":"NotFound","message":"Not found: a.md"}`. Every variant serializes as `{"kind": "<VariantName>", "message": "<Display>"}`.
- [ ] `impl std::error::Error for VaultError`.

### `resolve_in_vault` (`src-tauri/src/vault/paths.rs`, unit tests in-file)
Signature: `pub fn resolve_in_vault(root: &Path, rel: &str) -> Result<PathBuf, VaultError>`.
- [ ] `resolve_in_vault(root, "Daily/2026-12-11.md")` returns `root.join("Daily").join("2026-12-11.md")`. The target does not need to exist.
- [ ] These all return `Err(VaultError::OutsideVault(rel.to_string()))`:
  - `""`
  - `"/etc/passwd"`
  - `"../secret.md"`
  - `"a/../../b.md"`
  - `"a/./b.md"`
  - `"a//b.md"`
  - `"a\\b.md"`
  - `"C:/x.md"`
  - `"a/b.md/"` (trailing slash)
  - any `rel` containing `\0`
- [ ] (`#[cfg(unix)]`) The vault holds a symlink `link -> <dir outside vault>`. `resolve_in_vault(root, "link/x.md")` returns `OutsideVault`, even though `x.md` does not exist. The rule: canonicalize the deepest existing ancestor of the target and require that it starts with the canonicalized `root`.
- [ ] If `root` does not exist or is not a directory, it returns `Err(VaultError::NotADirectory(root.display().to_string()))`.

### `is_note_path` and `to_rel_string` (`paths.rs`)
- [ ] `pub fn is_note_path(rel: &str) -> bool` is `true` for `"a.md"`, `"A/B.MD"` and `"x y.Md"`, and `false` for `".md"`, `"a.txt"`, `"a.md.bak"` and `"folder/"`.
- [ ] `pub fn to_rel_string(root: &Path, abs: &Path) -> Option<String>` returns `Some("Daily/a.md")` for `root/Daily/a.md` (always with `/` separators), `Some("")` for `root` itself, and `None` for a path outside `root`.

### Test support (`src-tauri/src/vault/test_support.rs`, `#[cfg(test)]` only)
- [ ] `pub struct TempVault` with `pub fn new() -> TempVault`, `pub fn path(&self) -> &Path`, `pub fn write(&self, rel: &str, contents: &str)` (creates parent dirs) and `pub fn mkdir(&self, rel: &str)`. It is created under `std::env::temp_dir()` with a unique name (pid + nanos + atomic counter) and is removed in `Drop`. Its tests show that two `TempVault`s get different paths and that the dir is gone after drop.

### Module skeleton
- [ ] `src-tauri/src/vault/mod.rs` declares `pub mod error; pub mod paths; pub mod tree; pub mod notes;` and `#[cfg(test)] pub mod test_support;`.
- [ ] `tree.rs` and `notes.rs` are created with only a `//!` doc comment. Stories 004 and 005 fill them in, so they never need to edit `mod.rs`.
- [ ] `lib.rs` adds `pub mod vault;`. No commands are registered.

### TypeScript contract (`src/lib/vault-types.ts`, tests in `vault-types.test.ts`)
- [ ] It exports:
  ```ts
  export type VaultErrorKind = "NoVaultOpen" | "NotADirectory" | "NotFound" | "OutsideVault" | "NotAMarkdownFile" | "Io";
  export type VaultError = { kind: VaultErrorKind; message: string };
  export type VaultInfo = { name: string; path: string };
  export type TreeNode =
    | { kind: "folder"; name: string; path: string; children: TreeNode[] }
    | { kind: "note"; name: string; path: string };
  export function isVaultError(value: unknown): value is VaultError;
  export function errorMessage(value: unknown): string;
  ```
- [ ] `isVaultError({kind:"NotFound", message:"x"})` is `true`. It is `false` for `null`, `"boom"`, `{kind:"Nope", message:"x"}`, `{kind:"NotFound"}` and `{kind:"NotFound", message: 1}`.
- [ ] `errorMessage(vaultError)` returns `.message`. For an `Error` it returns `.message`. For a string it returns the string itself. For anything else it returns `"Unknown error"`.

## Technical Notes & Interfaces
- Use only `std` and `serde`/`serde_json`, which the scaffold already provides. Write `Serialize` by hand (`serialize_struct` with two fields) instead of adding `thiserror`.
- Use the lexical rules first: split on `/`, and reject empty, `.` and `..` segments, `\`, `:`, `\0` and a leading `/`. Run the symlink/canonicalize check after them.
- `name` and `path` in `TreeNode` mirror the Rust serde shapes that story 004 will produce. `path` is vault-relative and uses `/`.

## Out of Scope
- Directory listing (004), note reading/writing (005), Tauri commands and managed state (006).
- Windows-specific path handling beyond rejecting `\` and `:`.
- Any frontend UI.
