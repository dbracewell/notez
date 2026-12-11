---
id: "005"
title: "Read and atomically write Markdown notes inside a vault"
status: "backlog" # backlog | ready
depends_on: ["003"]
touched_paths:
  - "src-tauri/src/vault/notes.rs"
exclusive_locks: []
---

## User Story
As a Notez user, I want to open a note and save my edits safely, so that a crash halfway through a save never leaves my note corrupted and the app can never touch files outside my vault.

## Acceptance Criteria
All tests are in `src-tauri/src/vault/notes.rs` and use `vault::test_support::TempVault`.

### `read_note(root: &Path, rel: &str) -> Result<String, VaultError>`
- [ ] It returns the exact UTF-8 contents of an existing note, including a leading BOM if present, `\r\n` line endings and trailing newlines.
- [ ] If `paths::is_note_path(rel)` is false (e.g. `"a.txt"`), it returns `Err(NotAMarkdownFile(rel))`. This check happens **before** touching the filesystem.
- [ ] A `rel` that is unsafe per `resolve_in_vault` (e.g. `"../x.md"`) returns `Err(OutsideVault(rel))`.
- [ ] A missing note returns `Err(NotFound(rel))`. A directory named `x.md` also returns `Err(NotFound("x.md"))`.
- [ ] A file with invalid UTF-8 (bytes `[0xff, 0xfe, 0xfd]`) returns `Err(Io(_))`.

### `write_note(root: &Path, rel: &str, content: &str) -> Result<(), VaultError>`
- [ ] Writing to an existing note replaces its contents exactly, so a following `read_note` returns `content`.
- [ ] Writing to a note that doesn't exist yet creates it, as long as its parent folder exists.
- [ ] A missing parent folder (e.g. `"NoSuchDir/a.md"`) returns `Err(NotFound("NoSuchDir/a.md"))` and creates no directories.
- [ ] It applies the same `NotAMarkdownFile` and `OutsideVault` rules as `read_note`. When either rejects the path, nothing is written anywhere.
- [ ] The write is atomic. The content goes to a sibling temp file named `.<filename>.notez-tmp` (e.g. `Daily/.a.md.notez-tmp`), which is flushed with `sync_all` and then `rename`d over the target. After a successful write, the temp file does not exist.
- [ ] When the target path is an existing directory, `write_note` returns `Err(Io(_))` and removes the temp file.
- [ ] An empty `content` (`""`) is a valid write and produces an empty file.

## Technical Notes & Interfaces
- Resolve every path with `paths::resolve_in_vault`. The leading `.` keeps temp files out of `list_tree` (story 004).
- Map `io::ErrorKind::NotFound` to `VaultError::NotFound(rel.to_string())`, and every other I/O error to `VaultError::Io(err.to_string())`.
- Do not edit `vault/mod.rs`, because story 003 already declares `pub mod notes;`.

## Out of Scope
- Create, rename, move and delete operations on notes or folders.
- Conflict detection against external edits, and file watching.
- The Tauri command wrappers (story 006).
