import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { TreeNode } from "../lib/vault-types";
import { FileTree } from "./FileTree";

const nodes: TreeNode[] = [
  {
    kind: "folder",
    name: "Projects",
    path: "Projects",
    children: [
      {
        kind: "folder",
        name: "2026",
        path: "Projects/2026",
        children: [{ kind: "note", name: "plan", path: "Projects/2026/plan.md" }],
      },
      { kind: "note", name: "ideas", path: "Projects/ideas.md" },
    ],
  },
  { kind: "note", name: "Inbox", path: "Inbox.md" },
];

function item(name: string): HTMLElement {
  return screen.getByRole("treeitem", { name });
}

function queryItem(name: string): HTMLElement | null {
  return screen.queryByRole("treeitem", { name });
}

/** Click the visible label of the treeitem with the given name. */
function clickNode(name: string): void {
  fireEvent.click(within(item(name)).getByText(name));
}

function renderTree(selectedPath: string | null = null) {
  const onSelect = vi.fn<(path: string) => void>();
  const utils = render(<FileTree nodes={nodes} selectedPath={selectedPath} onSelect={onSelect} />);
  return { ...utils, onSelect };
}

describe("<FileTree />", () => {
  it('renders a role="tree" labelled "Vault files"', () => {
    renderTree();
    const tree = screen.getByRole("tree", { name: "Vault files" });
    expect(tree).toHaveAttribute("aria-label", "Vault files");
  });

  it("shows exactly the top-level nodes as treeitems, in input order", () => {
    renderTree();
    const tree = screen.getByRole("tree", { name: "Vault files" });
    const items = within(tree).getAllByRole("treeitem");
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveAccessibleName("Projects");
    expect(items[1]).toHaveAccessibleName("Inbox");
  });

  it("does not re-sort nodes", () => {
    const reversed: TreeNode[] = [
      { kind: "note", name: "zeta", path: "zeta.md" },
      { kind: "folder", name: "Beta", path: "Beta", children: [] },
      { kind: "note", name: "alpha", path: "alpha.md" },
    ];
    render(<FileTree nodes={reversed} selectedPath={null} onSelect={() => {}} />);
    const items = screen.getAllByRole("treeitem");
    expect(items.map((el) => el.getAttribute("aria-level"))).toEqual(["1", "1", "1"]);
    expect(items[0]).toHaveAccessibleName("zeta");
    expect(items[1]).toHaveAccessibleName("Beta");
    expect(items[2]).toHaveAccessibleName("alpha");
  });

  it("starts folders collapsed with their children absent from the DOM", () => {
    renderTree();
    expect(item("Projects")).toHaveAttribute("aria-expanded", "false");
    expect(queryItem("2026")).toBeNull();
    expect(queryItem("ideas")).toBeNull();
    expect(queryItem("plan")).toBeNull();
    expect(screen.queryByText("2026")).toBeNull();
    expect(screen.queryByText("ideas")).toBeNull();
  });

  it("notes have no aria-expanded", () => {
    renderTree();
    expect(item("Inbox")).not.toHaveAttribute("aria-expanded");
  });

  it("clicking a folder expands it to reveal its children, and clicking again collapses it", () => {
    const { onSelect } = renderTree();

    clickNode("Projects");
    expect(item("Projects")).toHaveAttribute("aria-expanded", "true");
    expect(item("2026")).toBeInTheDocument();
    expect(item("ideas")).toBeInTheDocument();
    // Nested folder is still collapsed.
    expect(item("2026")).toHaveAttribute("aria-expanded", "false");
    expect(queryItem("plan")).toBeNull();

    clickNode("Projects");
    expect(item("Projects")).toHaveAttribute("aria-expanded", "false");
    expect(queryItem("2026")).toBeNull();
    expect(queryItem("ideas")).toBeNull();

    expect(onSelect).not.toHaveBeenCalled();
  });

  it("expanding nested folders reveals deeper notes without calling onSelect", () => {
    const { onSelect } = renderTree();
    clickNode("Projects");
    clickNode("2026");
    expect(item("2026")).toHaveAttribute("aria-expanded", "true");
    expect(item("plan")).toBeInTheDocument();
    // Toggling the child folder does not collapse its parent.
    expect(item("Projects")).toHaveAttribute("aria-expanded", "true");
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("clicking a top-level note calls onSelect once with its path", () => {
    const { onSelect } = renderTree();
    clickNode("Inbox");
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith("Inbox.md");
  });

  it("clicking a nested note calls onSelect once with its path and leaves its folder expanded", () => {
    const { onSelect } = renderTree();
    clickNode("Projects");
    clickNode("ideas");
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith("Projects/ideas.md");
    expect(item("Projects")).toHaveAttribute("aria-expanded", "true");
    expect(item("ideas")).toBeInTheDocument();
  });

  it("marks only the selected note aria-selected=true; other notes false; folders have no aria-selected", () => {
    renderTree("Inbox.md");
    clickNode("Projects");
    clickNode("2026");

    expect(item("Inbox")).toHaveAttribute("aria-selected", "true");
    expect(item("ideas")).toHaveAttribute("aria-selected", "false");
    expect(item("plan")).toHaveAttribute("aria-selected", "false");
    expect(item("Projects")).not.toHaveAttribute("aria-selected");
    expect(item("2026")).not.toHaveAttribute("aria-selected");
  });

  it("with selectedPath=null every note is aria-selected=false", () => {
    renderTree(null);
    clickNode("Projects");
    expect(item("Inbox")).toHaveAttribute("aria-selected", "false");
    expect(item("ideas")).toHaveAttribute("aria-selected", "false");
  });

  it("updates aria-selected when selectedPath prop changes", () => {
    const onSelect = vi.fn<(path: string) => void>();
    const { rerender } = render(<FileTree nodes={nodes} selectedPath="Inbox.md" onSelect={onSelect} />);
    clickNode("Projects");
    rerender(<FileTree nodes={nodes} selectedPath="Projects/ideas.md" onSelect={onSelect} />);
    expect(item("ideas")).toHaveAttribute("aria-selected", "true");
    expect(item("Inbox")).toHaveAttribute("aria-selected", "false");
  });

  it("expands the ancestors of a nested selected note on first mount", () => {
    renderTree("Projects/2026/plan.md");
    expect(item("Projects")).toHaveAttribute("aria-expanded", "true");
    expect(item("2026")).toHaveAttribute("aria-expanded", "true");
    expect(item("plan")).toBeVisible();
    expect(item("plan")).toHaveAttribute("aria-selected", "true");
  });

  it("ancestors expanded for the initial selection can still be collapsed by clicking", () => {
    const { onSelect } = renderTree("Projects/2026/plan.md");
    clickNode("Projects");
    expect(item("Projects")).toHaveAttribute("aria-expanded", "false");
    expect(queryItem("plan")).toBeNull();
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("keeps folder expansion state across re-renders with a new nodes array (keyed by path)", () => {
    const onSelect = vi.fn<(path: string) => void>();
    const { rerender } = render(<FileTree nodes={nodes} selectedPath={null} onSelect={onSelect} />);
    clickNode("Projects");
    clickNode("2026");

    const fresh: TreeNode[] = [
      {
        kind: "folder",
        name: "Projects",
        path: "Projects",
        children: [
          {
            kind: "folder",
            name: "2026",
            path: "Projects/2026",
            children: [
              { kind: "note", name: "plan", path: "Projects/2026/plan.md" },
              { kind: "note", name: "budget", path: "Projects/2026/budget.md" },
            ],
          },
          { kind: "note", name: "ideas", path: "Projects/ideas.md" },
        ],
      },
      {
        kind: "folder",
        name: "Archive",
        path: "Archive",
        children: [{ kind: "note", name: "old", path: "Archive/old.md" }],
      },
      { kind: "note", name: "Inbox", path: "Inbox.md" },
    ];
    rerender(<FileTree nodes={fresh} selectedPath={null} onSelect={onSelect} />);

    expect(item("Projects")).toHaveAttribute("aria-expanded", "true");
    expect(item("2026")).toHaveAttribute("aria-expanded", "true");
    expect(item("plan")).toBeInTheDocument();
    expect(item("budget")).toBeInTheDocument();
    // A newly-appearing folder starts collapsed.
    expect(item("Archive")).toHaveAttribute("aria-expanded", "false");
    expect(queryItem("old")).toBeNull();
  });

  it("keeps a collapsed folder collapsed across re-renders with a new nodes array", () => {
    const onSelect = vi.fn<(path: string) => void>();
    const { rerender } = render(<FileTree nodes={nodes} selectedPath={null} onSelect={onSelect} />);
    clickNode("Projects");
    clickNode("2026");
    clickNode("2026");
    rerender(<FileTree nodes={structuredClone(nodes)} selectedPath={null} onSelect={onSelect} />);
    expect(item("Projects")).toHaveAttribute("aria-expanded", "true");
    expect(item("2026")).toHaveAttribute("aria-expanded", "false");
    expect(queryItem("plan")).toBeNull();
  });

  it('renders "This vault has no notes" and no tree for an empty vault', () => {
    render(<FileTree nodes={[]} selectedPath={null} onSelect={() => {}} />);
    expect(screen.getByText("This vault has no notes")).toBeInTheDocument();
    expect(screen.queryByRole("tree")).toBeNull();
    expect(screen.queryByRole("treeitem")).toBeNull();
  });

  it("shows nesting depth with aria-level", () => {
    renderTree("Projects/2026/plan.md");
    expect(item("Projects")).toHaveAttribute("aria-level", "1");
    expect(item("Inbox")).toHaveAttribute("aria-level", "1");
    expect(item("2026")).toHaveAttribute("aria-level", "2");
    expect(item("ideas")).toHaveAttribute("aria-level", "2");
    expect(item("plan")).toHaveAttribute("aria-level", "3");
  });
});
