/**
 * EditReview — review a programmatic change (for example, one an assistant made)
 * edit by edit.
 *
 * `startEditReview(previous)` compares an earlier version of the document with
 * the current one and marks each difference: added words as `edit-diff-added`,
 * removed text as `edit-diff-removed` / `edit-diff-deleted-block`, blocks whose
 * formatting changed as `edit-review-changed`. Every edit carries a Keep and a
 * Discard button (`edit-review-controls`). Keeping one only drops its marks;
 * discarding one puts the earlier content back as a normal, undoable change.
 *
 * Edits follow the document while the user types. The package ships no CSS.
 */

import { Extension, type Editor } from '@tiptap/core';
import type { Fragment, Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, type EditorState, type Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';
import { createDeletedBlock, INLINE_DELETE_THRESHOLD } from '../edit-diff/EditDiffDecoration.js';
import { wordDiff } from '../edit-diff/wordDiff.js';
import { diffDocuments, withoutMarks, type DocumentEdit } from './diffDocuments.js';

export interface ReviewedEdit extends DocumentEdit {
    id: string;
}

export interface EditReviewOptions {
    /** Marks that are not part of the content, such as comments; differences in them are not edits. */
    ignoreMarks: string[];
    keepLabel: string;
    discardLabel: string;
    /** Called when the list of open edits changes. */
    onEditsChange: (edits: readonly ReviewedEdit[], editor: Editor) => void;
}

interface EditReviewState {
    edits: ReviewedEdit[];
    decorations: DecorationSet;
}

type EditReviewMeta = { edits: ReviewedEdit[] };

export const editReviewPluginKey = new PluginKey<EditReviewState>('editReview');

declare module '@tiptap/core' {
    interface Commands<ReturnType> {
        editReview: {
            /** Mark what changed since `previous`, a document of the same schema. Replaces a running review. */
            startEditReview: (previous: ProseMirrorNode) => ReturnType;
            /** Accept one edit. */
            keepEdit: (id: string) => ReturnType;
            /** Put back what stood there before one edit. */
            discardEdit: (id: string) => ReturnType;
            /** Accept every open edit and end the review. */
            keepAllEdits: () => ReturnType;
            /** Undo every open edit and end the review. */
            discardAllEdits: () => ReturnType;
            /** Select an edit and scroll to it. */
            focusEdit: (id: string) => ReturnType;
        };
    }
}

/** The edits still open, in document order. */
export function getReviewedEdits(state: EditorState): readonly ReviewedEdit[] {
    return editReviewPluginKey.getState(state)?.edits ?? [];
}

function discard(tr: Transaction, edits: readonly ReviewedEdit[]): void {
    // Last first, so the positions of the others stay valid.
    for (const edit of [...edits].reverse()) {
        if (edit.before.size > 0) tr.replaceWith(edit.from, edit.to, edit.before);
        else tr.delete(edit.from, edit.to);
    }
}

/**
 * The document as it would be with every open edit discarded. Pass it to
 * `startEditReview` when more changes arrive during a review, so that the new
 * review covers both.
 */
export function getEditReviewBase(state: EditorState): ProseMirrorNode {
    const tr = state.tr;
    discard(tr, getReviewedEdits(state));
    return tr.doc;
}

function plainText(fragment: Fragment): string {
    const blocks: string[] = [];
    fragment.forEach((node) => blocks.push(node.textBetween(0, node.content.size, '\n', ' ') || node.textContent));
    return blocks.join('\n');
}

function removedWidget(pos: number, text: string, key: string): Decoration {
    return Decoration.widget(pos, () => {
        if (text.length > INLINE_DELETE_THRESHOLD) return createDeletedBlock(text, key);
        const ghost = document.createElement('span');
        ghost.className = 'edit-diff-removed';
        ghost.textContent = text;
        return ghost;
    }, { side: -1, key });
}

/** Word-level marks for one text block that was edited in place, or null when only its formatting changed. */
function textDecorations(edit: ReviewedEdit, before: ProseMirrorNode, after: ProseMirrorNode): Decoration[] | null {
    // One character per inline node, so text offsets are document offsets.
    const text = (node: ProseMirrorNode) => node.textBetween(0, node.content.size, undefined, '\uFFFC');
    const oldText = text(before);
    const newText = text(after);
    if (oldText === newText) return null;
    const decorations: Decoration[] = [];
    let pos = edit.from + 1;
    wordDiff(oldText, newText).forEach((chunk, i) => {
        if (chunk.type === 'remove') {
            decorations.push(removedWidget(pos, chunk.text, `edit-removed-${edit.id}-${i}`));
            return;
        }
        if (chunk.type === 'add') {
            decorations.push(Decoration.inline(pos, pos + chunk.text.length, { class: 'edit-diff-added' }));
        }
        pos += chunk.text.length;
    });
    return decorations;
}

export const EditReview = Extension.create<EditReviewOptions>({
    name: 'editReview',

    addOptions() {
        return {
            ignoreMarks: ['comment'],
            keepLabel: 'Keep',
            discardLabel: 'Discard',
            onEditsChange: () => {},
        };
    },

    addCommands() {
        const setEdits = (tr: Transaction, edits: ReviewedEdit[]) =>
            tr.setMeta(editReviewPluginKey, { edits } satisfies EditReviewMeta);
        const find = (state: EditorState, id: string) => getReviewedEdits(state).find((edit) => edit.id === id);
        /** Remaining edits at their positions after `tr`. */
        const others = (state: EditorState, tr: Transaction, id: string) => getReviewedEdits(state)
            .filter((edit) => edit.id !== id)
            .map((edit) => mapEdit(edit, tr))
            .filter((edit): edit is ReviewedEdit => edit !== null);

        return {
            startEditReview: (previous) => ({ tr, dispatch }) => {
                const { ignoreMarks } = this.options;
                const edits = diffDocuments(withoutMarks(previous, ignoreMarks), withoutMarks(tr.doc, ignoreMarks));
                const batch = nextBatch++;
                if (dispatch) setEdits(tr, edits.map((edit, i) => ({ ...edit, id: `${batch}-${i}` })));
                return edits.length > 0;
            },
            keepEdit: (id) => ({ state, tr, dispatch }) => {
                if (!find(state, id)) return false;
                if (dispatch) setEdits(tr, others(state, tr, id));
                return true;
            },
            discardEdit: (id) => ({ state, tr, dispatch }) => {
                const edit = find(state, id);
                if (!edit) return false;
                if (dispatch) {
                    discard(tr, [edit]);
                    setEdits(tr, others(state, tr, id));
                }
                return true;
            },
            keepAllEdits: () => ({ state, tr, dispatch }) => {
                if (getReviewedEdits(state).length === 0) return false;
                if (dispatch) setEdits(tr, []);
                return true;
            },
            discardAllEdits: () => ({ state, tr, dispatch }) => {
                const edits = getReviewedEdits(state);
                if (edits.length === 0) return false;
                if (dispatch) {
                    discard(tr, edits);
                    setEdits(tr, []);
                }
                return true;
            },
            focusEdit: (id) => ({ state, chain }) => {
                const edit = find(state, id);
                if (!edit) return false;
                return chain().setTextSelection(edit.from).scrollIntoView().run();
            },
        };
    },

    addProseMirrorPlugins() {
        const { editor, options } = this;

        const controls = (edit: ReviewedEdit) => (view: EditorView) => {
            const bar = document.createElement('span');
            bar.className = 'edit-review-controls';
            bar.contentEditable = 'false';
            bar.dataset.editId = edit.id;
            if (!view.editable) return bar;
            const button = (label: string, action: string, run: () => void) => {
                const el = document.createElement('button');
                el.type = 'button';
                el.className = `edit-review-${action}`;
                el.textContent = label;
                el.setAttribute('aria-label', `${label} this edit`);
                el.addEventListener('mousedown', (event) => event.preventDefault());
                el.addEventListener('click', run);
                bar.append(el);
            };
            button(options.keepLabel, 'keep', () => editor.commands.keepEdit(edit.id));
            button(options.discardLabel, 'discard', () => editor.commands.discardEdit(edit.id));
            return bar;
        };

        const decorate = (edits: readonly ReviewedEdit[], doc: ProseMirrorNode): DecorationSet => {
            const decorations: Decoration[] = [];
            for (const edit of edits) {
                decorations.push(Decoration.widget(edit.from, controls(edit), {
                    side: -2,
                    key: `edit-controls-${edit.id}`,
                    ignoreSelection: true,
                    stopEvent: () => true,
                }));
                const after: Array<{ node: ProseMirrorNode; pos: number }> = [];
                doc.nodesBetween(edit.from, edit.to, (node, pos) => {
                    if (pos < edit.from) return true;
                    after.push({ node, pos });
                    return false;
                });
                const before = edit.before.childCount === 1 ? edit.before.child(0) : null;
                const single = after.length === 1 ? after[0].node : null;
                if (before?.isTextblock && single?.isTextblock && before.type === single.type) {
                    const words = textDecorations(edit, before, single);
                    if (words) decorations.push(...words);
                    else decorations.push(Decoration.node(edit.from, edit.to, { class: 'edit-review-changed' }));
                    continue;
                }
                if (edit.before.size > 0) {
                    decorations.push(removedWidget(edit.from, plainText(edit.before), `edit-removed-${edit.id}`));
                }
                for (const { node, pos } of after) {
                    decorations.push(Decoration.node(pos, pos + node.nodeSize, { class: 'edit-review-added-block' }));
                }
            }
            return DecorationSet.create(doc, decorations);
        };

        return [
            new Plugin<EditReviewState>({
                key: editReviewPluginKey,
                state: {
                    init: () => ({ edits: [], decorations: DecorationSet.empty }),
                    apply(tr, value, _oldState, newState) {
                        const meta = tr.getMeta(editReviewPluginKey) as EditReviewMeta | undefined;
                        if (meta) return { edits: meta.edits, decorations: decorate(meta.edits, newState.doc) };
                        if (!tr.docChanged || value.edits.length === 0) return value;
                        const edits = value.edits
                            .map((edit) => mapEdit(edit, tr))
                            .filter((edit): edit is ReviewedEdit => edit !== null);
                        return {
                            edits,
                            decorations: edits.length === value.edits.length
                                ? value.decorations.map(tr.mapping, tr.doc)
                                : decorate(edits, newState.doc),
                        };
                    },
                },
                props: {
                    decorations: (state) => editReviewPluginKey.getState(state)?.decorations,
                },
                view: () => ({
                    update(view, previous) {
                        const edits = getReviewedEdits(view.state);
                        const old = getReviewedEdits(previous);
                        const same = edits.length === old.length && edits.every((edit, i) => edit.id === old[i].id);
                        if (!same) options.onEditsChange(edits, editor);
                    },
                }),
            }),
        ];
    },
});

let nextBatch = 1;

/** The edit after `tr`, or null when the content it covered is gone. */
function mapEdit(edit: ReviewedEdit, tr: Transaction): ReviewedEdit | null {
    const start = tr.mapping.mapResult(edit.from, edit.from === edit.to ? -1 : 1);
    if (edit.from === edit.to) return start.deletedAcross ? null : { ...edit, from: start.pos, to: start.pos };
    const to = tr.mapping.map(edit.to, -1);
    if (to <= start.pos) return null;
    // The range must still hold whole sibling nodes, or putting the old ones back would not fit.
    const $from = tr.doc.resolve(start.pos);
    const $to = tr.doc.resolve(to);
    if (!$from.sameParent($to) || $from.parent.inlineContent) return null;
    return { ...edit, from: start.pos, to };
}
