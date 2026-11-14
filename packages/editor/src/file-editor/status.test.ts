import { expect, test } from 'bun:test';

import { indentUnit } from '@codemirror/language';
import { EditorSelection, EditorState } from '@codemirror/state';

import { indentText, languageName, selectionText } from './status';

const DOC = 'one\ntwo\nthree\n';

const selecting = (...ranges: [from: number, to: number][]) =>
  EditorState.create({
    doc: DOC,
    selection: EditorSelection.create(ranges.map(([from, to]) => EditorSelection.range(from, to))),
    extensions: EditorState.allowMultipleSelections.of(true),
  });

test('the language comes from the file’s name, with no language being plain text', () => {
  expect(languageName('src/app.ts')).toBe('TypeScript');
  expect(languageName('src/view.tsx')).toBe('TSX');
  expect(languageName('deploy/Dockerfile')).toBe('Dockerfile');
  expect(languageName('notes/whatever.nothing')).toBe('Plain text');
});

test('the indent reads what the state has', () => {
  const indented = (unit: string) => EditorState.create({ extensions: indentUnit.of(unit) });

  expect(indentText(EditorState.create())).toBe('Spaces: 2');
  expect(indentText(indented('    '))).toBe('Spaces: 4');
  expect(indentText(indented('\t'))).toBe('Tabs');
});

test('nothing selected says nothing', () => {
  expect(selectionText(selecting([0, 0]))).toBeUndefined();
});

test('a selection counts its lines and characters', () => {
  expect(selectionText(selecting([0, 1]))).toBe('1 line, 1 char');
  expect(selectionText(selecting([0, 5]))).toBe('2 lines, 5 chars');
});

test('a line only reached at its start isn’t counted', () => {
  expect(selectionText(selecting([0, 4]))).toBe('1 line, 4 chars');
});

test('every selection counts, with a shared line counted once', () => {
  expect(selectionText(selecting([0, 3], [4, 7]))).toBe('2 lines, 6 chars');
  expect(selectionText(selecting([0, 1], [2, 3]))).toBe('1 line, 2 chars');
  expect(selectionText(selecting([0, 1], [1, 1], [8, 9]))).toBe('2 lines, 2 chars');
});
