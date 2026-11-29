# Tiptap Kit

Framework-agnostic Tiptap extensions and editor helpers. This package contains
no React UI and has no dependency on CoC.

It provides table formatting and reordering, indentation, text styles, comment
marks and anchors, table-of-contents helpers, editor history, edit diffs, front
matter, and Markdown conversion.

Related packages: [Tiptap React](https://github.com/plusplusoneplusplus/tiptap-react)
provides the editor UI; [Tiptap Embeds](https://github.com/plusplusoneplusplus/tiptap-embeds)
provides media nodes and viewers.

## Get started

```sh
git clone https://github.com/plusplusoneplusplus/tiptap-kit.git
cd tiptap-kit
npm ci
```

The package is not published to npm yet. To use the current extracted version
in another project, install the pinned GitHub commit:

```sh
npm install 'git+https://github.com/plusplusoneplusplus/tiptap-kit.git#4c92499989e3a1783cbfcdf6ed6d7b94962aec93'
```

Git installation builds the package and requires Node.js 24+, npm, and Git.
The ESM output targets browser bundlers with CSS and package-subpath support.
Keep the host's Tiptap packages on one compatible version; this repository tests
against Tiptap 3.31.3. Tiptap is a peer dependency so the host owns the editor
and ProseMirror instances.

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

Use this in a browser or an environment with a DOM. Feed `html` to
`editor.commands.setContent()` and convert `editor.getHTML()` when saving.
The codec supports GFM tables and task lists and preserves richer formatting as
HTML where Markdown has no equivalent. Pass `{ extensions: [...] }` to add
host-specific parse/serialize rules. Rendering untrusted Markdown requires the
host's own sanitization policy.

## Import paths

| Subpath | Purpose |
| --- | --- |
| `/indent` | Indentation extension and attributes |
| `/table` | Widths, fills, headers, wrapping, and row/column reorder |
| `/text-style` | Colors, font families, and font sizes |
| `/text-anchor`, `/comment-anchoring`, `/comment-mark` | Text anchors and comment marks |
| `/toc`, `/history`, `/scroll`, `/link`, `/html` | Editor and rendering helpers |
| `/edit-diff` | Word diffs and editor decorations |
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

Use Node.js 24 or later and npm. From this repository:

```sh
npm ci
npm run build
npm run test:run
npm run check:package
npm pack
```

`npm ci` runs the build through `prepare`. Build output and declarations go to
`dist/`. `npm run test` starts Vitest in watch mode. `check:package` checks that
every exported JavaScript, declaration, and stylesheet is included in the npm
archive, along with the license. `npm pack` creates a local package archive;
it does not publish to npm.

GitHub Actions runs builds, tests, and package checks on Linux, macOS, and
Windows using Node.js 24. Each job uploads its package archive. Pull requests
into `main` require all three platform checks and an up-to-date branch. These
rules also apply to administrators. Reviewer approval is optional.

## License

MIT. See [LICENSE](LICENSE).
