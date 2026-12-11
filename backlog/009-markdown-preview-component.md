---
id: "009"
title: "Build a safe MarkdownPreview component (GFM, no raw HTML)"
status: "backlog" # backlog | ready
depends_on: ["002"]
touched_paths:
  - "package.json"
  - "pnpm-lock.yaml"
  - "src/components/MarkdownPreview.tsx"
  - "src/components/MarkdownPreview.css"
  - "src/components/MarkdownPreview.test.tsx"
exclusive_locks: ["lockfile"]
---

## User Story
As a Notez user, I want to see my note rendered as formatted Markdown, so that I can read it the way it will look, without any embedded HTML being able to run code inside the app.

## Acceptance Criteria
All tests are in `src/components/MarkdownPreview.test.tsx`.

- [ ] `<MarkdownPreview markdown="# Title" />` renders a container with `data-testid="markdown-preview"` containing a `heading` with level 1 and name `Title`.
- [ ] Common Markdown renders as follows:
  - Paragraphs, `**bold**` (`<strong>`), `*em*` (`<em>`) and `` `code` `` (`<code>`) render as the elements named.
  - Fenced code blocks render `<pre><code>`, with class `language-ts` for a ```` ```ts ```` fence.
  - Lists render as `<ul>`/`<ol>` with `<li>`, and blockquotes as `<blockquote>`.
- [ ] GFM is supported:
  - A pipe table renders a `table` with `columnheader`s and `cell`s.
  - `~~x~~` renders `<del>`.
  - `- [x] done` and `- [ ] todo` render `checkbox` inputs that are checked or unchecked as written, and all of them are `disabled`.
- [ ] Raw HTML is never rendered:
  - `<script>alert(1)</script>` produces no `<script>` element.
  - `<img src=x onerror="alert(1)">` produces no `<img>` element.
  - `<b>hi</b>` produces no `<b>` element.
  - The test asserts this with `container.querySelector`.
- [ ] Links render as `<a>` with `href` preserved and `rel="noreferrer noopener"`. Clicking one calls `event.preventDefault()`, so the webview never navigates, and then calls `onOpenLink?.(href)` once.
- [ ] `javascript:alert(1)` links render no `href` attribute, or one sanitized to empty, and clicking them does **not** call `onOpenLink`.
- [ ] An empty `markdown=""` renders the container with the text `Nothing to preview`.

## Technical Notes & Interfaces
- Dependencies: `react-markdown` (latest major) and `remark-gfm`. Do **not** use `rehype-raw`. react-markdown already escapes HTML by default; also pass `skipHtml`.
- `export function MarkdownPreview(props: { markdown: string; onOpenLink?: (href: string) => void; remarkPlugins?: PluggableList }): JSX.Element`. The `remarkPlugins` extension point is appended after `remark-gfm`, so story 010 can add wikilinks without editing this file.
- This is a pure presentational component: no `@tauri-apps/*` imports. Add basic readable typography in `MarkdownPreview.css`.

## Out of Scope
- `[[wikilinks]]` (story 010), math/KaTeX, Mermaid, syntax highlighting, embedded images from the vault, and frontmatter rendering.
- Opening links in the system browser (it needs the `opener` plugin; to be done in a later story).
- Wiring into `App.tsx` (story 011).
