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
npm run test:release
npm run check:package
npm run pack:release
npm run check:consumer
```

`npm ci` runs the build through `prepare`. Each build cleans `dist/` before
writing JavaScript and declarations. Source maps are not shipped without their
sources. `npm run test` starts Vitest in watch mode; `test:release` checks release
guards and package rules. `check:package` checks exported files, documentation,
and consumer dependency specifications. `pack:release` writes an archive and
`package-artifact.json` with its integrity and Git commit. `check:consumer`
installs that archive in a temporary project and checks imports, browser bundles,
and declarations, first without optional peers and then with them. These commands
do not publish. `npm pack` also remains available and builds through `prepack`.

GitHub Actions runs builds, tests, and packed-consumer checks on Linux, macOS,
and Windows using Node.js 24. Each job uploads its package archive and integrity
metadata. Pull requests into `main` require all three platform checks and an
up-to-date branch. These
rules also apply to administrators. Reviewer approval is optional.

## Releasing

Versions are independent of Tiptap React and Tiptap Embeds. Publish Kit before
downstream packages that need its new version. Until 1.0, use minor bumps for
breaking APIs: `^0.1.0` does not accept `0.2.0`. Update `package.json`,
`package-lock.json`, and [CHANGELOG.md](CHANGELOG.md) in a release PR.

The `Publish` workflow accepts tags `vx.y.z` and `vx.y.z-alpha.n`,
`vx.y.z-beta.n`, or `vx.y.z-rc.n`. Tags must match the manifest and point to
commits on `main`. Stable releases use `latest`; previews use `next`. Protect
`v*` tags against unauthorized creation, updates, and deletion.

Before enabling publication, configure a GitHub environment named `npm` with
required maintainer approval and release-tag restrictions. The workflow's
environment name alone does not create approval rules. Ordinary CI has no
publishing credentials. Only the publishing job has `id-token: write`.

### First publication

Confirm ownership of the npm scope `@plusplusoneplusplus` and enable account
2FA. The package must exist before npm can configure a trusted publisher.
For the first version, use a clean, merged release commit and run the Development
commands above. Sign in with `npm login --registry=https://registry.npmjs.org`,
then publish the exact archive named in `package-artifact.json`:

```sh
npm publish ./plusplusoneplusplus-tiptap-kit-0.1.0.tgz --ignore-scripts --access public --registry=https://registry.npmjs.org --tag latest
```

This is a manual, 2FA-authenticated bootstrap, not part of normal CI. Local
publication does not generate GitHub Actions provenance. If provenance is
required for the first version, arrange a separately approved one-time CI
bootstrap with a short-lived granular token and `--provenance`; this repository
does not store a token or implement a token fallback. Retain the checked archive
and metadata. Update Get started with npm installation instructions once the
package is public; npm consumers receive prebuilt output.

### Trusted publishing and subsequent releases

On npm, configure the package to trust GitHub user `plusplusoneplusplus`, repo
`tiptap-kit`, workflow filename `publish.yml`, and environment `npm`. Explicitly
allow `npm publish`; staging-only permission is not enough. Configure trust near
the next real release: a new configuration must complete a successful publish
within two days or be recreated. A skipped, already-published version does not
validate OIDC. After OIDC succeeds, disallow token publishing and revoke any
bootstrap token. See [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/).

Create and push the matching release tag after merging the release PR. A tag
push starts validation on all three platforms, followed by environment approval
and publication of the exact Ubuntu archive. No rebuild occurs in the publishing
job. Node 24 and npm 11.19.1 support OIDC, which also generates provenance from
this public repository. No `NPM_TOKEN` secret is needed.

For validation only, manually run `Publish` with an existing tag and leave
`publish` false (the default). For a retry, use the same tag and set `publish`
true. The workflow rejects changed tags, mismatched archive integrity, and stable
releases that would move `latest` backwards. An existing version is skipped only
when its bytes match; the workflow still verifies its dist-tag. npm versions are
immutable. If a version or dist-tag cannot be confirmed after publishing, inspect
the registry before retrying. A dist-tag repair is a separate maintainer action;
the trusted publisher does not need dist-tag-management permission.

## License

MIT. See [LICENSE](LICENSE).
