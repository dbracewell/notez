import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { FileTree } from "./components/FileTree";
import { MarkdownPreview } from "./components/MarkdownPreview";
import { NewNoteForm } from "./components/NewNoteForm";
import { NoteEditor } from "./components/NoteEditor";
import {
  type AppInfo,
  createNote,
  getAppInfo,
  listTree,
  openVault,
  pickVaultFolder,
  readNote,
  writeNote,
} from "./lib/ipc";
import { remarkWikilinks } from "./lib/markdown/wikilinks";
import { errorMessage, type TreeNode, type VaultInfo } from "./lib/vault-types";
import "./App.css";

type OpenNote = { path: string; content: string };

const REMARK_PLUGINS = [remarkWikilinks];

function App() {
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [vault, setVault] = useState<VaultInfo | null>(null);
  const [tree, setTree] = useState<TreeNode[]>([]);
  const [vaultError, setVaultError] = useState<string | null>(null);
  // Kept apart from vaultError so a failed create never hides the tree.
  const [createError, setCreateError] = useState<string | null>(null);
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [note, setNote] = useState<OpenNote | null>(null);
  const [noteError, setNoteError] = useState<string | null>(null);
  // Current (possibly unsaved) editor text for the open note.
  const [draft, setDraft] = useState("");
  const [previewing, setPreviewing] = useState(false);
  // Bumped on every note/vault load so stale responses are ignored.
  const loadSeq = useRef(0);
  // Bumped on every vault switch; separate from loadSeq so note clicks can't cancel it.
  const vaultSeq = useRef(0);
  // True while a vault switch is in flight; tree clicks are ignored meanwhile.
  const switchingVault = useRef(false);
  // Bumped on every create so only the latest create reports errors or opens its note.
  const createSeq = useRef(0);
  // Bumped before every list_tree so an older snapshot never overwrites a newer one.
  const treeSeq = useRef(0);
  // In-flight write_note promises per vault-relative path.
  const pendingSaves = useRef(new Map<string, Set<Promise<void>>>());

  useEffect(() => {
    let active = true;
    getAppInfo().then(
      (result) => {
        if (active) setInfo(result);
      },
      () => {
        // Leave the status bar on the plain app name.
      },
    );
    return () => {
      active = false;
    };
  }, []);

  const closeNote = () => {
    setSelectedPath(null);
    setNote(null);
    setNoteError(null);
    setDraft("");
    setPreviewing(false);
  };

  const handleOpenVault = async () => {
    let picked: string | null;
    try {
      picked = await pickVaultFolder();
    } catch (err) {
      setVaultError(`Could not open vault: ${errorMessage(err)}`);
      return;
    }
    if (picked === null) return;

    const vSeq = ++vaultSeq.current;
    // Cancel any in-flight note load and block new ones until the switch ends.
    ++loadSeq.current;
    switchingVault.current = true;
    try {
      // Unmount the editor now so its pending edits flush into the old vault, and
      // wait for every in-flight write before the backend switches vault roots.
      // A create error belongs to the vault being closed, so drop it now.
      flushSync(() => {
        closeNote();
        setCreateError(null);
      });
      await Promise.allSettled(
        [...pendingSaves.current.values()].flatMap((saves) => [...saves]),
      );
      if (vSeq !== vaultSeq.current) return;
      try {
        const opened = await openVault(picked);
        ++treeSeq.current;
        const nodes = await listTree();
        if (vSeq !== vaultSeq.current) return;
        setVault(opened);
        setTree(nodes);
        setVaultError(null);
      } catch (err) {
        if (vSeq !== vaultSeq.current) return;
        setVault(null);
        setTree([]);
        setVaultError(`Could not open vault: ${errorMessage(err)}`);
      }
    } finally {
      if (vSeq === vaultSeq.current) switchingVault.current = false;
    }
  };

  // `force` skips the already-open shortcut for callers that just closed the note
  // (their render closure still sees the old `note`).
  const handleSelect = async (path: string, force = false) => {
    // Ignore tree clicks while the backend is switching vault roots.
    if (switchingVault.current) return;
    if (!force && note?.path === path && !noteError) {
      // Already open: keep the editor's unsaved text, just cancel other loads.
      ++loadSeq.current;
      setSelectedPath(path);
      return;
    }
    const seq = ++loadSeq.current;
    setSelectedPath(path);
    // Don't read the note back before its own flushed edits reach disk.
    const pending = pendingSaves.current.get(path);
    if (pending && pending.size > 0) {
      await Promise.allSettled([...pending]);
      if (seq !== loadSeq.current) return;
    }
    try {
      const content = await readNote(path);
      if (seq !== loadSeq.current) return;
      setNote({ path, content });
      setDraft(content);
      setNoteError(null);
    } catch (err) {
      if (seq !== loadSeq.current) return;
      setNote(null);
      setDraft("");
      setNoteError(`Could not open note: ${errorMessage(err)}`);
    }
  };

  const handleCreate = async (fileName: string) => {
    if (switchingVault.current) return;
    const vSeq = vaultSeq.current;
    const cSeq = ++createSeq.current;
    const isCurrent = () => vSeq === vaultSeq.current && cSeq === createSeq.current;
    const dir = selectedPath?.includes("/")
      ? selectedPath.slice(0, selectedPath.lastIndexOf("/"))
      : "";
    const path = dir ? `${dir}/${fileName}` : fileName;
    try {
      await createNote(path);
      if (vSeq !== vaultSeq.current) return;
      // Refresh the tree even if a newer create started: the note now exists on disk.
      const tSeq = ++treeSeq.current;
      const nodes = await listTree();
      if (vSeq !== vaultSeq.current) return;
      if (tSeq === treeSeq.current) setTree(nodes);
      if (cSeq !== createSeq.current) return;
      setCreateError(null);
    } catch (err) {
      if (!isCurrent()) return;
      setCreateError(`Could not create note: ${errorMessage(err)}`);
      return;
    }
    if (!isCurrent()) return;
    // Unmount the open editor first so its unsaved edits flush before the new note is read.
    flushSync(() => closeNote());
    await handleSelect(path, true);
  };

  const handleSave = (path: string, content: string) => {
    const promise = writeNote(path, content);
    const saves = pendingSaves.current;
    let set = saves.get(path);
    if (!set) {
      set = new Set();
      saves.set(path, set);
    }
    set.add(promise);
    const forget = () => {
      const current = saves.get(path);
      if (!current) return;
      current.delete(promise);
      if (current.size === 0) saves.delete(path);
    };
    promise.then(forget, forget);
    // Return the original promise so the editor still sees rejections.
    return promise;
  };

  return (
    <div className="app">
      <aside className="sidebar" data-testid="sidebar">
        <div className="sidebar-header">
          {vault && (
            <span className="vault-name" data-testid="vault-name">
              {vault.name}
            </span>
          )}
          <button type="button" className="open-vault" onClick={handleOpenVault}>
            Open vault
          </button>
          {vault && <NewNoteForm onCreate={handleCreate} />}
        </div>
        {createError && (
          <p className="error" role="alert">
            {createError}
          </p>
        )}
        {vaultError ? (
          <p className="error" role="alert">
            {vaultError}
          </p>
        ) : vault ? (
          <FileTree
            key={vault.path}
            nodes={tree}
            selectedPath={selectedPath}
            onSelect={handleSelect}
          />
        ) : (
          <p className="empty">No vault open</p>
        )}
      </aside>
      <main className="editor" data-testid="editor">
        {noteError ? (
          <p className="error" role="alert">
            {noteError}
          </p>
        ) : note ? (
          <div className="note-pane">
            <div className="note-toolbar">
              <button
                type="button"
                aria-pressed={previewing}
                onClick={() => setPreviewing((p) => !p)}
              >
                Preview
              </button>
            </div>
            {previewing && <MarkdownPreview markdown={draft} remarkPlugins={REMARK_PLUGINS} />}
            {/* Stay mounted while previewing so unsaved edits and save state survive. */}
            <div className="note-editor-container" hidden={previewing}>
              <NoteEditor
                path={note.path}
                initialContent={note.content}
                onSave={handleSave}
                onChange={setDraft}
              />
            </div>
          </div>
        ) : (
          <p className="empty">Select or create a note</p>
        )}
      </main>
      <footer className="statusbar" data-testid="statusbar">
        {info ? `${info.name} v${info.version}` : "Notez"}
      </footer>
    </div>
  );
}

export default App;
