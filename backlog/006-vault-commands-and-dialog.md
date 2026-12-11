---
id: "006"
title: "Expose vault IPC commands, vault state, and the folder picker"
status: "backlog" # backlog | ready
depends_on: ["004", "005"]
touched_paths:
  - "src-tauri/Cargo.toml"
  - "src-tauri/Cargo.lock"
  - "src-tauri/src/lib.rs"
  - "src-tauri/src/commands/mod.rs"
  - "src-tauri/src/commands/vault.rs"
  - "src-tauri/capabilities/default.json"
  - "package.json"
  - "pnpm-lock.yaml"
  - "src/lib/ipc.ts"
  - "src/lib/ipc.test.ts"
  - "src/scaffold.test.ts"
exclusive_locks: ["lockfile"]
---

## User Story
As a Notez user, I want to pick a folder as my vault and have the app list, read and save notes in it, while the webview is limited to that one folder.

## Acceptance Criteria

### Rust state and command logic (`src-tauri/src/commands/vault.rs`, unit tests in-file using `TempVault`)
- [ ] `#[derive(Default)] pub struct VaultState(pub std::sync::Mutex<Option<std::path::PathBuf>>)` is registered via `.manage(VaultState::default())` in `lib.rs`.
- [ ] Each command has a plain, testable function, and a thin `#[tauri::command]` wrapper with the name shown that passes `State<'_, VaultState>` through:
  - `open_vault_impl(state: &VaultState, path: &str) -> Result<VaultInfo, VaultError>` (wrapper: `open_vault(path: String)`)
  - `list_tree_impl(state: &VaultState) -> Result<Vec<TreeNode>, VaultError>` (wrapper: `list_tree()`)
  - `read_note_impl(state: &VaultState, path: &str) -> Result<String, VaultError>` (wrapper: `read_note(path: String)`)
  - `write_note_impl(state: &VaultState, path: &str, content: &str) -> Result<(), VaultError>` (wrapper: `write_note(path: String, content: String)`)
- [ ] `open_vault_impl` on an existing directory stores its **canonicalized** path in state. It returns `VaultInfo { name: <final dir component>, path: <canonical path as string> }`, which serializes as `{"name": "...", "path": "..."}`.
- [ ] `open_vault_impl` on a missing path or a file returns `Err(NotADirectory(path))` and **leaves any previously open vault unchanged**.
- [ ] Before any vault is opened, `list_tree_impl`, `read_note_impl` and `write_note_impl` each return `Err(VaultError::NoVaultOpen)`.
- [ ] Once a vault is open, the three functions pass the stored root to `vault::tree::list_tree`, `vault::notes::read_note` and `vault::notes::write_note`, and return the results unchanged. A test opens a `TempVault`, writes `a.md` with `write_note_impl`, gets `"hi"` back from `read_note_impl`, and sees `a.md` in `list_tree_impl`.
- [ ] Opening a second vault replaces the first, so later reads resolve against the new root.
- [ ] `lib.rs` registers `get_app_info`, `open_vault`, `list_tree`, `read_note` and `write_note` in `generate_handler!`, plus `.plugin(tauri_plugin_dialog::init())`. `cargo test` must compile.

### Capabilities (`src/scaffold.test.ts`, updated)
- [ ] `capabilities/default.json` `permissions` is exactly `["core:default", "dialog:allow-open"]`. Update the existing scaffold test's expectation to this, and change nothing else in that test.

### Frontend wrappers (`src/lib/ipc.ts`, tests in `ipc.test.ts` using `mockIPC`)
- [ ] `pickVaultFolder(): Promise<string | null>` calls the dialog plugin's `open({ directory: true, multiple: false, title: "Open vault" })`. It resolves to the chosen path, or to `null` when the user cancels. Under `mockIPC`, the call arrives as cmd `"plugin:dialog|open"` and the test asserts `args.options.directory === true`.
- [ ] `openVault(path: string): Promise<VaultInfo>` invokes `"open_vault"` with `{ path }`.
- [ ] `listTree(): Promise<TreeNode[]>` invokes `"list_tree"` with no args.
- [ ] `readNote(path: string): Promise<string>` invokes `"read_note"` with `{ path }`.
- [ ] `writeNote(path: string, content: string): Promise<void>` invokes `"write_note"` with `{ path, content }`.
- [ ] When the mock throws `{kind:"NoVaultOpen", message:"No vault is open"}`, each wrapper rejects with that same object, which satisfies `isVaultError`.
- [ ] The existing `getAppInfo` tests keep passing.

## Technical Notes & Interfaces
- Dependencies: `tauri-plugin-dialog = "2"` in Cargo, and `@tauri-apps/plugin-dialog` ^2 via `pnpm add`.
- `VaultInfo` is defined in `commands/vault.rs` with `#[derive(Serialize)]`, and must match `VaultInfo` in `src/lib/vault-types.ts`.
- Import TS types from `src/lib/vault-types.ts`. Do not redefine them.
- Never accept an absolute path in `read_note` or `write_note`. The root comes only from `VaultState`.
- Recover from a poisoned mutex with `lock().unwrap_or_else(|e| e.into_inner())`.

## Out of Scope
- Remembering the last vault between launches (no `store` plugin yet).
- `fs`, `shell` or any other plugin, and any permission beyond `dialog:allow-open`.
- UI changes (stories 007–011).
