import type { MouseEvent } from "react";
import Markdown, { type Components, type Options } from "react-markdown";
import remarkGfm from "remark-gfm";
import "./MarkdownPreview.css";

export interface MarkdownPreviewProps {
  markdown: string;
  onOpenLink?: (href: string) => void;
  remarkPlugins?: Options["remarkPlugins"];
}

export function MarkdownPreview({
  markdown,
  onOpenLink,
  remarkPlugins = [],
}: MarkdownPreviewProps): React.JSX.Element {
  const components: Components = {
    a: ({ node: _node, href, children, ...rest }) => {
      const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
        event.preventDefault();
        if (href) onOpenLink?.(href);
      };
      return (
        <a {...rest} href={href || undefined} rel="noreferrer noopener" onClick={handleClick}>
          {children}
        </a>
      );
    },
  };

  return (
    <div className="markdown-preview" data-testid="markdown-preview">
      {markdown.trim() === "" ? (
        <p className="markdown-preview__empty">Nothing to preview</p>
      ) : (
        <Markdown
          remarkPlugins={[remarkGfm, ...(remarkPlugins ?? [])]}
          components={components}
          skipHtml
        >
          {markdown}
        </Markdown>
      )}
    </div>
  );
}
