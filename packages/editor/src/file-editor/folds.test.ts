import { expect, test } from 'bun:test';

import { codeFolding, foldEffect } from '@codemirror/language';
import { EditorState } from '@codemirror/state';

import { lineAfterMove, lineBelowFold, rowOf, rowsBetween } from './folds';

// Ten lines called l1 to l10.
const DOC = Array.from({ length: 10 }, (_, index) => `l${index + 1}`).join('\n');

const startOf = (state: EditorState, line: number) => state.doc.line(line).from;
const endOf = (state: EditorState, line: number) => state.doc.line(line).to;

// Folds from the end of each first line to the start of each last, as a block's braces have them.
const withFolds = (...folds: [first: number, last: number][]) => {
  const state = EditorState.create({ doc: DOC, extensions: codeFolding() });

  return state.update({
    effects: folds.map(([first, last]) =>
      foldEffect.of({ from: endOf(state, first), to: startOf(state, last) }),
    ),
  }).state;
};

test('with no folds, each line is its own row and moves stop at the file’s ends', () => {
  const state = withFolds();

  expect(rowOf(state, 4)).toEqual({ first: 4, last: 4 });
  expect(lineAfterMove(state, 4, 2)).toBe(6);
  expect(lineAfterMove(state, 4, -9)).toBe(1);
  expect(lineAfterMove(state, 4, 99)).toBe(10);
  expect(rowsBetween(state, 9, 2)).toBe(7);
});

test('a fold is one row, whichever of its lines is asked about', () => {
  const state = withFolds([2, 5]);

  expect(rowOf(state, 2)).toEqual({ first: 2, last: 5 });
  expect(rowOf(state, 3)).toEqual({ first: 2, last: 5 });
  expect(rowOf(state, 5)).toEqual({ first: 2, last: 5 });
  expect(rowOf(state, 6)).toEqual({ first: 6, last: 6 });
});

test('folds sharing a line are one row, as `} else {` makes them', () => {
  const state = withFolds([2, 4], [4, 6]);

  expect(rowOf(state, 2)).toEqual({ first: 2, last: 6 });
  expect(rowOf(state, 6)).toEqual({ first: 2, last: 6 });
  expect(lineAfterMove(state, 1, 2)).toBe(7);
  expect(rowsBetween(state, 1, 7)).toBe(2);
});

test('moves step over a fold, landing on its first line going up', () => {
  const state = withFolds([2, 5], [7, 9]);

  expect(lineAfterMove(state, 1, 1)).toBe(2);
  expect(lineAfterMove(state, 2, 1)).toBe(6);
  expect(lineAfterMove(state, 6, -1)).toBe(2);
  expect(lineAfterMove(state, 1, 3)).toBe(7);
  expect(lineAfterMove(state, 10, -2)).toBe(6);
  expect(lineAfterMove(state, 10, -3)).toBe(2);
});

test('from a hidden line a move still leaves the row it’s in', () => {
  const state = withFolds([2, 5]);

  expect(lineAfterMove(state, 3, 1)).toBe(6);
  expect(lineAfterMove(state, 3, -1)).toBe(1);
});

test('a fold reaching the end leaves nowhere further to go', () => {
  const state = withFolds([8, 10]);

  expect(lineAfterMove(state, 8, 1)).toBe(8);
  expect(lineAfterMove(state, 7, 5)).toBe(8);
});

test('the rows between two lines don’t count what’s folded', () => {
  const state = withFolds([2, 5], [7, 9]);

  expect(rowsBetween(state, 1, 2)).toBe(1);
  expect(rowsBetween(state, 1, 6)).toBe(2);
  expect(rowsBetween(state, 6, 1)).toBe(2);
  expect(rowsBetween(state, 1, 10)).toBe(4);
  // Each fold's own first line is where it's counted from, whichever way the count goes.
  expect(rowsBetween(state, 2, 6)).toBe(1);
  expect(rowsBetween(state, 6, 7)).toBe(1);
});

test('a comment goes under the last line of its fold, and stays put otherwise', () => {
  const state = withFolds([2, 5]);

  expect(lineBelowFold(state, 3)).toBe(5);
  expect(lineBelowFold(state, 2)).toBe(5);
  expect(lineBelowFold(state, 1)).toBe(1);
  expect(lineBelowFold(state, 6)).toBe(6);
  // The whole file's comments are above its first line, and a line since removed is the last.
  expect(lineBelowFold(state, 0)).toBe(0);
  expect(lineBelowFold(state, 40)).toBe(10);
});
