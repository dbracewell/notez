import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, describe, expect, it } from "vitest";
import App from "./App";

afterEach(() => {
  clearMocks();
});

function mockAppInfo(info = { name: "Notez", version: "0.1.0" }) {
  const calls: string[] = [];
  mockIPC((cmd) => {
    calls.push(cmd);
    if (cmd === "get_app_info") return info;
    throw new Error(`unexpected command: ${cmd}`);
  });
  return calls;
}

describe("<App /> shell", () => {
  it("renders the sidebar (<aside>), editor (<main>) and status bar (<footer>) landmarks", async () => {
    mockAppInfo();
    render(<App />);

    const sidebar = screen.getByTestId("sidebar");
    const editor = screen.getByTestId("editor");
    const statusbar = screen.getByTestId("statusbar");

    expect(sidebar.tagName).toBe("ASIDE");
    expect(editor.tagName).toBe("MAIN");
    expect(statusbar.tagName).toBe("FOOTER");

    await waitFor(() => expect(statusbar).toHaveTextContent(/^Notez v0\.1\.0$/));
  });

  it("shows the empty-state text in the sidebar and editor", async () => {
    mockAppInfo();
    render(<App />);

    expect(screen.getByTestId("sidebar")).toHaveTextContent("No vault open");
    expect(screen.getByTestId("editor")).toHaveTextContent("Select or create a note");

    await waitFor(() =>
      expect(screen.getByTestId("statusbar")).toHaveTextContent(/^Notez v0\.1\.0$/),
    );
  });

  it('shows exactly "Notez v0.1.0" in the status bar once get_app_info resolves', async () => {
    const calls = mockAppInfo();
    render(<App />);

    await waitFor(() =>
      expect(screen.getByTestId("statusbar").textContent?.trim()).toBe("Notez v0.1.0"),
    );
    expect(calls).toContain("get_app_info");
  });

  it("uses the version reported by the backend", async () => {
    mockAppInfo({ name: "Notez", version: "2.3.4" });
    render(<App />);

    await waitFor(() =>
      expect(screen.getByTestId("statusbar").textContent?.trim()).toBe("Notez v2.3.4"),
    );
  });

  it('falls back to exactly "Notez" when get_app_info rejects, without throwing', async () => {
    let called = false;
    mockIPC((cmd) => {
      if (cmd === "get_app_info") {
        called = true;
        throw "boom";
      }
      throw new Error(`unexpected command: ${cmd}`);
    });

    expect(() => render(<App />)).not.toThrow();

    await waitFor(() => expect(called).toBe(true));
    // Let the rejected promise settle and any state update flush.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(screen.getByTestId("statusbar").textContent?.trim()).toBe("Notez");
    expect(screen.getByTestId("sidebar")).toHaveTextContent("No vault open");
    expect(screen.getByTestId("editor")).toHaveTextContent("Select or create a note");
  });
});

// ---- Story 011: open vault → browse → edit → preview ----------------------

type Call = { cmd: string; payload: unknown };
type Handler = (payload: unknown) => unknown;

const DEFAULT_HANDLERS: Record<string, Handler> = {
  get_app_info: () => ({ name: "Notez", version: "0.1.0" }),
  "plugin:dialog|open": () => "/v",
  open_vault: () => ({ name: "v", path: "/v" }),
  list_tree: () => [{ kind: "note", name: "a", path: "a.md" }],
  read_note: () => "# A",
  write_note: () => null,
};

/** Installs mockIPC with the story's default handlers; individual commands can be overridden. */
function mockVault(overrides: Record<string, Handler> = {}): Call[] {
  const calls: Call[] = [];
  const handlers: Record<string, Handler> = { ...DEFAULT_HANDLERS, ...overrides };
  mockIPC((cmd, payload) => {
    calls.push({ cmd, payload });
    const handler = handlers[cmd];
    if (!handler) throw new Error(`unexpected command: ${cmd}`);
    return handler(payload);
  });
  return calls;
}

function commands(calls: Call[]): string[] {
  return calls.map((c) => c.cmd).filter((cmd) => cmd !== "get_app_info");
}

function callsTo(calls: Call[], cmd: string): Call[] {
  return calls.filter((c) => c.cmd === cmd);
}

async function renderReady() {
  render(<App />);
  await waitFor(() =>
    expect(screen.getByTestId("statusbar").textContent?.trim()).toBe("Notez v0.1.0"),
  );
}

async function openVaultViaButton() {
  fireEvent.click(screen.getByRole("button", { name: "Open vault" }));
  await screen.findByRole("tree", { name: "Vault files" });
}

function getTextarea(): HTMLTextAreaElement {
  return screen.getByRole("textbox", { name: "Note editor" }) as HTMLTextAreaElement;
}

async function openNote(name: string, expectedContent: string) {
  fireEvent.click(screen.getByRole("treeitem", { name }));
  await waitFor(() => expect(getTextarea().value).toBe(expectedContent));
}

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

describe("<App /> vault workflow", () => {
  it("initial state: empty sidebar with an Open vault button, empty editor, status bar", async () => {
    mockVault();
    await renderReady();

    const sidebar = screen.getByTestId("sidebar");
    expect(sidebar).toHaveTextContent("No vault open");
    expect(within(sidebar).getByRole("button", { name: "Open vault" })).toBeInTheDocument();
    expect(screen.getByTestId("editor")).toHaveTextContent("Select or create a note");
    expect(screen.getByTestId("statusbar").textContent?.trim()).toBe("Notez v0.1.0");
    expect(screen.queryByRole("tree")).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "Note editor" })).not.toBeInTheDocument();
  });

  it("opening a vault calls the picker, open_vault, then list_tree in order and shows the tree", async () => {
    const calls = mockVault();
    await renderReady();

    await openVaultViaButton();

    expect(commands(calls)).toEqual(["plugin:dialog|open", "open_vault", "list_tree"]);
    expect(callsTo(calls, "open_vault")[0]?.payload).toEqual({ path: "/v" });

    expect(screen.getByTestId("vault-name")).toHaveTextContent(/^v$/);
    const tree = screen.getByRole("tree", { name: "Vault files" });
    expect(within(tree).getByRole("treeitem", { name: "a" })).toBeInTheDocument();
    expect(screen.getByTestId("sidebar")).not.toHaveTextContent("No vault open");
    // The user can still switch vaults.
    expect(screen.getByRole("button", { name: "Open vault" })).toBeInTheDocument();
  });

  it("switching vaults with the Open vault button loads the new vault's tree", async () => {
    let pick = 0;
    const calls = mockVault({
      "plugin:dialog|open": () => (++pick === 1 ? "/v" : "/w"),
      open_vault: (payload) =>
        (payload as { path: string }).path === "/v"
          ? { name: "v", path: "/v" }
          : { name: "w", path: "/w" },
      list_tree: () =>
        pick === 1
          ? [{ kind: "note", name: "a", path: "a.md" }]
          : [{ kind: "note", name: "z", path: "z.md" }],
    });
    await renderReady();
    await openVaultViaButton();

    fireEvent.click(screen.getByRole("button", { name: "Open vault" }));
    await screen.findByRole("treeitem", { name: "z" });

    expect(screen.getByTestId("vault-name")).toHaveTextContent(/^w$/);
    expect(screen.queryByRole("treeitem", { name: "a" })).not.toBeInTheDocument();
    expect(callsTo(calls, "open_vault").map((c) => c.payload)).toEqual([
      { path: "/v" },
      { path: "/w" },
    ]);
  });

  it("cancelling the picker never invokes open_vault and leaves the UI unchanged", async () => {
    const calls = mockVault({ "plugin:dialog|open": () => null });
    await renderReady();

    fireEvent.click(screen.getByRole("button", { name: "Open vault" }));
    await waitFor(() => expect(commands(calls)).toContain("plugin:dialog|open"));
    await settle();

    expect(commands(calls)).toEqual(["plugin:dialog|open"]);
    expect(screen.getByTestId("sidebar")).toHaveTextContent("No vault open");
    expect(screen.getByRole("button", { name: "Open vault" })).toBeInTheDocument();
    expect(screen.queryByTestId("vault-name")).not.toBeInTheDocument();
    expect(screen.queryByRole("tree")).not.toBeInTheDocument();
    expect(screen.getByTestId("editor")).toHaveTextContent("Select or create a note");
  });

  it("shows the open_vault error in the sidebar and no tree", async () => {
    const calls = mockVault({
      open_vault: () => {
        throw { kind: "NotADirectory", message: "Not a directory: /v" };
      },
    });
    await renderReady();

    fireEvent.click(screen.getByRole("button", { name: "Open vault" }));

    await waitFor(() =>
      expect(screen.getByTestId("sidebar")).toHaveTextContent(
        "Could not open vault: Not a directory: /v",
      ),
    );
    await settle();
    expect(screen.queryByRole("tree")).not.toBeInTheDocument();
    expect(commands(calls)).not.toContain("list_tree");
    expect(screen.getByRole("button", { name: "Open vault" })).toBeInTheDocument();
  });

  it("selecting a note reads it and shows it in the editor with the tree item selected", async () => {
    const calls = mockVault();
    await renderReady();
    await openVaultViaButton();

    const item = screen.getByRole("treeitem", { name: "a" });
    expect(item).toHaveAttribute("aria-selected", "false");

    await openNote("a", "# A");

    expect(callsTo(calls, "read_note").map((c) => c.payload)).toEqual([{ path: "a.md" }]);
    expect(screen.getByTestId("note-title")).toHaveTextContent(/^a$/);
    expect(screen.getByRole("treeitem", { name: "a" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByTestId("editor")).not.toHaveTextContent("Select or create a note");
  });

  it("shows the read_note error in the editor area", async () => {
    mockVault({
      read_note: () => {
        throw { kind: "NotFound", message: "Not found: a.md" };
      },
    });
    await renderReady();
    await openVaultViaButton();

    fireEvent.click(screen.getByRole("treeitem", { name: "a" }));

    await waitFor(() =>
      expect(screen.getByTestId("editor")).toHaveTextContent(
        "Could not open note: Not found: a.md",
      ),
    );
    expect(screen.queryByRole("textbox", { name: "Note editor" })).not.toBeInTheDocument();
  });

  it("Control+s saves the edited note via write_note", async () => {
    const calls = mockVault();
    await renderReady();
    await openVaultViaButton();
    await openNote("a", "# A");

    const textarea = getTextarea();
    fireEvent.change(textarea, { target: { value: "# A more" } });
    fireEvent.keyDown(textarea, { key: "s", ctrlKey: true });

    await waitFor(() =>
      expect(callsTo(calls, "write_note").map((c) => c.payload)).toEqual([
        { path: "a.md", content: "# A more" },
      ]),
    );
  });

  it("preview toggle shows the unsaved content rendered and returns to the editor intact", async () => {
    const calls = mockVault();
    await renderReady();
    await openVaultViaButton();
    await openNote("a", "# A");

    const toggle = screen.getByRole("button", { name: "Preview" });
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByTestId("markdown-preview")).not.toBeInTheDocument();

    fireEvent.change(getTextarea(), { target: { value: "# A more" } });

    fireEvent.click(screen.getByRole("button", { name: "Preview" }));

    expect(screen.getByRole("button", { name: "Preview" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.queryByRole("textbox", { name: "Note editor" })).not.toBeInTheDocument();
    const preview = screen.getByTestId("markdown-preview");
    expect(within(preview).getByRole("heading", { name: "A more" })).toBeInTheDocument();
    // The preview shows unsaved content: nothing has been written yet.
    expect(callsTo(calls, "write_note").map((c) => c.payload)).not.toContainEqual({
      path: "a.md",
      content: "# A",
    });

    fireEvent.click(screen.getByRole("button", { name: "Preview" }));

    expect(screen.getByRole("button", { name: "Preview" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    expect(screen.queryByTestId("markdown-preview")).not.toBeInTheDocument();
    expect(getTextarea().value).toBe("# A more");
  });

  it("renders wikilinks in the preview as .wikilink spans", async () => {
    mockVault({ read_note: () => "See [[Ideas]]" });
    await renderReady();
    await openVaultViaButton();
    await openNote("a", "See [[Ideas]]");

    fireEvent.click(screen.getByRole("button", { name: "Preview" }));

    const preview = screen.getByTestId("markdown-preview");
    const links = preview.querySelectorAll<HTMLElement>(".wikilink");
    expect(links).toHaveLength(1);
    expect(links[0]?.tagName).toBe("SPAN");
    expect(links[0]).toHaveTextContent(/^Ideas$/);
    expect(preview).not.toHaveTextContent("[[");
  });

  it("switching notes flushes unsaved edits to the previous note before showing the next", async () => {
    let editedAt = 0;
    const writes: { path: string; content: string; elapsed: number }[] = [];
    let resolveB: ((value: string) => void) | null = null;
    const calls = mockVault({
      list_tree: () => [
        { kind: "note", name: "a", path: "a.md" },
        { kind: "note", name: "b", path: "b.md" },
      ],
      read_note: (payload) => {
        const { path } = payload as { path: string };
        if (path === "a.md") return "# A";
        return new Promise<string>((resolve) => {
          resolveB = resolve;
        });
      },
      write_note: (payload) => {
        const { path, content } = payload as { path: string; content: string };
        writes.push({ path, content, elapsed: Date.now() - editedAt });
        return null;
      },
    });
    await renderReady();
    await openVaultViaButton();
    await openNote("a", "# A");

    editedAt = Date.now();
    fireEvent.change(getTextarea(), { target: { value: "# A edited" } });
    fireEvent.click(screen.getByRole("treeitem", { name: "b" }));

    await waitFor(() =>
      expect(callsTo(calls, "read_note").map((c) => c.payload)).toEqual([
        { path: "a.md" },
        { path: "b.md" },
      ]),
    );
    expect(resolveB).not.toBeNull();
    await act(async () => {
      resolveB?.("# B");
      await Promise.resolve();
    });

    await waitFor(() => expect(getTextarea().value).toBe("# B"));
    await waitFor(() =>
      expect(writes).toContainEqual(
        expect.objectContaining({ path: "a.md", content: "# A edited" }),
      ),
    );

    const flush = writes.find((w) => w.path === "a.md" && w.content === "# A edited");
    // Flushed by the note switch, not by the 750 ms autosave timer.
    expect(flush?.elapsed).toBeLessThan(700);
    // a's edits must never be written into b.
    expect(writes.filter((w) => w.path === "b.md")).toEqual([]);
    expect(screen.getByTestId("note-title")).toHaveTextContent(/^b$/);
    expect(screen.getByRole("treeitem", { name: "b" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("treeitem", { name: "a" })).toHaveAttribute("aria-selected", "false");
  });
});

// ---- Story 014: New note in the sidebar -----------------------------------

type Node =
  | { kind: "note"; name: string; path: string }
  | { kind: "folder"; name: string; path: string; children: Node[] };

const NOTE_A: Node = { kind: "note", name: "a", path: "a.md" };
const NOTE_IDEAS: Node = { kind: "note", name: "Ideas", path: "Ideas.md" };

/** list_tree handler returning `first` on the first call and `rest` afterwards. */
function treeSequence(first: Node[], rest: Node[]): Handler {
  let n = 0;
  return () => (++n === 1 ? first : rest);
}

/** Opens the New note form in the sidebar, types `name` and presses Enter (submits). */
function createViaForm(name: string) {
  const sidebar = screen.getByTestId("sidebar");
  fireEvent.click(within(sidebar).getByRole("button", { name: "New note" }));
  const input = within(sidebar).getByRole("textbox", { name: "Note name" }) as HTMLInputElement;
  fireEvent.change(input, { target: { value: name } });
  const form = input.closest("form");
  expect(form).not.toBeNull();
  fireEvent.submit(form as HTMLFormElement);
}

function commandsSince(calls: Call[], start: number): string[] {
  return commands(calls.slice(start));
}

describe("<App /> new note", () => {
  it("has no New note button while no vault is open", async () => {
    mockVault({ create_note: () => null });
    await renderReady();

    expect(screen.queryByRole("button", { name: "New note" })).not.toBeInTheDocument();
  });

  it("shows a New note button in the sidebar header once a vault is open", async () => {
    mockVault({ create_note: () => null });
    await renderReady();
    await openVaultViaButton();

    const sidebar = screen.getByTestId("sidebar");
    const button = within(sidebar).getByRole("button", { name: "New note" });
    expect(button.closest(".sidebar-header")).not.toBeNull();
  });

  it("creates a note at the root, refreshes the tree and opens it", async () => {
    const calls = mockVault({
      create_note: () => null,
      list_tree: treeSequence([NOTE_A], [NOTE_A, NOTE_IDEAS]),
      read_note: (payload) => ((payload as { path: string }).path === "Ideas.md" ? "" : "# A"),
    });
    await renderReady();
    await openVaultViaButton();
    const start = calls.length;

    createViaForm("Ideas");

    await waitFor(() =>
      expect(screen.getByRole("treeitem", { name: "Ideas" })).toHaveAttribute(
        "aria-selected",
        "true",
      ),
    );
    await waitFor(() => expect(getTextarea().value).toBe(""));

    expect(commandsSince(calls, start)).toEqual(["create_note", "list_tree", "read_note"]);
    expect(callsTo(calls, "create_note").map((c) => c.payload)).toEqual([{ path: "Ideas.md" }]);
    expect(callsTo(calls, "read_note").map((c) => c.payload)).toEqual([{ path: "Ideas.md" }]);
    expect(screen.getByTestId("note-title")).toHaveTextContent(/^Ideas$/);
    expect(screen.getByRole("treeitem", { name: "a" })).toHaveAttribute("aria-selected", "false");
  });

  it("shows the content read_note returned for the new note in the editor", async () => {
    mockVault({
      create_note: () => null,
      list_tree: treeSequence([NOTE_A], [NOTE_A, NOTE_IDEAS]),
      read_note: (payload) =>
        (payload as { path: string }).path === "Ideas.md" ? "fresh content" : "# A",
    });
    await renderReady();
    await openVaultViaButton();

    createViaForm("Ideas");

    await waitFor(() => expect(getTextarea().value).toBe("fresh content"));
    expect(screen.getByRole("treeitem", { name: "Ideas" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  it("creates the note in the selected note's folder", async () => {
    const daily: Node = {
      kind: "folder",
      name: "Daily",
      path: "Daily",
      children: [{ kind: "note", name: "x", path: "Daily/x.md" }],
    };
    const calls = mockVault({ create_note: () => null, list_tree: () => [daily] });
    await renderReady();
    await openVaultViaButton();

    fireEvent.click(screen.getByRole("treeitem", { name: "Daily" }));
    await openNote("x", "# A");

    createViaForm("today");

    await waitFor(() =>
      expect(callsTo(calls, "create_note").map((c) => c.payload)).toEqual([
        { path: "Daily/today.md" },
      ]),
    );
  });

  it("uses no folder prefix when the selected note is at the root", async () => {
    const calls = mockVault({ create_note: () => null });
    await renderReady();
    await openVaultViaButton();
    await openNote("a", "# A");

    createViaForm("b");

    await waitFor(() =>
      expect(callsTo(calls, "create_note").map((c) => c.payload)).toEqual([{ path: "b.md" }]),
    );
  });

  it("shows an AlreadyExists error in the sidebar, keeps the tree and the open note", async () => {
    const calls = mockVault({
      create_note: () => {
        throw { kind: "AlreadyExists", message: "Already exists: a.md" };
      },
    });
    await renderReady();
    await openVaultViaButton();
    await openNote("a", "# A");
    const listTreeBefore = callsTo(calls, "list_tree").length;
    const readNoteBefore = callsTo(calls, "read_note").length;

    createViaForm("a");

    const sidebar = screen.getByTestId("sidebar");
    await waitFor(() =>
      expect(within(sidebar).getByRole("alert")).toHaveTextContent(
        "Could not create note: Already exists: a.md",
      ),
    );
    await settle();

    expect(callsTo(calls, "create_note").map((c) => c.payload)).toEqual([{ path: "a.md" }]);
    expect(callsTo(calls, "list_tree")).toHaveLength(listTreeBefore);
    expect(callsTo(calls, "read_note")).toHaveLength(readNoteBefore);
    expect(screen.getByRole("tree", { name: "Vault files" })).toBeInTheDocument();
    expect(screen.getByRole("treeitem", { name: "a" })).toHaveAttribute("aria-selected", "true");
    expect(getTextarea().value).toBe("# A");
    expect(screen.getByTestId("note-title")).toHaveTextContent(/^a$/);
  });

  it("renders the create error as a <p class=\"error\" role=\"alert\">", async () => {
    mockVault({
      create_note: () => {
        throw { kind: "AlreadyExists", message: "Already exists: a.md" };
      },
    });
    await renderReady();
    await openVaultViaButton();

    createViaForm("a");

    const alert = await within(screen.getByTestId("sidebar")).findByText(
      "Could not create note: Already exists: a.md",
    );
    expect(alert.tagName).toBe("P");
    expect(alert).toHaveClass("error");
    expect(alert).toHaveAttribute("role", "alert");
    expect(screen.getByRole("tree", { name: "Vault files" })).toBeInTheDocument();
  });

  it("clears the create error after the next successful create", async () => {
    let attempt = 0;
    mockVault({
      create_note: () => {
        if (++attempt === 1) throw { kind: "AlreadyExists", message: "Already exists: a.md" };
        return null;
      },
      list_tree: treeSequence([NOTE_A], [NOTE_A, NOTE_IDEAS]),
    });
    await renderReady();
    await openVaultViaButton();

    createViaForm("a");
    await within(screen.getByTestId("sidebar")).findByText(
      "Could not create note: Already exists: a.md",
    );

    createViaForm("Ideas");

    await waitFor(() =>
      expect(screen.getByRole("treeitem", { name: "Ideas" })).toHaveAttribute(
        "aria-selected",
        "true",
      ),
    );
    expect(screen.getByTestId("sidebar")).not.toHaveTextContent("Could not create note");
  });

  it("clears the create error when a different vault is opened", async () => {
    let pick = 0;
    mockVault({
      "plugin:dialog|open": () => (++pick === 1 ? "/v" : "/w"),
      open_vault: (payload) =>
        (payload as { path: string }).path === "/v"
          ? { name: "v", path: "/v" }
          : { name: "w", path: "/w" },
      list_tree: () => (pick === 1 ? [NOTE_A] : [{ kind: "note", name: "z", path: "z.md" }]),
      create_note: () => {
        throw { kind: "AlreadyExists", message: "Already exists: a.md" };
      },
    });
    await renderReady();
    await openVaultViaButton();

    createViaForm("a");
    await within(screen.getByTestId("sidebar")).findByText(
      "Could not create note: Already exists: a.md",
    );

    fireEvent.click(screen.getByRole("button", { name: "Open vault" }));
    await screen.findByRole("treeitem", { name: "z" });

    expect(screen.getByTestId("sidebar")).not.toHaveTextContent("Could not create note");
    expect(screen.getByRole("button", { name: "New note" })).toBeInTheDocument();
  });

  it("flushes unsaved edits to the open note before reading the new note", async () => {
    const calls = mockVault({
      create_note: () => null,
      list_tree: treeSequence([NOTE_A], [NOTE_A, NOTE_IDEAS]),
      read_note: (payload) => ((payload as { path: string }).path === "Ideas.md" ? "" : "# A"),
    });
    await renderReady();
    await openVaultViaButton();
    await openNote("a", "# A");

    fireEvent.change(getTextarea(), { target: { value: "# A edited" } });
    createViaForm("Ideas");

    await waitFor(() =>
      expect(screen.getByRole("treeitem", { name: "Ideas" })).toHaveAttribute(
        "aria-selected",
        "true",
      ),
    );
    await waitFor(() => expect(screen.getByTestId("note-title")).toHaveTextContent(/^Ideas$/));

    const flushIndex = calls.findIndex(
      (c) =>
        c.cmd === "write_note" &&
        JSON.stringify(c.payload) === JSON.stringify({ path: "a.md", content: "# A edited" }),
    );
    const readNewIndex = calls.findIndex(
      (c) => c.cmd === "read_note" && (c.payload as { path: string }).path === "Ideas.md",
    );
    expect(flushIndex).toBeGreaterThanOrEqual(0);
    expect(readNewIndex).toBeGreaterThanOrEqual(0);
    expect(flushIndex).toBeLessThan(readNewIndex);
    // a's edits must never be written into the new note.
    expect(
      callsTo(calls, "write_note").filter((c) => (c.payload as { path: string }).path !== "a.md"),
    ).toEqual([]);
  });

  it("ignores a create while a vault switch is in flight", async () => {
    let pick = 0;
    let resolveOpen: ((value: unknown) => void) | null = null;
    const calls = mockVault({
      "plugin:dialog|open": () => (++pick === 1 ? "/v" : "/w"),
      open_vault: (payload) =>
        (payload as { path: string }).path === "/v"
          ? { name: "v", path: "/v" }
          : new Promise((resolve) => {
              resolveOpen = resolve;
            }),
      list_tree: () => (pick === 1 ? [NOTE_A] : [{ kind: "note", name: "z", path: "z.md" }]),
      create_note: () => null,
    });
    await renderReady();
    await openVaultViaButton();

    fireEvent.click(screen.getByRole("button", { name: "Open vault" }));
    await waitFor(() => expect(resolveOpen).not.toBeNull());

    createViaForm("Ideas");
    await settle();
    expect(callsTo(calls, "create_note")).toEqual([]);

    await act(async () => {
      resolveOpen?.({ name: "w", path: "/w" });
      await Promise.resolve();
    });
    await screen.findByRole("treeitem", { name: "z" });
    await settle();

    expect(callsTo(calls, "create_note")).toEqual([]);
    expect(callsTo(calls, "read_note")).toEqual([]);
  });

  it("drops the create result if a different vault was opened meanwhile", async () => {
    let pick = 0;
    let resolveCreate: ((value: unknown) => void) | null = null;
    const calls = mockVault({
      "plugin:dialog|open": () => (++pick === 1 ? "/v" : "/w"),
      open_vault: (payload) =>
        (payload as { path: string }).path === "/v"
          ? { name: "v", path: "/v" }
          : { name: "w", path: "/w" },
      list_tree: () => (pick === 1 ? [NOTE_A] : [{ kind: "note", name: "z", path: "z.md" }]),
      create_note: () =>
        new Promise((resolve) => {
          resolveCreate = resolve;
        }),
    });
    await renderReady();
    await openVaultViaButton();

    createViaForm("Ideas");
    await waitFor(() => expect(resolveCreate).not.toBeNull());

    fireEvent.click(screen.getByRole("button", { name: "Open vault" }));
    await screen.findByRole("treeitem", { name: "z" });

    await act(async () => {
      resolveCreate?.(null);
      await Promise.resolve();
    });
    await settle();

    // The stale create must not open a note or replace the new vault's tree.
    expect(callsTo(calls, "read_note")).toEqual([]);
    expect(screen.getByRole("treeitem", { name: "z" })).toBeInTheDocument();
    expect(screen.queryByRole("treeitem", { name: "Ideas" })).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "Note editor" })).not.toBeInTheDocument();
  });
});
