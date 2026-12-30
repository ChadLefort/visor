import type { Text } from '@codemirror/state';
import { Decoration } from '@codemirror/view';
import type { DocumentHighlight } from 'vscode-languageserver-protocol';

import { offsetOf } from './position';

const WRITE_KIND = 3;

const READ = Decoration.mark({ class: 'cm-lsp-use' });
const WRITE = Decoration.mark({ class: 'cm-lsp-use-write' });

export const highlightMarks = (doc: Text, highlights: readonly DocumentHighlight[]) => {
  const marks = highlights.flatMap(({ range, kind }) => {
    const from = offsetOf(doc, range.start);
    const to = offsetOf(doc, range.end);

    return from < to ? [(kind === WRITE_KIND ? WRITE : READ).range(from, to)] : [];
  });

  return marks.length > 1 ? Decoration.set(marks, true) : Decoration.none;
};
