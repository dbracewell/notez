---
id: "007"
title: "Build the FileTree sidebar component"
status: "backlog" # backlog | ready
depends_on: ["003"]
touched_paths:
  - "src/components/FileTree.tsx"
  - "src/components/FileTree.css"
  - "src/components/FileTree.test.tsx"
exclusive_locks: []
---

## User Story
As a Notez user, I want my vault's folders and notes shown as a collapsible tree in the sidebar, so that I can browse and pick the note to open.

## Acceptance Criteria
All tests are in `src/components/FileTree.test.tsx`, using Testing Library and `@testing-library/user-event` if it is already installed. Otherwise use `fireEvent`. Fixture:
```ts
const nodes: TreeNode[] = [
  { kind: "folder", name: "Projects", path: "Projects", children: [
    { kind: "folder", name: "2026", path: "Projects/2026", children: [
      { kind: "note", name: "plan", path: "Projects/2026/plan.md" } ] },
    { kind: "note", name: "ideas", path: "Projects/ideas.md" } ] },
  { kind: "note", name: "Inbox", path: "Inbox.md" },
];
```
- [ ] `<FileTree nodes={nodes} selectedPath={null} onSelect={fn} />` renders a `role="tree"` element with `aria-label="Vault files"`.
- [ ] Each node is a `role="treeitem"` whose accessible name is the node's `name`. For the fixture, the top level shows exactly the treeitems `Projects` and `Inbox`, in input order. The component does not re-sort.
- [ ] Folders start collapsed: they have `aria-expanded="false"` and their children are **not in the DOM**.
- [ ] Clicking a folder toggles `aria-expanded` and shows or hides its children. Expanding `Projects` reveals `2026` and `ideas`. Collapsing it removes them again. Clicking a folder never calls `onSelect`.
- [ ] Clicking a note calls `onSelect` once with its `path` (e.g. `"Projects/ideas.md"`).
- [ ] The note whose `path === selectedPath` has `aria-selected="true"` and every other note has `aria-selected="false"`. Folders have no `aria-selected`.
- [ ] When `selectedPath` is a nested note (`"Projects/2026/plan.md"`), its ancestor folders render expanded on first mount, so the selected note is visible.
- [ ] The expanded/collapsed state of folders survives re-rendering with a new `nodes` array that has the same folder paths. Expansion is keyed by `path`.
- [ ] `nodes={[]}` renders the text `This vault has no notes` and no `role="tree"`.
- [ ] Nesting is shown with `aria-level`: top-level items have `aria-level="1"`, `2026` has `2`, and `plan` has `3`.

## Technical Notes & Interfaces
- `export function FileTree(props: { nodes: TreeNode[]; selectedPath: string | null; onSelect: (path: string) => void }): JSX.Element`. Import `TreeNode` from `src/lib/vault-types.ts`.
- This is a pure presentational component: no IPC and no `@tauri-apps/*` imports. Styles go in `FileTree.css`, imported by the component.
- Use folder and note glyphs or CSS. Add no icon library.

## Out of Scope
- Keyboard navigation (arrow keys), drag-and-drop, context menus, rename/delete, search and filtering.
- Wiring into `App.tsx` (story 011).
