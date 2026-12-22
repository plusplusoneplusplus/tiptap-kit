# Tiptap Kit

Framework-agnostic Tiptap extensions and editor helpers. This package contains
no React UI and has no dependency on CoC.

It provides table formatting and reordering, indentation, text styles, comment
marks and anchors, table-of-contents helpers, editor history, edit diffs, front
matter, and Markdown conversion.

Related packages: [Tiptap React](https://github.com/plusplusoneplusplus/tiptap-react)
provides the editor UI; [Tiptap Embeds](https://github.com/plusplusoneplusplus/tiptap-embeds)
provides media nodes and viewers.

## Install

```sh
npm install @plusplusoneplusplus/tiptap-kit
```

Needs a browser bundler with ESM, CSS and package-subpath support. Tiptap is a
peer dependency, so the host owns the editor and ProseMirror instances; keep all
`@tiptap/*` packages on one compatible version (tested with 3.31.3).

## Markdown conversion

Install the optional `marked` and `turndown` peers when using `/markdown`:

```sh
npm install 'marked@^12' 'turndown@^7.2.4'
```

```ts
import { createMarkdownCodec } from '@plusplusoneplusplus/tiptap-kit/markdown';

const codec = createMarkdownCodec();
const html = codec.markdownToHtml('# Hello\n\n**Write something.**');
const markdown = codec.htmlToMarkdown(html);
```

To edit an existing file, open it as a document instead. A save then rewrites
only the blocks that were edited; everything else keeps its source text, including
what the editor cannot show (HTML comments, unknown tags, link definitions):

```ts
import { createHtmlNormalizer } from '@plusplusoneplusplus/tiptap-kit/html';

const file = codec.openDocument(source, { normalizeHtml: createHtmlNormalizer(editor) });
editor.commands.setContent(file.html);
const saved = file.toMarkdown(editor.getHTML()); // === source until something is edited
```

`toMarkdown` parses its result again to check it, so call it when saving rather
than on every keystroke.

Use this in a browser or an environment with a DOM. Feed `html` to
`editor.commands.setContent()` and convert `editor.getHTML()` when saving.
The codec supports GFM tables and task lists and preserves richer formatting as
HTML where Markdown has no equivalent. Pass `{ extensions: [...] }` to add
host-specific parse/serialize rules. Rendering untrusted Markdown requires the
host's own sanitization policy.

## Reviewing edits

`EditReview` lets the user keep or discard each change a program made. Apply the
new content, then pass the earlier document:

```ts
import { EditReview } from '@plusplusoneplusplus/tiptap-kit/edit-review';

const previous = editor.state.doc;
editor.commands.setContent(changedHtml);
editor.commands.startEditReview(previous);
```

Each edit gets a Keep and a Discard button. `keepAllEdits`, `discardAllEdits` and
`focusEdit` cover the rest, and `onEditsChange` reports what is still open. Tiptap
React's stylesheet includes the styles. When more changes arrive during a review,
start from `getEditReviewBase(editor.state)` to cover both. To give discarded
blocks their earlier Markdown back, pass that text to `openDocument` as
`previousVersions`.

## Import paths

| Subpath | Purpose |
| --- | --- |
| `/indent` | Indentation extension and attributes |
| `/table` | Widths, fills, headers, wrapping, and row/column reorder |
| `/text-style` | Colors, font families, and font sizes |
| `/text-anchor`, `/comment-anchoring`, `/comment-mark` | Text anchors and comment marks |
| `/toc`, `/history`, `/scroll`, `/link`, `/html` | Editor and rendering helpers |
| `/edit-diff` | Word diffs and editor decorations |
| `/edit-review` | Keep or discard programmatic changes one by one |
| `/front-matter` | YAML front-matter parsing and composition |
| `/markdown` | Markdown/HTML codec |
| `/math` | KaTeX rendering and Markdown math extensions |
| `/mermaid` | Mermaid loading and theme helpers |

Prefer subpath imports. `/markdown`, `/math`, and `/front-matter` are not
re-exported from the root: they load optional peers. `/math` needs `katex`;
`/front-matter` needs `js-yaml`. Import KaTeX's stylesheet in the host when
rendering math. Mermaid loading uses a CDN and needs network access and a
compatible content security policy.

## Development

```sh
npm ci                   # also builds
npm run test:run
npm run test:release     # release guards and package rules
npm run check:package    # exported files and docs
npm run pack:release     # writes the archive
npm run check:consumer   # installs that archive in a temporary project and checks it
```

CI runs all of these on Linux, macOS and Windows with Node.js 24, and `main` requires all three.

## Releasing

Each Tiptap package is versioned on its own. Until 1.0, a minor bump may break the API, and `^0.1.0` does not accept `0.2.0`. Publish Kit before React or Embeds when they need the new version.

1. Merge a PR that bumps `package.json`, `package-lock.json` and [CHANGELOG.md](CHANGELOG.md).
2. Tag that commit on `main` with `v<version>` and push the tag. Stable versions get the `latest` dist-tag; `-alpha.n`, `-beta.n` and `-rc.n` get `next`.
3. The `Publish` workflow validates the tag on all platforms, waits for approval in the `npm` environment, and publishes the checked archive with npm trusted publishing (no token).

To validate without publishing, run `Publish` by hand on an existing tag. Set `publish` to true to retry a failed publish. npm versions can't be overwritten, so check the registry before retrying.

## License

MIT. See [LICENSE](LICENSE).
