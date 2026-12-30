import { expect, test } from 'bun:test';

import { Text } from '@codemirror/state';
import type { DocumentHighlight } from 'vscode-languageserver-protocol';

import { highlightMarks } from './highlight-marks';

const at = (line: number, character: number) => ({ line, character });

test('uses need another to show, and an empty one isn’t drawn', () => {
  const doc = Text.of(['one two one']);

  const use = (from: number, to: number, kind?: DocumentHighlight['kind']): DocumentHighlight => ({
    range: { start: at(0, from), end: at(0, to) },
    kind,
  });

  expect(highlightMarks(doc, [use(0, 3)]).size).toBe(0);
  expect(highlightMarks(doc, [use(0, 3), use(4, 4)]).size).toBe(0);

  const marks = highlightMarks(doc, [use(8, 11, 2), use(0, 3, 3)]);
  const classes: string[] = [];

  marks.between(0, doc.length, (_from, _to, { spec }) => {
    classes.push(spec.class);
  });

  expect(classes).toEqual(['cm-lsp-use-write', 'cm-lsp-use']);
});
