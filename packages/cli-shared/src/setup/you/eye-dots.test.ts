import { expect, test } from 'bun:test';

import { cliColors } from '@visor/cli-shared/theme/colors';
import { BUILT_IN_THEMES, contrast } from '@visor/shared/appearance/themes';

import { eyeDots } from './eye-dots';

test.each(BUILT_IN_THEMES.map((theme) => [theme.name, theme] as const))(
  'the eye stands out from the page in %s',
  (_name, theme) => {
    const hex = cliColors(theme);
    const cells = eyeDots(hex, 14, { x: 0, y: 0 }, 1).flat();
    const drawn = cells.flatMap(({ fg }) => (fg ? [fg] : []));

    expect(drawn.length).toBeGreaterThan(cells.length / 2);
    expect(drawn.every((color) => contrast(color, hex.panel) > 2)).toBe(true);
    expect(drawn).toContain(hex.primary);
  },
);
