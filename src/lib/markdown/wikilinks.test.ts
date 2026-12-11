import { describe, expect, it } from "vitest";
import { parseWikilinks, remarkWikilinks } from "./wikilinks";

type Tree = Parameters<ReturnType<typeof remarkWikilinks>>[0];

interface TestNode {
  type: string;
  value?: string;
  url?: string;
  children?: TestNode[];
  data?: {
    hName?: string;
    hProperties?: Record<string, unknown>;
  };
  [key: string]: unknown;
}

function root(...children: TestNode[]): TestNode {
  return { type: "root", children };
}

function paragraph(...children: TestNode[]): TestNode {
  return { type: "paragraph", children };
}

function text(value: string): TestNode {
  return { type: "text", value };
}

function runPlugin(tree: TestNode): TestNode {
  const transform = remarkWikilinks();
  transform(tree as unknown as Tree);
  return tree;
}

function wikilinkNode(target: string, label: string) {
  return {
    data: {
      hName: "span",
      hProperties: { className: ["wikilink"], dataTarget: target },
    },
    children: [{ type: "text", value: label }],
  };
}

describe("parseWikilinks", () => {
  it("splits text around a single wikilink", () => {
    expect(parseWikilinks("See [[Ideas]] now")).toEqual([
      { type: "text", value: "See " },
      { type: "wikilink", target: "Ideas", alias: null },
      { type: "text", value: " now" },
    ]);
  });

  it("parses a target with a path and an alias", () => {
    expect(parseWikilinks("[[Projects/Plan|the plan]]")).toEqual([
      { type: "wikilink", target: "Projects/Plan", alias: "the plan" },
    ]);
  });

  it("trims whitespace around the target", () => {
    expect(parseWikilinks("[[ A ]]")).toEqual([
      { type: "wikilink", target: "A", alias: null },
    ]);
  });

  it("trims whitespace around the alias", () => {
    expect(parseWikilinks("[[A| b ]]")).toEqual([
      { type: "wikilink", target: "A", alias: "b" },
    ]);
  });

  it.each(["[[]]", "[[ ]]", "[[a", "a]]"])(
    "treats %j as plain text",
    (input) => {
      expect(parseWikilinks(input)).toEqual([{ type: "text", value: input }]);
    },
  );

  it("keeps empty brackets inside surrounding text as one text segment", () => {
    expect(parseWikilinks("x [[]] y")).toEqual([
      { type: "text", value: "x [[]] y" },
    ]);
  });

  it("parses two adjacent wikilinks", () => {
    expect(parseWikilinks("[[a]][[b]]")).toEqual([
      { type: "wikilink", target: "a", alias: null },
      { type: "wikilink", target: "b", alias: null },
    ]);
  });

  it("splits target and alias on the first pipe only", () => {
    expect(parseWikilinks("[[a|b|c]]")).toEqual([
      { type: "wikilink", target: "a", alias: "b|c" },
    ]);
  });

  it("does not let a wikilink span lines", () => {
    expect(parseWikilinks("[[a\nb]]")).toEqual([
      { type: "text", value: "[[a\nb]]" },
    ]);
  });

  it("still parses a wikilink on a later line", () => {
    expect(parseWikilinks("[[a\nsee [[b]]")).toEqual([
      { type: "text", value: "[[a\nsee " },
      { type: "wikilink", target: "b", alias: null },
    ]);
  });

  it("returns a single text segment when there are no wikilinks", () => {
    expect(parseWikilinks("just some text")).toEqual([
      { type: "text", value: "just some text" },
    ]);
  });

  it("returns an empty array for empty input", () => {
    expect(parseWikilinks("")).toEqual([]);
  });

  it("merges adjacent text when an invalid link sits next to a valid one", () => {
    expect(parseWikilinks("a [[ ]] b [[C]]")).toEqual([
      { type: "text", value: "a [[ ]] b " },
      { type: "wikilink", target: "C", alias: null },
    ]);
  });

  it("never emits empty text segments", () => {
    const segments = parseWikilinks("[[a]] [[b]]");
    expect(segments).toEqual([
      { type: "wikilink", target: "a", alias: null },
      { type: "text", value: " " },
      { type: "wikilink", target: "b", alias: null },
    ]);
    for (const segment of segments) {
      if (segment.type === "text") expect(segment.value).not.toBe("");
    }
  });

  it("never emits two text segments in a row", () => {
    const segments = parseWikilinks("x [[]] y [[b]] z");
    for (let i = 1; i < segments.length; i++) {
      expect(
        segments[i - 1].type === "text" && segments[i].type === "text",
      ).toBe(false);
    }
    expect(segments).toEqual([
      { type: "text", value: "x [[]] y " },
      { type: "wikilink", target: "b", alias: null },
      { type: "text", value: " z" },
    ]);
  });
});

describe("remarkWikilinks", () => {
  it("returns a transformer function", () => {
    expect(typeof remarkWikilinks()).toBe("function");
  });

  it("rewrites a text node into text and wikilink nodes", () => {
    const tree = runPlugin(root(paragraph(text("See [[Ideas]] now"))));
    const children = tree.children?.[0].children ?? [];
    expect(children).toHaveLength(3);
    expect(children[0]).toEqual({ type: "text", value: "See " });
    expect(children[1]).toMatchObject(wikilinkNode("Ideas", "Ideas"));
    expect(children[1].children).toHaveLength(1);
    expect(children[2]).toEqual({ type: "text", value: " now" });
  });

  it("uses the alias as the label and keeps the target in hProperties", () => {
    const tree = runPlugin(root(paragraph(text("[[Projects/Plan|the plan]]"))));
    const children = tree.children?.[0].children ?? [];
    expect(children).toHaveLength(1);
    expect(children[0]).toMatchObject(
      wikilinkNode("Projects/Plan", "the plan"),
    );
  });

  it("transforms text nested inside emphasis and strong nodes", () => {
    const tree = runPlugin(
      root(
        paragraph({
          type: "strong",
          children: [{ type: "emphasis", children: [text("[[Deep]]")] }],
        }),
      ),
    );
    const emphasis = tree.children?.[0].children?.[0].children?.[0];
    expect(emphasis?.children).toHaveLength(1);
    expect(emphasis?.children?.[0]).toMatchObject(wikilinkNode("Deep", "Deep"));
  });

  it("transforms several text nodes across the tree", () => {
    const tree = runPlugin(
      root(
        paragraph(text("[[One]]")),
        { type: "heading", depth: 2, children: [text("[[Two]]")] },
      ),
    );
    expect(tree.children?.[0].children?.[0]).toMatchObject(
      wikilinkNode("One", "One"),
    );
    expect(tree.children?.[1].children?.[0]).toMatchObject(
      wikilinkNode("Two", "Two"),
    );
  });

  it("leaves text without wikilinks unchanged", () => {
    const tree = runPlugin(root(paragraph(text("plain [[ ]] text"))));
    expect(tree).toEqual(root(paragraph(text("plain [[ ]] text"))));
  });

  it("does not transform inlineCode nodes", () => {
    const tree = runPlugin(
      root(paragraph({ type: "inlineCode", value: "[[not a link]]" })),
    );
    expect(tree).toEqual(
      root(paragraph({ type: "inlineCode", value: "[[not a link]]" })),
    );
  });

  it("does not transform code nodes", () => {
    const tree = runPlugin(
      root({ type: "code", lang: null, meta: null, value: "[[x]]" }),
    );
    expect(tree).toEqual(
      root({ type: "code", lang: null, meta: null, value: "[[x]]" }),
    );
  });

  it("does not transform text inside link nodes", () => {
    const make = () =>
      root(
        paragraph({
          type: "link",
          url: "https://example.com",
          children: [text("[[Inside Link]]")],
        }),
      );
    expect(runPlugin(make())).toEqual(make());
  });

  it("does not transform text inside linkReference nodes", () => {
    const make = () =>
      root(
        paragraph({
          type: "linkReference",
          identifier: "ref",
          label: "ref",
          referenceType: "full",
          children: [text("[[Inside Ref]]")],
        }),
      );
    expect(runPlugin(make())).toEqual(make());
  });

  it("does not transform text nested deeper inside a link", () => {
    const make = () =>
      root(
        paragraph({
          type: "link",
          url: "https://example.com",
          children: [{ type: "emphasis", children: [text("[[Deep]]")] }],
        }),
      );
    expect(runPlugin(make())).toEqual(make());
  });

  it("transforms siblings of a link while skipping the link itself", () => {
    const tree = runPlugin(
      root(
        paragraph(
          text("[[Before]] "),
          {
            type: "link",
            url: "https://example.com",
            children: [text("[[Skip]]")],
          },
          text(" [[After]]"),
        ),
      ),
    );
    const children = tree.children?.[0].children ?? [];
    expect(children).toHaveLength(5);
    expect(children[0]).toMatchObject(wikilinkNode("Before", "Before"));
    expect(children[1]).toEqual({ type: "text", value: " " });
    expect(children[2]).toEqual({
      type: "link",
      url: "https://example.com",
      children: [text("[[Skip]]")],
    });
    expect(children[3]).toEqual({ type: "text", value: " " });
    expect(children[4]).toMatchObject(wikilinkNode("After", "After"));
  });
});
