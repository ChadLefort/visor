import { StateEffect, type Text } from '@codemirror/state';

/** Shows Go to line, or with `false` closes it. */
export const showGotoLine = StateEffect.define<boolean>();

/**
 * Where "Go to line" goes, read as CodeMirror's own reads it: `12`, `12:5` for a column, `+3` or
 * `-3` from the current line, and `50%` of the way through. Lines and columns count from 1, and
 * past the end stops at the end. Nothing, for text that isn't one of those.
 */
export const lineTarget = (text: string, doc: Text, currentLine: number) => {
  const match = /^([+-])?(\d+)?(?::(\d+))?(%)?$/.exec(text.trim());

  if (!match || (!match[2] && !match[3])) return undefined;

  const [, sign, digits, column, percent] = match;
  let line = digits ? Number(digits) : currentLine;

  if (digits && percent) {
    const share = (line / 100) * (sign === '-' ? -1 : 1);

    line = Math.round(doc.lines * (sign ? share + currentLine / doc.lines : share));
  } else if (digits && sign) line = currentLine + line * (sign === '-' ? -1 : 1);

  return {
    line: Math.max(1, Math.min(doc.lines, line)),
    column: column ? Math.max(1, Number(column)) : 1,
  };
};
