import { describe, expect, expectTypeOf, it } from "vitest";
import {
  errorMessage,
  isVaultError,
  type TreeNode,
  type VaultError,
  type VaultErrorKind,
  type VaultInfo,
} from "./vault-types";

const ALL_KINDS: VaultErrorKind[] = [
  "NoVaultOpen",
  "NotADirectory",
  "NotFound",
  "OutsideVault",
  "NotAMarkdownFile",
  "Io",
  "AlreadyExists",
];

describe("isVaultError()", () => {
  it("is true for a well-formed VaultError", () => {
    expect(isVaultError({ kind: "NotFound", message: "x" })).toBe(true);
  });

  it.each(ALL_KINDS)("accepts every VaultErrorKind (%s)", (kind) => {
    expect(isVaultError({ kind, message: `msg for ${kind}` })).toBe(true);
  });

  it("accepts the AlreadyExists error Rust serializes for create_note", () => {
    expect(isVaultError({ kind: "AlreadyExists", message: "Already exists: a.md" })).toBe(true);
    const fromRust: unknown = JSON.parse(
      '{"kind":"AlreadyExists","message":"Already exists: a.md"}',
    );
    expect(isVaultError(fromRust)).toBe(true);
    expect(errorMessage(fromRust)).toBe("Already exists: a.md");
  });

  it("rejects a mis-cased AlreadyExists kind", () => {
    expect(isVaultError({ kind: "alreadyExists", message: "x" })).toBe(false);
    expect(isVaultError({ kind: "ALREADY_EXISTS", message: "x" })).toBe(false);
  });

  it("accepts an empty message string", () => {
    expect(isVaultError({ kind: "Io", message: "" })).toBe(true);
  });

  it("accepts the exact shape Rust serializes (extra fields are irrelevant)", () => {
    const fromRust: unknown = JSON.parse(
      '{"kind":"OutsideVault","message":"Path is outside the vault: ../x.md"}',
    );
    expect(isVaultError(fromRust)).toBe(true);
  });

  it.each<[string, unknown]>([
    ["null", null],
    ["undefined", undefined],
    ["a string", "boom"],
    ["a number", 42],
    ["an array", [{ kind: "NotFound", message: "x" }]],
    ["an unknown kind", { kind: "Nope", message: "x" }],
    ["a lower-cased kind", { kind: "notfound", message: "x" }],
    ["a missing message", { kind: "NotFound" }],
    ["a numeric message", { kind: "NotFound", message: 1 }],
    ["a missing kind", { message: "x" }],
    ["a non-string kind", { kind: 1, message: "x" }],
    ["an Error instance", new Error("boom")],
  ])("is false for %s", (_label, value) => {
    expect(isVaultError(value)).toBe(false);
  });

  it("narrows unknown to VaultError", () => {
    const value: unknown = { kind: "NotFound", message: "x" };
    if (isVaultError(value)) {
      expectTypeOf(value).toEqualTypeOf<VaultError>();
      expect(value.kind).toBe("NotFound");
      expect(value.message).toBe("x");
    } else {
      expect.unreachable("expected a VaultError");
    }
  });
});

describe("errorMessage()", () => {
  it("returns .message for a VaultError", () => {
    const err: VaultError = { kind: "NotFound", message: "Not found: a.md" };
    expect(errorMessage(err)).toBe("Not found: a.md");
  });

  it("returns .message for an Error", () => {
    expect(errorMessage(new Error("disk on fire"))).toBe("disk on fire");
  });

  it("returns .message for an Error subclass", () => {
    expect(errorMessage(new TypeError("bad type"))).toBe("bad type");
  });

  it("returns a string as-is", () => {
    expect(errorMessage("boom")).toBe("boom");
  });

  it.each<[string, unknown]>([
    ["null", null],
    ["undefined", undefined],
    ["a number", 42],
    ["a plain object", { foo: "bar" }],
    ["an invalid VaultError", { kind: "Nope", message: "x" }],
  ])('returns "Unknown error" for %s', (_label, value) => {
    expect(errorMessage(value)).toBe("Unknown error");
  });
});

describe("shared type shapes", () => {
  it("VaultErrorKind is exactly the seven Rust variant names", () => {
    expectTypeOf<VaultErrorKind>().toEqualTypeOf<
      | "NoVaultOpen"
      | "NotADirectory"
      | "NotFound"
      | "OutsideVault"
      | "NotAMarkdownFile"
      | "Io"
      | "AlreadyExists"
    >();
    expect(ALL_KINDS).toHaveLength(7);
    expect(new Set(ALL_KINDS).size).toBe(7);
  });

  it("VaultError is { kind, message }", () => {
    expectTypeOf<VaultError>().toEqualTypeOf<{ kind: VaultErrorKind; message: string }>();
  });

  it("VaultInfo is { name, path }", () => {
    expectTypeOf<VaultInfo>().toEqualTypeOf<{ name: string; path: string }>();
    const info: VaultInfo = { name: "Notes", path: "/Users/me/Notes" };
    expect(info).toEqual({ name: "Notes", path: "/Users/me/Notes" });
  });

  it("TreeNode is a folder/note union discriminated by kind", () => {
    const tree: TreeNode[] = [
      {
        kind: "folder",
        name: "Projects",
        path: "Projects",
        children: [{ kind: "note", name: "Ideas", path: "Projects/Ideas.MD" }],
      },
      { kind: "note", name: "a", path: "a.md" },
    ];

    expectTypeOf<Extract<TreeNode, { kind: "folder" }>>().toEqualTypeOf<{
      kind: "folder";
      name: string;
      path: string;
      children: TreeNode[];
    }>();
    expectTypeOf<Extract<TreeNode, { kind: "note" }>>().toEqualTypeOf<{
      kind: "note";
      name: string;
      path: string;
    }>();
    expectTypeOf<TreeNode["kind"]>().toEqualTypeOf<"folder" | "note">();

    // Mirrors the JSON shape story 004's Rust serde produces.
    expect(JSON.parse(JSON.stringify(tree))).toEqual([
      {
        kind: "folder",
        name: "Projects",
        path: "Projects",
        children: [{ kind: "note", name: "Ideas", path: "Projects/Ideas.MD" }],
      },
      { kind: "note", name: "a", path: "a.md" },
    ]);
  });
});
