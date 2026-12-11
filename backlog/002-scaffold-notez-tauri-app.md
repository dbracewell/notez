---
id: "002"
title: "Scaffold the Notez Tauri v2 + React/TS app shell"
status: "backlog" # backlog | ready
depends_on: ["001"]
touched_paths:
  - ".gitignore"
  - "package.json"
  - "pnpm-lock.yaml"
  - "index.html"
  - "tsconfig.json"
  - "tsconfig.node.json"
  - "vite.config.ts"
  - "src/main.tsx"
  - "src/App.tsx"
  - "src/App.css"
  - "src/App.test.tsx"
  - "src/vite-env.d.ts"
  - "src/lib/ipc.ts"
  - "src/lib/ipc.test.ts"
  - "src/test/setup.ts"
  - "src/scaffold.test.ts"
  - "src-tauri/Cargo.toml"
  - "src-tauri/Cargo.lock"
  - "src-tauri/build.rs"
  - "src-tauri/tauri.conf.json"
  - "src-tauri/capabilities/default.json"
  - "src-tauri/icons/"
  - "src-tauri/src/main.rs"
  - "src-tauri/src/lib.rs"
  - "src-tauri/src/commands/mod.rs"
  - "src-tauri/src/commands/app.rs"
exclusive_locks: ["lockfile"]
---

## User Story
As the developer of **Notez**, a local-first Markdown notes app in the style of Obsidian (a vault of `.md` files, a file-tree sidebar and an editor pane), I want a building, tested Tauri v2 + React/TypeScript skeleton with one working frontend↔Rust IPC round trip. Later feature stories can then add to agreed module seams in parallel.

## Acceptance Criteria

### Tooling and commands (verified by running them)
- [ ] `pnpm install --frozen-lockfile` succeeds from a clean checkout.
- [ ] `pnpm test` runs `vitest run` and exits `0`, with all tests below passing.
- [ ] `pnpm build` runs `tsc -b && vite build`, exits `0` and writes `dist/index.html`.
- [ ] `cargo test --manifest-path src-tauri/Cargo.toml` exits `0`.
- [ ] `package.json` has `"name": "notez"`, `"private": true`, `"type": "module"` and the scripts `dev`, `build`, `test`, `tauri` (`"tauri": "tauri"`).
- [ ] The existing Python tests from story 001 keep passing: `python3 -m unittest discover -s tests`.

### Tauri configuration (`src/scaffold.test.ts` reads `src-tauri/tauri.conf.json` and `src-tauri/capabilities/default.json` with `node:fs`)
- [ ] `productName` = `"Notez"`, `version` = `"0.1.0"`, `identifier` = `"app.notez.desktop"`.
- [ ] `build.devUrl` = `"http://localhost:1420"`, `build.frontendDist` = `"../dist"`, `build.beforeDevCommand` = `"pnpm dev"`, `build.beforeBuildCommand` = `"pnpm build"`.
- [ ] `app.windows` has exactly one window with `label: "main"`, `title: "Notez"`, `width: 1200`, `height: 800`, `minWidth: 800`, `minHeight: 600`.
- [ ] `capabilities/default.json` has `identifier: "default"` and `windows: ["main"]`, and its `permissions` array is exactly `["core:default"]`. This is least privilege: no fs, shell or dialog permissions yet.
- [ ] `vite.config.ts` serves on port `1420` with `strictPort: true`. The test imports the default export of `vite.config.ts`. If the export is a function, the test calls it with `{ command: "serve", mode: "test" }` and awaits the result. It then asserts `server.port === 1420 && server.strictPort === true`.

### Rust IPC command (unit test in `src-tauri/src/commands/app.rs`)
- [ ] `pub fn app_info() -> AppInfo` returns `AppInfo { name: "Notez".into(), version: env!("CARGO_PKG_VERSION").into() }`, and `src-tauri/Cargo.toml` sets `version = "0.1.0"`.
- [ ] `serde_json::to_value(app_info())` equals `{"name": "Notez", "version": "0.1.0"}`. Fields serialize in camelCase via `#[serde(rename_all = "camelCase")]`.
- [ ] The command is exposed as `#[tauri::command] pub fn get_app_info() -> AppInfo` and registered in `lib.rs` through `tauri::generate_handler![commands::app::get_app_info]`. `cargo test` checks that this compiles.

### Frontend IPC wrapper (`src/lib/ipc.test.ts`, using `mockIPC` / `clearMocks` from `@tauri-apps/api/mocks`)
- [ ] `getAppInfo(): Promise<AppInfo>` calls `invoke("get_app_info")` with no args and resolves to the mocked `{ name: "Notez", version: "0.1.0" }`.
- [ ] When the mocked IPC throws `"boom"`, `getAppInfo()` rejects. The wrapper does not swallow errors.

### App shell (`src/App.test.tsx`, Testing Library + jsdom, IPC mocked)
- [ ] `<App />` renders three landmarks: `data-testid="sidebar"` (an `<aside>`), `data-testid="editor"` (a `<main>`) and `data-testid="statusbar"` (a `<footer>`).
- [ ] The sidebar shows the text `No vault open`. The editor shows `Select or create a note`.
- [ ] Once `get_app_info` resolves, the status bar shows exactly `Notez v0.1.0`.
- [ ] If `get_app_info` rejects, the status bar shows exactly `Notez`, the sidebar and editor still render, and nothing is thrown out of the render.

## Technical Notes & Interfaces
- **Agents:** consult the skills installed by story 001 (`.claude/skills/tauri-v2`, `vite-v8`, `vitest-v4`, `typescript-v6`, `react-best-practices`) for v2 APIs and config.
- **Versions** (latest at the time of writing): Tauri 2.x (`@tauri-apps/cli` 2.13, `@tauri-apps/api` ^2, `tauri` crate 2), React 19, Vite 8 with `@vitejs/plugin-react`, Vitest 5 + jsdom + `@testing-library/react` + `@testing-library/jest-dom`, TypeScript ^6 (not 7, to match the `typescript-v6` skill and the current toolchain support). Package manager: **pnpm**. Local toolchain: node 26, pnpm 12, cargo 1.97.
- **Suggested start:** run `pnpm create tauri-app` with the `react-ts` template and pnpm in a temp dir, copy the result into the repo root, then change it to meet the criteria above. Do not overwrite `.claude/`, `.agents/`, `backlog/`, `tests/`, `scripts/`, `skills-lock.json`, `AGENTS.md` or `CLAUDE.md`. Follow the layout and conventions in `AGENTS.md`.
- **Vitest config** lives in the `test` block of `vite.config.ts` (`environment: "jsdom"`, `setupFiles: ["src/test/setup.ts"]`, `include: ["src/**/*.test.{ts,tsx}"]`). Do **not** use the root `tests/` dir, which belongs to Python (story 001).
- **Rust layout seams for future stories:**
  - `src-tauri/src/lib.rs` holds `pub fn run()` and the builder, and is the single place commands are registered.
  - `src-tauri/src/main.rs` only calls `notez_lib::run()`. The lib crate name is `notez_lib`.
  - Each command group gets its own `src-tauri/src/commands/<area>.rs`, declared in `commands/mod.rs`.
  - Later stories that add commands must list `lib.rs` and `commands/mod.rs` in `touched_paths`.
- **TS types:** `src/lib/ipc.ts` exports `type AppInfo = { name: string; version: string }` and `getAppInfo`. All future `invoke` calls go through `src/lib/ipc.ts` (or `src/lib/ipc/*`), never directly from components.
- `.gitignore` must include `node_modules/`, `dist/` and `src-tauri/target/`.
- Default icons from the template are fine.

## Out of Scope
- Any vault, notes or filesystem features: opening a vault folder, listing or reading/writing `.md` files, file-tree rendering, a Markdown editor or preview, `[[wikilinks]]`, backlinks, search, graph view, tabs, themes, settings.
- Adding Tauri plugins (`fs`, `dialog`, `shell`, `store`) or any capability beyond `core:default`.
- E2E tests (WebDriver/Playwright), CI workflows, code signing, the updater and release bundling.
- Lint/format tooling (ESLint, Prettier, clippy config) and state libraries (Zustand etc.).
- Any use of Obsidian's name, branding, icons or assets.
