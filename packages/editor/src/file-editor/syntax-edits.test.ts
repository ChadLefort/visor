import { expect, test } from 'bun:test';

import { ChangeSet, Text } from '@codemirror/state';

import { changesToSyntaxEdits } from './syntax-edits';

test('converts CodeMirror changes into line and column edits for incremental tokenization', () => {
  const doc = Text.of(['const a = 1;', 'return a;']);

  const changes = ChangeSet.of(
    [
      { from: 6, to: 7, insert: 'value' },
      { from: 13, to: 19, insert: 'export\nreturn' },
    ],
    doc.length,
  );

  expect(changesToSyntaxEdits(doc, changes)).toEqual([
    {
      range: { start: { line: 0, character: 6 }, end: { line: 0, character: 7 } },
      newText: 'value',
    },
    {
      range: { start: { line: 1, character: 0 }, end: { line: 1, character: 6 } },
      newText: 'export\nreturn',
    },
  ]);
});
