import { pathToFiletype, TreeSitterClient } from '@opentui/core';
import type { SyntaxStyle } from '@opentui/core';
import type { ChatBackend } from '@visor/cli-shared/chat/backend/client';
import type { SyntaxTheme } from '@visor/shared/appearance/themes';
import { CodeHighlightSchema, MAX_HIGHLIGHT_LENGTH } from '@visor/shared/code/highlight';
import type { CodeHighlight } from '@visor/shared/code/highlight';
import { editorApiPath } from '@visor/shared/code/paths';

const BITS = { italic: 1, bold: 2, underline: 4 };

const FENCE_LANGUAGES: Record<string, string> = {
  typescriptreact: 'tsx',
  javascriptreact: 'jsx',
};

const languageName = (filetype: string) => FENCE_LANGUAGES[filetype] ?? filetype;

export const fileLanguage = (path: string) => languageName(pathToFiletype(path) ?? 'text');

export type CodeSpan = {
  start: number;
  end: number;
  color: string;
  style: number;
  plain: boolean;
};

const codeSpans = (text: string, { colors, lines }: Pick<CodeHighlight, 'colors' | 'lines'>) => {
  const spans: CodeSpan[] = [];
  let at = 0;

  for (const line of lines) {
    for (const [length, index, style = 0] of line) {
      const color = colors[index] ?? '';

      spans.push({ start: at, end: at + length, color, style, plain: index === 0 && !style });
      at += length;
    }

    at += text.startsWith('\r\n', at) ? 2 : 1;
  }

  return spans;
};

export const isItalic = (style: number) => (style & BITS.italic) !== 0;

export const isBold = (style: number) => (style & BITS.bold) !== 0;

export const isUnderlined = (style: number) => (style & BITS.underline) !== 0;

export type CodeKind = 'path' | 'language';

export const readCodeSpans = async (
  chats: ChatBackend,
  theme: SyntaxTheme,
  text: string,
  kind: CodeKind,
  name: string,
) => {
  if (text.length > MAX_HIGHLIGHT_LENGTH) return [];

  const highlight = await chats.post(
    editorApiPath('highlight'),
    { text, [kind]: languageName(name), theme },
    CodeHighlightSchema,
  );

  return codeSpans(text, highlight);
};

export const codeStyle = (style: SyntaxStyle, { color, style: bits }: CodeSpan) => {
  const name = `${color}/${bits}`;

  if (!style.getStyle(name)) {
    style.registerStyle(name, {
      fg: color,
      italic: isItalic(bits),
      bold: isBold(bits),
      underline: isUnderlined(bits),
    });
  }

  return name;
};

type CodeColorsOptions = {
  chats: ChatBackend;
  theme: SyntaxTheme;
  style: SyntaxStyle;
  kind: CodeKind;
};

// oxlint-disable-next-line visor/comments -- OpenTUI takes highlights only from a TreeSitterClient
// Diffs, code and Markdown fences color themselves through this client, so it asks Visor in place of a parser.
export class CodeColors extends TreeSitterClient {
  readonly #from: CodeColorsOptions;
  readonly #copies = new Map<number, string>();

  constructor(from: CodeColorsOptions) {
    super({ dataPath: '' }, { autoStartWorker: false });
    this.#from = from;
  }

  override async highlightOnce(content: string, filetype: string) {
    const { chats, theme, style, kind } = this.#from;
    const spans = await readCodeSpans(chats, theme, content, kind, filetype);

    return {
      highlights: spans.map((span): [number, number, string] => [
        span.start,
        span.end,
        codeStyle(style, span),
      ]),
    };
  }

  override async highlightAppend(copy: number, offset: number, text: string, filetype: string) {
    const content = `${(this.#copies.get(copy) ?? '').slice(0, offset)}${text}`;

    this.#copies.set(copy, content);

    return this.highlightOnce(content, filetype);
  }

  override async removeCopy(copy: number) {
    this.#copies.delete(copy);
  }
}
