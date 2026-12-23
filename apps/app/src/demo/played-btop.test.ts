import { afterEach, expect, it } from 'bun:test';
import { stripVTControlCharacters } from 'node:util';

import { BUILT_IN_THEMES, resolveTheme } from '@visor/shared/appearance/themes';
import { eventually } from '@visor/testing/eventually.fixture';

import { createPlayedBtop } from './played-btop';

// Each line starts by going to its place.
const LINE_START = new RegExp(`${String.fromCharCode(27)}\\[\\d+;1H`);

const stops: (() => void)[] = [];

afterEach(() => {
  for (const stop of stops.splice(0)) stop();
});

const playing = (columns: number, rows: number, theme = 'one-dark') => {
  const btop = createPlayedBtop(() => resolveTheme({ theme, custom: [] }));
  let shown = '';

  stops.push(btop.stop);
  btop.sized({ columns, rows });
  btop.play((text) => {
    shown = text;
  });

  return {
    btop,
    raw: () => shown,
    lines: () => shown.split(LINE_START).slice(1).map(stripVTControlCharacters),
  };
};

it.each([
  [80, 40],
  [97, 52],
  [140, 60],
])('fills a pane of %i by %i and no more', (columns, rows) => {
  const { lines } = playing(columns, rows);

  expect(lines()).toHaveLength(rows);
  expect(lines().map((line) => Array.from(line).length)).toEqual(
    Array.from({ length: rows }, () => columns),
  );
});

it('shows the oven first while it is stuck, and further down once it is restarted', async () => {
  const { btop, lines } = playing(97, 52);
  const rowOfOven = () => lines().findIndex((line) => line.includes('cake-oven'));
  const before = rowOfOven();

  expect(lines()[before]).toMatch(/8\d\.\d/);

  btop.restartOven();
  await eventually(async () => rowOfOven() > before || undefined);
  expect(rowOfOven()).toBeGreaterThan(before);
});

it.each(BUILT_IN_THEMES.map(({ id }) => id))(
  'leaves the background to the terminal in %s',
  (theme) => {
    const { raw } = playing(97, 52, theme);
    const backgrounds = new Set(raw().match(/48;2;\d+;\d+;\d+/g));

    // Only the selected process has one.
    expect(backgrounds.size).toBe(1);
  },
);
