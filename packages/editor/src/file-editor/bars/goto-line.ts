import { StateEffect } from '@codemirror/state';
import type { Text } from '@codemirror/state';

export const showGotoLine = StateEffect.define<boolean>();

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
