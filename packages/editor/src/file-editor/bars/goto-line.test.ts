import { expect, test } from 'bun:test';

import { Text } from '@codemirror/state';

import { lineTarget } from './goto-line';

const doc = Text.of(Array.from({ length: 200 }, (_unused, index) => `line ${index + 1}`));

test('a line, a column, a step from here or a share of the file, kept inside it', () => {
  expect(lineTarget('12', doc, 50)).toEqual({ line: 12, column: 1 });
  expect(lineTarget(' 12:5 ', doc, 50)).toEqual({ line: 12, column: 5 });
  expect(lineTarget('+3', doc, 50)).toEqual({ line: 53, column: 1 });
  expect(lineTarget('-60', doc, 50)).toEqual({ line: 1, column: 1 });
  expect(lineTarget('50%', doc, 1)).toEqual({ line: 100, column: 1 });
  expect(lineTarget(':7', doc, 50)).toEqual({ line: 50, column: 7 });
  expect(lineTarget('9999', doc, 50)).toEqual({ line: 200, column: 1 });
});

test('anything else goes nowhere', () => {
  for (const text of ['', 'abc', '12x', '+', '%']) {
    expect(lineTarget(text, doc, 50)).toBeUndefined();
  }
});
