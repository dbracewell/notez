//! Test-only helpers: a self-cleaning temporary vault directory.

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

static COUNTER: AtomicU64 = AtomicU64::new(0);

/// A unique directory under `std::env::temp_dir()`, removed on drop.
pub struct TempVault {
    path: PathBuf,
}

impl TempVault {
    pub fn new() -> TempVault {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let n = COUNTER.fetch_add(1, Ordering::Relaxed);
        let path = std::env::temp_dir().join(format!(
            "notez-vault-{}-{}-{}",
            std::process::id(),
            nanos,
            n
        ));
        std::fs::create_dir_all(&path).expect("create temp vault");
        TempVault { path }
    }

    pub fn path(&self) -> &Path {
        &self.path
    }

    /// Writes `contents` to `rel`, creating parent directories.
    pub fn write(&self, rel: &str, contents: &str) {
        let target = self.path.join(rel);
        if let Some(parent) = target.parent() {
            std::fs::create_dir_all(parent).expect("create parent dirs");
        }
        std::fs::write(target, contents).expect("write file");
    }

    /// Creates `rel` and any missing parents.
    pub fn mkdir(&self, rel: &str) {
        std::fs::create_dir_all(self.path.join(rel)).expect("create dir");
    }
}

impl Drop for TempVault {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.path);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    #[test]
    fn new_creates_an_existing_dir_under_temp_dir() {
        let v = TempVault::new();
        assert!(v.path().is_dir());
        assert!(v.path().starts_with(std::env::temp_dir()));
    }

    #[test]
    fn two_vaults_get_different_paths() {
        let a = TempVault::new();
        let b = TempVault::new();
        assert_ne!(a.path(), b.path());
        assert!(a.path().is_dir());
        assert!(b.path().is_dir());
    }

    #[test]
    fn many_vaults_are_unique() {
        let vaults: Vec<TempVault> = (0..16).map(|_| TempVault::new()).collect();
        let mut paths: Vec<PathBuf> = vaults.iter().map(|v| v.path().to_path_buf()).collect();
        paths.sort();
        paths.dedup();
        assert_eq!(paths.len(), 16);
    }

    #[test]
    fn dir_is_removed_on_drop_even_with_contents() {
        let path: PathBuf;
        {
            let v = TempVault::new();
            v.write("Daily/2026-12-11.md", "# hi");
            v.mkdir("Empty/Nested");
            path = v.path().to_path_buf();
            assert!(path.is_dir());
        }
        assert!(!path.exists(), "vault dir should be removed on drop");
    }

    #[test]
    fn write_creates_parent_dirs_and_contents() {
        let v = TempVault::new();
        v.write("a/b/c/note.md", "hello\nworld");
        let p = v.path().join("a").join("b").join("c").join("note.md");
        assert!(p.is_file());
        assert_eq!(std::fs::read_to_string(p).unwrap(), "hello\nworld");
    }

    #[test]
    fn write_at_top_level_and_overwrite() {
        let v = TempVault::new();
        v.write("a.md", "one");
        v.write("a.md", "two");
        assert_eq!(std::fs::read_to_string(v.path().join("a.md")).unwrap(), "two");
    }

    #[test]
    fn mkdir_creates_nested_dirs() {
        let v = TempVault::new();
        v.mkdir("x/y/z");
        assert!(v.path().join("x").join("y").join("z").is_dir());
        // idempotent
        v.mkdir("x/y/z");
        assert!(v.path().join("x").join("y").join("z").is_dir());
    }
}
