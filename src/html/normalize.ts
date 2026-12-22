import { createDocument, getHTMLFromFragment, type Editor } from '@tiptap/core';

/**
 * HTML → the HTML `editor.getHTML()` gives after `setContent(html)`, without
 * touching the editor's document.
 */
export function createHtmlNormalizer(editor: Editor): (html: string) => string {
    return (html) => {
        const doc = createDocument(html, editor.schema, editor.options.parseOptions);
        return getHTMLFromFragment(doc.content, editor.schema);
    };
}
