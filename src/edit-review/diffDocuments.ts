/** Structural diff between two versions of a document, as edits that can be undone one by one. */

import { Fragment, type Node as ProseMirrorNode } from '@tiptap/pm/model';
import { matchSequences, wordSimilarity } from '../internal/sequenceDiff.js';

export interface DocumentEdit {
    /** Range of whole nodes in the new document; empty when content was only removed. */
    from: number;
    to: number;
    /** What stood there before; empty when content was only added. */
    before: Fragment;
}

/** Below this share of common words, a block was replaced rather than edited. */
const MIN_SIMILARITY = 0.3;
/** Changed runs larger than this are treated as one edit instead of being paired up. */
const MAX_PAIRING_CELLS = 10_000;

/** A copy without the named marks. Marks take no space, so positions stay valid. */
export function withoutMarks(node: ProseMirrorNode, names: readonly string[]): ProseMirrorNode {
    if (names.length === 0) return node;
    const own = node.marks.filter((mark) => !names.includes(mark.type.name));
    if (node.isLeaf) return own.length === node.marks.length ? node : node.mark(own);
    const children: ProseMirrorNode[] = [];
    node.forEach((child) => children.push(withoutMarks(child, names)));
    return node.type.create(node.attrs, Fragment.fromArray(children), own);
}

function childrenOf(node: ProseMirrorNode): ProseMirrorNode[] {
    return Array.from({ length: node.childCount }, (_, i) => node.child(i));
}

/** Whether edits inside the two nodes can be shown separately. */
function canDescend(before: ProseMirrorNode, after: ProseMirrorNode): boolean {
    if (before.isTextblock || before.isLeaf || !before.sameMarkup(after)) return false;
    // A row or column cannot be put back on its own without breaking the table's shape.
    if (before.type.spec.tableRole === 'table' || before.type.spec.tableRole === 'row') {
        return before.childCount === after.childCount;
    }
    return true;
}

/** Pairs `[before, after]` of blocks that are versions of each other, in order. */
function pairBlocks(before: ProseMirrorNode[], after: ProseMirrorNode[]): Array<[number, number]> {
    const rows = before.length;
    const cols = after.length;
    if (rows === 0 || cols === 0 || rows * cols > MAX_PAIRING_CELLS) return [];
    const structural = before[0].type.spec.tableRole === 'row' || /cell/.test(before[0].type.spec.tableRole ?? '');
    if (structural && rows === cols) return before.map((_, i) => [i, i]);

    // Blocks are separated, or the words of neighboring cells and items would run together.
    const text = (node: ProseMirrorNode) => node.textBetween(0, node.content.size, ' ', ' ');
    const oldText = before.map(text);
    const newText = after.map(text);
    const score = (i: number, j: number) => {
        if (before[i].type !== after[j].type) return 0;
        const similarity = wordSimilarity(oldText[i], newText[j]);
        return similarity >= MIN_SIMILARITY ? similarity : 0;
    };
    const best = Array.from({ length: rows + 1 }, () => new Array<number>(cols + 1).fill(0));
    const scores = before.map((_, i) => after.map((__, j) => score(i, j)));
    for (let i = rows - 1; i >= 0; i--) {
        for (let j = cols - 1; j >= 0; j--) {
            best[i][j] = Math.max(best[i + 1][j], best[i][j + 1], scores[i][j] && scores[i][j] + best[i + 1][j + 1]);
        }
    }
    const pairs: Array<[number, number]> = [];
    for (let i = 0, j = 0; i < rows && j < cols;) {
        if (scores[i][j] > 0 && best[i][j] === scores[i][j] + best[i + 1][j + 1]) pairs.push([i++, j++]);
        else if (best[i][j] === best[i + 1][j]) i++;
        else j++;
    }
    return pairs;
}

/** Edits that turned `before` into `after`, in document order. */
export function diffDocuments(before: ProseMirrorNode, after: ProseMirrorNode): DocumentEdit[] {
    const edits: DocumentEdit[] = [];

    /** `start` is the position of `after`'s first child. */
    const compare = (oldParent: ProseMirrorNode, newParent: ProseMirrorNode, start: number) => {
        const oldNodes = childrenOf(oldParent);
        const newNodes = childrenOf(newParent);
        const positions = [start];
        for (const node of newNodes) positions.push(positions[positions.length - 1] + node.nodeSize);

        // `matchSequences` compares by identity, so equal nodes share one key.
        const known: Array<{ node: ProseMirrorNode; key: number }> = [];
        const bySize = new Map<string, typeof known>();
        const keyOf = (node: ProseMirrorNode) => {
            const bucketKey = `${node.type.name} ${node.nodeSize} ${node.textContent.slice(0, 40)}`;
            const bucket = bySize.get(bucketKey) ?? [];
            bySize.set(bucketKey, bucket);
            let entry = bucket.find((candidate) => candidate.node.eq(node));
            if (!entry) {
                entry = { node, key: known.length };
                bucket.push(entry);
                known.push(entry);
            }
            return entry.key;
        };

        const replaced = (oldFrom: number, oldTo: number, newFrom: number, newTo: number) => {
            if (oldFrom === oldTo && newFrom === newTo) return;
            edits.push({
                from: positions[newFrom],
                to: positions[newTo],
                before: Fragment.fromArray(oldNodes.slice(oldFrom, oldTo)),
            });
        };
        const run = (oldFrom: number, oldTo: number, newFrom: number, newTo: number) => {
            let i = oldFrom;
            let j = newFrom;
            for (const [a, b] of pairBlocks(oldNodes.slice(oldFrom, oldTo), newNodes.slice(newFrom, newTo))) {
                replaced(i, oldFrom + a, j, newFrom + b);
                i = oldFrom + a;
                j = newFrom + b;
                if (canDescend(oldNodes[i], newNodes[j])) compare(oldNodes[i], newNodes[j], positions[j] + 1);
                else replaced(i, i + 1, j, j + 1);
                i++;
                j++;
            }
            replaced(i, oldTo, j, newTo);
        };

        let i = 0;
        let j = 0;
        for (const [a, b] of matchSequences(oldNodes.map(keyOf), newNodes.map(keyOf))) {
            run(i, a, j, b);
            i = a + 1;
            j = b + 1;
        }
        run(i, oldNodes.length, j, newNodes.length);
    };

    compare(before, after, 0);
    return edits;
}
