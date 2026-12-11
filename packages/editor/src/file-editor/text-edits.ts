import type { CodeEdit } from '@visor/shared/code/code';

type Place = { line: number; character: number };

export type TextEdit = { range: { start: Place; end: Place }; newText: string };

export type FileEdits = { path: string; edits: TextEdit[] };

export const lineStarts = (text: string) => {
  const starts = [0];

  for (let at = text.indexOf('\n'); at >= 0; at = text.indexOf('\n', at + 1)) starts.push(at + 1);

  return starts;
};

export const codeEditsFor = (text: string, edits: readonly TextEdit[]): CodeEdit[] => {
  const starts = lineStarts(text);

  const offset = ({ line, character }: Place) =>
    line >= starts.length ? text.length : (starts[line] ?? 0) + character;

  const ending = text.includes('\r\n') ? '\r\n' : '\n';

  // oxlint-disable-next-line visor/comments -- relies on Array.prototype.sort being stable
  // The sort is stable, so edits at one place land in the order they came.
  return edits
    .map(({ range, newText }) => ({
      from: offset(range.start),
      to: offset(range.end),
      text: newText.replaceAll(/\r?\n/g, ending),
    }))
    .toSorted((a, b) => a.from - b.from);
};
