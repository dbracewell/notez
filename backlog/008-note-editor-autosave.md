---
id: "008"
title: "Build the NoteEditor component with autosave and Cmd/Ctrl+S"
status: "backlog" # backlog | ready
depends_on: ["002"]
touched_paths:
  - "src/components/NoteEditor.tsx"
  - "src/components/NoteEditor.css"
  - "src/components/NoteEditor.test.tsx"
exclusive_locks: []
---

## User Story
As a Notez user, I want to edit a note's Markdown and have it save automatically shortly after I stop typing, or immediately when I press Cmd/Ctrl+S, so that I never lose work.

## Acceptance Criteria
All tests are in `src/components/NoteEditor.test.tsx`, using `vi.useFakeTimers()`. `onSave` is a `vi.fn()` that resolves unless a test says otherwise.

- [ ] `<NoteEditor path="Daily/today.md" initialContent="# Hi" onSave={onSave} />` renders a `<textarea aria-label="Note editor">` with value `# Hi`. Its title element, `data-testid="note-title"`, shows `today` (the file name without `.md`).
- [ ] `data-testid="save-status"` shows `Saved` on mount.
- [ ] Typing changes the status to `Unsaved` and calls `onChange?.(content)` with the latest text on every change.
- [ ] Autosave fires `autosaveMs` (default `750`) after the **last** keystroke:
  - Typing `a`, then `b` 500 ms later, then advancing 749 ms makes no call.
  - Advancing 1 ms more calls `onSave("Daily/today.md", "# Hiab")` exactly once.
- [ ] While the `onSave` promise is pending, the status shows `Saving…` (with a U+2026 ellipsis). After it resolves, the status shows `Saved`.
- [ ] If `onSave` rejects, the status shows `Save failed` and the content is still treated as unsaved. The next keystroke schedules another autosave.
- [ ] Pressing `Meta+s` or `Control+s` in the textarea saves immediately, calls `preventDefault`, and cancels the pending autosave timer, so `onSave` is called once in total.
- [ ] If the content equals the last successfully saved content (e.g. type `x` then Backspace), no save happens and the status is `Saved`.
- [ ] Re-rendering with a different `path` and `initialContent` while unsaved first calls `onSave(oldPath, pendingContent)` once. The component then resets the textarea to the new `initialContent` with status `Saved`.
- [ ] Unmounting while unsaved calls `onSave(path, pendingContent)` once and clears all timers. A test checks that `vi.getTimerCount()` is `0` after unmount.

## Technical Notes & Interfaces
- `export function NoteEditor(props: { path: string; initialContent: string; onSave: (path: string, content: string) => Promise<void>; onChange?: (content: string) => void; autosaveMs?: number }): JSX.Element`.
- This is a pure presentational component: no IPC and no `@tauri-apps/*` imports. Track the latest values in refs so that debounce and unmount flushes don't read stale closures.
- Use a plain `<textarea>` for now. Use a monospace font in `NoteEditor.css`.

## Out of Scope
- CodeMirror or other rich editors, syntax highlighting, the Markdown preview (story 009) and wikilink autocomplete.
- Undo history beyond the browser default, and conflict detection.
- Wiring into `App.tsx` (story 011).
