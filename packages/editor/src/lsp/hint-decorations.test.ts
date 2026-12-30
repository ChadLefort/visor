import { expect, test } from 'bun:test';

import { Text } from '@codemirror/state';
import type { InlayHint } from 'vscode-languageserver-protocol';

import { hintDecorations } from './hint-decorations';

const at = (line: number, character: number) => ({ line, character });

test('hints out of order are still drawn, and held to the document', () => {
  const doc = Text.of(['one', 'two']);

  const hint = (line: number, character: number): InlayHint => ({
    position: at(line, character),
    label: 'x',
  });

  const set = hintDecorations(doc, [hint(1, 2), hint(0, 1), hint(9, 0)]);
  const places: number[] = [];

  set.between(0, doc.length, (from) => {
    places.push(from);
  });

  expect(places).toEqual([1, 6, doc.length]);
});
