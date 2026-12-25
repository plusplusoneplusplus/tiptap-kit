# Changelog

## Unreleased

- Fixed: a comment opened with `revealCommentThread` keeps its flash with the
  `prosemirror-view` that newer Tiptap versions bring.
- `/front-matter` also works with js-yaml 5.
- Changed: `/mermaid` always uses Mermaid's `strict` security level.

## 0.1.1

- `createMarkdownCodec().openDocument()` saves Markdown without rewriting the blocks
  that were not edited. HTML comments, unknown tags, footnotes, link definitions,
  list markers and escapes in the rest of the file stay as they were.
- `EditReview` (`/edit-review`) marks what a program changed and lets the user keep
  or discard each edit.
- `createHtmlNormalizer` (`/html`).
- Changed: `htmlToMarkdown` writes `- item` instead of `-   item`, keeps nested lists
  tight, escapes `<tag>` so it survives a reload, and no longer escapes underscores
  inside words or brackets that cannot form a link.

## 0.1.0

- Initial public package: framework-agnostic Tiptap extensions and editor helpers,
  with ESM entry points and TypeScript declarations.
- Guarded npm release workflow with trusted publishing, archive integrity checks,
  and cross-platform packed-consumer validation.
