/** Sequence matching shared by Markdown saving and edit review. */

/** Edit scripts longer than this are not searched; the unmatched middle counts as replaced. */
const MAX_EDITS = 1500;

/**
 * Longest common subsequence as index pairs `[a, b]`, ascending (Myers' O(ND)
 * algorithm after trimming the common prefix and suffix).
 */
export function matchSequences<T>(a: readonly T[], b: readonly T[]): Array<[number, number]> {
    const matches: Array<[number, number]> = [];
    let start = 0;
    while (start < a.length && start < b.length && a[start] === b[start]) {
        matches.push([start, start]);
        start++;
    }
    let endA = a.length;
    let endB = b.length;
    const suffix: Array<[number, number]> = [];
    while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
        suffix.push([--endA, --endB]);
    }

    const n = endA - start;
    const m = endB - start;
    if (n > 0 && m > 0) {
        const limit = Math.min(n + m, MAX_EDITS);
        const offset = limit + 1;
        const v = new Int32Array(2 * limit + 3);
        const trace: Int32Array[] = [];
        let found = -1;
        for (let d = 0; d <= limit && found < 0; d++) {
            // Only diagonals -d-1..d+1 can be read back at step d.
            trace.push(v.slice(offset - d - 1, offset + d + 2));
            for (let k = -d; k <= d; k += 2) {
                let x = k === -d || (k !== d && v[offset + k - 1] < v[offset + k + 1])
                    ? v[offset + k + 1]
                    : v[offset + k - 1] + 1;
                while (x < n && x - k < m && a[start + x] === b[start + x - k]) x++;
                v[offset + k] = x;
                if (x >= n && x - k >= m) {
                    found = d;
                    break;
                }
            }
        }
        if (found >= 0) {
            const middle: Array<[number, number]> = [];
            let x = n;
            let y = m;
            for (let d = found; d >= 0; d--) {
                const saved = trace[d];
                const at = (k: number) => saved[k + d + 1];
                const k = x - y;
                const prevK = k === -d || (k !== d && at(k - 1) < at(k + 1)) ? k + 1 : k - 1;
                const prevX = d === 0 ? 0 : at(prevK);
                const prevY = d === 0 ? 0 : prevX - prevK;
                while (x > prevX && y > prevY) middle.push([start + --x, start + --y]);
                x = prevX;
                y = prevY;
            }
            matches.push(...middle.reverse());
        }
    }
    return matches.concat(suffix.reverse());
}

/** Line breaks, runs of blanks, words, and single symbols; joining them gives the text back. */
function tokenize(text: string): string[] {
    return text.match(/\n|[^\S\n]+|[\p{L}\p{N}]+|[^\s\p{L}\p{N}]/gu) ?? [];
}

/**
 * Apply the edits that turned `base` into `edited` to `source`, which is another
 * spelling of `base`. Source text that `base` does not show, such as an HTML
 * tag, stays. An insertion right next to such text could go on either side of
 * it: `insertAfter` picks the far side.
 */
export function mergeEdits(source: string, base: string, edited: string, insertAfter = false): string {
    const s = tokenize(source);
    const b = tokenize(base);
    const e = tokenize(edited);
    // How wide a gap is, is spelling: `*   item` and `* item` line up.
    const spelled = (token: string) => (/^[^\S\n]/.test(token) ? ' ' : token);
    const toSource = new Map(matchSequences(b.map(spelled), s.map(spelled)));

    const removed = new Set<number>();
    /** Text to put before the source token at an index. */
    const inserted = new Map<number, string>();
    let bDone = 0;
    let eDone = 0;
    const apply = (bEnd: number, eEnd: number) => {
        const replacedAt: number[] = [];
        for (let i = bDone; i < bEnd; i++) {
            const at = toSource.get(i);
            if (at !== undefined) replacedAt.push(at);
        }
        replacedAt.forEach((at) => removed.add(at));
        if (eEnd === eDone) return;
        // Where the replaced text stood; for a pure insertion, beside the nearest token both texts have.
        let at = replacedAt[0];
        for (let i = bDone - 1; at === undefined && i >= 0 && !insertAfter; i--) {
            const before = toSource.get(i);
            if (before !== undefined) at = before + 1;
        }
        for (let i = bEnd; at === undefined && i < b.length; i++) at = toSource.get(i)!;
        at ??= insertAfter ? s.length : 0;
        inserted.set(at, (inserted.get(at) ?? '') + e.slice(eDone, eEnd).join(''));
    };
    for (const [bAt, eAt] of matchSequences(b, e)) {
        apply(bAt, eAt);
        bDone = bAt + 1;
        eDone = eAt + 1;
    }
    apply(b.length, e.length);

    let out = '';
    for (let i = 0; i <= s.length; i++) {
        out += inserted.get(i) ?? '';
        if (i < s.length && !removed.has(i)) out += s[i];
    }
    return out;
}

/** Share of words two texts have in common, 0..1. */
export function wordSimilarity(a: string, b: string): number {
    const words = (text: string) => text.match(/[\p{L}\p{N}]+/gu) ?? [];
    const left = words(a);
    const right = words(b);
    if (left.length + right.length === 0) return 1;
    const counts = new Map<string, number>();
    for (const word of left) counts.set(word, (counts.get(word) ?? 0) + 1);
    let shared = 0;
    for (const word of right) {
        const count = counts.get(word) ?? 0;
        if (count > 0) {
            shared++;
            counts.set(word, count - 1);
        }
    }
    return (2 * shared) / (left.length + right.length);
}
