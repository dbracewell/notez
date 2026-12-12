import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import type { TreeNode, VaultInfo } from "./vault-types";

/** Mirrors the Rust `commands::app::AppInfo` (camelCase serde). */
export type AppInfo = { name: string; version: string };

/** Fetches the app name and version from the backend. Rejections pass through. */
export function getAppInfo(): Promise<AppInfo> {
  return invoke<AppInfo>("get_app_info");
}

/** Shows the native folder picker. Resolves to the chosen path, or null if cancelled. */
export async function pickVaultFolder(): Promise<string | null> {
  const picked = await open({ directory: true, multiple: false, title: "Open vault" });
  return picked ?? null;
}

/** Opens `path` as the vault; the backend stores its canonical root. */
export function openVault(path: string): Promise<VaultInfo> {
  return invoke<VaultInfo>("open_vault", { path });
}

/** Lists the open vault's folders and notes. */
export function listTree(): Promise<TreeNode[]> {
  return invoke<TreeNode[]>("list_tree");
}

/** Reads a note by vault-relative path. */
export function readNote(path: string): Promise<string> {
  return invoke<string>("read_note", { path });
}

/** Atomically writes a note by vault-relative path. */
export function writeNote(path: string, content: string): Promise<void> {
  return invoke<void>("write_note", { path, content });
}

/** Creates a new, empty note by vault-relative path; never overwrites. */
export async function createNote(path: string): Promise<void> {
  await invoke<null>("create_note", { path });
}
