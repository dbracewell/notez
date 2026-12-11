---
id: "011"
title: "Wire open-vault → browse → edit → preview into the App shell"
status: "backlog" # backlog | ready
depends_on: ["006", "007", "008", "009", "010"]
touched_paths:
  - "src/App.tsx"
  - "src/App.css"
  - "src/App.test.tsx"
exclusive_locks: []
---

## User Story
As a Notez user, I want to open a folder as my vault, browse its notes in the sidebar, edit a note with autosave, and switch to a rendered preview, so that Notez is usable end to end for daily note-taking.

## Acceptance Criteria
All tests are in `src/App.test.tsx`. They use `mockIPC` with a handler for these commands:
- `get_app_info` → `{name:"Notez", version:"0.1.0"}`
- `plugin:dialog|open` → `"/v"`
- `open_vault` → `{name:"v", path:"/v"}`
- `list_tree` → `[{kind:"note", name:"a", path:"a.md"}]`
- `read_note` → `"# A"`
- `write_note` → `null`

Each test can override individual commands. `clearMocks()` runs in `afterEach`. Keep the existing story 002 tests, updated only as these criteria require.

- [ ] **Initial state:**
  - The sidebar shows `No vault open` and a button named `Open vault`.
  - The editor area shows `Select or create a note`.
  - The status bar shows exactly `Notez v0.1.0`.
- [ ] **Open vault:**
  - Clicking `Open vault` invokes `plugin:dialog|open`, then `open_vault` with `{path:"/v"}`, then `list_tree`, in that order.
  - Afterwards, `data-testid="vault-name"` shows `v` and a `role="tree"` named `Vault files` contains the treeitem `a`.
  - The `Open vault` button stays available so the user can switch vaults.
- [ ] **Cancel:** if `plugin:dialog|open` returns `null`, then `open_vault` is never invoked and the UI is unchanged.
- [ ] **Open vault fails:** if `open_vault` throws `{kind:"NotADirectory", message:"Not a directory: /v"}`, the sidebar shows `Could not open vault: Not a directory: /v` and no tree.
- [ ] **Select a note:**
  - Clicking treeitem `a` invokes `read_note` with `{path:"a.md"}`.
  - The `Note editor` textarea then shows `# A`, `note-title` shows `a`, and treeitem `a` has `aria-selected="true"`.
- [ ] **Read fails:** if `read_note` throws `{kind:"NotFound", message:"Not found: a.md"}`, the editor area shows `Could not open note: Not found: a.md`.
- [ ] **Save:** typing ` more` and pressing `Control+s` invokes `write_note` with `{path:"a.md", content:"# A more"}`.
- [ ] **Preview toggle:**
  - While a note is open, the toggle button named `Preview` has `aria-pressed="false"`.
  - Clicking it sets `aria-pressed="true"`, hides the textarea, and shows `markdown-preview` rendering the **current unsaved** editor content. For example, after typing ` more` the preview shows a heading `A more`.
  - Clicking it again returns to the editor with that content intact.
- [ ] **Wikilinks** in the preview render as `.wikilink` spans, which shows that `remarkWikilinks` is passed to `MarkdownPreview`.
- [ ] **Switching notes:** with two notes `a.md` and `b.md`, editing `a`, then selecting `b` before autosave fires, invokes `write_note` for `a.md` with the edited content before `read_note` for `b.md` resolves into the editor.

## Technical Notes & Interfaces
- Use only the wrappers in `src/lib/ipc.ts` (`getAppInfo`, `pickVaultFolder`, `openVault`, `listTree`, `readNote`, `writeNote`) and `errorMessage` from `src/lib/vault-types.ts`. No direct `invoke` calls.
- Compose `FileTree`, `NoteEditor` (pass `key={path}` only if this doesn't defeat the path-change flush; the flush on path change is required), `MarkdownPreview` with `remarkPlugins={[remarkWikilinks]}`, and keep the `sidebar` / `editor` / `statusbar` test ids from story 002.
- Keep state in `App.tsx` with `useState`/`useReducer`. Do not add a state library.

## Out of Scope
- New note, rename, delete, search, backlinks, wikilink click-navigation, side-by-side live preview, multiple tabs, settings, theming, and persisting the last vault.
- Any change to components, `ipc.ts` or Rust code. If one is needed, stop and report it.
