import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { Editor } from '@tiptap/core';
import { StarterKit } from '@tiptap/starter-kit';
import { TaskItem } from '@tiptap/extension-task-item';
import { TaskList } from '@tiptap/extension-task-list';
import { Table } from '@tiptap/extension-table';
import { TableCell } from '@tiptap/extension-table-cell';
import { TableHeader } from '@tiptap/extension-table-header';
import { TableRow } from '@tiptap/extension-table-row';
import { createHtmlNormalizer } from '../src/html/index.js';
import { createMarkdownCodec, type MarkdownCodecExtension } from '../src/markdown/index.js';

const editors: Editor[] = [];
afterEach(() => editors.splice(0).forEach((editor) => editor.destroy()));

function open(markdown: string, extensions: MarkdownCodecExtension[] = []) {
    const editor = new Editor({
        element: document.createElement('div'),
        extensions: [StarterKit, TaskList, TaskItem.configure({ nested: true }), Table, TableRow, TableCell, TableHeader],
    });
    editors.push(editor);
    const codec = createMarkdownCodec({ extensions });
    const document_ = codec.openDocument(markdown, { normalizeHtml: createHtmlNormalizer(editor) });
    editor.commands.setContent(document_.html, { emitUpdate: false });
    return { editor, codec, save: () => document_.toMarkdown(editor.getHTML()) };
}

/** Replace the first occurrence of `from` in the editor's text. */
function replaceText(editor: Editor, from: string, to: string) {
    let done = false;
    editor.state.doc.descendants((node, pos) => {
        const index = done || !node.isText ? -1 : node.text!.indexOf(from);
        if (index < 0) return;
        done = true;
        const start = pos + index;
        editor.view.dispatch(editor.state.tr.insertText(to, start, start + from.length));
    });
    if (!done) throw new Error(`"${from}" is not in the editor`);
}

const MIXED = `<!-- owner: docs -->
Title
=====

Intro with snake_case, __bold__, *emph*, [a link][ref] and a note[^1].
Second line of the intro.

<details>
<summary>More</summary>

Hidden body

</details>

> [!NOTE]
> Read this first.

* one
* two
    * nested one
    * nested two

  a second paragraph
* three

3) third
4) fourth

- [ ] todo
- [X] done

| Name | Value   |
|:-----|--------:|
| a    | 1       |
| bb   | 22      |

~~~js
const a_b = [1];
~~~

***

Last paragraph with <kbd>Esc</kbd>.

[ref]: https://example.com "Example"
[^1]: The footnote text.
`;

describe('openDocument', () => {
    it('gives the source back when nothing was edited', () => {
        const { save } = open(MIXED);
        expect(save()).toBe(MIXED);
    });

    it.each([
        ['snake_case', 'snake_cases'],
        ['a link', 'the link'],
        ['Second line', 'Another line'],
        ['More', 'Even more'],
        ['Hidden body', 'Visible body'],
        ['Read this', 'Read that'],
        ['nested one', 'nested 1'],
        ['a second paragraph', 'another paragraph'],
        ['fourth', 'last'],
        ['todo', 'to do'],
        ['bb', 'cc'],
        ['const a_b', 'let a_b'],
        ['Last paragraph', 'Final paragraph'],
        ['Title', 'Heading'],
    ])('changes only "%s" when only it was edited', (from, to) => {
        const { editor, save } = open(MIXED);
        replaceText(editor, from, to);
        expect(save()).toBe(MIXED.replace(from, to));
    });

    it('keeps the rest when a block is added, and writes it in the document style', () => {
        const { editor, save } = open('* a\n* b\n\nText with *emphasis*.\n\n<!-- keep -->\n\nEnd\n');
        editor.commands.insertContentAt(editor.state.doc.child(0).nodeSize, '<p>New <em>words</em></p>');
        expect(save()).toBe('* a\n* b\n\nNew *words*\n\nText with *emphasis*.\n\n<!-- keep -->\n\nEnd\n');
    });

    it('adds a list item with the marker the list uses', () => {
        const { editor, save } = open('*   a\n*   b\n\nEnd\n');
        replaceText(editor, 'b', 'b!');
        editor.commands.setTextSelection(editor.state.doc.child(0).nodeSize - 3);
        editor.commands.splitListItem('listItem');
        editor.commands.insertContent('c');
        expect(save()).toMatch(/^\*   a\n\*   b!\n\* +c\n\nEnd\n$/);
    });

    it('removes a deleted block but not the comment beside it', () => {
        const { editor, save } = open('One\n\n<!-- keep -->\n\nTwo\n\nThree\n');
        const from = editor.state.doc.child(0).nodeSize;
        editor.commands.deleteRange({ from, to: from + editor.state.doc.child(1).nodeSize });
        expect(save()).toBe('One\n\n<!-- keep -->\n\nThree\n');
    });

    it('gives a block put back from an earlier version its earlier source text', () => {
        const { editor, codec } = open('');
        const document_ = codec.openDocument('*  new\n\nEnd_a\n', {
            normalizeHtml: createHtmlNormalizer(editor),
            previousVersions: ['*  old\n*  __two__\n\nEnd_a\n'],
        });
        editor.commands.setContent('<ul><li>old</li><li><strong>two</strong></li></ul><p>End_a!</p>');
        expect(document_.toMarkdown(editor.getHTML())).toBe('*  old\n*  __two__\n\nEnd_a!\n');
    });

    it('follows blocks that moved', () => {
        const { editor, save } = open('First snake_case\n\n* a\n* b\n\nThird\n');
        const [first, ...rest] = editor.getJSON().content!;
        editor.commands.setContent({ type: 'doc', content: [...rest, first] });
        expect(save()).toBe('* a\n* b\n\nThird\n\nFirst snake_case\n');
    });

    it('returns to the source text after an edit is undone', () => {
        const { editor, save } = open(MIXED);
        replaceText(editor, 'Hidden', 'Shown');
        expect(save()).not.toBe(MIXED);
        replaceText(editor, 'Shown', 'Hidden');
        expect(save()).toBe(MIXED);
    });

    it('keeps CRLF line endings, a byte order mark and a missing final newline', () => {
        const { editor, save } = open('\uFEFF# A\r\n\r\n*  x\r\n*  y');
        replaceText(editor, 'x', 'z');
        expect(save()).toBe('\uFEFF# A\r\n\r\n*  z\r\n*  y');
    });

    it('does not save the empty line the editor adds after a closing list', () => {
        const { editor, save } = open('Text\n\n* a\n');
        replaceText(editor, 'Text', 'Texts');
        expect(editor.getHTML()).toMatch(/<p><\/p>$/);
        expect(save()).toBe('Texts\n\n* a\n');
    });

    it('serializes a document that was empty, and empties one that was not', () => {
        const blank = open('');
        blank.editor.commands.setContent('<p>Hello</p>');
        expect(blank.save()).toBe('Hello\n');
        const full = open('Hello\n');
        full.editor.commands.clearContent();
        expect(full.save()).toBe('');
    });

    it('works with extensions that wrap the conversion', () => {
        const footer: MarkdownCodecExtension = {
            name: 'footer',
            parse: (md, next) => next(md.replace(/\n*%% .*\n$/, '')),
            serialize: (html, next) => `${next(html).trimEnd()}\n\n%% footer\n`,
        };
        const { editor, save } = open('*  a\n\n*emph* x\n\n%% footer\n', [footer]);
        expect(save()).toBe('*  a\n\n*emph* x\n\n%% footer\n');
        replaceText(editor, 'x', 'y');
        expect(save()).toBe('*  a\n\n*emph* y\n\n%% footer\n');
    });

    it('always reads back as the edited document', () => {
        const source = readFileSync('README.md', 'utf8');
        const { editor, codec, save } = open(source);
        const texts: string[] = [];
        editor.state.doc.descendants((node) => {
            const word = node.isText && /[a-z]{4,}/i.exec(node.text!)?.[0];
            if (word) texts.push(word);
        });
        const normalize = createHtmlNormalizer(editor);
        const canonical = (html: string) => codec.htmlToMarkdown(html);
        for (const word of [...new Set(texts)].filter((_, i) => i % 4 === 0)) {
            replaceText(editor, word, `${word}Edited`);
            const saved = save();
            expect(canonical(normalize(codec.markdownToHtml(saved)))).toBe(canonical(editor.getHTML()));
            const kept = new Set(saved.split('\n'));
            expect(source.split('\n').filter((line) => !kept.has(line)).length, word).toBeLessThanOrEqual(1);
            replaceText(editor, `${word}Edited`, word);
        }
    }, 20_000);
});

describe('htmlToMarkdown', () => {
    const { htmlToMarkdown } = createMarkdownCodec();

    it('writes tight lists with one space after the marker', () => {
        expect(htmlToMarkdown('<ul><li><p>a</p><ul><li><p>b</p></li></ul></li><li><p>c</p></li></ul>')).toBe('- a\n  - b\n- c\n');
        expect(htmlToMarkdown('<ol start="9"><li><p>a</p></li><li><p>b</p></li></ol>')).toBe('9. a\n10. b\n');
    });

    it('escapes only what Markdown would read as syntax', () => {
        expect(htmlToMarkdown('<p>snake_case [a] &lt;T&gt; _x_ [b](c)</p>')).toBe('snake_case \\[a\\] \\<T> \\_x\\_ \\[b\\](c)\n');
        expect(htmlToMarkdown('<p>[!NOTE] and [^1]</p>')).toBe('[!NOTE] and [^1]\n');
        expect(htmlToMarkdown('<p>1. not a list</p>')).toBe('1\\. not a list\n');
    });

    it('keeps a block that a codec extension rewrites before serializing', () => {
        const strong: MarkdownCodecExtension = {
            name: 'strong-as-placeholder',
            serialize: (html, next) => next(html.replace(/<strong>(.*?)<\/strong>/g, '<em>$1</em>')),
        };
        const { editor, save } = open('__strong_text__ here\n\nold\n', [strong]);
        replaceText(editor, 'old', 'new');
        expect(save()).toBe('__strong_text__ here\n\nnew\n');
    });
});
