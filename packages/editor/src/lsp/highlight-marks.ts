import type { Text } from '@codemirror/state';
import { Decoration } from '@codemirror/view';

import { offsetOf } from './position';

type Place = { line: number; character: number };

/** One use of a symbol as the server reports it. A `kind` of 3 is a write. */
export type Highlight = { range: { start: Place; end: Place }; kind?: number };

const READ = Decoration.mark({ class: 'cm-lsp-use' });
const WRITE = Decoration.mark({ class: 'cm-lsp-use-write' });

export const highlightMarks = (doc: Text, highlights: readonly Highlight[]) => {
  const marks = highlights.flatMap(({ range, kind }) => {
    const from = offsetOf(doc, range.start);
    const to = offsetOf(doc, range.end);

    return from < to ? [(kind === 3 ? WRITE : READ).range(from, to)] : [];
  });

  return marks.length > 1 ? Decoration.set(marks, true) : Decoration.none;
};
