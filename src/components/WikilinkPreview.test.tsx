import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { remarkWikilinks } from "../lib/markdown/wikilinks";
import { MarkdownPreview } from "./MarkdownPreview";

function renderPreview(markdown: string) {
  const utils = render(
    <MarkdownPreview markdown={markdown} remarkPlugins={[remarkWikilinks]} />,
  );
  const preview = screen.getByTestId("markdown-preview");
  return { ...utils, preview };
}

function wikilinks(preview: HTMLElement): HTMLElement[] {
  return Array.from(preview.querySelectorAll<HTMLElement>(".wikilink"));
}

describe("MarkdownPreview with remarkWikilinks", () => {
  it("renders [[Ideas]] as a wikilink span", () => {
    const { preview } = renderPreview("See [[Ideas]]");
    const links = wikilinks(preview);
    expect(links).toHaveLength(1);
    const [link] = links;
    expect(link.tagName).toBe("SPAN");
    expect(link).toHaveClass("wikilink");
    expect(link).toHaveAttribute("data-target", "Ideas");
    expect(link).toHaveTextContent(/^Ideas$/);
    expect(preview).toHaveTextContent("See Ideas");
    expect(preview).not.toHaveTextContent("[[");
  });

  it("renders an aliased wikilink with the alias as text and the target as data-target", () => {
    const { preview } = renderPreview("[[Projects/Plan|the plan]]");
    const links = wikilinks(preview);
    expect(links).toHaveLength(1);
    const [link] = links;
    expect(link.tagName).toBe("SPAN");
    expect(link).toHaveAttribute("data-target", "Projects/Plan");
    expect(link).toHaveTextContent(/^the plan$/);
    expect(preview).not.toHaveTextContent("Projects/Plan");
  });

  it("does not render a wikilink inside inline code", () => {
    const { preview } = renderPreview("Use `[[not a link]]` here");
    expect(wikilinks(preview)).toHaveLength(0);
    const code = preview.querySelector("code");
    expect(code).not.toBeNull();
    expect(code).toHaveTextContent("[[not a link]]");
  });

  it("does not render a wikilink inside a fenced code block", () => {
    const { preview } = renderPreview("```\n[[x]]\n```");
    expect(wikilinks(preview)).toHaveLength(0);
    const pre = preview.querySelector("pre");
    expect(pre).not.toBeNull();
    expect(pre).toHaveTextContent("[[x]]");
  });

  it("renders a wikilink inside bold text", () => {
    const { preview } = renderPreview("**[[Bold Link]]**");
    const links = wikilinks(preview);
    expect(links).toHaveLength(1);
    const [link] = links;
    expect(link.closest("strong")).not.toBeNull();
    expect(link).toHaveAttribute("data-target", "Bold Link");
    expect(link).toHaveTextContent(/^Bold Link$/);
  });

  it("renders several wikilinks in one paragraph", () => {
    const { preview } = renderPreview("[[a]][[b]] and [[c|see c]]");
    const links = wikilinks(preview);
    expect(links.map((l) => l.getAttribute("data-target"))).toEqual([
      "a",
      "b",
      "c",
    ]);
    expect(links.map((l) => l.textContent)).toEqual(["a", "b", "see c"]);
  });

  it("does not turn link text into a wikilink", () => {
    const { preview } = renderPreview("[[[Inside]]](https://example.com)");
    const anchor = preview.querySelector("a");
    expect(anchor).not.toBeNull();
    expect(anchor?.querySelector(".wikilink")).toBeNull();
    expect(anchor).toHaveTextContent("[[Inside]]");
  });

  it("leaves malformed wikilinks as literal text", () => {
    const { preview } = renderPreview("open [[a and [[]] here");
    expect(wikilinks(preview)).toHaveLength(0);
    expect(preview).toHaveTextContent("open [[a and [[]] here");
  });
});
