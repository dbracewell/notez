import { useCallback, useEffect, useRef, useState } from "react";
import type { ChangeEvent, KeyboardEvent } from "react";
import "./NoteEditor.css";

type SaveStatus = "saved" | "unsaved" | "saving" | "failed";

const STATUS_TEXT: Record<SaveStatus, string> = {
  saved: "Saved",
  unsaved: "Unsaved",
  saving: "Saving…",
  failed: "Save failed",
};

export interface NoteEditorProps {
  path: string;
  initialContent: string;
  onSave: (path: string, content: string) => Promise<void>;
  onChange?: (content: string) => void;
  autosaveMs?: number;
}

function titleFromPath(path: string): string {
  const name = path.slice(path.lastIndexOf("/") + 1);
  return name.endsWith(".md") ? name.slice(0, -3) : name;
}

export function NoteEditor({
  path,
  initialContent,
  onSave,
  onChange,
  autosaveMs = 750,
}: NoteEditorProps): React.JSX.Element {
  const [content, setContent] = useState(initialContent);
  const [status, setStatus] = useState<SaveStatus>("saved");

  // Latest values, read by timers, key handlers and unmount flushes.
  const pathRef = useRef(path);
  const contentRef = useRef(initialContent);
  const savedRef = useRef(initialContent);
  const onSaveRef = useRef(onSave);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autosaveMsRef = useRef(autosaveMs);
  // Bumped on every save and on note load/unload; stale settlements are ignored.
  const saveSeqRef = useRef(0);
  // Text of the latest save still awaiting onSave, or null when none is pending.
  const inFlightTextRef = useRef<string | null>(null);

  useEffect(() => {
    onSaveRef.current = onSave;
    autosaveMsRef.current = autosaveMs;
  }, [onSave, autosaveMs]);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const save = useCallback(() => {
    clearTimer();
    const target = pathRef.current;
    const text = contentRef.current;
    if (inFlightTextRef.current !== null && text === inFlightTextRef.current) {
      // This exact text is already being saved; don't issue a duplicate save.
      setStatus("saving");
      return;
    }
    if (inFlightTextRef.current === null && text === savedRef.current) {
      setStatus("saved");
      return;
    }
    const seq = ++saveSeqRef.current;
    inFlightTextRef.current = text;
    setStatus("saving");
    onSaveRef.current(target, text).then(
      () => {
        // Ignore stale settlements: a newer save started or the note was reloaded.
        if (seq !== saveSeqRef.current) return;
        inFlightTextRef.current = null;
        savedRef.current = text;
        if (contentRef.current === text) {
          clearTimer();
          setStatus("saved");
        } else {
          setStatus("unsaved");
          // Edits made while saving normally schedule an autosave already;
          // make sure the newer content is never stranded.
          if (timerRef.current === null) {
            timerRef.current = setTimeout(save, autosaveMsRef.current);
          }
        }
      },
      () => {
        if (seq !== saveSeqRef.current) return;
        inFlightTextRef.current = null;
        setStatus("failed");
      },
    );
  }, [clearTimer]);

  // Load a note; on switching notes or unmounting, flush pending edits to the old path.
  useEffect(() => {
    saveSeqRef.current += 1;
    inFlightTextRef.current = null;
    pathRef.current = path;
    contentRef.current = initialContent;
    savedRef.current = initialContent;
    setContent(initialContent);
    setStatus("saved");

    return () => {
      clearTimer();
      const pending = contentRef.current;
      // Compare against what will end up on disk: an in-flight save wins over the
      // last saved text, so a revert to savedRef while a save is pending must flush.
      const committed = inFlightTextRef.current ?? savedRef.current;
      if (pending !== committed) {
        onSaveRef.current(path, pending).catch(() => {});
      }
      // Invalidate any in-flight save so it can't touch the next note's state.
      saveSeqRef.current += 1;
      inFlightTextRef.current = null;
    };
    // Only a new path loads a new note; initialContent is read at that moment.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, clearTimer]);

  const handleChange = (event: ChangeEvent<HTMLTextAreaElement>) => {
    const next = event.target.value;
    contentRef.current = next;
    setContent(next);
    onChange?.(next);
    clearTimer();
    const inFlight = inFlightTextRef.current;
    if (inFlight === null && next === savedRef.current) {
      setStatus("saved");
      return;
    }
    if (inFlight !== null && next === inFlight) {
      // Back to exactly what is being saved; its completion will mark it saved.
      setStatus("saving");
      return;
    }
    setStatus("unsaved");
    timerRef.current = setTimeout(save, autosaveMs);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
      event.preventDefault();
      save();
    }
  };

  return (
    <div className="note-editor">
      <header className="note-editor__header">
        <h2 className="note-editor__title" data-testid="note-title">
          {titleFromPath(path)}
        </h2>
        <span
          className="note-editor__status"
          data-testid="save-status"
          data-status={status}
          role="status"
        >
          {STATUS_TEXT[status]}
        </span>
      </header>
      <textarea
        className="note-editor__textarea"
        aria-label="Note editor"
        spellCheck={false}
        value={content}
        onChange={handleChange}
        onKeyDown={handleKeyDown}
      />
    </div>
  );
}
