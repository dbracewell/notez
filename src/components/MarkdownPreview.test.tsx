import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MarkdownPreview } from "./MarkdownPreview";

function renderPreview(markdown: string, onOpenLink?: (href: string) => void) {
  const utils = render(
    <MarkdownPreview markdown={markdown} onOpenLink={onOpenLink} />,
  );
  const preview = screen.getByTestId("markdown-preview");
  return { ...utils, preview };
}

describe("MarkdownPreview", () => {
  describe("container and headings", () => {
    it("renders a level-1 heading inside the preview container", () => {
      const { preview } = renderPreview("# Title");
      expect(
        within(preview).getByRole("heading", { level: 1, name: "Title" }),
      ).toBeInTheDocument();
    });

    it("renders lower-level headings with their level", () => {
      const { preview } = renderPreview("## Sub\n\n### Subsub");
      expect(
        within(preview).getByRole("heading", { level: 2, name: "Sub" }),
      ).toBeInTheDocument();
      expect(
        within(preview).getByRole("heading", { level: 3, name: "Subsub" }),
      ).toBeInTheDocument();
    });
  });

  describe("common Markdown", () => {
    it("renders paragraphs, strong, em and inline code", () => {
      const { preview } = renderPreview(
        "First para with **bold**, *em* and `code`.\n\nSecond para.",
      );
      const paragraphs = preview.querySelectorAll("p");
      expect(paragraphs).toHaveLength(2);
      expect(paragraphs[1]).toHaveTextContent("Second para.");

      const strong = preview.querySelector("strong");
      expect(strong).not.toBeNull();
      expect(strong).toHaveTextContent("bold");

      const em = preview.querySelector("em");
      expect(em).not.toBeNull();
      expect(em).toHaveTextContent("em");

      const code = preview.querySelector("p code");
      expect(code).not.toBeNull();
      expect(code).toHaveTextContent("code");
    });

    it("renders fenced code blocks as pre > code with a language class", () => {
      const { preview } = renderPreview(
        "```ts\nconst x: number = 1;\n```",
      );
      const code = preview.querySelector("pre > code");
      expect(code).not.toBeNull();
      expect(code).toHaveClass("language-ts");
      expect(code).toHaveTextContent("const x: number = 1;");
    });

    it("renders unordered and ordered lists", () => {
      const { preview } = renderPreview(
        "- apple\n- banana\n\n1. one\n2. two\n3. three",
      );
      const ul = preview.querySelector("ul");
      const ol = preview.querySelector("ol");
      expect(ul).not.toBeNull();
      expect(ol).not.toBeNull();
      expect(ul!.querySelectorAll("li")).toHaveLength(2);
      expect(ol!.querySelectorAll("li")).toHaveLength(3);
      expect(ul!.querySelectorAll("li")[0]).toHaveTextContent("apple");
      expect(ol!.querySelectorAll("li")[2]).toHaveTextContent("three");
    });

    it("renders blockquotes", () => {
      const { preview } = renderPreview("> quoted text");
      const quote = preview.querySelector("blockquote");
      expect(quote).not.toBeNull();
      expect(quote).toHaveTextContent("quoted text");
    });
  });

  describe("GFM", () => {
    it("renders pipe tables with column headers and cells", () => {
      const { preview } = renderPreview(
        "| Name | Qty |\n| --- | --- |\n| Apple | 3 |\n| Pear | 5 |",
      );
      const table = within(preview).getByRole("table");
      const headers = within(table).getAllByRole("columnheader");
      expect(headers.map((h) => h.textContent)).toEqual(["Name", "Qty"]);
      const cells = within(table).getAllByRole("cell");
      expect(cells.map((c) => c.textContent)).toEqual([
        "Apple",
        "3",
        "Pear",
        "5",
      ]);
    });

    it("renders strikethrough as <del>", () => {
      const { preview } = renderPreview("~~x~~");
      const del = preview.querySelector("del");
      expect(del).not.toBeNull();
      expect(del).toHaveTextContent("x");
    });

    it("renders task list items as disabled checkboxes reflecting their state", () => {
      const { preview } = renderPreview("- [x] done\n- [ ] todo");
      const boxes = within(preview).getAllByRole("checkbox");
      expect(boxes).toHaveLength(2);
      expect(boxes[0]).toBeChecked();
      expect(boxes[1]).not.toBeChecked();
      for (const box of boxes) {
        expect(box).toBeDisabled();
      }
    });
  });

  describe("raw HTML is never rendered", () => {
    it("does not render <script> elements", () => {
      const { container } = renderPreview(
        "before\n\n<script>alert(1)</script>\n\nafter",
      );
      expect(container.querySelector("script")).toBeNull();
    });

    it("does not render <img> elements from raw HTML", () => {
      const { container } = renderPreview('<img src=x onerror="alert(1)">');
      expect(container.querySelector("img")).toBeNull();
      expect(container.querySelector("[onerror]")).toBeNull();
    });

    it("does not render inline raw HTML tags like <b>", () => {
      const { container } = renderPreview("say <b>hi</b> there");
      expect(container.querySelector("b")).toBeNull();
    });

    it("does not render block-level raw HTML", () => {
      const { container } = renderPreview(
        '<div class="evil"><iframe src="https://example.com"></iframe></div>',
      );
      expect(container.querySelector("div.evil")).toBeNull();
      expect(container.querySelector("iframe")).toBeNull();
    });
  });

  describe("links", () => {
    it("renders links with href preserved and safe rel", () => {
      const { preview } = renderPreview("[Example](https://example.com/a?b=c)");
      const link = within(preview).getByRole("link", { name: "Example" });
      expect(link.tagName).toBe("A");
      expect(link).toHaveAttribute("href", "https://example.com/a?b=c");
      expect(link).toHaveAttribute("rel", "noreferrer noopener");
    });

    it("prevents default navigation and calls onOpenLink once with the href", () => {
      const onOpenLink = vi.fn<(href: string) => void>();
      const { preview } = renderPreview(
        "[Example](https://example.com/page)",
        onOpenLink,
      );
      const link = within(preview).getByRole("link", { name: "Example" });

      const notPrevented = fireEvent.click(link);

      expect(notPrevented).toBe(false);
      expect(onOpenLink).toHaveBeenCalledTimes(1);
      expect(onOpenLink).toHaveBeenCalledWith("https://example.com/page");
    });

    it("prevents default navigation even when no onOpenLink is given", () => {
      const { preview } = renderPreview("[Example](https://example.com/page)");
      const link = within(preview).getByRole("link", { name: "Example" });
      expect(fireEvent.click(link)).toBe(false);
    });

    it("sanitizes javascript: links and never calls onOpenLink for them", () => {
      const onOpenLink = vi.fn<(href: string) => void>();
      const { preview } = renderPreview("[evil](javascript:alert(1))", onOpenLink);
      const anchor = preview.querySelector("a");
      expect(anchor).not.toBeNull();
      expect(anchor).toHaveTextContent("evil");
      const href = anchor!.getAttribute("href");
      expect(href === null || href === "").toBe(true);

      fireEvent.click(anchor!);

      expect(onOpenLink).not.toHaveBeenCalled();
    });
  });

  describe("empty input", () => {
    it("renders the container with a placeholder for empty markdown", () => {
      const { preview } = renderPreview("");
      expect(preview).toHaveTextContent("Nothing to preview");
    });

    it("does not show the placeholder when there is content", () => {
      const { preview } = renderPreview("hello");
      expect(preview).not.toHaveTextContent("Nothing to preview");
    });
  });

  describe("remarkPlugins extension point", () => {
    it("applies extra remark plugins in addition to GFM", () => {
      // Minimal remark plugin: appends a paragraph to the mdast root.
      const appendMarker = () => (tree: { children: unknown[] }) => {
        tree.children.push({
          type: "paragraph",
          children: [{ type: "text", value: "extra-plugin-ran" }],
        });
      };

      render(
        <MarkdownPreview markdown="~~gone~~" remarkPlugins={[appendMarker]} />,
      );
      const preview = screen.getByTestId("markdown-preview");

      expect(preview).toHaveTextContent("extra-plugin-ran");
      // GFM is still active alongside the extra plugin.
      expect(preview.querySelector("del")).not.toBeNull();
    });
  });
});
