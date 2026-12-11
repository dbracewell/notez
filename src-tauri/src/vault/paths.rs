//! Safe conversion between webview vault-relative paths and filesystem paths.

use crate::vault::error::VaultError;
use std::path::{Component, Path, PathBuf};

/// Lexically validates `rel` and splits it into its `/`-separated segments.
fn lexical_segments(rel: &str) -> Option<Vec<&str>> {
    if rel.is_empty() || rel.starts_with('/') || rel.contains(['\\', ':', '\0']) {
        return None;
    }
    let segments: Vec<&str> = rel.split('/').collect();
    if segments.iter().any(|s| s.is_empty() || *s == "." || *s == "..") {
        return None;
    }
    Some(segments)
}

/// Turns a vault-relative path from the webview into a path under `root`.
///
/// Rejects anything that is not a plain `/`-separated relative path, and any
/// path whose deepest existing ancestor resolves (through symlinks) outside
/// the vault. The target itself does not need to exist.
pub fn resolve_in_vault(root: &Path, rel: &str) -> Result<PathBuf, VaultError> {
    let outside = || VaultError::OutsideVault(rel.to_string());
    let not_dir = || VaultError::NotADirectory(root.display().to_string());

    if !root.is_dir() {
        return Err(not_dir());
    }
    let segments = lexical_segments(rel).ok_or_else(outside)?;
    let canonical_root = root.canonicalize().map_err(|_| not_dir())?;

    let target = segments.iter().fold(root.to_path_buf(), |p, s| p.join(s));

    // Find the deepest ancestor that exists (a dangling symlink counts as
    // existing, and fails canonicalization, so it is rejected).
    let mut probe = target.as_path();
    loop {
        if probe.symlink_metadata().is_ok() {
            let canonical = probe.canonicalize().map_err(|_| outside())?;
            if !canonical.starts_with(&canonical_root) {
                return Err(outside());
            }
            break;
        }
        probe = probe.parent().ok_or_else(outside)?;
    }

    Ok(target)
}

/// True if `rel` names a Markdown note: a non-empty file name ending in `.md`
/// (case-insensitive).
pub fn is_note_path(rel: &str) -> bool {
    let name = rel.rsplit('/').next().unwrap_or("");
    name.len() > 3 && name.to_ascii_lowercase().ends_with(".md")
}

/// Converts an absolute path under `root` into a `/`-separated vault-relative
/// string. Returns `Some("")` for `root` itself and `None` outside `root`.
pub fn to_rel_string(root: &Path, abs: &Path) -> Option<String> {
    let rest = abs.strip_prefix(root).ok()?;
    let mut parts = Vec::new();
    for component in rest.components() {
        match component {
            Component::Normal(s) => parts.push(s.to_str()?.to_string()),
            _ => return None,
        }
    }
    Some(parts.join("/"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::vault::error::VaultError;
    use crate::vault::test_support::TempVault;
    use std::path::PathBuf;

    fn outside(rel: &str) -> Result<PathBuf, VaultError> {
        Err(VaultError::OutsideVault(rel.to_string()))
    }

    // ---- resolve_in_vault: happy paths ----

    #[test]
    fn resolves_nested_relative_path_without_requiring_existence() {
        let v = TempVault::new();
        let got = resolve_in_vault(v.path(), "Daily/2026-12-11.md").unwrap();
        assert_eq!(got, v.path().join("Daily").join("2026-12-11.md"));
        assert!(!got.exists());
    }

    #[test]
    fn resolves_top_level_file() {
        let v = TempVault::new();
        assert_eq!(resolve_in_vault(v.path(), "a.md").unwrap(), v.path().join("a.md"));
    }

    #[test]
    fn resolves_existing_file_and_dir() {
        let v = TempVault::new();
        v.write("Projects/Ideas.md", "x");
        assert_eq!(
            resolve_in_vault(v.path(), "Projects/Ideas.md").unwrap(),
            v.path().join("Projects").join("Ideas.md")
        );
        assert_eq!(
            resolve_in_vault(v.path(), "Projects").unwrap(),
            v.path().join("Projects")
        );
    }

    #[test]
    fn allows_names_with_dots_and_spaces() {
        let v = TempVault::new();
        assert_eq!(
            resolve_in_vault(v.path(), "my notes/v1.2 draft.md").unwrap(),
            v.path().join("my notes").join("v1.2 draft.md")
        );
        assert_eq!(
            resolve_in_vault(v.path(), "..hidden.md").unwrap(),
            v.path().join("..hidden.md")
        );
    }

    // ---- resolve_in_vault: lexical rejections ----

    #[test]
    fn rejects_bad_relative_paths_as_outside_vault() {
        let v = TempVault::new();
        let cases = [
            "",
            "/etc/passwd",
            "../secret.md",
            "a/../../b.md",
            "a/./b.md",
            "a//b.md",
            "a\\b.md",
            "C:/x.md",
            "a/b.md/",
            "a\0b.md",
            "\0",
            "..",
            ".",
            "./a.md",
            "a/..",
            "a/../b.md",
            "/",
            "//server/share.md",
            "..\\secret.md",
            "a:b.md",
        ];
        for rel in cases {
            assert_eq!(resolve_in_vault(v.path(), rel), outside(rel), "rel = {rel:?}");
        }
    }

    #[test]
    fn rejects_dotdot_even_when_it_would_stay_inside() {
        let v = TempVault::new();
        v.mkdir("a");
        assert_eq!(resolve_in_vault(v.path(), "a/../b.md"), outside("a/../b.md"));
    }

    // ---- resolve_in_vault: symlinks ----

    #[cfg(unix)]
    #[test]
    fn rejects_symlink_escaping_the_vault_even_if_target_missing() {
        let v = TempVault::new();
        let elsewhere = TempVault::new();
        std::os::unix::fs::symlink(elsewhere.path(), v.path().join("link")).unwrap();
        assert!(!elsewhere.path().join("x.md").exists());

        assert_eq!(resolve_in_vault(v.path(), "link/x.md"), outside("link/x.md"));
        assert_eq!(
            resolve_in_vault(v.path(), "link/deeper/x.md"),
            outside("link/deeper/x.md")
        );
        assert_eq!(resolve_in_vault(v.path(), "link"), outside("link"));
    }

    #[cfg(unix)]
    #[test]
    fn rejects_symlinked_file_pointing_outside() {
        let v = TempVault::new();
        let elsewhere = TempVault::new();
        elsewhere.write("secret.md", "s");
        std::os::unix::fs::symlink(elsewhere.path().join("secret.md"), v.path().join("s.md"))
            .unwrap();
        assert_eq!(resolve_in_vault(v.path(), "s.md"), outside("s.md"));
    }

    #[cfg(unix)]
    #[test]
    fn allows_symlink_that_stays_inside_the_vault() {
        let v = TempVault::new();
        v.mkdir("real");
        std::os::unix::fs::symlink(v.path().join("real"), v.path().join("alias")).unwrap();
        assert!(resolve_in_vault(v.path(), "alias/x.md").is_ok());
    }

    #[cfg(unix)]
    #[test]
    fn works_when_root_itself_is_reached_through_a_symlink() {
        let real = TempVault::new();
        let holder = TempVault::new();
        let linked_root = holder.path().join("vault");
        std::os::unix::fs::symlink(real.path(), &linked_root).unwrap();
        let got = resolve_in_vault(&linked_root, "Daily/a.md").unwrap();
        assert_eq!(got, linked_root.join("Daily").join("a.md"));
    }

    // ---- resolve_in_vault: bad roots ----

    #[test]
    fn missing_root_is_not_a_directory() {
        let v = TempVault::new();
        let root = v.path().join("does-not-exist");
        assert_eq!(
            resolve_in_vault(&root, "a.md"),
            Err(VaultError::NotADirectory(root.display().to_string()))
        );
    }

    #[test]
    fn file_root_is_not_a_directory() {
        let v = TempVault::new();
        v.write("file.md", "x");
        let root = v.path().join("file.md");
        assert_eq!(
            resolve_in_vault(&root, "a.md"),
            Err(VaultError::NotADirectory(root.display().to_string()))
        );
    }

    // ---- is_note_path ----

    #[test]
    fn is_note_path_accepts_md_in_any_case() {
        for rel in ["a.md", "A/B.MD", "x y.Md", "Daily/2026-12-11.md", "a.mD"] {
            assert!(is_note_path(rel), "{rel:?} should be a note path");
        }
    }

    #[test]
    fn is_note_path_rejects_non_notes() {
        for rel in [".md", "a.txt", "a.md.bak", "folder/", "", "md", "a.markdown", "a/.md", "a.md/"] {
            assert!(!is_note_path(rel), "{rel:?} should not be a note path");
        }
    }

    // ---- to_rel_string ----

    #[test]
    fn to_rel_string_uses_forward_slashes() {
        let v = TempVault::new();
        let abs = v.path().join("Daily").join("a.md");
        assert_eq!(to_rel_string(v.path(), &abs), Some("Daily/a.md".to_string()));
    }

    #[test]
    fn to_rel_string_deeply_nested() {
        let v = TempVault::new();
        let abs = v.path().join("Projects").join("2026").join("Q4").join("plan.md");
        assert_eq!(
            to_rel_string(v.path(), &abs),
            Some("Projects/2026/Q4/plan.md".to_string())
        );
    }

    #[test]
    fn to_rel_string_of_root_is_empty() {
        let v = TempVault::new();
        assert_eq!(to_rel_string(v.path(), v.path()), Some(String::new()));
    }

    #[test]
    fn to_rel_string_outside_root_is_none() {
        let v = TempVault::new();
        let other = TempVault::new();
        let root = v.path();
        assert_eq!(to_rel_string(root, &other.path().join("a.md")), None);
        let sibling = PathBuf::from(format!("{}x", root.display())).join("a.md");
        assert_eq!(to_rel_string(root, &sibling), None);
        assert_eq!(to_rel_string(root, root.parent().unwrap()), None);
    }

    #[test]
    fn to_rel_string_round_trips_with_resolve() {
        let v = TempVault::new();
        let abs = resolve_in_vault(v.path(), "Daily/2026-12-11.md").unwrap();
        assert_eq!(
            to_rel_string(v.path(), &abs),
            Some("Daily/2026-12-11.md".to_string())
        );
    }
}
