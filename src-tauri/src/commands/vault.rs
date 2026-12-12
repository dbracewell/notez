//! Vault IPC commands. Each command has a plain, testable `*_impl` function
//! and a thin `#[tauri::command]` wrapper that passes managed state through.

use crate::vault::error::VaultError;
use crate::vault::notes;
use crate::vault::tree::{self, TreeNode};
use serde::Serialize;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::State;

/// The currently open vault root (canonicalized), if any.
#[derive(Default)]
pub struct VaultState(pub Mutex<Option<PathBuf>>);

impl VaultState {
    fn root(&self) -> Result<PathBuf, VaultError> {
        self.0
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .clone()
            .ok_or(VaultError::NoVaultOpen)
    }
}

/// Mirrors `VaultInfo` in `src/lib/vault-types.ts`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct VaultInfo {
    pub name: String,
    pub path: String,
}

pub fn open_vault_impl(state: &VaultState, path: &str) -> Result<VaultInfo, VaultError> {
    let not_a_dir = || VaultError::NotADirectory(path.to_string());
    let canon = std::fs::canonicalize(path).map_err(|_| not_a_dir())?;
    if !canon.is_dir() {
        return Err(not_a_dir());
    }
    let info = VaultInfo {
        name: canon
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_else(|| canon.to_string_lossy().into_owned()),
        path: canon.to_string_lossy().into_owned(),
    };
    *state.0.lock().unwrap_or_else(|e| e.into_inner()) = Some(canon);
    Ok(info)
}

pub fn list_tree_impl(state: &VaultState) -> Result<Vec<TreeNode>, VaultError> {
    tree::list_tree(&state.root()?)
}

pub fn read_note_impl(state: &VaultState, path: &str) -> Result<String, VaultError> {
    notes::read_note(&state.root()?, path)
}

pub fn write_note_impl(state: &VaultState, path: &str, content: &str) -> Result<(), VaultError> {
    notes::write_note(&state.root()?, path, content)
}

pub fn create_note_impl(state: &VaultState, path: &str) -> Result<(), VaultError> {
    notes::create_note(&state.root()?, path)
}

#[tauri::command]
pub fn open_vault(state: State<'_, VaultState>, path: String) -> Result<VaultInfo, VaultError> {
    open_vault_impl(&state, &path)
}

#[tauri::command]
pub fn list_tree(state: State<'_, VaultState>) -> Result<Vec<TreeNode>, VaultError> {
    list_tree_impl(&state)
}

#[tauri::command]
pub fn read_note(state: State<'_, VaultState>, path: String) -> Result<String, VaultError> {
    read_note_impl(&state, &path)
}

#[tauri::command]
pub fn write_note(
    state: State<'_, VaultState>,
    path: String,
    content: String,
) -> Result<(), VaultError> {
    write_note_impl(&state, &path, &content)
}

#[tauri::command]
pub fn create_note(state: State<'_, VaultState>, path: String) -> Result<(), VaultError> {
    create_note_impl(&state, &path)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::vault::error::VaultError;
    use crate::vault::notes;
    use crate::vault::test_support::TempVault;
    use crate::vault::tree::{self, TreeNode};
    use std::path::{Path, PathBuf};

    fn canonical(p: &Path) -> PathBuf {
        std::fs::canonicalize(p).expect("canonicalize temp vault")
    }

    fn path_str(p: &Path) -> &str {
        p.to_str().expect("temp path is UTF-8")
    }

    fn stored_root(state: &VaultState) -> Option<PathBuf> {
        state.0.lock().unwrap_or_else(|e| e.into_inner()).clone()
    }

    fn contains_note(nodes: &[TreeNode], wanted: &str) -> bool {
        nodes.iter().any(|n| match n {
            TreeNode::Note { path, .. } => path == wanted,
            TreeNode::Folder { children, .. } => contains_note(children, wanted),
        })
    }

    // ---- VaultState ----------------------------------------------------

    #[test]
    fn vault_state_defaults_to_no_vault() {
        let state = VaultState::default();
        assert_eq!(stored_root(&state), None);
    }

    #[test]
    fn vault_state_is_shareable_across_threads() {
        fn assert_send_sync<T: Send + Sync + 'static>() {}
        assert_send_sync::<VaultState>();
    }

    // ---- open_vault_impl -----------------------------------------------

    #[test]
    fn open_vault_stores_canonical_path_and_returns_info() {
        let v = TempVault::new();
        let state = VaultState::default();

        let info = open_vault_impl(&state, path_str(v.path())).expect("open existing dir");

        let canon = canonical(v.path());
        assert_eq!(stored_root(&state), Some(canon.clone()));
        assert_eq!(info.path, canon.to_str().unwrap());
        let expected_name = canon.file_name().unwrap().to_str().unwrap();
        assert_eq!(info.name, expected_name);
    }

    #[test]
    fn open_vault_canonicalizes_a_non_canonical_input() {
        let v = TempVault::new();
        v.mkdir("Inner");
        let state = VaultState::default();
        // `<vault>/Inner/..` is the vault itself, written non-canonically.
        let messy = format!("{}/Inner/..", path_str(v.path()));

        let info = open_vault_impl(&state, &messy).expect("open via ..");

        let canon = canonical(v.path());
        assert_eq!(stored_root(&state), Some(canon.clone()));
        assert_eq!(info.path, canon.to_str().unwrap());
        assert_eq!(info.name, canon.file_name().unwrap().to_str().unwrap());
    }

    #[test]
    fn open_vault_name_is_final_dir_component() {
        let v = TempVault::new();
        v.mkdir("My Notes");
        let state = VaultState::default();
        let dir = v.path().join("My Notes");

        let info = open_vault_impl(&state, path_str(&dir)).expect("open subdir");

        assert_eq!(info.name, "My Notes");
        assert_eq!(info.path, canonical(&dir).to_str().unwrap());
    }

    #[test]
    fn vault_info_serializes_as_name_and_path() {
        let v = TempVault::new();
        v.mkdir("Vault");
        let state = VaultState::default();
        let dir = v.path().join("Vault");

        let info = open_vault_impl(&state, path_str(&dir)).unwrap();
        let value = serde_json::to_value(&info).expect("VaultInfo serializes");

        let canon = canonical(&dir);
        assert_eq!(
            value,
            serde_json::json!({ "name": "Vault", "path": canon.to_str().unwrap() })
        );
        assert_eq!(value.as_object().unwrap().len(), 2);
    }

    #[test]
    fn open_vault_on_missing_path_is_not_a_directory() {
        let v = TempVault::new();
        let state = VaultState::default();
        let missing = v.path().join("does-not-exist");
        let missing = path_str(&missing);

        let err = open_vault_impl(&state, missing).unwrap_err();

        assert_eq!(err, VaultError::NotADirectory(missing.to_string()));
        assert_eq!(stored_root(&state), None);
    }

    #[test]
    fn open_vault_on_a_file_is_not_a_directory() {
        let v = TempVault::new();
        v.write("note.md", "# hi");
        let state = VaultState::default();
        let file = v.path().join("note.md");
        let file = path_str(&file);

        let err = open_vault_impl(&state, file).unwrap_err();

        assert_eq!(err, VaultError::NotADirectory(file.to_string()));
        assert_eq!(stored_root(&state), None);
    }

    #[test]
    fn failed_open_leaves_previous_vault_unchanged() {
        let first = TempVault::new();
        first.write("a.md", "first");
        let other = TempVault::new();
        other.write("file.md", "x");
        let state = VaultState::default();

        open_vault_impl(&state, path_str(first.path())).unwrap();

        let missing = other.path().join("nope");
        assert_eq!(
            open_vault_impl(&state, path_str(&missing)).unwrap_err(),
            VaultError::NotADirectory(path_str(&missing).to_string())
        );
        let file = other.path().join("file.md");
        assert_eq!(
            open_vault_impl(&state, path_str(&file)).unwrap_err(),
            VaultError::NotADirectory(path_str(&file).to_string())
        );

        assert_eq!(stored_root(&state), Some(canonical(first.path())));
        assert_eq!(read_note_impl(&state, "a.md").unwrap(), "first");
    }

    // ---- before any vault is open --------------------------------------

    #[test]
    fn list_tree_before_open_is_no_vault_open() {
        let state = VaultState::default();
        assert_eq!(list_tree_impl(&state).unwrap_err(), VaultError::NoVaultOpen);
    }

    #[test]
    fn read_note_before_open_is_no_vault_open() {
        let state = VaultState::default();
        assert_eq!(
            read_note_impl(&state, "a.md").unwrap_err(),
            VaultError::NoVaultOpen
        );
    }

    #[test]
    fn write_note_before_open_is_no_vault_open_and_writes_nothing() {
        let state = VaultState::default();
        assert_eq!(
            write_note_impl(&state, "a.md", "hi").unwrap_err(),
            VaultError::NoVaultOpen
        );
        // Must not fall back to the current directory or any other root.
        assert!(!Path::new("a.md").exists());
    }

    #[test]
    fn create_note_before_open_is_no_vault_open_and_creates_nothing() {
        let state = VaultState::default();
        let rel = "notez-create-note-before-open-should-not-exist.md";
        assert_eq!(create_note_impl(&state, rel).unwrap_err(), VaultError::NoVaultOpen);
        // Must not fall back to the current directory or any other root.
        assert!(!Path::new(rel).exists());
    }

    #[test]
    fn no_vault_open_serializes_for_the_webview() {
        let state = VaultState::default();
        let err = list_tree_impl(&state).unwrap_err();
        assert_eq!(
            serde_json::to_value(err).unwrap(),
            serde_json::json!({ "kind": "NoVaultOpen", "message": "No vault is open" })
        );
    }

    // ---- once a vault is open ------------------------------------------

    #[test]
    fn write_then_read_then_list_round_trip() {
        let v = TempVault::new();
        let state = VaultState::default();
        open_vault_impl(&state, path_str(v.path())).unwrap();

        write_note_impl(&state, "a.md", "hi").expect("write a.md");
        assert_eq!(read_note_impl(&state, "a.md").unwrap(), "hi");

        let nodes = list_tree_impl(&state).unwrap();
        assert!(contains_note(&nodes, "a.md"), "a.md missing from {nodes:?}");
        assert_eq!(
            std::fs::read_to_string(v.path().join("a.md")).unwrap(),
            "hi"
        );
    }

    #[test]
    fn list_tree_matches_vault_tree_for_stored_root() {
        let v = TempVault::new();
        v.write("b.md", "b");
        v.write("Daily/2026-12-11.md", "d");
        v.mkdir("Empty");
        let state = VaultState::default();
        open_vault_impl(&state, path_str(v.path())).unwrap();

        let via_state = list_tree_impl(&state).unwrap();
        let direct = tree::list_tree(&canonical(v.path())).unwrap();

        assert_eq!(via_state, direct);
        assert!(contains_note(&via_state, "Daily/2026-12-11.md"));
    }

    #[test]
    fn read_note_returns_vault_results_and_errors_unchanged() {
        let v = TempVault::new();
        v.write("Folder/n.md", "nested\ncontent");
        v.write("plain.txt", "nope");
        let state = VaultState::default();
        open_vault_impl(&state, path_str(v.path())).unwrap();
        let root = canonical(v.path());

        assert_eq!(
            read_note_impl(&state, "Folder/n.md").unwrap(),
            "nested\ncontent"
        );
        for rel in ["missing.md", "plain.txt", "../escape.md", "Folder"] {
            assert_eq!(
                read_note_impl(&state, rel),
                notes::read_note(&root, rel),
                "rel = {rel}"
            );
        }
        assert_eq!(
            read_note_impl(&state, "missing.md").unwrap_err(),
            VaultError::NotFound("missing.md".into())
        );
    }

    #[test]
    fn write_note_returns_vault_errors_unchanged() {
        let v = TempVault::new();
        let state = VaultState::default();
        open_vault_impl(&state, path_str(v.path())).unwrap();

        assert_eq!(
            write_note_impl(&state, "a.txt", "x").unwrap_err(),
            VaultError::NotAMarkdownFile("a.txt".into())
        );
        assert_eq!(
            write_note_impl(&state, "../escape.md", "x").unwrap_err(),
            VaultError::OutsideVault("../escape.md".into())
        );
        assert!(!v.path().join("a.txt").exists());
    }

    #[test]
    fn write_note_creates_nested_note_under_root() {
        let v = TempVault::new();
        let state = VaultState::default();
        open_vault_impl(&state, path_str(v.path())).unwrap();
        let root = canonical(v.path());

        let via_state = write_note_impl(&state, "Sub/new.md", "body");
        // Same outcome as calling the vault function directly on the root.
        let other = TempVault::new();
        let direct = notes::write_note(&canonical(other.path()), "Sub/new.md", "body");
        assert_eq!(via_state, direct);

        if via_state.is_ok() {
            assert_eq!(
                std::fs::read_to_string(root.join("Sub").join("new.md")).unwrap(),
                "body"
            );
        }
    }

    #[test]
    fn absolute_paths_are_rejected_by_read_and_write() {
        let v = TempVault::new();
        v.write("a.md", "inside");
        let outside = TempVault::new();
        outside.write("secret.md", "secret");
        let state = VaultState::default();
        open_vault_impl(&state, path_str(v.path())).unwrap();

        let abs = outside.path().join("secret.md");
        let abs = path_str(&abs);
        assert_eq!(
            read_note_impl(&state, abs).unwrap_err(),
            VaultError::OutsideVault(abs.to_string())
        );
        assert_eq!(
            write_note_impl(&state, abs, "pwned").unwrap_err(),
            VaultError::OutsideVault(abs.to_string())
        );
        assert_eq!(
            std::fs::read_to_string(outside.path().join("secret.md")).unwrap(),
            "secret"
        );
    }

    #[test]
    fn opening_a_second_vault_replaces_the_first() {
        let first = TempVault::new();
        first.write("a.md", "from first");
        first.write("only-first.md", "1");
        let second = TempVault::new();
        second.write("a.md", "from second");
        let state = VaultState::default();

        open_vault_impl(&state, path_str(first.path())).unwrap();
        assert_eq!(read_note_impl(&state, "a.md").unwrap(), "from first");

        let info = open_vault_impl(&state, path_str(second.path())).unwrap();
        assert_eq!(info.path, canonical(second.path()).to_str().unwrap());
        assert_eq!(stored_root(&state), Some(canonical(second.path())));

        assert_eq!(read_note_impl(&state, "a.md").unwrap(), "from second");
        assert_eq!(
            read_note_impl(&state, "only-first.md").unwrap_err(),
            VaultError::NotFound("only-first.md".into())
        );
        let nodes = list_tree_impl(&state).unwrap();
        assert!(!contains_note(&nodes, "only-first.md"));

        write_note_impl(&state, "new.md", "x").unwrap();
        assert!(second.path().join("new.md").is_file());
        assert!(!first.path().join("new.md").exists());
    }

    // ---- poisoned mutex ------------------------------------------------

    #[test]
    fn recovers_from_a_poisoned_mutex() {
        let v = TempVault::new();
        v.write("a.md", "still here");
        let state = std::sync::Arc::new(VaultState::default());
        open_vault_impl(&state, path_str(v.path())).unwrap();

        let poisoner = std::sync::Arc::clone(&state);
        let joined = std::thread::spawn(move || {
            let _guard = poisoner.0.lock().unwrap();
            panic!("poison the vault state mutex");
        })
        .join();
        assert!(joined.is_err());
        assert!(state.0.is_poisoned());

        assert_eq!(read_note_impl(&state, "a.md").unwrap(), "still here");
        assert!(contains_note(&list_tree_impl(&state).unwrap(), "a.md"));
        write_note_impl(&state, "b.md", "ok").unwrap();

        let other = TempVault::new();
        open_vault_impl(&state, path_str(other.path())).unwrap();
        assert_eq!(stored_root(&state), Some(canonical(other.path())));
    }

    // ---- create_note_impl ----------------------------------------------

    #[test]
    fn create_note_creates_an_empty_note_under_the_open_vault() {
        let v = TempVault::new();
        let state = VaultState::default();
        open_vault_impl(&state, path_str(v.path())).unwrap();

        assert_eq!(create_note_impl(&state, "new.md"), Ok(()));
        let target = v.path().join("new.md");
        assert!(target.is_file());
        assert_eq!(std::fs::metadata(&target).unwrap().len(), 0);
        assert_eq!(read_note_impl(&state, "new.md").unwrap(), "");
        assert!(contains_note(&list_tree_impl(&state).unwrap(), "new.md"));
    }

    #[test]
    fn create_note_creates_nested_note_when_folder_exists() {
        let v = TempVault::new();
        v.mkdir("Daily");
        let state = VaultState::default();
        open_vault_impl(&state, path_str(v.path())).unwrap();

        assert_eq!(create_note_impl(&state, "Daily/n.md"), Ok(()));
        assert!(v.path().join("Daily").join("n.md").is_file());
    }

    #[test]
    fn create_note_never_overwrites_via_the_command() {
        let v = TempVault::new();
        v.write("a.md", "precious");
        let state = VaultState::default();
        open_vault_impl(&state, path_str(v.path())).unwrap();

        assert_eq!(
            create_note_impl(&state, "a.md").unwrap_err(),
            VaultError::AlreadyExists("a.md".into())
        );
        assert_eq!(std::fs::read_to_string(v.path().join("a.md")).unwrap(), "precious");
    }

    #[test]
    fn create_note_returns_vault_results_and_errors_unchanged() {
        let v = TempVault::new();
        v.write("taken.md", "x");
        v.mkdir("dir.md");
        let state = VaultState::default();
        open_vault_impl(&state, path_str(v.path())).unwrap();

        // Mirror the vault's contents into a second root and compare outcomes
        // with calling notes::create_note directly.
        let other = TempVault::new();
        other.write("taken.md", "x");
        other.mkdir("dir.md");
        let other_root = canonical(other.path());

        for rel in [
            "fresh.md",
            "taken.md",
            "dir.md",
            "a.txt",
            "../escape.md",
            "/abs.md",
            "Missing/n.md",
        ] {
            assert_eq!(
                create_note_impl(&state, rel),
                notes::create_note(&other_root, rel),
                "rel = {rel}"
            );
        }

        assert_eq!(
            create_note_impl(&state, "a.txt").unwrap_err(),
            VaultError::NotAMarkdownFile("a.txt".into())
        );
        assert_eq!(
            create_note_impl(&state, "../escape.md").unwrap_err(),
            VaultError::OutsideVault("../escape.md".into())
        );
        assert_eq!(
            create_note_impl(&state, "Missing/n.md").unwrap_err(),
            VaultError::NotFound("Missing/n.md".into())
        );
        assert_eq!(
            create_note_impl(&state, "dir.md").unwrap_err(),
            VaultError::AlreadyExists("dir.md".into())
        );
        assert!(!v.path().join("a.txt").exists());
        assert!(!v.path().join("Missing").exists());
    }

    #[test]
    fn create_note_rejects_absolute_paths_outside_the_vault() {
        let v = TempVault::new();
        let outside = TempVault::new();
        let state = VaultState::default();
        open_vault_impl(&state, path_str(v.path())).unwrap();

        let abs = outside.path().join("pwned.md");
        let abs = path_str(&abs);
        assert_eq!(
            create_note_impl(&state, abs).unwrap_err(),
            VaultError::OutsideVault(abs.to_string())
        );
        assert!(!outside.path().join("pwned.md").exists());
    }

    #[test]
    fn create_note_targets_the_currently_open_vault() {
        let first = TempVault::new();
        let second = TempVault::new();
        let state = VaultState::default();
        open_vault_impl(&state, path_str(first.path())).unwrap();
        open_vault_impl(&state, path_str(second.path())).unwrap();

        assert_eq!(create_note_impl(&state, "n.md"), Ok(()));
        assert!(second.path().join("n.md").is_file());
        assert!(!first.path().join("n.md").exists());
    }

    #[test]
    fn already_exists_serializes_for_the_webview() {
        let v = TempVault::new();
        v.write("a.md", "x");
        let state = VaultState::default();
        open_vault_impl(&state, path_str(v.path())).unwrap();
        let err = create_note_impl(&state, "a.md").unwrap_err();
        assert_eq!(
            serde_json::to_value(err).unwrap(),
            serde_json::json!({ "kind": "AlreadyExists", "message": "Already exists: a.md" })
        );
    }
}
