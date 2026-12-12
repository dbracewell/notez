import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, describe, expect, it } from "vitest";
import {
  type AppInfo,
  createNote,
  getAppInfo,
  listTree,
  openVault,
  pickVaultFolder,
  readNote,
  writeNote,
} from "./ipc";
import { isVaultError, type TreeNode, type VaultError, type VaultInfo } from "./vault-types";

afterEach(() => {
  clearMocks();
});

type Call = { cmd: string; payload: unknown };

describe("getAppInfo()", () => {
  it('invokes "get_app_info" with no args and resolves to the backend AppInfo', async () => {
    const calls: Call[] = [];
    mockIPC((cmd, payload) => {
      calls.push({ cmd, payload });
      if (cmd === "get_app_info") return { name: "Notez", version: "0.1.0" };
      throw new Error(`unexpected command: ${cmd}`);
    });

    const info: AppInfo = await getAppInfo();

    expect(info).toEqual({ name: "Notez", version: "0.1.0" });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.cmd).toBe("get_app_info");
    // invoke(cmd) with no args: the mock receives no payload, or an empty one.
    expect(calls[0]?.payload ?? {}).toEqual({});
  });

  it("returns whatever the backend reports (no hard-coded values)", async () => {
    mockIPC((cmd) => {
      if (cmd === "get_app_info") return { name: "Notez", version: "9.8.7" };
      throw new Error(`unexpected command: ${cmd}`);
    });

    await expect(getAppInfo()).resolves.toEqual({ name: "Notez", version: "9.8.7" });
  });

  it("passes rejections through instead of swallowing them", async () => {
    mockIPC((cmd) => {
      if (cmd === "get_app_info") throw "boom";
      throw new Error(`unexpected command: ${cmd}`);
    });

    await expect(getAppInfo()).rejects.toBe("boom");
  });
});

// ---- Vault commands and the folder picker (story 006) ----------------------

const NO_VAULT: VaultError = { kind: "NoVaultOpen", message: "No vault is open" };

describe("pickVaultFolder()", () => {
  it('calls the dialog plugin "open" for a single directory titled "Open vault"', async () => {
    const calls: Call[] = [];
    mockIPC((cmd, payload) => {
      calls.push({ cmd, payload });
      if (cmd === "plugin:dialog|open") return "/Users/me/Notes";
      throw new Error(`unexpected command: ${cmd}`);
    });

    const picked: string | null = await pickVaultFolder();

    expect(picked).toBe("/Users/me/Notes");
    expect(calls).toHaveLength(1);
    expect(calls[0]?.cmd).toBe("plugin:dialog|open");
    const args = calls[0]?.payload as { options: Record<string, unknown> };
    expect(args.options.directory).toBe(true);
    expect(args.options.multiple).toBe(false);
    expect(args.options.title).toBe("Open vault");
  });

  it("resolves to null when the user cancels", async () => {
    mockIPC((cmd) => {
      if (cmd === "plugin:dialog|open") return null;
      throw new Error(`unexpected command: ${cmd}`);
    });

    await expect(pickVaultFolder()).resolves.toBeNull();
  });

  it("passes rejections through", async () => {
    mockIPC((cmd) => {
      if (cmd === "plugin:dialog|open") throw "dialog failed";
      throw new Error(`unexpected command: ${cmd}`);
    });

    await expect(pickVaultFolder()).rejects.toBe("dialog failed");
  });
});

describe("openVault()", () => {
  it('invokes "open_vault" with { path } and resolves to the VaultInfo', async () => {
    const calls: Call[] = [];
    const info: VaultInfo = { name: "Notes", path: "/Users/me/Notes" };
    mockIPC((cmd, payload) => {
      calls.push({ cmd, payload });
      if (cmd === "open_vault") return info;
      throw new Error(`unexpected command: ${cmd}`);
    });

    const result: VaultInfo = await openVault("/Users/me/Notes");

    expect(result).toEqual(info);
    expect(calls).toEqual([{ cmd: "open_vault", payload: { path: "/Users/me/Notes" } }]);
  });

  it("forwards the exact path it was given", async () => {
    const seen: unknown[] = [];
    mockIPC((cmd, payload) => {
      if (cmd === "open_vault") {
        seen.push(payload);
        return { name: "B", path: "/b" };
      }
      throw new Error(`unexpected command: ${cmd}`);
    });

    await openVault("/tmp/a/../b");

    expect(seen).toEqual([{ path: "/tmp/a/../b" }]);
  });
});

describe("listTree()", () => {
  it('invokes "list_tree" with no args and resolves to the tree', async () => {
    const calls: Call[] = [];
    const tree: TreeNode[] = [
      {
        kind: "folder",
        name: "Daily",
        path: "Daily",
        children: [{ kind: "note", name: "today.md", path: "Daily/today.md" }],
      },
      { kind: "note", name: "a.md", path: "a.md" },
    ];
    mockIPC((cmd, payload) => {
      calls.push({ cmd, payload });
      if (cmd === "list_tree") return tree;
      throw new Error(`unexpected command: ${cmd}`);
    });

    const result: TreeNode[] = await listTree();

    expect(result).toEqual(tree);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.cmd).toBe("list_tree");
    expect(calls[0]?.payload ?? {}).toEqual({});
  });
});

describe("readNote()", () => {
  it('invokes "read_note" with { path } and resolves to the content', async () => {
    const calls: Call[] = [];
    mockIPC((cmd, payload) => {
      calls.push({ cmd, payload });
      if (cmd === "read_note") return "# Hello\n";
      throw new Error(`unexpected command: ${cmd}`);
    });

    const content: string = await readNote("Daily/today.md");

    expect(content).toBe("# Hello\n");
    expect(calls).toEqual([{ cmd: "read_note", payload: { path: "Daily/today.md" } }]);
  });

  it("resolves to an empty string for an empty note", async () => {
    mockIPC((cmd) => {
      if (cmd === "read_note") return "";
      throw new Error(`unexpected command: ${cmd}`);
    });

    await expect(readNote("empty.md")).resolves.toBe("");
  });
});

describe("writeNote()", () => {
  it('invokes "write_note" with { path, content } and resolves', async () => {
    const calls: Call[] = [];
    mockIPC((cmd, payload) => {
      calls.push({ cmd, payload });
      if (cmd === "write_note") return null;
      throw new Error(`unexpected command: ${cmd}`);
    });

    const pending: Promise<void> = writeNote("a.md", "hi\nthere");
    await pending;

    expect(calls).toEqual([
      { cmd: "write_note", payload: { path: "a.md", content: "hi\nthere" } },
    ]);
  });

  it("sends empty content as an empty string", async () => {
    const seen: unknown[] = [];
    mockIPC((cmd, payload) => {
      if (cmd === "write_note") {
        seen.push(payload);
        return null;
      }
      throw new Error(`unexpected command: ${cmd}`);
    });

    await writeNote("a.md", "");

    expect(seen).toEqual([{ path: "a.md", content: "" }]);
  });
});

describe("createNote()", () => {
  const ALREADY_EXISTS: VaultError = { kind: "AlreadyExists", message: "Already exists: a.md" };

  it('invokes "create_note" with exactly { path } and resolves when the command returns null', async () => {
    const calls: Call[] = [];
    mockIPC((cmd, payload) => {
      calls.push({ cmd, payload });
      if (cmd === "create_note") return null;
      throw new Error(`unexpected command: ${cmd}`);
    });

    const pending: Promise<void> = createNote("Daily/n.md");
    await expect(pending).resolves.toBeUndefined();

    expect(calls).toEqual([{ cmd: "create_note", payload: { path: "Daily/n.md" } }]);
  });

  it("forwards the exact path it was given (no normalisation)", async () => {
    const seen: unknown[] = [];
    mockIPC((cmd, payload) => {
      if (cmd === "create_note") {
        seen.push(payload);
        return null;
      }
      throw new Error(`unexpected command: ${cmd}`);
    });

    await createNote("Some Folder/Ünïcode note.md");

    expect(seen).toEqual([{ path: "Some Folder/Ünïcode note.md" }]);
  });

  it("does not call write_note or any other command", async () => {
    const cmds: string[] = [];
    mockIPC((cmd) => {
      cmds.push(cmd);
      if (cmd === "create_note") return null;
      throw new Error(`unexpected command: ${cmd}`);
    });

    await createNote("a.md");

    expect(cmds).toEqual(["create_note"]);
  });

  it("rejects with the same AlreadyExists object, which isVaultError accepts", async () => {
    mockIPC((cmd) => {
      if (cmd === "create_note") throw ALREADY_EXISTS;
      throw new Error(`unexpected command: ${cmd}`);
    });

    let caught: unknown;
    try {
      await createNote("a.md");
    } catch (e) {
      caught = e;
    }

    expect(caught).toEqual(ALREADY_EXISTS);
    expect(isVaultError(caught)).toBe(true);
    if (isVaultError(caught)) {
      expect(caught.kind).toBe("AlreadyExists");
      expect(caught.message).toBe("Already exists: a.md");
    }
  });
});

describe("vault wrappers pass VaultError rejections through", () => {
  const cases: Array<[string, () => Promise<unknown>]> = [
    ["openVault", () => openVault("/nope")],
    ["listTree", () => listTree()],
    ["readNote", () => readNote("a.md")],
    ["writeNote", () => writeNote("a.md", "x")],
    ["createNote", () => createNote("a.md")],
  ];

  it.each(cases)("%s rejects with the same VaultError object", async (_name, call) => {
    mockIPC(() => {
      throw NO_VAULT;
    });

    let caught: unknown;
    try {
      await call();
    } catch (e) {
      caught = e;
    }

    expect(caught).toEqual(NO_VAULT);
    expect(isVaultError(caught)).toBe(true);
  });
});
