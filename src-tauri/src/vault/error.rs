//! The single error type for vault operations, serialized for the webview
//! as `{ "kind": "<Variant>", "message": "<Display>" }`.

use serde::ser::{Serialize, SerializeStruct, Serializer};
use std::fmt;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum VaultError {
    NoVaultOpen,
    NotADirectory(String),
    NotFound(String),
    OutsideVault(String),
    NotAMarkdownFile(String),
    Io(String),
    AlreadyExists(String),
}

impl VaultError {
    /// The variant name, used as the serialized `kind`.
    pub fn kind(&self) -> &'static str {
        match self {
            VaultError::NoVaultOpen => "NoVaultOpen",
            VaultError::NotADirectory(_) => "NotADirectory",
            VaultError::NotFound(_) => "NotFound",
            VaultError::OutsideVault(_) => "OutsideVault",
            VaultError::NotAMarkdownFile(_) => "NotAMarkdownFile",
            VaultError::Io(_) => "Io",
            VaultError::AlreadyExists(_) => "AlreadyExists",
        }
    }
}

impl fmt::Display for VaultError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            VaultError::NoVaultOpen => write!(f, "No vault is open"),
            VaultError::NotADirectory(p) => write!(f, "Not a directory: {p}"),
            VaultError::NotFound(p) => write!(f, "Not found: {p}"),
            VaultError::OutsideVault(p) => write!(f, "Path is outside the vault: {p}"),
            VaultError::NotAMarkdownFile(p) => write!(f, "Not a Markdown file: {p}"),
            VaultError::Io(m) => write!(f, "I/O error: {m}"),
            VaultError::AlreadyExists(p) => write!(f, "Already exists: {p}"),
        }
    }
}

impl std::error::Error for VaultError {}

impl Serialize for VaultError {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let mut s = serializer.serialize_struct("VaultError", 2)?;
        s.serialize_field("kind", self.kind())?;
        s.serialize_field("message", &self.to_string())?;
        s.end()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn all_variants() -> Vec<(VaultError, &'static str, &'static str)> {
        vec![
            (VaultError::NoVaultOpen, "NoVaultOpen", "No vault is open"),
            (
                VaultError::NotADirectory("/tmp/v".into()),
                "NotADirectory",
                "Not a directory: /tmp/v",
            ),
            (VaultError::NotFound("a.md".into()), "NotFound", "Not found: a.md"),
            (
                VaultError::OutsideVault("../x.md".into()),
                "OutsideVault",
                "Path is outside the vault: ../x.md",
            ),
            (
                VaultError::NotAMarkdownFile("a.txt".into()),
                "NotAMarkdownFile",
                "Not a Markdown file: a.txt",
            ),
            (VaultError::Io("disk full".into()), "Io", "I/O error: disk full"),
            (
                VaultError::AlreadyExists("a.md".into()),
                "AlreadyExists",
                "Already exists: a.md",
            ),
        ]
    }

    #[test]
    fn all_variants_covers_seven_distinct_kinds() {
        let mut kinds: Vec<&str> = all_variants().iter().map(|(e, _, _)| e.kind()).collect();
        kinds.sort();
        kinds.dedup();
        assert_eq!(kinds.len(), 7);
    }

    #[test]
    fn kind_matches_table() {
        for (err, kind, _) in all_variants() {
            assert_eq!(err.kind(), kind, "{err:?}");
        }
    }

    #[test]
    fn already_exists_kind_display_and_serialization() {
        let err = VaultError::AlreadyExists("a.md".into());
        assert_eq!(err.kind(), "AlreadyExists");
        assert_eq!(err.to_string(), "Already exists: a.md");
        assert_eq!(
            serde_json::to_string(&err).unwrap(),
            r#"{"kind":"AlreadyExists","message":"Already exists: a.md"}"#
        );
        let nested = VaultError::AlreadyExists("Daily/n.md".into());
        assert_eq!(nested.to_string(), "Already exists: Daily/n.md");
        assert_ne!(err, VaultError::NotFound("a.md".into()));
        assert_ne!(err, VaultError::AlreadyExists("b.md".into()));
    }

    #[test]
    fn display_messages_are_exact() {
        for (err, _, expected) in all_variants() {
            assert_eq!(err.to_string(), expected);
        }
    }

    #[test]
    fn serializes_not_found_as_kind_and_message() {
        let value = serde_json::to_value(VaultError::NotFound("a.md".into())).unwrap();
        assert_eq!(value, json!({"kind": "NotFound", "message": "Not found: a.md"}));
    }

    #[test]
    fn every_variant_serializes_as_kind_and_display_message() {
        for (err, kind, message) in all_variants() {
            let value = serde_json::to_value(&err).unwrap();
            assert_eq!(value, json!({"kind": kind, "message": message}), "{err:?}");
            let obj = value.as_object().unwrap();
            assert_eq!(obj.len(), 2, "exactly two fields for {err:?}");
        }
    }

    #[test]
    fn serialized_string_has_kind_then_message() {
        let s = serde_json::to_string(&VaultError::NoVaultOpen).unwrap();
        assert_eq!(s, r#"{"kind":"NoVaultOpen","message":"No vault is open"}"#);
    }

    #[test]
    fn derives_debug_clone_partial_eq_eq() {
        fn assert_traits<T: std::fmt::Debug + Clone + PartialEq + Eq>() {}
        assert_traits::<VaultError>();

        let a = VaultError::NotFound("a.md".into());
        let b = a.clone();
        assert_eq!(a, b);
        assert_ne!(a, VaultError::NotFound("b.md".into()));
        assert_ne!(a, VaultError::OutsideVault("a.md".into()));
        assert!(format!("{a:?}").contains("NotFound"));
    }

    #[test]
    fn implements_std_error() {
        fn as_error(e: &VaultError) -> &dyn std::error::Error {
            e
        }
        let err = VaultError::Io("boom".into());
        assert_eq!(as_error(&err).to_string(), "I/O error: boom");

        let boxed: Box<dyn std::error::Error> = Box::new(VaultError::NoVaultOpen);
        assert_eq!(boxed.to_string(), "No vault is open");
    }
}
