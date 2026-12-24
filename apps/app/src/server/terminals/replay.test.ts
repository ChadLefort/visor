import { describe, expect, test } from 'bun:test';

import { createReplay } from './replay';

const ESC = '\u001b';
const START = `${ESC}[?1049h${ESC}[?2004;1002h${ESC}[?25l${ESC}[>1u`;
const frame = (index: number) => `${ESC}[${index % 40};1H${'x'.repeat(5000)}\r\n`;

const replayOf = (...pieces: string[]) => {
  const replay = createReplay();

  for (const piece of pieces) replay.add(piece);

  return replay.text();
};

const opening = (...pieces: string[]) => replayOf(...pieces).slice(0, 80);

const frames = Array.from({ length: 60 }, (_, index) => frame(index));

describe('replay', () => {
  test('is the output itself while it all fits', () => {
    expect(replayOf(START, 'hello')).toBe(`${START}hello`);
  });

  test('starts with the modes a program set before the output that no longer fits', () => {
    const text = opening(START, ...frames);

    expect(text).toStartWith(`${ESC}[?1049h${ESC}[?2004h${ESC}[?1002h${ESC}[?25l${ESC}[>1u${ESC}[`);
    expect(replayOf(START, ...frames).length).toBeLessThan(260 * 1024);
  });

  test('keeps only the last state of a mode, and none from before a reset', () => {
    const left = opening(START, `${ESC}[<u${ESC}[?1049l${ESC}[?25h`, ...frames);

    expect(left).toStartWith(`${ESC}[?2004h${ESC}[?1002h${ESC}[?1049l${ESC}[?25h${ESC}[`);
    expect(left).not.toContain('u${ESC}');
    expect(opening(START, `${ESC}c`, ...frames)).toStartWith(`${ESC}[`);
    expect(opening(START, `${ESC}c`, ...frames)).not.toContain('?');
  });

  test.each([
    ['a mode', `${ESC}[?20`, `04h`],
    ['a color', `${ESC}[38;2;1`, `;2;3m`],
    ['a title', `${ESC}]0;Clau`, `de\u0007`],
    ['a lone escape', ESC, '[1m'],
  ])('never starts inside %s', (_name, head, tail) => {
    const [first, ...others] = frames.slice(0, 52);

    expect(opening(`${'gone '.repeat(2000)}${head}`, `${tail}${first}`, ...others)).toStartWith(
      head + tail,
    );
  });

  test('follows a mode split across two pieces that are both gone', () => {
    expect(opening(`${ESC}[?20`, '04h', ...frames)).toStartWith(`${ESC}[?2004h${ESC}[`);
  });
});
