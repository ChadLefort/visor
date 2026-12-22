import type { SyntaxStyle, TextareaRenderable } from '@opentui/core';
import { codeStyle } from '@visor/cli-shared/code/code-colors';
import type { CodeSpan } from '@visor/cli-shared/code/code-colors';
import type { CliColors } from '@visor/cli-shared/theme/colors';
import type { FileMention } from '@visor/shared/code/file-mentions';
import { findMentions } from '@visor/shared/composer/mentions';
import { parseCommand } from '@visor/shared/composer/slash-commands';

import { mentionLook } from '../suggestions/mention-look';
import type { SuggestionSources } from '../suggestions/suggestions';

const SHELL = /^!!?/;

const UNDERLINE = 4;

export const draftCode = (text: string) => {
  const shell = SHELL.exec(text)?.[0].length ?? 0;

  return {
    code: ' '.repeat(shell) + text.slice(shell),
    language: shell ? 'bash' : 'markdown',
  };
};

type DraftMarksOptions = {
  text: string;
  sources: SuggestionSources;
  files: readonly FileMention[];
  hex: CliColors;
};

const mark = (start: number, end: number, color: string, style = 0): CodeSpan => ({
  start,
  end,
  color,
  style,
  plain: false,
});

const mentionMarks = ({ text, sources: { mentions }, files, hex }: DraftMarksOptions) => {
  if (!mentions || SHELL.test(text)) return [];

  const paths = files.map(({ path }) => path);

  return findMentions(text, { ...mentions, files: paths }).map(({ from, to, mention }) => {
    const item = mention.kind === 'file' ? mention : { ...mention, insert: '' };

    return mark(from, to, mentionLook(hex, item).color, UNDERLINE);
  });
};

export const draftMarks = (options: DraftMarksOptions): CodeSpan[] => {
  const { text, sources, hex } = options;
  const command = parseCommand(sources.commands, text)?.command;

  return [
    ...(command ? [mark(0, text.search(/\s|$/), hex.primary)] : []),
    ...mentionMarks(options),
  ];
};

export const paintDraft = (
  box: TextareaRenderable,
  text: string,
  style: SyntaxStyle,
  spans: readonly CodeSpan[],
) => {
  if (box.plainText !== text) return;

  // oxlint-disable-next-line visor/comments -- OpenTUI counts highlight ranges without line breaks
  // Its cursor offsets count a line break as a cell, and its highlight ranges leave it out.
  const cell = (index: number) =>
    box.editBuffer.stringIndexToCellOffset(index) - (text.slice(0, index).split('\n').length - 1);

  box.clearAllHighlights();

  spans.forEach((span, priority) => {
    const styleId = style.getStyleId(codeStyle(style, span));

    if (styleId === null) return;

    box.addHighlightByCharRange({
      start: cell(span.start),
      end: cell(span.end),
      styleId,
      priority,
    });
  });
};
