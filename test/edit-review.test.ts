import { afterEach, describe, expect, it, vi } from 'vitest';
import { Editor, createDocument } from '@tiptap/core';
import { StarterKit } from '@tiptap/starter-kit';
import { Table } from '@tiptap/extension-table';
import { TableCell } from '@tiptap/extension-table-cell';
import { TableHeader } from '@tiptap/extension-table-header';
import { TableRow } from '@tiptap/extension-table-row';
import { CommentExtension } from '../src/comment-mark/index.js';
import { EditReview, getEditReviewBase, getReviewedEdits, type ReviewedEdit } from '../src/edit-review/index.js';

const editors: Editor[] = [];
afterEach(() => editors.splice(0).forEach((editor) => editor.destroy()));

const extensions = [StarterKit.configure({ trailingNode: false }), Table, TableRow, TableCell, TableHeader, CommentExtension];

function review(before: string, after: string, onEditsChange?: (edits: readonly ReviewedEdit[]) => void) {
    const editor = new Editor({
        element: document.createElement('div'),
        extensions: [...extensions, EditReview.configure(onEditsChange ? { onEditsChange } : {})],
        content: after,
    });
    editors.push(editor);
    const previous = createDocument(before, editor.schema);
    editor.commands.startEditReview(previous);
    const ids = () => getReviewedEdits(editor.state).map((edit) => edit.id);
    return { editor, previous, ids };
}

const BEFORE = '<h1>Plan</h1><p>One quick brown fox.</p><ul><li><p>alpha item</p></li><li><p>beta item</p></li></ul><p>Remove me entirely.</p><p>Same end.</p>';
const AFTER = '<h1>Plan</h1><p>One slow brown fox.</p><ul><li><p>alpha item</p></li><li><p>beta item two</p></li><li><p>gamma</p></li></ul><p>Same end.</p><p>Added words here.</p>';

describe('EditReview', () => {
    it('finds one edit per changed block, inside lists too', () => {
        const { editor, ids } = review(BEFORE, AFTER);
        expect(ids()).toHaveLength(5);
        const html = editor.view.dom.innerHTML;
        expect(html).toContain('<span class="edit-diff-added">slow</span>');
        expect(html).toContain('<span class="edit-diff-removed ProseMirror-widget">quick</span>');
        expect(editor.view.dom.querySelectorAll('.edit-review-controls')).toHaveLength(5);
        expect(editor.getHTML()).toBe(AFTER);
    });

    it.each([0, 1, 2, 3, 4])('discards only edit %i, and keeping the rest changes nothing', (index) => {
        const { editor, ids } = review(BEFORE, AFTER);
        const parts: Array<[string, string]> = [
            ['slow', 'quick'],
            ['beta item two', 'beta item'],
            ['<li><p>gamma</p></li>', ''],
            ['</ul><p>Same', '</ul><p>Remove me entirely.</p><p>Same'],
            ['<p>Added words here.</p>', ''],
        ];
        expect(editor.commands.discardEdit(ids()[index])).toBe(true);
        const expected = AFTER.replace(...parts[index]);
        expect(editor.getHTML()).toBe(expected);
        expect(ids()).toHaveLength(4);
        editor.commands.keepAllEdits();
        expect(editor.getHTML()).toBe(expected);
        expect(editor.view.dom.querySelector('.edit-review-controls, [class*="edit-diff"]')).toBeNull();
    });

    it('gives the earlier document back when every edit is discarded, in any order', () => {
        const all = review(BEFORE, AFTER);
        expect(getEditReviewBase(all.editor.state).eq(all.previous)).toBe(true);
        all.editor.commands.discardAllEdits();
        expect(all.editor.getHTML()).toBe(BEFORE);
        for (const order of [[0, 0, 0, 0, 0], [4, 3, 2, 1, 0], [2, 0, 2, 1, 0]]) {
            const { editor, ids } = review(BEFORE, AFTER);
            for (const index of order) editor.commands.discardEdit(ids()[index]);
            expect(editor.getHTML()).toBe(BEFORE);
        }
    });

    it('discards from the button, and undo brings the edit back', () => {
        const { editor } = review(BEFORE, AFTER);
        editor.view.dom.querySelector<HTMLButtonElement>('.edit-review-discard')!.click();
        expect(editor.getHTML()).toContain('One quick brown fox.');
        editor.commands.undo();
        expect(editor.getHTML()).toBe(AFTER);
    });

    it('keeps edits in place while the user types elsewhere', () => {
        const { editor, ids } = review(BEFORE, AFTER);
        editor.commands.insertContentAt(1, 'My ');
        expect(ids()).toHaveLength(5);
        editor.commands.discardEdit(ids()[0]);
        expect(editor.getHTML()).toBe(AFTER.replace('Plan', 'My Plan').replace('slow', 'quick'));
        editor.commands.discardAllEdits();
        expect(editor.getHTML()).toBe(BEFORE.replace('Plan', 'My Plan'));
    });

    it('drops an edit whose block the user deleted', () => {
        const { editor, ids } = review(BEFORE, AFTER);
        const [first] = getReviewedEdits(editor.state);
        editor.commands.deleteRange({ from: first.from, to: first.to });
        expect(ids()).toHaveLength(4);
    });

    it('covers a second change that arrives during a review', () => {
        const { editor, ids } = review('<p>a one</p><p>b one</p>', '<p>a two</p><p>b one</p>');
        const base = getEditReviewBase(editor.state);
        editor.commands.setContent('<p>a two</p><p>b two</p>', { emitUpdate: false });
        editor.commands.startEditReview(base);
        expect(ids()).toHaveLength(2);
        editor.commands.discardAllEdits();
        expect(editor.getHTML()).toBe('<p>a one</p><p>b one</p>');
    });

    it('shows a complete rewrite and a formatting-only change', () => {
        const rewrite = review('<p>completely old text</p>', '<p>brand new words</p><p>and more</p>');
        expect(rewrite.ids()).toHaveLength(1);
        rewrite.editor.commands.discardAllEdits();
        expect(rewrite.editor.getHTML()).toBe('<p>completely old text</p>');
        const bold = review('<p>some words</p>', '<p>some <strong>words</strong></p>');
        expect(bold.editor.view.dom.querySelector('p.edit-review-changed')).not.toBeNull();
    });

    it('reviews table cells one by one and a reshaped table as a whole', () => {
        const table = (...rows: string[][]) =>
            `<table><tbody>${rows.map((row) => `<tr>${row.map((cell) => `<td><p>${cell}</p></td>`).join('')}</tr>`).join('')}</tbody></table>`;
        const cells = review(table(['a', 'b'], ['c', 'd']), table(['a', 'x'], ['y', 'd']));
        expect(cells.ids()).toHaveLength(2);
        cells.editor.commands.discardEdit(cells.ids()[0]);
        expect(cells.editor.getText()).toMatch(/a\s+b\s+y\s+d/);
        const reshaped = review(table(['a', 'b']), table(['a', 'b'], ['c', 'd']));
        expect(reshaped.ids()).toHaveLength(1);
        reshaped.editor.commands.discardAllEdits();
        expect(reshaped.editor.getText()).not.toContain('c');
    });

    it('does not count comment marks as edits', () => {
        const { ids } = review('<p>some words</p>', '<p>some <span data-comment-id="c1">words</span></p>');
        expect(ids()).toEqual([]);
    });

    it('reports the open edits and hides the buttons in a read-only editor', () => {
        const onEditsChange = vi.fn();
        const { editor } = review(BEFORE, AFTER, onEditsChange);
        expect(onEditsChange.mock.lastCall![0]).toHaveLength(5);
        editor.commands.keepAllEdits();
        expect(onEditsChange.mock.lastCall![0]).toHaveLength(0);
        editor.setEditable(false);
        editor.commands.startEditReview(createDocument(BEFORE, editor.schema));
        expect(editor.view.dom.querySelector('.edit-review-controls button')).toBeNull();
    });
});
