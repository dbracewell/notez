import { useState } from "react";
import type { TreeNode } from "../lib/vault-types";
import "./FileTree.css";

type FileTreeProps = {
  nodes: TreeNode[];
  selectedPath: string | null;
  onSelect: (path: string) => void;
};

/** Folder paths that contain `path`, e.g. "a/b/c.md" -> ["a", "a/b"]. */
function ancestorPaths(path: string | null): string[] {
  if (!path) return [];
  const parts = path.split("/");
  return parts.slice(0, -1).map((_, i) => parts.slice(0, i + 1).join("/"));
}

export function FileTree({ nodes, selectedPath, onSelect }: FileTreeProps): React.JSX.Element {
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(
    () => new Set(ancestorPaths(selectedPath)),
  );

  if (nodes.length === 0) {
    return <p className="file-tree-empty">This vault has no notes</p>;
  }

  const toggle = (path: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const renderNodes = (list: TreeNode[], level: number) =>
    list.map((node) => {
      if (node.kind === "folder") {
        const isOpen = expanded.has(node.path);
        return (
          <li
            key={node.path}
            role="treeitem"
            aria-label={node.name}
            aria-level={level}
            aria-expanded={isOpen}
            className="file-tree-item file-tree-folder"
            onClick={(event) => {
              event.stopPropagation();
              toggle(node.path);
            }}
          >
            <div className="file-tree-row" style={{ paddingLeft: `${(level - 1) * 1}rem` }}>
              <span className="file-tree-glyph" aria-hidden="true">
                {isOpen ? "▾" : "▸"}
              </span>
              <span className="file-tree-label">{node.name}</span>
            </div>
            {isOpen && node.children.length > 0 && (
              <ul
                role="group"
                className="file-tree-group"
                onClick={(event) => event.stopPropagation()}
              >
                {renderNodes(node.children, level + 1)}
              </ul>
            )}
          </li>
        );
      }
      const isSelected = node.path === selectedPath;
      return (
        <li
          key={node.path}
          role="treeitem"
          aria-label={node.name}
          aria-level={level}
          aria-selected={isSelected}
          className={`file-tree-item file-tree-note${isSelected ? " is-selected" : ""}`}
          onClick={(event) => {
            event.stopPropagation();
            onSelect(node.path);
          }}
        >
          <div className="file-tree-row" style={{ paddingLeft: `${(level - 1) * 1}rem` }}>
            <span className="file-tree-glyph" aria-hidden="true">
              •
            </span>
            <span className="file-tree-label">{node.name}</span>
          </div>
        </li>
      );
    });

  return (
    <ul role="tree" aria-label="Vault files" className="file-tree">
      {renderNodes(nodes, 1)}
    </ul>
  );
}
