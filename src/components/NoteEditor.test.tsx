import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from "vitest";
import { NoteEditor } from "./NoteEditor";

type SaveFn = (path: string, content: string) => Promise<void>;
type ChangeFn = (content: string) => void;

interface Deferred {
  promise: Promise<void>;
  resolve: () => void;
  reject: (reason: unknown) => void;
}

function deferred(): Deferred {
  let resolve!: () => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeOnSave() {
  return vi.fn<SaveFn>().mockResolvedValue(undefined);
}

function getTextarea(): HTMLTextAreaElement {
  return screen.getByRole("textbox", { name: "Note editor" }) as HTMLTextAreaElement;
}

function getStatus(): HTMLElement {
  return screen.getByTestId("save-status");
}

function typeValue(textarea: HTMLTextAreaElement, value: string) {
  fireEvent.change(textarea, { target: { value } });
}

/** Advance fake time and flush any promise callbacks that result. */
async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

/** Flush pending microtasks (e.g. a settled onSave promise) inside act(). */
async function flush() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
}

function renderEditor(
  overrides: Partial<{
    path: string;
    initialContent: string;
    onSave: Mock<SaveFn>;
    onChange: Mock<ChangeFn>;
    autosaveMs: number;
  }> = {},
) {
  const onSave = overrides.onSave ?? makeOnSave();
  const onChange = overrides.onChange ?? vi.fn<ChangeFn>();
  const path = overrides.path ?? "Daily/today.md";
  const initialContent = overrides.initialContent ?? "# Hi";
  const utils = render(
    <NoteEditor
      path={path}
      initialContent={initialContent}
      onSave={onSave}
      onChange={onChange}
      autosaveMs={overrides.autosaveMs}
    />,
  );
  return { ...utils, onSave, onChange, textarea: getTextarea() };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe("<NoteEditor /> rendering", () => {
  it("renders a textarea labelled 'Note editor' with the initial content", () => {
    const onSave = makeOnSave();
    render(<NoteEditor path="Daily/today.md" initialContent="# Hi" onSave={onSave} />);

    const textarea = getTextarea();
    expect(textarea.tagName).toBe("TEXTAREA");
    expect(textarea).toHaveValue("# Hi");
  });

  it("shows the file name without .md as the note title", () => {
    const onSave = makeOnSave();
    render(<NoteEditor path="Daily/today.md" initialContent="# Hi" onSave={onSave} />);

    expect(screen.getByTestId("note-title")).toHaveTextContent(/^today$/);
  });

  it.each([
    ["note.md", "note"],
    ["a/b/deep name.md", "deep name"],
  ])("derives the title from path %s as %s", (path, title) => {
    renderEditor({ path });
    expect(screen.getByTestId("note-title")).toHaveTextContent(new RegExp(`^${title}$`));
  });

  it("shows 'Saved' on mount and does not save on mount", async () => {
    const { onSave } = renderEditor();

    expect(getStatus()).toHaveTextContent(/^Saved$/);
    await advance(5000);
    expect(onSave).not.toHaveBeenCalled();
    expect(getStatus()).toHaveTextContent(/^Saved$/);
  });

  it("works without an onChange callback", async () => {
    const onSave = makeOnSave();
    render(<NoteEditor path="Daily/today.md" initialContent="# Hi" onSave={onSave} />);

    typeValue(getTextarea(), "# Hi!");
    expect(getStatus()).toHaveTextContent(/^Unsaved$/);
    await advance(750);
    expect(onSave).toHaveBeenCalledWith("Daily/today.md", "# Hi!");
  });
});

describe("<NoteEditor /> editing", () => {
  it("marks the note 'Unsaved' when typing and reports every change via onChange", () => {
    const { textarea, onChange } = renderEditor();

    typeValue(textarea, "# Hia");
    expect(getStatus()).toHaveTextContent(/^Unsaved$/);
    expect(textarea).toHaveValue("# Hia");
    expect(onChange).toHaveBeenLastCalledWith("# Hia");

    typeValue(textarea, "# Hiab");
    expect(onChange).toHaveBeenLastCalledWith("# Hiab");
    expect(onChange).toHaveBeenCalledTimes(2);
  });
});

describe("<NoteEditor /> autosave", () => {
  it("saves autosaveMs (default 750) after the last keystroke, exactly once", async () => {
    const { textarea, onSave } = renderEditor();

    typeValue(textarea, "# Hia");
    await advance(500);
    typeValue(textarea, "# Hiab");
    await advance(749);
    expect(onSave).not.toHaveBeenCalled();

    await advance(1);
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith("Daily/today.md", "# Hiab");

    await advance(5000);
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it("honours a custom autosaveMs", async () => {
    const { textarea, onSave } = renderEditor({ autosaveMs: 200 });

    typeValue(textarea, "# Hi2");
    await advance(199);
    expect(onSave).not.toHaveBeenCalled();
    await advance(1);
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith("Daily/today.md", "# Hi2");
  });

  it("shows 'Saving…' while onSave is pending and 'Saved' once it resolves", async () => {
    const pending = deferred();
    const onSave = vi.fn<SaveFn>().mockReturnValue(pending.promise);
    const { textarea } = renderEditor({ onSave });

    typeValue(textarea, "# Hi!");
    await advance(750);
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(getStatus()).toHaveTextContent(/^Saving…$/);

    await act(async () => {
      pending.resolve();
      await pending.promise;
    });
    await flush();
    expect(getStatus()).toHaveTextContent(/^Saved$/);
  });

  it("stays 'Unsaved' if the text changed while a save was in flight", async () => {
    const pending = deferred();
    const onSave = vi.fn<SaveFn>().mockReturnValueOnce(pending.promise).mockResolvedValue(undefined);
    const { textarea } = renderEditor({ onSave });

    typeValue(textarea, "# Hi!");
    await advance(750);
    expect(getStatus()).toHaveTextContent(/^Saving…$/);

    typeValue(textarea, "# Hi!!");
    await act(async () => {
      pending.resolve();
      await pending.promise;
    });
    await flush();
    expect(getStatus()).not.toHaveTextContent(/^Saved$/);

    await advance(750);
    expect(onSave).toHaveBeenLastCalledWith("Daily/today.md", "# Hi!!");
    expect(getStatus()).toHaveTextContent(/^Saved$/);
  });

  it("shows 'Save failed' when onSave rejects, keeps content unsaved, and re-schedules on the next keystroke", async () => {
    const onSave = vi
      .fn<SaveFn>()
      .mockRejectedValueOnce(new Error("disk full"))
      .mockResolvedValue(undefined);
    const { textarea } = renderEditor({ onSave });

    typeValue(textarea, "# Hia");
    await advance(750);
    await flush();
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(getStatus()).toHaveTextContent(/^Save failed$/);
    expect(textarea).toHaveValue("# Hia");

    typeValue(textarea, "# Hiab");
    await advance(749);
    expect(onSave).toHaveBeenCalledTimes(1);
    await advance(1);
    await flush();
    expect(onSave).toHaveBeenCalledTimes(2);
    expect(onSave).toHaveBeenLastCalledWith("Daily/today.md", "# Hiab");
    expect(getStatus()).toHaveTextContent(/^Saved$/);
  });

  it("treats content as still unsaved after a failed save (flushed on unmount)", async () => {
    const onSave = vi
      .fn<SaveFn>()
      .mockRejectedValueOnce(new Error("disk full"))
      .mockResolvedValue(undefined);
    const { textarea, unmount } = renderEditor({ onSave });

    typeValue(textarea, "# Hia");
    await advance(750);
    await flush();
    expect(getStatus()).toHaveTextContent(/^Save failed$/);

    unmount();
    expect(onSave).toHaveBeenCalledTimes(2);
    expect(onSave).toHaveBeenLastCalledWith("Daily/today.md", "# Hia");
  });

  it("does not save when content returns to the last saved content (type x, then Backspace)", async () => {
    const { textarea, onSave } = renderEditor();

    typeValue(textarea, "# Hix");
    expect(getStatus()).toHaveTextContent(/^Unsaved$/);
    typeValue(textarea, "# Hi");

    await advance(2000);
    expect(onSave).not.toHaveBeenCalled();
    expect(getStatus()).toHaveTextContent(/^Saved$/);
  });

  it("compares against the last successfully saved content, not the initial content", async () => {
    const { textarea, onSave } = renderEditor();

    typeValue(textarea, "# Hi there");
    await advance(750);
    await flush();
    expect(onSave).toHaveBeenCalledTimes(1);

    typeValue(textarea, "# Hi there!");
    typeValue(textarea, "# Hi there");
    await advance(2000);
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(getStatus()).toHaveTextContent(/^Saved$/);
  });
});

describe("<NoteEditor /> Cmd/Ctrl+S", () => {
  it.each([
    ["Meta+s", { metaKey: true }],
    ["Control+s", { ctrlKey: true }],
  ])("%s saves immediately, prevents default and cancels the pending autosave", async (_name, mods) => {
    const { textarea, onSave } = renderEditor();

    typeValue(textarea, "# Hiab");
    await advance(100);
    expect(onSave).not.toHaveBeenCalled();

    let notPrevented = true;
    await act(async () => {
      notPrevented = fireEvent.keyDown(textarea, { key: "s", code: "KeyS", ...mods });
    });
    expect(notPrevented).toBe(false);
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith("Daily/today.md", "# Hiab");

    await advance(5000);
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(getStatus()).toHaveTextContent(/^Saved$/);
  });

  it("does not save on a plain 's' keystroke", async () => {
    const { textarea, onSave } = renderEditor();

    typeValue(textarea, "# Hiab");
    let notPrevented = false;
    await act(async () => {
      notPrevented = fireEvent.keyDown(textarea, { key: "s", code: "KeyS" });
    });
    expect(notPrevented).toBe(true);
    expect(onSave).not.toHaveBeenCalled();
  });

  it("does not call onSave on Cmd+S when there are no unsaved changes", async () => {
    const { textarea, onSave } = renderEditor();

    await act(async () => {
      fireEvent.keyDown(textarea, { key: "s", code: "KeyS", metaKey: true });
    });
    await flush();
    expect(onSave).not.toHaveBeenCalled();
    expect(getStatus()).toHaveTextContent(/^Saved$/);
  });
});

describe("<NoteEditor /> switching notes", () => {
  it("flushes unsaved content to the old path, then resets to the new note", async () => {
    const onSave = makeOnSave();
    const { textarea, rerender } = renderEditor({ onSave });

    typeValue(textarea, "# Hiab");
    expect(onSave).not.toHaveBeenCalled();

    await act(async () => {
      rerender(<NoteEditor path="Ideas/next.md" initialContent="# Next" onSave={onSave} />);
    });
    await flush();

    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith("Daily/today.md", "# Hiab");
    expect(getTextarea()).toHaveValue("# Next");
    expect(getStatus()).toHaveTextContent(/^Saved$/);
    expect(screen.getByTestId("note-title")).toHaveTextContent(/^next$/);

    // The old pending autosave must not fire against either note.
    await advance(5000);
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it("does not save when switching notes with no unsaved changes", async () => {
    const onSave = makeOnSave();
    const { rerender } = renderEditor({ onSave });

    await act(async () => {
      rerender(<NoteEditor path="Ideas/next.md" initialContent="# Next" onSave={onSave} />);
    });
    await advance(5000);

    expect(onSave).not.toHaveBeenCalled();
    expect(getTextarea()).toHaveValue("# Next");
    expect(getStatus()).toHaveTextContent(/^Saved$/);
  });

  it("autosaves subsequent edits to the new path", async () => {
    const onSave = makeOnSave();
    const { rerender } = renderEditor({ onSave });

    await act(async () => {
      rerender(<NoteEditor path="Ideas/next.md" initialContent="# Next" onSave={onSave} />);
    });

    typeValue(getTextarea(), "# Next!");
    await advance(750);
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith("Ideas/next.md", "# Next!");
  });
});

describe("<NoteEditor /> unmount", () => {
  it("flushes unsaved content once on unmount and leaves no timers behind", async () => {
    const { textarea, onSave, unmount } = renderEditor();

    typeValue(textarea, "# Hiab");
    await advance(100);
    expect(onSave).not.toHaveBeenCalled();

    unmount();
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith("Daily/today.md", "# Hiab");
    expect(vi.getTimerCount()).toBe(0);

    await advance(5000);
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it("does not save on unmount when there are no unsaved changes", () => {
    const { onSave, unmount } = renderEditor();

    unmount();
    expect(onSave).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});
