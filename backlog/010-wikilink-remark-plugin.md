---
id: "010"
title: "Render [[wikilinks]] in the preview via a remark plugin"
status: "backlog" # backlog | ready
depends_on: ["009"]
touched_paths:
  - "src/lib/markdown/wikilinks.ts"
  - "src/lib/markdown/wikilinks.test.ts"
  - "src/components/WikilinkPreview.test.tsx"
exclusive_locks: []
---

## User Story
As a Notez user, I want `[[Note Name]]` and `[[Note Name|alias]]` in my notes to render as recognisable internal links in the preview, which is the basis for linking notes together.

## Acceptance Criteria

### Parser (`src/lib/markdown/wikilinks.ts`, tests in `wikilinks.test.ts`)
- [ ] `export function parseWikilinks(text: string): Array<{ type: "text"; value: string } | { type: "wikilink"; target: string; alias: string | null }>` returns:
  - `"See [[Ideas]] now"` → `[text "See ", wikilink {target:"Ideas", alias:null}, text " now"]`
  - `"[[Projects/Plan|the plan]]"` → `[wikilink {target:"Projects/Plan", alias:"the plan"}]`
  - `"[[ A ]]"` → target `"A"` (trimmed). With `[[A| b ]]` the alias is `"b"` (trimmed).
  - `"[[]]"`, `"[[ ]]"`, `"[[a"` and `"a]]"` are plain text, unchanged.
  - `"[[a]][[b]]"` → two adjacent wikilinks.
  - `"[[a|b|c]]"` → target `"a"`, alias `"b|c"` (split on the first `|` only).
  - `"[[a\nb]]"` is plain text, because wikilinks cannot span lines.
  - Adjacent text segments are merged, and empty text segments are never emitted.
- [ ] `export const remarkWikilinks: Plugin` is a remark plugin that rewrites mdast `text` nodes using `parseWikilinks`. It never transforms text inside `inlineCode`, `code`, `link` or `linkReference` nodes.

### Rendering (`src/components/WikilinkPreview.test.tsx`, uses `MarkdownPreview` from story 009 with `remarkPlugins={[remarkWikilinks]}`)
- [ ] `See [[Ideas]]` renders a `<span class="wikilink" data-target="Ideas">Ideas</span>`.
- [ ] `[[Projects/Plan|the plan]]` renders a span with the text `the plan` and `data-target="Projects/Plan"`.
- [ ] `` `[[not a link]]` `` and a fenced block containing `[[x]]` render no `.wikilink` element, and the literal `[[...]]` text stays visible.
- [ ] `**[[Bold Link]]**` renders a `.wikilink` inside `<strong>`.

## Technical Notes & Interfaces
- Emit wikilink nodes as mdast nodes with `data: { hName: "span", hProperties: { className: ["wikilink"], dataTarget: target } }` and a single text child (alias ?? target). react-markdown then renders them with no custom components.
- **Add no dependencies.** Walk the tree with a small recursive function rather than `unist-util-visit`. Define minimal local node types if `mdast`/`unified` types aren't directly importable under pnpm, rather than adding packages.
- Do not edit `MarkdownPreview.tsx`. Use its `remarkPlugins` prop.

## Out of Scope
- Resolving targets to real notes, click-to-navigate, unresolved-link styling, backlinks, `![[embeds]]` and `#heading` / `^block` link fragments.
- Wiring into `App.tsx` (story 011).
