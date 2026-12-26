import { expect, test } from 'bun:test';

import { cliColors } from '@visor/cli-shared/theme/colors';
import { BUILT_IN_THEMES, channels } from '@visor/shared/appearance/themes';

import { colorsOf } from './image-colors.fixture';
import { markImage } from './mark-image';

const AHEAD = { x: 0, y: 0 };
const [dark] = BUILT_IN_THEMES;

test.each(BUILT_IN_THEMES.map((theme) => [theme.name, theme] as const))(
  'the mark wears %s, with its page around it',
  (_name, theme) => {
    const hex = cliColors(theme);
    const colors = colorsOf(markImage(hex, AHEAD));

    expect([...colors.keys()].every((color) => color.endsWith(',255'))).toBe(true);
    expect(colors.get([...channels(hex.panel), 255].join())).toBeGreaterThan(1000);
    expect(colors.get([...channels(hex.primary), 255].join())).toBeGreaterThan(1000);
  },
);

test('the mark looks where it is told', () => {
  const hex = cliColors(dark);
  const drawn = (x: number, y = 0) => markImage(hex, { x, y }).raw('rgba8').data;

  expect(drawn(1)).not.toEqual(drawn(0));
  expect(drawn(-1)).not.toEqual(drawn(1));
  expect(drawn(0, 1)).not.toEqual(drawn(0));
});
