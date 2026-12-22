import { TreeSitterClient } from '@opentui/core';
import type { SyntaxStyle } from '@opentui/core';
import type { SyntaxTheme } from '@visor/shared/appearance/themes';
import { CodeHighlightSchema, MAX_HIGHLIGHT_LENGTH } from '@visor/shared/code/highlight';
import type { CodeHighlight } from '@visor/shared/code/highlight';
import { editorApiPath } from '@visor/shared/code/paths';

import type { ChatBackend } from '../backend/client';

const BITS = { italic: 1, bold: 2, underline: 4 };

const FENCE_LANGUAGES: Record<string, string> = {
  typescriptreact: 'tsx',
  javascriptreact: 'jsx',
};

const codeSpans = (text: string, { colors, lines }: Pick<CodeHighlight, 'colors' | 'lines'>) => {
  const spans: { start: number; end: number; color: string; style: number }[] = [];
  let at = 0;

  for (const line of lines) {
    for (const [length, color, style = 0] of line) {
      spans.push({ start: at, end: at + length, color: colors[color] ?? '', style });
      at += length;
    }

    at += text.startsWith('\r\n', at) ? 2 : 1;
  }

  return spans;
};

type CodeColorsOptions = {
  chats: ChatBackend;
  theme: SyntaxTheme;
  style: SyntaxStyle;
  named: 'path' | 'language';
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

  #group(color: string, bits: number) {
    const { style } = this.#from;
    const name = `${color}/${bits}`;

    if (!style.getStyle(name)) {
      style.registerStyle(name, {
        fg: color,
        italic: (bits & BITS.italic) !== 0,
        bold: (bits & BITS.bold) !== 0,
        underline: (bits & BITS.underline) !== 0,
      });
    }

    return name;
  }

  override async highlightOnce(content: string, filetype: string) {
    if (content.length > MAX_HIGHLIGHT_LENGTH) return { highlights: [] };

    const { chats, theme, named } = this.#from;

    const highlight = await chats.post(
      editorApiPath('highlight'),
      { text: content, [named]: FENCE_LANGUAGES[filetype] ?? filetype, theme },
      CodeHighlightSchema,
    );

    return {
      highlights: codeSpans(content, highlight).map(
        ({ start, end, color, style }): [number, number, string] => [
          start,
          end,
          this.#group(color, style),
        ],
      ),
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
