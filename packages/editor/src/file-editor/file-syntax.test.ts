import { expect, test } from 'bun:test';

import { Text } from '@codemirror/state';

import { coloredText, seedOf, syntaxDecorations } from './file-syntax';
import type { SyntaxLine } from './file-syntax';

const ranges = (doc: Text, lines: SyntaxLine[], foreground = '#D4D4D4') => {
  const found: [string, string | undefined][] = [];

  syntaxDecorations(doc, lines, foreground).between(0, doc.length, (from, to, value) => {
    found.push([doc.sliceString(from, to), value.spec.attributes?.style]);
  });

  return found;
};

test('colors each run where Shiki put it, across lines', () => {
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

test("reads the server's runs by their colors' places, the foreground first", () => {
  expect(
    seedOf({
      colors: ['#d4d4d4', '#569cd6'],
      lines: [
        [
          [5, 1],
          [2, 0, 2],
        ],
        [],
      ],
    }),
  ).toEqual({
    foreground: '#d4d4d4',
    lines: [
      [
        [5, '#569cd6'],
        [2, '#d4d4d4'],
      ],
      [],
    ],
  });
});

test('sends at most the first half million characters to be colored', () => {
  const small = Text.of(['const a = 1']);
  const big = Text.of(Array.from({ length: 100_000 }, () => 'const value = 12345;'));

  expect(coloredText(small)).toBe('const a = 1');
  expect(big.length).toBeGreaterThan(2_000_000);
  expect(coloredText(big)).toHaveLength(500_000);
});
