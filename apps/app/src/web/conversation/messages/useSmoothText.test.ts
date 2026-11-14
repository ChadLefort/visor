import { expect, it } from 'bun:test';

import { revealed } from './useSmoothText';

const TEXT = 'The cake is a lie, and the companion cube knows it well enough.';

it('lets a burst out a share at a time, and always through the end of a word', () => {
  const first = revealed(TEXT, 0, 32);

  expect(first).toBeGreaterThan(0);
  expect(first).toBeLessThan(TEXT.length);
  expect(TEXT.slice(0, first)).toMatch(/\s$/);

  // A longer wait shows more, and the whole catch-up time shows everything.
  expect(revealed(TEXT, 0, 160)).toBeGreaterThan(first);
  expect(revealed(TEXT, 0, 320)).toBe(TEXT.length);
  expect(revealed(TEXT, 0, 5000)).toBe(TEXT.length);
});

it('always moves, reaches the end, and stays there', () => {
  let shown = 0;
  let steps = 0;

  while (shown < TEXT.length) {
    const next = revealed(TEXT, shown, 32);

    expect(next).toBeGreaterThan(shown);
    shown = next;
    steps += 1;
  }

  // Eased in over several steps rather than all at once.
  expect(steps).toBeGreaterThan(3);
  expect(revealed(TEXT, TEXT.length, 32)).toBe(TEXT.length);
});

it('shows a last word with nothing after it whole', () => {
  expect(revealed('unbroken', 0, 32)).toBe(8);
  expect(revealed('```ts\nconst cake = 1;', 0, 32)).toBe(6);
});
