import { invoke } from "@tauri-apps/api/core";

/** Mirrors the Rust `commands::app::AppInfo` (camelCase serde). */
export type AppInfo = { name: string; version: string };

/** Fetches the app name and version from the backend. Rejections pass through. */
export function getAppInfo(): Promise<AppInfo> {
  return invoke<AppInfo>("get_app_info");
}
