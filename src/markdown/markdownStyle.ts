/** The spelling choices Markdown leaves open, read from the text being edited. */
export interface MarkdownStyle {
    bullet: '-' | '*' | '+';
    emphasis: '_' | '*';
    strong: '**' | '__';
    fence: '```' | '~~~';
    rule: string;
}

export const DEFAULT_MARKDOWN_STYLE: MarkdownStyle = {
    bullet: '-',
    emphasis: '_',
    strong: '**',
    fence: '```',
    rule: '* * *',
};

/** First spelling of each kind in `source`; `fallback` fills in what it does not use. */
export function detectMarkdownStyle(source: string, fallback: MarkdownStyle = DEFAULT_MARKDOWN_STYLE): MarkdownStyle {
    const prose = source.replace(/^ {0,3}(```|~~~)[\s\S]*?^ {0,3}\1.*$/gm, '').replace(/`[^`\n]*`/g, '');
    const rule = /^ {0,3}((?:\* *){3,}|(?:- *){3,}|(?:_ *){3,})$/m.exec(prose)?.[1];
    const inline = rule === undefined ? prose : prose.replace(rule, '');
    const emphasis = /(?:^|[^\w*\\])([*_])(?![\s*_])[^*_\n]*[^\s*_\\]\1(?![\w*_])/.exec(inline)?.[1];
    return {
        bullet: (/^[ \t>]*([-*+])[ \t]+\S/m.exec(inline)?.[1] as MarkdownStyle['bullet'] | undefined) ?? fallback.bullet,
        emphasis: (emphasis as MarkdownStyle['emphasis'] | undefined) ?? fallback.emphasis,
        strong: (/(?:^|[^\w\\])(\*\*|__)(?!\s)[^\n]+?\1/.exec(inline)?.[1] as MarkdownStyle['strong'] | undefined)
            ?? fallback.strong,
        fence: (/^ {0,3}(```|~~~)/m.exec(source)?.[1] as MarkdownStyle['fence'] | undefined) ?? fallback.fence,
        rule: rule?.trimEnd() ?? fallback.rule,
    };
}
