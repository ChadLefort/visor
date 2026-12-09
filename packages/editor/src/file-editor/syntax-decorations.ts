import { RangeSetBuilder } from '@codemirror/state';
import type { Text } from '@codemirror/state';
import { Decoration } from '@codemirror/view';

export type SyntaxLine = [length: number, color: string][];

const marks = new Map<string, Decoration>();

const mark = (color: string) => {
  let decoration = marks.get(color);

  if (!decoration) {
    decoration = Decoration.mark({ attributes: { style: `color:${color}` } });
    marks.set(color, decoration);
  }

  return decoration;
};

const addLineRuns = (
  builder: RangeSetBuilder<Decoration>,
  doc: Text,
  lineIndex: number,
  runs: SyntaxLine,
  foregroundLower: string,
) => {
  if (lineIndex < 0 || lineIndex >= doc.lines) {
    return;
  }

  const { from, to } = doc.line(lineIndex + 1);
  let at = from;

  // Runs that don't fit the line, like a Windows line's \r, stop at its end.
  for (const [length, color] of runs) {
    const end = Math.min(at + length, to);

    if (end > at && color && color.toLowerCase() !== foregroundLower) {
      builder.add(at, end, mark(color));
    }

    at = end;
  }
};

// oxlint-disable-next-line visor/comments -- callers must pass lines in document order
/** Colors each line's runs, given in document order as zero-based line numbers. */
export const syntaxDecorations = (
  doc: Text,
  lines: Iterable<[line: number, runs: SyntaxLine]>,
  foreground: string,
) => {
  const builder = new RangeSetBuilder<Decoration>();
  const foregroundLower = foreground.toLowerCase();

  for (const [line, runs] of lines) {
    addLineRuns(builder, doc, line, runs, foregroundLower);
  }

  return builder.finish();
};
