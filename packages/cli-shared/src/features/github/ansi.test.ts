import { describe, expect, it } from 'bun:test';

import { parseAnsiSegments, stripAnsi } from '@visor/cli-shared/features/github/ansi';

describe('stripAnsi', () => {
  it('removes ANSI color sequences from text', () => {
    expect(stripAnsi('\u001b[31mError\u001b[0m plain')).toBe('Error plain');
  });
});

describe('parseAnsiSegments', () => {
  it('parses standard ANSI foreground colors', () => {
    expect(parseAnsiSegments('\u001b[31mError\u001b[0m plain')).toEqual([
      { text: 'Error', fg: '#cd3131', bold: undefined },
      { text: ' plain', fg: undefined, bold: false },
    ]);
  });

  it('parses 256-color ANSI codes', () => {
    expect(parseAnsiSegments('\u001b[38;5;196mAlert\u001b[0m')).toEqual([
      { text: 'Alert', fg: '#ff0000', bold: undefined },
    ]);
  });

  it('parses truecolor ANSI codes', () => {
    expect(parseAnsiSegments('\u001b[38;2;1;2;3mRGB\u001b[0m')).toEqual([
      { text: 'RGB', fg: '#010203', bold: undefined },
    ]);
  });
});
