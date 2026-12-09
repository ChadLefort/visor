import { expect, test } from 'bun:test';

import { seedOf } from './file-syntax';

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
