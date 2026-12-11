export type WikilinkSegment =
  | { type: "text"; value: string }
  | { type: "wikilink"; target: string; alias: string | null };

/** Minimal local mdast node shape; avoids depending on `mdast`/`unified` types. */
export interface MdastNode {
  type: string;
  value?: string;
  children?: MdastNode[];
  data?: {
    hName?: string;
    hProperties?: Record<string, unknown>;
  };
  [key: string]: unknown;
}

export interface MdastRoot extends MdastNode {
  type: "root";
  children: MdastNode[];
}

// `[[...]]` on a single line, with no nested brackets inside.
const WIKILINK_RE = /\[\[([^[\]\n]+)\]\]/g;

export function parseWikilinks(text: string): WikilinkSegment[] {
  const segments: WikilinkSegment[] = [];

  const pushText = (value: string) => {
    if (value === "") return;
    const last = segments[segments.length - 1];
    if (last?.type === "text") last.value += value;
    else segments.push({ type: "text", value });
  };

  let cursor = 0;
  for (const match of text.matchAll(WIKILINK_RE)) {
    const start = match.index;
    const inner = match[1];
    const pipe = inner.indexOf("|");
    const target = (pipe === -1 ? inner : inner.slice(0, pipe)).trim();
    if (target === "") continue;
    const aliasText = pipe === -1 ? "" : inner.slice(pipe + 1).trim();

    pushText(text.slice(cursor, start));
    segments.push({
      type: "wikilink",
      target,
      alias: aliasText === "" ? null : aliasText,
    });
    cursor = start + match[0].length;
  }
  pushText(text.slice(cursor));

  return segments;
}

const SKIP_TYPES = new Set(["inlineCode", "code", "link", "linkReference"]);

function toMdast(segment: WikilinkSegment): MdastNode {
  if (segment.type === "text") return { type: "text", value: segment.value };
  return {
    type: "wikilink",
    data: {
      hName: "span",
      hProperties: { className: ["wikilink"], dataTarget: segment.target },
    },
    children: [{ type: "text", value: segment.alias ?? segment.target }],
  };
}

function transform(node: MdastNode): void {
  if (!node.children || SKIP_TYPES.has(node.type)) return;

  const next: MdastNode[] = [];
  for (const child of node.children) {
    if (child.type === "text" && typeof child.value === "string") {
      const segments = parseWikilinks(child.value);
      if (segments.some((s) => s.type === "wikilink")) {
        next.push(...segments.map(toMdast));
        continue;
      }
    } else {
      transform(child);
    }
    next.push(child);
  }
  node.children = next;
}

export function remarkWikilinks(): (tree: MdastRoot) => void {
  return (tree) => transform(tree);
}
