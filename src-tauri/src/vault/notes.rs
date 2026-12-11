//! Reading and atomically writing Markdown notes inside a vault.

use std::fs::{self, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};

use crate::vault::error::VaultError;
use crate::vault::paths;

/// Checks the Markdown extension (before any filesystem access), then
/// resolves `rel` safely under `root`.
fn resolve_note(root: &Path, rel: &str) -> Result<PathBuf, VaultError> {
    if !paths::is_note_path(rel) {
        return Err(VaultError::NotAMarkdownFile(rel.to_string()));
    }
    paths::resolve_in_vault(root, rel)
}

fn map_io(rel: &str, err: io::Error) -> VaultError {
    match err.kind() {
        io::ErrorKind::NotFound => VaultError::NotFound(rel.to_string()),
        _ => VaultError::Io(err.to_string()),
    }
}

/// Returns the exact UTF-8 contents of the note at `rel`.
pub fn read_note(root: &Path, rel: &str) -> Result<String, VaultError> {
    let target = resolve_note(root, rel)?;
    if target.is_dir() {
        return Err(VaultError::NotFound(rel.to_string()));
    }
    fs::read_to_string(&target).map_err(|e| map_io(rel, e))
}

/// Atomically replaces (or creates) the note at `rel` with `content`, via a
/// sibling `.<filename>.notez-tmp` file that is synced and then renamed.
///
/// The temp path is validated with `resolve_in_vault` and created with
/// `create_new` (`O_CREAT | O_EXCL`), so a symlink or hard link planted at the
/// temp path is never followed or written through.
pub fn write_note(root: &Path, rel: &str, content: &str) -> Result<(), VaultError> {
    let target = resolve_note(root, rel)?;

    let (dir, name) = match rel.rsplit_once('/') {
        Some((dir, name)) => (Some(dir), name),
        None => (None, rel),
    };
    let tmp_rel = match dir {
        Some(dir) => format!("{dir}/.{name}.notez-tmp"),
        None => format!(".{name}.notez-tmp"),
    };
    let tmp = paths::resolve_in_vault(root, &tmp_rel).map_err(|e| match e {
        VaultError::OutsideVault(_) => VaultError::OutsideVault(rel.to_string()),
        other => other,
    })?;

    // Remove a stale regular temp file left by an earlier crash. Unlinking
    // also breaks any hard link without touching the shared inode. Symlinks
    // and other non-regular entries are left alone; `create_new` below will
    // then fail rather than follow them.
    match fs::symlink_metadata(&tmp) {
        Ok(meta) if meta.file_type().is_file() => match fs::remove_file(&tmp) {
            Ok(()) => {}
            Err(e) if e.kind() == io::ErrorKind::NotFound => {}
            Err(e) => return Err(map_io(rel, e)),
        },
        Ok(_) => {}
        Err(e) if e.kind() == io::ErrorKind::NotFound => {}
        Err(e) => return Err(map_io(rel, e)),
    }

    let mut file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&tmp)
        .map_err(|e| map_io(rel, e))?;

    let result = (|| {
        file.write_all(content.as_bytes())?;
        file.sync_all()?;
        drop(file);
        fs::rename(&tmp, &target)
    })();

    result.map_err(|e| {
        let _ = fs::remove_file(&tmp);
        map_io(rel, e)
    })
}

#[cfg(test)]
mod tests {
    use super::{read_note, write_note};
    use crate::vault::error::VaultError;
    use crate::vault::test_support::TempVault;
    use std::fs;
    use std::path::Path;

    fn not_found(rel: &str) -> VaultError {
        VaultError::NotFound(rel.to_string())
    }

    fn outside(rel: &str) -> VaultError {
        VaultError::OutsideVault(rel.to_string())
    }

    fn not_md(rel: &str) -> VaultError {
        VaultError::NotAMarkdownFile(rel.to_string())
    }

    /// Sorted names of the direct children of `dir`.
    fn entries(dir: &Path) -> Vec<String> {
        let mut names: Vec<String> = fs::read_dir(dir)
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        names.sort();
        names
    }

    // ---- read_note: happy paths ----

    #[test]
    fn read_returns_exact_contents() {
        let v = TempVault::new();
        v.write("a.md", "# Hello\n\nworld");
        assert_eq!(read_note(v.path(), "a.md"), Ok("# Hello\n\nworld".to_string()));
    }

    #[test]
    fn read_preserves_bom_crlf_and_trailing_newlines() {
        let v = TempVault::new();
        let content = "\u{feff}# Title\r\nline one\r\nline two\r\n\r\n\n";
        v.write("Daily/bom.md", content);
        let got = read_note(v.path(), "Daily/bom.md").unwrap();
        assert_eq!(got, content);
        assert!(got.starts_with('\u{feff}'), "BOM must not be stripped");
        assert_eq!(got.as_bytes(), content.as_bytes());
    }

    #[test]
    fn read_nested_note_and_unicode() {
        let v = TempVault::new();
        let content = "Café ☕ — 日本語 🚀\n";
        v.write("Projects/2026/plan.md", content);
        assert_eq!(read_note(v.path(), "Projects/2026/plan.md"), Ok(content.to_string()));
    }

    #[test]
    fn read_empty_note_returns_empty_string() {
        let v = TempVault::new();
        v.write("empty.md", "");
        assert_eq!(read_note(v.path(), "empty.md"), Ok(String::new()));
    }

    #[test]
    fn read_accepts_uppercase_extension() {
        let v = TempVault::new();
        v.write("UPPER.MD", "x");
        assert_eq!(read_note(v.path(), "UPPER.MD"), Ok("x".to_string()));
    }

    // ---- read_note: errors ----

    #[test]
    fn read_rejects_non_markdown_paths() {
        let v = TempVault::new();
        v.write("a.txt", "text");
        v.write("a.md.bak", "bak");
        for rel in ["a.txt", "a.md.bak", ".md", "a.markdown", "Daily"] {
            assert_eq!(read_note(v.path(), rel), Err(not_md(rel)), "rel = {rel:?}");
        }
    }

    #[test]
    fn read_markdown_check_happens_before_touching_filesystem() {
        // A root that does not exist would make resolve_in_vault fail with
        // NotADirectory; the extension check must win.
        let v = TempVault::new();
        let missing_root = v.path().join("no-such-root");
        assert_eq!(read_note(&missing_root, "a.txt"), Err(not_md("a.txt")));
        // Also wins over the lexical OutsideVault check.
        assert_eq!(read_note(v.path(), "../x.txt"), Err(not_md("../x.txt")));
    }

    #[test]
    fn read_rejects_unsafe_paths_as_outside_vault() {
        let v = TempVault::new();
        for rel in ["../x.md", "a/../../x.md", "/etc/x.md", "a//b.md", "./a.md", "a\\b.md"] {
            assert_eq!(read_note(v.path(), rel), Err(outside(rel)), "rel = {rel:?}");
        }
    }

    #[test]
    fn read_does_not_follow_dotdot_to_a_real_file_outside() {
        let outer = TempVault::new();
        outer.write("secret.md", "top secret");
        outer.mkdir("vault");
        let root = outer.path().join("vault");
        assert_eq!(read_note(&root, "../secret.md"), Err(outside("../secret.md")));
    }

    #[cfg(unix)]
    #[test]
    fn read_rejects_symlink_pointing_outside_vault() {
        let v = TempVault::new();
        let elsewhere = TempVault::new();
        elsewhere.write("secret.md", "top secret");
        std::os::unix::fs::symlink(elsewhere.path().join("secret.md"), v.path().join("s.md"))
            .unwrap();
        std::os::unix::fs::symlink(elsewhere.path(), v.path().join("link")).unwrap();
        assert_eq!(read_note(v.path(), "s.md"), Err(outside("s.md")));
        assert_eq!(read_note(v.path(), "link/secret.md"), Err(outside("link/secret.md")));
    }

    #[test]
    fn read_missing_note_is_not_found() {
        let v = TempVault::new();
        assert_eq!(read_note(v.path(), "missing.md"), Err(not_found("missing.md")));
        assert_eq!(
            read_note(v.path(), "NoSuchDir/missing.md"),
            Err(not_found("NoSuchDir/missing.md"))
        );
    }

    #[test]
    fn read_directory_named_like_a_note_is_not_found() {
        let v = TempVault::new();
        v.mkdir("x.md");
        assert_eq!(read_note(v.path(), "x.md"), Err(not_found("x.md")));
        v.mkdir("Daily/y.md");
        assert_eq!(read_note(v.path(), "Daily/y.md"), Err(not_found("Daily/y.md")));
    }

    #[test]
    fn read_invalid_utf8_is_io_error() {
        let v = TempVault::new();
        fs::write(v.path().join("bad.md"), [0xff_u8, 0xfe, 0xfd]).unwrap();
        match read_note(v.path(), "bad.md") {
            Err(VaultError::Io(msg)) => assert!(!msg.is_empty(), "Io message should not be empty"),
            other => panic!("expected Err(Io(_)), got {other:?}"),
        }
    }

    // ---- write_note: happy paths ----

    #[test]
    fn write_replaces_existing_contents_exactly() {
        let v = TempVault::new();
        v.write("a.md", "a much longer original body that must be fully replaced\n");
        assert_eq!(write_note(v.path(), "a.md", "short"), Ok(()));
        assert_eq!(fs::read_to_string(v.path().join("a.md")).unwrap(), "short");
        assert_eq!(read_note(v.path(), "a.md"), Ok("short".to_string()));
    }

    #[test]
    fn write_then_read_round_trips_bom_crlf_and_unicode() {
        let v = TempVault::new();
        v.mkdir("Daily");
        let content = "\u{feff}# Journal ☕\r\n\r\n- item 🚀\r\n\n";
        assert_eq!(write_note(v.path(), "Daily/2026-12-11.md", content), Ok(()));
        assert_eq!(read_note(v.path(), "Daily/2026-12-11.md"), Ok(content.to_string()));
        assert_eq!(
            fs::read(v.path().join("Daily").join("2026-12-11.md")).unwrap(),
            content.as_bytes()
        );
    }

    #[test]
    fn write_creates_new_note_when_parent_exists() {
        let v = TempVault::new();
        assert_eq!(write_note(v.path(), "new.md", "fresh"), Ok(()));
        assert_eq!(fs::read_to_string(v.path().join("new.md")).unwrap(), "fresh");

        v.mkdir("Projects/Ideas");
        assert_eq!(write_note(v.path(), "Projects/Ideas/n.md", "nested"), Ok(()));
        assert_eq!(
            fs::read_to_string(v.path().join("Projects").join("Ideas").join("n.md")).unwrap(),
            "nested"
        );
    }

    #[test]
    fn write_empty_content_produces_empty_file() {
        let v = TempVault::new();
        assert_eq!(write_note(v.path(), "empty.md", ""), Ok(()));
        let p = v.path().join("empty.md");
        assert!(p.is_file());
        assert_eq!(fs::metadata(&p).unwrap().len(), 0);
        assert_eq!(read_note(v.path(), "empty.md"), Ok(String::new()));

        v.write("full.md", "something");
        assert_eq!(write_note(v.path(), "full.md", ""), Ok(()));
        assert_eq!(fs::metadata(v.path().join("full.md")).unwrap().len(), 0);
    }

    #[test]
    fn write_accepts_uppercase_extension() {
        let v = TempVault::new();
        assert_eq!(write_note(v.path(), "UP.MD", "x"), Ok(()));
        assert_eq!(fs::read_to_string(v.path().join("UP.MD")).unwrap(), "x");
    }

    // ---- write_note: atomic temp file ----

    #[test]
    fn write_leaves_no_temp_file_behind() {
        let v = TempVault::new();
        v.mkdir("Daily");
        v.write("Daily/a.md", "old");
        assert_eq!(write_note(v.path(), "Daily/a.md", "new"), Ok(()));
        assert!(!v.path().join("Daily").join(".a.md.notez-tmp").exists());
        assert_eq!(entries(&v.path().join("Daily")), vec!["a.md".to_string()]);

        assert_eq!(write_note(v.path(), "top.md", "t"), Ok(()));
        assert!(!v.path().join(".top.md.notez-tmp").exists());
        assert_eq!(entries(v.path()), vec!["Daily".to_string(), "top.md".to_string()]);
    }

    #[test]
    fn write_uses_dot_prefixed_notez_tmp_sibling() {
        // A stale temp file from an earlier crash sits exactly where the temp
        // file must be written. A correct implementation overwrites it and then
        // renames it over the target, so afterwards it is gone.
        let v = TempVault::new();
        v.mkdir("Daily");
        v.write("Daily/.a.md.notez-tmp", "stale leftover from a crash");
        v.write("Daily/a.md", "old");
        assert_eq!(write_note(v.path(), "Daily/a.md", "new"), Ok(()));
        assert_eq!(fs::read_to_string(v.path().join("Daily").join("a.md")).unwrap(), "new");
        assert!(
            !v.path().join("Daily").join(".a.md.notez-tmp").exists(),
            "temp file Daily/.a.md.notez-tmp must be renamed over the target"
        );
        assert_eq!(entries(&v.path().join("Daily")), vec!["a.md".to_string()]);
    }

    #[cfg(unix)]
    #[test]
    fn write_replaces_target_by_rename_not_in_place() {
        // rename() gives the target a new inode; an in-place truncate+write
        // keeps the old one.
        use std::os::unix::fs::MetadataExt;
        let v = TempVault::new();
        v.write("a.md", "old");
        let before = fs::metadata(v.path().join("a.md")).unwrap().ino();
        assert_eq!(write_note(v.path(), "a.md", "new"), Ok(()));
        let after = fs::metadata(v.path().join("a.md")).unwrap().ino();
        assert_ne!(before, after, "target should be replaced via rename of a temp file");
        assert_eq!(fs::read_to_string(v.path().join("a.md")).unwrap(), "new");
    }

    #[test]
    fn write_over_directory_is_io_error_and_cleans_temp() {
        let v = TempVault::new();
        v.mkdir("x.md");
        match write_note(v.path(), "x.md", "content") {
            Err(VaultError::Io(msg)) => assert!(!msg.is_empty()),
            other => panic!("expected Err(Io(_)), got {other:?}"),
        }
        assert!(v.path().join("x.md").is_dir(), "directory must be left intact");
        assert!(!v.path().join(".x.md.notez-tmp").exists(), "temp file must be removed");
        assert_eq!(entries(v.path()), vec!["x.md".to_string()]);
    }

    #[test]
    fn write_over_nested_directory_is_io_error_and_cleans_temp() {
        let v = TempVault::new();
        v.mkdir("Daily/d.md");
        v.write("Daily/d.md/inner.md", "keep me");
        assert!(matches!(write_note(v.path(), "Daily/d.md", "c"), Err(VaultError::Io(_))));
        assert!(!v.path().join("Daily").join(".d.md.notez-tmp").exists());
        assert_eq!(
            fs::read_to_string(v.path().join("Daily").join("d.md").join("inner.md")).unwrap(),
            "keep me"
        );
    }

    // ---- write_note: errors ----

    #[test]
    fn write_missing_parent_is_not_found_and_creates_nothing() {
        let v = TempVault::new();
        assert_eq!(
            write_note(v.path(), "NoSuchDir/a.md", "x"),
            Err(not_found("NoSuchDir/a.md"))
        );
        assert!(!v.path().join("NoSuchDir").exists(), "must not create directories");
        assert!(entries(v.path()).is_empty(), "vault must stay empty");

        assert_eq!(
            write_note(v.path(), "A/B/c.md", "x"),
            Err(not_found("A/B/c.md"))
        );
        assert!(!v.path().join("A").exists());
        assert!(entries(v.path()).is_empty());
    }

    #[test]
    fn write_rejects_non_markdown_and_writes_nothing() {
        let v = TempVault::new();
        v.mkdir("Daily");
        for rel in ["a.txt", "Daily/b.txt", "a.md.bak", ".md", "Daily"] {
            assert_eq!(write_note(v.path(), rel, "x"), Err(not_md(rel)), "rel = {rel:?}");
        }
        assert_eq!(entries(v.path()), vec!["Daily".to_string()]);
        assert!(entries(&v.path().join("Daily")).is_empty());
    }

    #[test]
    fn write_markdown_check_happens_before_touching_filesystem() {
        let v = TempVault::new();
        let missing_root = v.path().join("no-such-root");
        assert_eq!(write_note(&missing_root, "a.txt", "x"), Err(not_md("a.txt")));
        assert!(!missing_root.exists());
        assert_eq!(write_note(v.path(), "../x.txt", "x"), Err(not_md("../x.txt")));
        assert!(entries(v.path()).is_empty());
    }

    #[test]
    fn write_rejects_unsafe_paths_and_writes_nothing_anywhere() {
        let outer = TempVault::new();
        outer.mkdir("vault");
        let root = outer.path().join("vault");
        for rel in ["../x.md", "a/../../x.md", "/x.md", "./x.md", "a//x.md", "a\\x.md"] {
            assert_eq!(write_note(&root, rel, "evil"), Err(outside(rel)), "rel = {rel:?}");
        }
        assert_eq!(entries(outer.path()), vec!["vault".to_string()]);
        assert!(entries(&root).is_empty());
        assert!(!outer.path().join("x.md").exists());
        assert!(!outer.path().join(".x.md.notez-tmp").exists());
    }

    #[cfg(unix)]
    #[test]
    fn write_through_symlink_escaping_vault_is_rejected_and_writes_nothing() {
        let v = TempVault::new();
        let elsewhere = TempVault::new();
        elsewhere.write("secret.md", "original");
        std::os::unix::fs::symlink(elsewhere.path(), v.path().join("link")).unwrap();
        std::os::unix::fs::symlink(elsewhere.path().join("secret.md"), v.path().join("s.md"))
            .unwrap();

        assert_eq!(write_note(v.path(), "link/new.md", "evil"), Err(outside("link/new.md")));
        assert_eq!(
            write_note(v.path(), "link/secret.md", "evil"),
            Err(outside("link/secret.md"))
        );
        assert_eq!(write_note(v.path(), "s.md", "evil"), Err(outside("s.md")));

        assert_eq!(entries(elsewhere.path()), vec!["secret.md".to_string()]);
        assert_eq!(
            fs::read_to_string(elsewhere.path().join("secret.md")).unwrap(),
            "original"
        );
        assert_eq!(entries(v.path()), vec!["link".to_string(), "s.md".to_string()]);
    }
}
