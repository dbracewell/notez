# AGENTS.md: Notez

Notez is a local-first desktop app for Markdown notes. A **vault** is an ordinary folder of `.md` files. The app shows a file-tree sidebar, an editor and a Markdown preview, and will later add `[[wikilinks]]` and backlinks. It is built with **Tauri v2**: a Rust backend in `src-tauri/` and a React 19 + TypeScript + Vite frontend in `src/`.

> Notez is an original app. Never use another product's name, logo, icons, themes or assets in code, UI text or docs.

## How work arrives here

Work is planned as stories in `backlog/NNN-slug.md`. A Planner runs stories in parallel git worktrees. For each story, a **Red** agent writes failing tests and then a fresh **Green** agent makes them pass.

- **Stay inside the story's `touched_paths`.** Other stories are editing other files at the same moment. If you need to edit a file that isn't listed, stop and report it instead of editing it.
- **Red agents** write only tests, and the tests must fail for the right reason (missing behavior, not a syntax error). **Green agents** write the minimum code that passes them. Don't edit Red's tests unless one contradicts the story's text.
- Follow the story's **Technical Notes** exactly: names, signatures, command names, error messages and versions.
- Don't do anything listed under **Out of Scope**.
- Only a story carrying the `lockfile` lock may add dependencies. Only `shared_types` stories may change the shared contracts listed below.
- To write a new story, use the `create_story` skill (`.claude/skills/create_story/SKILL.md`).

## Commands

These exist once story 002 (scaffold) has landed.

| Purpose | Command |
|---|---|
| Install JS deps | `pnpm install --frozen-lockfile` |
| Frontend tests (Vitest) | `pnpm test` |
| Type-check + build frontend | `pnpm build` |
| Rust tests | `cargo test --manifest-path src-tauri/Cargo.toml` |
| Repo tooling tests (Python stdlib) | `python3 -m unittest discover -s tests` |
| Verify installed agent skills | `python3 scripts/install_skills.py --check` |
| Run the desktop app | `pnpm tauri dev` |

A story is done only when **all** test commands above pass, not just the ones for files you touched.

Use **pnpm** only. Never create `package-lock.json` or `yarn.lock`.

## Layout and conventions

```
src/                      React frontend
  App.tsx                 app shell; the only place features are wired together
  components/<Name>.tsx   presentational components, props in / callbacks out, no direct IPC
  components/<Name>.test.tsx
  lib/ipc.ts              the ONLY module that calls invoke() or Tauri plugins
  lib/vault-types.ts      shared TS contract mirroring Rust serde shapes
  lib/markdown/           Markdown helpers (e.g. wikilinks)
  test/setup.ts           Vitest setup (jest-dom)
src-tauri/
  src/lib.rs              Builder: the single place commands and plugins are registered
  src/commands/<area>.rs  thin #[tauri::command] wrappers, one file per area
  src/vault/              pure, Tauri-free vault logic, unit-tested with temp dirs
  capabilities/default.json
tests/                    Python tests for repo tooling ONLY (not app tests)
backlog/                  stories
.claude/skills/, .agents/skills/   agent skills (pinned via skills-lock.json)
```

### Frontend
- Tests sit next to the code as `*.test.ts(x)` and run under jsdom with Testing Library. Mock IPC with `mockIPC` / `clearMocks` from `@tauri-apps/api/mocks`, and call `clearMocks()` in `afterEach`.
- Components never import `@tauri-apps/*`. They get data through props, and `App.tsx` connects them to `src/lib/ipc.ts`.
- Each `src/lib/ipc.ts` wrapper passes rejections through. Callers turn errors into UI text using `isVaultError` from `vault-types.ts`.
- Query in tests by role, label or `data-testid`, as each story specifies.

### Backend
- Every filesystem access to vault content goes through `vault::paths::resolve_in_vault`. Never join a user-supplied path onto the vault root yourself.
- The webview sends only **vault-relative** paths, always with `/` separators. The absolute vault root lives in Rust managed state, which `open_vault` sets.
- Errors are `vault::error::VaultError` and serialize as `{ "kind": "...", "message": "..." }`.
- Keep logic in `src/vault/` as plain functions that take `&Path`, so it is unit-testable. Command wrappers in `commands/` only adapt state and arguments.
- Rust tests use only `std`. Create temp dirs with the `#[cfg(test)]` helper in `vault/test_support.rs`.

### Security
- Capabilities follow least privilege. Add a permission only when a story names it, and update `src/scaffold.test.ts` along with it.
- Don't add `fs`, `shell` or `http` plugins, `dangerousRemoteDomainIpcAccess`, or broad scopes without a story that asks for them.
- Markdown preview never renders raw HTML.

## Agent skills

The pinned skills in `.claude/skills/` (mirrored in `.agents/skills/`) are `tauri-v2`, `vite-v8`, `vitest-v4`, `typescript-v6`, `react-best-practices` and `composition-patterns`. Consult them for framework APIs. Tauri v2 differs a lot from v1: use the capabilities/permissions system and `WebviewWindow`, never v1's allowlist or `get_window`.

Don't hand-edit installed skill files: their hashes are pinned in `skills-lock.json`.
