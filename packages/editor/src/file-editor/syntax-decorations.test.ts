import { expect, test } from 'bun:test';

import { Text } from '@codemirror/state';

import { syntaxDecorations } from './syntax-decorations';
import type { SyntaxLine } from './syntax-decorations';

const ranges = (doc: Text, lines: SyntaxLine[], foreground = '#D4D4D4', startLine = 0) => {
  const found: [string, string | undefined][] = [];

  const numbered = lines.map((runs, offset): [number, SyntaxLine] => [startLine + offset, runs]);

  syntaxDecorations(doc, numbered, foreground).between(0, doc.length, (from, to, value) => {
    found.push([doc.sliceString(from, to), value.spec.attributes?.style]);
  });

  return found;
};

test('colors each run where the highlighter put it, across lines', () => {
  const doc = Text.of(['const a', 'return b']);

  expect(
    ranges(doc, [
      [
        [5, '#569CD6'],
        [2, '#9CDCFE'],
      ],
      [
        [6, '#C586C0'],
        [2, '#9CDCFE'],
      ],
    ]),
  ).toEqual([
    ['const', 'color:#569CD6'],
    [' a', 'color:#9CDCFE'],
    ['return', 'color:#C586C0'],
    [' b', 'color:#9CDCFE'],
  ]);
});

test('leaves plain text unmarked, whatever case the theme writes its colors in', () => {
  const doc = Text.of(['a = 1']);

  expect(
    ranges(doc, [
      [
        [1, '#9cdcfe'],
        [3, '#d4d4d4'],
        [1, '#B5CEA8'],
      ],
    ]),
  ).toEqual([
    ['a', 'color:#9cdcfe'],
    ['1', 'color:#B5CEA8'],
  ]);
});

test('applies windowed runs at their starting line offset', () => {
  const doc = Text.of(['line 0', 'const a = 1', 'return a']);

  expect(
    ranges(
      doc,
      [
        [
          [5, '#569CD6'],
          [6, '#D4D4D4'],
        ],
      ],
      '#D4D4D4',
      1,
    ),
  ).toEqual([['const', 'color:#569CD6']]);
});

test('ignores lines a stale result has beyond the end of the document', () => {
  expect(ranges(Text.of(['a']), [[[1, '#fff000']], [[9, '#fff000']]])).toEqual([
    ['a', 'color:#fff000'],
  ]);
});

test(String.raw`stops a run at its line's end, where a Windows line's \r would carry it on`, () => {
  expect(ranges(Text.of(['ab', 'c']), [[[3, '#fff000']], [[2, '#fff000']]])).toEqual([
    ['ab', 'color:#fff000'],
    ['c', 'color:#fff000'],
  ]);
});
