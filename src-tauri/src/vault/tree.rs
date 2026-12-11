//! Vault directory listing: the vault's folders and Markdown notes as a
//! sorted tree.

use crate::vault::error::VaultError;
use crate::vault::paths;
use serde::Serialize;
use std::cmp::Ordering;
use std::fs;
use std::path::Path;

/// One entry in the vault tree. Mirrors `TreeNode` in `src/lib/vault-types.ts`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum TreeNode {
    Folder {
        name: String,
        path: String,
        children: Vec<TreeNode>,
    },
    Note {
        name: String,
        path: String,
    },
}

impl TreeNode {
    fn name(&self) -> &str {
        match self {
            TreeNode::Folder { name, .. } | TreeNode::Note { name, .. } => name,
        }
    }

    fn is_folder(&self) -> bool {
        matches!(self, TreeNode::Folder { .. })
    }
}

/// Lists the children of the vault at `root` as a tree of folders and notes.
///
/// Hidden entries (names starting with `.`) and symlinks are skipped; folders
/// sort before notes, then by case-insensitive name with raw-byte tie-breaks.
pub fn list_tree(root: &Path) -> Result<Vec<TreeNode>, VaultError> {
    if !root.is_dir() {
        return Err(VaultError::NotADirectory(root.display().to_string()));
    }
    list_dir(root, root)
}

fn io_err(e: std::io::Error) -> VaultError {
    VaultError::Io(e.to_string())
}

fn list_dir(root: &Path, dir: &Path) -> Result<Vec<TreeNode>, VaultError> {
    let mut nodes = Vec::new();
    for entry in fs::read_dir(dir).map_err(io_err)? {
        let abs = entry.map_err(io_err)?.path();
        let Some(file_name) = abs.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        if file_name.starts_with('.') {
            continue;
        }
        let file_type = fs::symlink_metadata(&abs).map_err(io_err)?.file_type();
        if file_type.is_symlink() {
            continue;
        }
        let Some(rel) = paths::to_rel_string(root, &abs) else {
            continue;
        };
        if file_type.is_dir() {
            nodes.push(TreeNode::Folder {
                name: file_name.to_string(),
                children: list_dir(root, &abs)?,
                path: rel,
            });
        } else if file_type.is_file() && paths::is_note_path(&rel) {
            let stem = &file_name[..file_name.len() - 3];
            nodes.push(TreeNode::Note {
                name: stem.to_string(),
                path: rel,
            });
        }
    }
    nodes.sort_by(compare);
    Ok(nodes)
}

fn compare(a: &TreeNode, b: &TreeNode) -> Ordering {
    b.is_folder()
        .cmp(&a.is_folder())
        .then_with(|| a.name().to_lowercase().cmp(&b.name().to_lowercase()))
        .then_with(|| a.name().cmp(b.name()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::vault::error::VaultError;
    use crate::vault::test_support::TempVault;
    use serde_json::json;
    use std::path::Path;

    /// A simplified, test-owned mirror of `TreeNode` so assertions only rely
    /// on the variant shapes named in the story.
    #[derive(Debug, Clone, PartialEq, Eq)]
    enum N {
        F(String, String, Vec<N>),
        Note(String, String),
    }

    fn simplify(nodes: &[TreeNode]) -> Vec<N> {
        nodes
            .iter()
            .map(|n| match n {
                TreeNode::Folder {
                    name,
                    path,
                    children,
                } => N::F(name.clone(), path.clone(), simplify(children)),
                TreeNode::Note { name, path } => N::Note(name.clone(), path.clone()),
            })
            .collect()
    }

    fn folder(name: &str, path: &str, children: Vec<N>) -> N {
        N::F(name.to_string(), path.to_string(), children)
    }

    fn note(name: &str, path: &str) -> N {
        N::Note(name.to_string(), path.to_string())
    }

    fn list(root: &Path) -> Vec<N> {
        simplify(&list_tree(root).expect("list_tree should succeed"))
    }

    fn top_names(nodes: &[N]) -> Vec<String> {
        nodes
            .iter()
            .map(|n| match n {
                N::F(name, _, _) | N::Note(name, _) => name.clone(),
            })
            .collect()
    }

    /// True if the filesystem holding `dir` distinguishes `A.md` from `a.md`.
    fn case_sensitive_fs(dir: &Path) -> bool {
        let probe = dir.join(".case-probe-Aa");
        std::fs::write(&probe, "x").unwrap();
        let sensitive = !dir.join(".case-probe-aA").exists();
        std::fs::remove_file(&probe).unwrap();
        sensitive
    }

    // ---- serialization ----

    #[test]
    fn note_serializes_with_lowercase_kind_tag() {
        let value = serde_json::to_value(TreeNode::Note {
            name: "a".into(),
            path: "a.md".into(),
        })
        .unwrap();
        assert_eq!(value, json!({"kind": "note", "name": "a", "path": "a.md"}));
        assert_eq!(value.as_object().unwrap().len(), 3);
    }

    #[test]
    fn folder_serializes_with_lowercase_kind_tag_and_nested_children() {
        let value = serde_json::to_value(TreeNode::Folder {
            name: "Projects".into(),
            path: "Projects".into(),
            children: vec![
                TreeNode::Folder {
                    name: "Empty".into(),
                    path: "Projects/Empty".into(),
                    children: vec![],
                },
                TreeNode::Note {
                    name: "Ideas".into(),
                    path: "Projects/Ideas.MD".into(),
                },
            ],
        })
        .unwrap();
        assert_eq!(
            value,
            json!({
                "kind": "folder",
                "name": "Projects",
                "path": "Projects",
                "children": [
                    {"kind": "folder", "name": "Empty", "path": "Projects/Empty", "children": []},
                    {"kind": "note", "name": "Ideas", "path": "Projects/Ideas.MD"}
                ]
            })
        );
        assert_eq!(value.as_object().unwrap().len(), 4);
    }

    #[test]
    fn listed_tree_serializes_to_the_shared_ts_shape() {
        let v = TempVault::new();
        v.write("Daily/2026-12-11.md", "# today");
        v.write("readme.md", "hi");
        let value = serde_json::to_value(list_tree(v.path()).unwrap()).unwrap();
        assert_eq!(
            value,
            json!([
                {
                    "kind": "folder",
                    "name": "Daily",
                    "path": "Daily",
                    "children": [
                        {"kind": "note", "name": "2026-12-11", "path": "Daily/2026-12-11.md"}
                    ]
                },
                {"kind": "note", "name": "readme", "path": "readme.md"}
            ])
        );
    }

    // ---- basic listing ----

    #[test]
    fn empty_vault_returns_empty_vec() {
        let v = TempVault::new();
        assert_eq!(list(v.path()), Vec::<N>::new());
    }

    #[test]
    fn returns_root_children_without_the_root_itself() {
        let v = TempVault::new();
        v.write("a.md", "a");
        let got = list(v.path());
        assert_eq!(got, vec![note("a", "a.md")]);
    }

    #[test]
    fn note_name_strips_final_md_extension_in_any_case() {
        let v = TempVault::new();
        v.write("Projects/Ideas.MD", "x");
        v.write("Projects/plain.md", "x");
        v.write("Projects/mixed.Md", "x");
        v.write("Projects/double.md.md", "x");
        v.write("Projects/v1.2 draft.md", "x");
        assert_eq!(
            list(v.path()),
            vec![folder(
                "Projects",
                "Projects",
                vec![
                    note("double.md", "Projects/double.md.md"),
                    note("Ideas", "Projects/Ideas.MD"),
                    note("mixed", "Projects/mixed.Md"),
                    note("plain", "Projects/plain.md"),
                    note("v1.2 draft", "Projects/v1.2 draft.md"),
                ]
            )]
        );
    }

    #[test]
    fn only_note_files_are_included() {
        let v = TempVault::new();
        v.write("a.md", "x");
        v.write("a.txt", "x");
        v.write("img.png", "x");
        v.write("a.md.bak", "x");
        v.write("b.markdown", "x");
        v.write("noext", "x");
        v.write("Sub/c.md", "x");
        v.write("Sub/c.pdf", "x");
        assert_eq!(
            list(v.path()),
            vec![
                folder("Sub", "Sub", vec![note("c", "Sub/c.md")]),
                note("a", "a.md"),
            ]
        );
    }

    #[test]
    fn directory_named_like_a_note_is_a_folder() {
        let v = TempVault::new();
        v.mkdir("weird.md");
        v.write("weird.md/inner.md", "x");
        assert_eq!(
            list(v.path()),
            vec![folder(
                "weird.md",
                "weird.md",
                vec![note("inner", "weird.md/inner.md")]
            )]
        );
    }

    // ---- hidden entries ----

    #[test]
    fn dot_entries_and_everything_under_them_are_omitted() {
        let v = TempVault::new();
        v.write(".git/config", "x");
        v.write(".git/notes.md", "x");
        v.write(".notez/state.md", "x");
        v.write(".notez/deep/more.md", "x");
        v.write(".DS_Store", "x");
        v.write(".hidden.md", "x");
        v.mkdir(".empty-hidden");
        v.write("Visible/.secret.md", "x");
        v.write("Visible/.cache/x.md", "x");
        v.write("Visible/shown.md", "x");
        v.write("top.md", "x");
        assert_eq!(
            list(v.path()),
            vec![
                folder(
                    "Visible",
                    "Visible",
                    vec![note("shown", "Visible/shown.md")]
                ),
                note("top", "top.md"),
            ]
        );
    }

    #[test]
    fn folder_left_empty_by_hidden_children_is_still_listed() {
        let v = TempVault::new();
        v.write("a/.b/c.md", "x");
        assert_eq!(list(v.path()), vec![folder("a", "a", vec![])]);
    }

    // ---- symlinks ----

    #[cfg(unix)]
    #[test]
    fn symlinks_are_omitted_and_never_followed() {
        use std::os::unix::fs::symlink;

        let v = TempVault::new();
        let elsewhere = TempVault::new();
        elsewhere.write("outside.md", "x");
        elsewhere.write("OutDir/deep.md", "x");

        v.write("real.md", "x");
        v.write("RealDir/inside.md", "x");

        // Links to files and directories, both inside and outside the vault.
        symlink(v.path().join("real.md"), v.path().join("link-to-file.md")).unwrap();
        symlink(v.path().join("RealDir"), v.path().join("LinkToDir")).unwrap();
        symlink(
            elsewhere.path().join("outside.md"),
            v.path().join("outside-link.md"),
        )
        .unwrap();
        symlink(elsewhere.path().join("OutDir"), v.path().join("OutLink")).unwrap();
        // A dangling link and a link nested in a real folder.
        symlink(v.path().join("missing.md"), v.path().join("dangling.md")).unwrap();
        symlink(v.path(), v.path().join("RealDir").join("loop")).unwrap();
        symlink(
            v.path().join("real.md"),
            v.path().join("RealDir").join("alias.md"),
        )
        .unwrap();

        assert_eq!(
            list(v.path()),
            vec![
                folder(
                    "RealDir",
                    "RealDir",
                    vec![note("inside", "RealDir/inside.md")]
                ),
                note("real", "real.md"),
            ]
        );
    }

    // ---- empty folders ----

    #[test]
    fn empty_folders_and_folders_without_notes_are_included() {
        let v = TempVault::new();
        v.mkdir("Empty");
        v.mkdir("Outer/InnerEmpty");
        v.write("Attachments/pic.png", "x");
        assert_eq!(
            list(v.path()),
            vec![
                folder("Attachments", "Attachments", vec![]),
                folder("Empty", "Empty", vec![]),
                folder(
                    "Outer",
                    "Outer",
                    vec![folder("InnerEmpty", "Outer/InnerEmpty", vec![])]
                ),
            ]
        );
    }

    // ---- ordering ----

    #[test]
    fn folders_before_notes_sorted_case_insensitively() {
        let v = TempVault::new();
        v.write("b.md", "x");
        v.write("A.md", "x");
        v.mkdir("Zeta");
        v.mkdir("alpha");
        let mut expected = vec![
            folder("alpha", "alpha", vec![]),
            folder("Zeta", "Zeta", vec![]),
            note("A", "A.md"),
        ];
        if case_sensitive_fs(v.path()) {
            // The story's exact example, including the `A` / `a` tie-break.
            v.write("a.md", "x");
            expected.push(note("a", "a.md"));
        }
        expected.push(note("b", "b.md"));
        assert_eq!(list(v.path()), expected);
    }

    #[test]
    fn case_insensitive_order_differs_from_byte_order() {
        let v = TempVault::new();
        v.write("c.md", "x");
        v.write("B.md", "x");
        v.write("a.md", "x");
        v.mkdir("y");
        v.mkdir("X");
        v.mkdir("w");
        // Byte order would put uppercase first; folders always precede notes
        // even when a note name sorts earlier.
        assert_eq!(
            top_names(&list(v.path())),
            vec!["w", "X", "y", "a", "B", "c"]
        );
    }

    #[test]
    fn folder_sorts_before_note_even_when_note_name_is_smaller() {
        let v = TempVault::new();
        v.write("aaa.md", "x");
        v.mkdir("zzz");
        assert_eq!(
            list(v.path()),
            vec![folder("zzz", "zzz", vec![]), note("aaa", "aaa.md")]
        );
    }

    #[test]
    fn notes_sort_by_stripped_name_not_file_name() {
        let v = TempVault::new();
        // By file name, "a-b.md" < "a.md" ('-' < '.'); by note name "a" < "a-b".
        v.write("a-b.md", "x");
        v.write("a.md", "x");
        assert_eq!(top_names(&list(v.path())), vec!["a", "a-b"]);
    }

    #[test]
    fn tie_break_uses_raw_byte_order_when_case_sensitive() {
        let v = TempVault::new();
        if !case_sensitive_fs(v.path()) {
            eprintln!("skipping: filesystem is case-insensitive");
            return;
        }
        v.write("a.md", "x");
        v.write("A.md", "x");
        v.mkdir("b");
        v.mkdir("B");
        v.write("Sub/x.md", "x");
        v.write("Sub/X.md", "x");
        let got = list(v.path());
        assert_eq!(top_names(&got), vec!["B", "b", "Sub", "A", "a"]);
        assert_eq!(
            got[2],
            folder(
                "Sub",
                "Sub",
                vec![note("X", "Sub/X.md"), note("x", "Sub/x.md")]
            )
        );
    }

    #[test]
    fn ordering_applies_at_every_level() {
        let v = TempVault::new();
        v.write("Top/z.md", "x");
        v.write("Top/B.md", "x");
        v.write("Top/a.md", "x");
        v.mkdir("Top/Zed");
        v.mkdir("Top/beta");
        v.write("Top/beta/Y.md", "x");
        v.write("Top/beta/x.md", "x");
        assert_eq!(
            list(v.path()),
            vec![folder(
                "Top",
                "Top",
                vec![
                    folder(
                        "beta",
                        "Top/beta",
                        vec![note("x", "Top/beta/x.md"), note("Y", "Top/beta/Y.md")]
                    ),
                    folder("Zed", "Top/Zed", vec![]),
                    note("a", "Top/a.md"),
                    note("B", "Top/B.md"),
                    note("z", "Top/z.md"),
                ]
            )]
        );
    }

    // ---- nesting ----

    #[test]
    fn nested_structure_works_to_any_depth() {
        let v = TempVault::new();
        v.write("Projects/2026/Q4/plan.md", "x");
        assert_eq!(
            list(v.path()),
            vec![folder(
                "Projects",
                "Projects",
                vec![folder(
                    "2026",
                    "Projects/2026",
                    vec![folder(
                        "Q4",
                        "Projects/2026/Q4",
                        vec![note("plan", "Projects/2026/Q4/plan.md")]
                    )]
                )]
            )]
        );
    }

    #[test]
    fn very_deep_nesting_keeps_slash_separated_paths() {
        let v = TempVault::new();
        let segments: Vec<String> = (0..12).map(|i| format!("d{i}")).collect();
        let dir = segments.join("/");
        v.write(&format!("{dir}/leaf.md"), "x");

        let mut node = &list(v.path())[0];
        let mut expected_path = String::new();
        for seg in &segments {
            if !expected_path.is_empty() {
                expected_path.push('/');
            }
            expected_path.push_str(seg);
            match node {
                N::F(name, path, children) => {
                    assert_eq!(name, seg);
                    assert_eq!(path, &expected_path);
                    assert_eq!(children.len(), 1);
                    node = &children[0];
                }
                other => panic!("expected folder {seg}, got {other:?}"),
            }
        }
        assert_eq!(node, &note("leaf", &format!("{dir}/leaf.md")));
    }

    #[test]
    fn paths_with_spaces_and_unicode_are_preserved() {
        let v = TempVault::new();
        v.write("My Notes/Café ideas.md", "x");
        assert_eq!(
            list(v.path()),
            vec![folder(
                "My Notes",
                "My Notes",
                vec![note("Café ideas", "My Notes/Café ideas.md")]
            )]
        );
    }

    // ---- errors ----

    #[test]
    fn missing_root_is_not_a_directory() {
        let v = TempVault::new();
        let root = v.path().join("does-not-exist");
        assert_eq!(
            list_tree(&root).map(|n| simplify(&n)),
            Err(VaultError::NotADirectory(root.display().to_string()))
        );
    }

    #[test]
    fn file_root_is_not_a_directory() {
        let v = TempVault::new();
        v.write("file.md", "x");
        let root = v.path().join("file.md");
        assert_eq!(
            list_tree(&root).map(|n| simplify(&n)),
            Err(VaultError::NotADirectory(root.display().to_string()))
        );
    }

    #[cfg(unix)]
    #[test]
    fn unreadable_subdirectory_is_an_io_error() {
        use std::os::unix::fs::PermissionsExt;

        /// Restores the directory's mode on drop (declared after the vault,
        /// so it drops first), even if an assertion panics.
        struct RestoreMode<'a>(&'a Path);
        impl Drop for RestoreMode<'_> {
            fn drop(&mut self) {
                let _ = std::fs::set_permissions(self.0, std::fs::Permissions::from_mode(0o755));
            }
        }

        let v = TempVault::new();
        v.write("ok.md", "x");
        v.write("Locked/secret.md", "x");
        let locked = v.path().join("Locked");
        std::fs::set_permissions(&locked, std::fs::Permissions::from_mode(0o000)).unwrap();
        let _restore = RestoreMode(&locked);

        if std::fs::read_dir(&locked).is_ok() {
            eprintln!("skipping: running as root, permissions are not enforced");
            return;
        }

        let result = list_tree(v.path());
        assert!(
            matches!(result, Err(VaultError::Io(_))),
            "expected Err(VaultError::Io(_)), got {:?}",
            result.map(|n| simplify(&n))
        );
    }
}
