// Shared contract mirroring the Rust serde shapes in src-tauri/src/vault/.

export type VaultErrorKind =
  | "NoVaultOpen"
  | "NotADirectory"
  | "NotFound"
  | "OutsideVault"
  | "NotAMarkdownFile"
  | "Io"
  | "AlreadyExists";

export type VaultError = { kind: VaultErrorKind; message: string };

export type VaultInfo = { name: string; path: string };

export type TreeNode =
  | { kind: "folder"; name: string; path: string; children: TreeNode[] }
  | { kind: "note"; name: string; path: string };

const VAULT_ERROR_KINDS: ReadonlySet<string> = new Set<VaultErrorKind>([
  "NoVaultOpen",
  "NotADirectory",
  "NotFound",
  "OutsideVault",
  "NotAMarkdownFile",
  "Io",
  "AlreadyExists",
]);

export function isVaultError(value: unknown): value is VaultError {
  if (typeof value !== "object" || value === null) return false;
  const { kind, message } = value as { kind?: unknown; message?: unknown };
  return typeof kind === "string" && VAULT_ERROR_KINDS.has(kind) && typeof message === "string";
}

export function errorMessage(value: unknown): string {
  if (isVaultError(value)) return value.message;
  if (value instanceof Error) return value.message;
  if (typeof value === "string") return value;
  return "Unknown error";
}
