import type { ChangeSpec, Text } from '@codemirror/state';

import { findChanges } from '../git/changes';

type Place = { line: number; character: number };

/** A change a language server asks for, in its own lines and characters from zero. */
export type TextEdit = { range: { start: Place; end: Place }; newText: string };

export type FileEdits = { path: string; edits: TextEdit[] };

/** A file's text with a server's edits made, keeping its line endings. */
export const applyTextEdits = (text: string, edits: readonly TextEdit[]) => {
  const starts = [0];

  for (let at = text.indexOf('\n'); at >= 0; at = text.indexOf('\n', at + 1)) starts.push(at + 1);

  const offset = ({ line, character }: Place) =>
    line >= starts.length ? text.length : (starts[line] ?? 0) + character;

  const ending = text.includes('\r\n') ? '\r\n' : '\n';

  return (
    edits
      .map(({ range, newText }) => ({
        from: offset(range.start),
        to: offset(range.end),
        insert: newText.replace(/\r?\n/g, ending),
      }))
      // From the end, so each one's offsets still hold. The sort is stable, so edits at one place
      // would land reversed, and are put back in order first.
      .toReversed()
      .sort((a, b) => b.from - a.from)
      .reduce(
        (result, { from, to, insert }) => result.slice(0, from) + insert + result.slice(to),
        text,
      )
  );
};

const lines = (doc: Text) =>
  Array.from({ length: doc.lines }, (_, index) => doc.line(index + 1).text);

// The lines from `first` up to `stop` in `before`, counting from zero, replaced with `added`.
const replaced = (before: Text, first: number, stop: number, added: readonly string[]) => {
  if (stop < before.lines)
    return {
      from: before.line(first + 1).from,
      to: before.line(stop + 1).from,
      insert: added.map((line) => `${line}\n`).join(''),
    };

  // Up to the end of the file, the last line has no line break of its own to replace.
  if (first === before.lines) return { from: before.length, insert: `\n${added.join('\n')}` };

  if (added.length)
    return { from: before.line(first + 1).from, to: before.length, insert: added.join('\n') };

  return { from: first ? before.line(first).to : 0, to: before.length };
};

/**
 * The edits from one document to the other, line by line, so a formatter changing a few lines moves
 * the cursor and comments with the code rather than to the end of one big replacement.
 */
export const lineChanges = (before: Text, after: Text): ChangeSpec[] => {
  const next = lines(after);
  let shift = 0;

  return findChanges(lines(before), next).map(({ first, last, old }) => {
    const start = first - 1 + shift;

    shift += old.length - (last - first + 1);

    return replaced(before, start, start + old.length, next.slice(first - 1, last));
  });
};
