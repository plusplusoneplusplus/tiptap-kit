/**
 * MarkdownDocument — saves an edited document without rewriting the Markdown
 * the user did not touch.
 *
 * Markdown → editor → Markdown is lossy: list markers, escapes, reference
 * links, footnotes, HTML comments and unknown tags have no place in the editor
 * schema. So a save keeps the original text and changes only what was edited:
 *
 * 1. The source is split into top-level blocks, each mapped to the editor
 *    elements it produced.
 * 2. Elements that are unchanged keep their source text, byte for byte. Text
 *    that produced no element (comments, link definitions) stays between them.
 * 3. An edited block is serialized, and the edit is merged into its source text.
 *    The merge is used only if it reads back as exactly the edited block.
 * 4. The whole result must read back as the edited document. Otherwise a
 *    plainer version is tried, ending with ordinary serialization.
 */

import { mergeEdits, matchSequences, wordSimilarity } from '../internal/sequenceDiff.js';
import { detectMarkdownStyle, type MarkdownStyle } from './markdownStyle.js';

export interface MarkdownDocumentOptions {
    /**
     * Give `html` the shape the editor gives it: parse it with the editor's
     * schema and render it back (`createHtmlNormalizer(editor)` from `/html`).
     */
    normalizeHtml: (html: string) => string;
    /**
     * Earlier Markdown of the same document. A block put back from it, for
     * example by discarding an edit, gets its earlier source text back too.
     */
    previousVersions?: readonly string[];
}

export interface MarkdownDocument {
    /** HTML for `editor.commands.setContent()`; the same as `markdownToHtml(markdown)`. */
    readonly html: string;
    /** `editor.getHTML()` → Markdown, keeping the source text of everything that was not edited. */
    toMarkdown(html: string): string;
}

/** What the codec lends to a document. */
export interface MarkdownDocumentHost {
    /** Full Markdown → HTML conversion with the innermost step replaced. */
    toHtml(markdown: string, renderBody: (body: string) => string): string;
    /** Full HTML → Markdown conversion with the innermost step replaced. */
    toMarkdown(html: string, serializeBody: (html: string) => string): string;
    /** Top-level blocks of a body: `raw` source and rendered HTML. */
    renderBlocks(body: string): Array<{ raw: string; html: string; type: string }>;
    /** Plain serialization of an HTML fragment, without a trailing newline. */
    serialize(html: string, style: MarkdownStyle): string;
}

/** Source text `start..end` that produced the base elements `from..to`. */
interface Segment {
    start: number;
    end: number;
    from: number;
    to: number;
}

interface Source {
    body: string;
    /** Normalized top-level elements of the untouched document. */
    base: string[];
    segments: Segment[];
    /** Link definitions, needed to parse a block on its own. */
    definitions: string;
    style: MarkdownStyle;
}

type Piece =
    | { kind: 'kept'; segment: number }
    | { kind: 'edited'; segment: number; html: string[] }
    | { kind: 'new'; html: string };

const BLOCK_SEPARATOR = '<!--tiptap-kit:block-->';
const EMPTY_PARAGRAPH = /^<p>\s*<\/p>$/i;
/** Below this, an edited block counts as new text rather than an edit of the old block. */
const MIN_SIMILARITY = 0.3;
/** Changed runs larger than this are paired in order instead of by similarity. */
const MAX_PAIRING_CELLS = 10_000;

function topLevelElements(html: string): string[] {
    const { body } = new DOMParser().parseFromString(html, 'text/html');
    return Array.from(body.children, (el) => el.outerHTML);
}

export function openMarkdownDocument(
    host: MarkdownDocumentHost,
    markdown: string,
    { normalizeHtml, previousVersions = [] }: MarkdownDocumentOptions,
): MarkdownDocument {
    const bom = markdown.startsWith('\uFEFF') ? '\uFEFF' : '';
    const crlf = (markdown.match(/\r\n/g)?.length ?? 0) * 2 > (markdown.match(/\n/g)?.length ?? 0);
    const text = markdown.slice(bom.length).replace(/\r\n?/g, '\n');
    const renderBody = (body: string) => host.renderBlocks(body).map((block) => block.html).join('');
    const html = text ? host.toHtml(text, renderBody) : '';

    /** Elements of rendered HTML as a save sees them: through the editor, then the codec extensions. */
    const savedElements = (rendered: string) => {
        let body = normalizeHtml(rendered);
        host.toMarkdown(body, (html) => {
            body = html;
            return '';
        });
        return topLevelElements(body);
    };
    const elementsOf = (source: string) => savedElements(host.toHtml(source, renderBody));
    const serializeAll = (elements: string[], style: MarkdownStyle) =>
        elements.map((el) => host.serialize(el, style)).join('\n\n');

    // Built on the first save: opening a document to read it costs nothing extra.
    let cached: Source | null | undefined;
    let unchanged: string | undefined;
    /** Source text of blocks in `previousVersions`, by how they serialize. */
    let earlier: Map<string, string> | undefined;

    function earlierText(elements: string[], style: MarkdownStyle): string | undefined {
        if (!earlier) {
            earlier = new Map();
            for (const version of previousVersions) {
                const source = readSource(version.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n'));
                for (const { start, end, from, to } of source?.segments ?? []) {
                    const key = serializeAll(source!.base.slice(from, to), style);
                    if (!earlier.has(key)) earlier.set(key, source!.body.slice(start, end));
                }
            }
        }
        return earlier.get(serializeAll(elements, style));
    }

    function readSource(text: string): Source | null {
        let body: string | undefined;
        let bodies = 0;
        let blocks: ReturnType<MarkdownDocumentHost['renderBlocks']> = [];
        const split = host.toHtml(text, (md) => {
            bodies++;
            body = md;
            blocks = host.renderBlocks(md);
            return blocks.map((block) => block.html).join(BLOCK_SEPARATOR);
        }).split(BLOCK_SEPARATOR);
        if (bodies !== 1 || body === undefined || blocks.length === 0 || split.length !== blocks.length) return null;
        if (blocks.map((block) => block.raw).join('') !== body) return null;

        const style = detectMarkdownStyle(body);
        const key = (el: string) => host.serialize(el, style);
        const base = elementsOf(text);
        const perBlock = split.map((blockHtml) => {
            const elements = savedElements(blockHtml);
            // A schema never yields an empty document, so nothing comes back as one empty paragraph.
            const isNothing = elements.length === 1 && EMPTY_PARAGRAPH.test(elements[0])
                && !EMPTY_PARAGRAPH.test(blockHtml.trim());
            return isNothing ? [] : elements;
        });

        // Match the blocks' own elements to the document's. They differ where
        // blocks interact, e.g. an HTML tag opened in one and closed in another.
        const matched = new Map(matchSequences(perBlock.flat().map(key), base.map(key)));
        const segments: Segment[] = [];
        let flat = 0;
        let offset = 0;
        let baseDone = 0;
        let pending: { start: number; end: number } | null = null;
        const closePending = (baseEnd: number) => {
            if (baseEnd > baseDone) {
                if (pending) segments.push({ ...pending, from: baseDone, to: baseEnd });
                else if (segments.length > 0) segments[segments.length - 1].to = baseEnd;
                else return false;
            }
            pending = null;
            baseDone = baseEnd;
            return true;
        };
        for (let i = 0; i < blocks.length; i++) {
            const start = offset;
            offset += blocks[i].raw.length;
            const count = perBlock[i].length;
            const indexes = Array.from({ length: count }, (_, n) => matched.get(flat + n));
            flat += count;
            if (count === 0) continue;
            const from = indexes[0];
            const clean = from !== undefined && indexes.every((index, n) => index === from + n);
            if (!clean) {
                pending = { start: (pending as { start: number } | null)?.start ?? start, end: offset };
                continue;
            }
            if (!closePending(from)) return null;
            segments.push({ start, end: offset, from, to: from + count });
            baseDone = from + count;
        }
        if (!closePending(base.length)) return null;

        // Blank lines around a block belong to the gap between blocks.
        for (const segment of segments) {
            const raw = body.slice(segment.start, segment.end);
            segment.start += /^\n*/.exec(raw)![0].length;
            segment.end -= /\s*$/.exec(raw.trimStart() === '' ? '' : raw)![0].length;
        }
        return {
            body,
            base,
            segments,
            definitions: blocks.filter((block) => block.type === 'def').map((block) => block.raw.trim()).join('\n'),
            style,
        };
    }

    /** Decide, block by block, what stays, what was edited and what is new. */
    function planPieces(source: Source, edited: string[]): Piece[] {
        const { base, segments, style } = source;
        const key = (el: string) => host.serialize(el, style);
        const matched = new Map(matchSequences(base, edited));
        // Elements that differ only in what is never saved (comment marks) are unchanged too.
        let b = 0;
        let e = 0;
        for (const [nextB, nextE] of [...matched, [base.length, edited.length] as [number, number]]) {
            if (nextB > b && nextE > e) {
                const pairs = matchSequences(base.slice(b, nextB).map(key), edited.slice(e, nextE).map(key));
                for (const [i, j] of pairs) matched.set(b + i, e + j);
            }
            b = nextB + 1;
            e = nextE + 1;
        }

        const pieces: Piece[] = [];
        let runStart = 0;
        let editedDone = 0;
        const flushRun = (segmentEnd: number, editedEnd: number) => {
            pieces.push(...pairRun(source, runStart, segmentEnd, edited.slice(editedDone, editedEnd)));
        };
        segments.forEach((segment, i) => {
            const from = matched.get(segment.from);
            if (from === undefined || from < editedDone) return;
            for (let n = segment.from; n < segment.to; n++) {
                if (matched.get(n) !== from + n - segment.from) return;
            }
            flushRun(i, from);
            pieces.push({ kind: 'kept', segment: i });
            runStart = i + 1;
            editedDone = from + segment.to - segment.from;
        });
        flushRun(segments.length, edited.length);
        return pieces;
    }

    /** Pair the blocks of a changed run with the elements that replaced them, by similarity. */
    function pairRun(source: Source, segFrom: number, segTo: number, edited: string[]): Piece[] {
        const segs = source.segments.slice(segFrom, segTo);
        const rows = segs.length;
        const cols = edited.length;
        if (cols === 0) return [];
        if (rows === 0) return edited.map((el) => ({ kind: 'new', html: el }));

        const sameShape = segs.reduce((sum, seg) => sum + seg.to - seg.from, 0) === cols;
        if (rows === 1 && sameShape) return [{ kind: 'edited', segment: segFrom, html: edited }];
        if (rows * cols > MAX_PAIRING_CELLS) {
            return edited.map((el, i) => (i < rows && sameShape && segs[i].to - segs[i].from === 1
                ? { kind: 'edited', segment: segFrom + i, html: [el] }
                : { kind: 'new', html: el }));
        }

        const baseText = segs.map((seg) => serializeAll(source.base.slice(seg.from, seg.to), source.style));
        const editedText = edited.map((el) => host.serialize(el, source.style));
        const best = Array.from({ length: rows + 1 }, () => new Array<number>(cols + 1).fill(0));
        const take = Array.from({ length: rows + 1 }, () => new Array<number>(cols + 1).fill(0));
        for (let i = rows - 1; i >= 0; i--) {
            const size = segs[i].to - segs[i].from;
            for (let j = cols - 1; j >= 0; j--) {
                best[i][j] = Math.max(best[i + 1][j], best[i][j + 1]);
                take[i][j] = best[i + 1][j] >= best[i][j + 1] ? -1 : 0;
                for (let n = Math.max(1, size - 1); n <= size + (size > 1 ? 1 : 0) && j + n <= cols; n++) {
                    const score = wordSimilarity(baseText[i], editedText.slice(j, j + n).join('\n\n'));
                    if (score >= MIN_SIMILARITY && score + best[i + 1][j + n] > best[i][j]) {
                        best[i][j] = score + best[i + 1][j + n];
                        take[i][j] = n;
                    }
                }
            }
        }
        const pieces: Piece[] = [];
        let i = 0;
        let j = 0;
        while (j < cols) {
            const n = i < rows ? take[i][j] : 0;
            if (n > 0) {
                pieces.push({ kind: 'edited', segment: segFrom + i, html: edited.slice(j, j + n) });
                i++;
                j += n;
            } else if (n < 0) i++;
            else pieces.push({ kind: 'new', html: edited[j++] });
        }
        return pieces;
    }

    /** Merge the edit into the block's own source, or serialize it if that reads back differently. */
    function editBlock(source: Source, index: number, edited: string[]): string {
        const segment = source.segments[index];
        const raw = source.body.slice(segment.start, segment.end);
        const style = detectMarkdownStyle(raw, source.style);
        const after = serializeAll(edited, style);
        const before = serializeAll(source.base.slice(segment.from, segment.to), style);
        const context = source.definitions ? `\n\n${source.definitions}` : '';
        for (const insertAfter of [false, true]) {
            const merged = mergeEdits(raw, before, after, insertAfter);
            if (merged === after || serializeAll(elementsOf(merged + context), style) === after) return merged;
        }
        return after;
    }

    function join(source: Source, pieces: Piece[], textOf: (piece: Piece) => string, widen: boolean): string {
        const { body, segments } = source;
        /** Text between segment `i - 1` and segment `i`. */
        const gap = (i: number) =>
            body.slice(i === 0 ? 0 : segments[i - 1].end, i === segments.length ? body.length : segments[i].start);
        let out = '';
        let next = 0;
        let previousKept = true;
        pieces.forEach((piece, i) => {
            if (piece.kind === 'new') {
                out += (i === 0 ? '' : '\n\n') + textOf(piece);
                previousKept = false;
                return;
            }
            // Gaps around removed blocks go too, except for text the editor never showed.
            const removed = piece.segment > next;
            const parts = Array.from({ length: piece.segment - next + 1 }, (_, n) => gap(next + n));
            let between = removed ? parts.map((part) => part.trim()).filter(Boolean).join('\n\n') : parts[0];
            const needsBlankLine = removed || !previousKept || (widen && piece.kind !== 'kept');
            if (i > 0 && needsBlankLine && (removed || !/\n[^\S\n]*\n/.test(between))) {
                between = between.trim() ? `\n\n${between.trim()}\n\n` : '\n\n';
            } else if (i === 0 && between.trim() && removed) between += '\n\n';
            out += between + textOf(piece);
            next = piece.segment + 1;
            previousKept = piece.kind === 'kept';
        });
        const rest = Array.from({ length: segments.length - next + 1 }, (_, n) => gap(next + n));
        const tail = rest.filter((part, n) => n === rest.length - 1 || part.trim() !== '').join('');
        return out + tail;
    }

    function serializeBody(source: Source, bodyHtml: string): string {
        const edited = topLevelElements(bodyHtml);
        const { base, style } = source;
        // The editor keeps an empty line after a closing list, table or code block; it is not content.
        const last = edited.length - 1;
        if (last > 0 && EMPTY_PARAGRAPH.test(edited[last]) && !/^<p[\s>]/i.test(edited[last - 1])
            && !EMPTY_PARAGRAPH.test(base[base.length - 1] ?? '')) {
            edited.pop();
        }
        const pieces = planPieces(source, edited);
        if (pieces.length === source.segments.length && pieces.every((piece) => piece.kind === 'kept')) {
            return source.body;
        }

        const plain = (piece: Piece): string => {
            if (piece.kind === 'kept') {
                const { start, end } = source.segments[piece.segment];
                return source.body.slice(start, end);
            }
            return piece.kind === 'new'
                ? host.serialize(piece.html, style)
                : serializeAll(piece.html, detectMarkdownStyle(plain({ kind: 'kept', segment: piece.segment }), style));
        };
        const texts = new Map(pieces.map((piece) => [
            piece,
            (piece.kind === 'kept' ? undefined : earlierText([piece.html].flat(), style))
                ?? (piece.kind === 'edited' ? editBlock(source, piece.segment, piece.html) : plain(piece)),
        ]));
        const mergedText = (piece: Piece) => texts.get(piece)!;

        const wanted = serializeAll(edited, style);
        const readsBack = (body: string) => serializeAll(elementsOf(body), style) === wanted;
        const merged = join(source, pieces, mergedText, false);
        const attempts = [
            () => merged,
            () => join(source, pieces, mergedText, true),
            () => join(source, pieces, plain, true),
            () => `${wanted}\n`,
        ];
        for (const attempt of attempts) {
            const body = attempt();
            if (readsBack(body)) return body;
        }
        // Not even plain serialization reads back, so the check says nothing about the merge.
        return merged;
    }

    return {
        html,
        toMarkdown(editedHtml) {
            const save = (value: string) => {
                if (cached === undefined) cached = readSource(text);
                const source = cached;
                return host.toMarkdown(value, (bodyHtml) =>
                    source ? serializeBody(source, bodyHtml) : `${serializeAll(topLevelElements(bodyHtml), detectMarkdownStyle(text))}\n`);
            };
            if (!editedHtml || EMPTY_PARAGRAPH.test(editedHtml.trim())) return text.trim() === '' ? markdown : '';
            const saved = save(editedHtml);
            unchanged ??= html ? save(normalizeHtml(html)) : '';
            if (html && saved === unchanged) return markdown;
            return bom + (crlf ? saved.replace(/\n/g, '\r\n') : saved);
        },
    };
}
