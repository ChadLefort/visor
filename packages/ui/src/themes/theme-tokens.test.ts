import { expect, test } from 'bun:test';

import { BUILT_IN_THEMES } from '@visor/shared/appearance/themes';

import { themeTokens } from './theme-tokens';

test('every theme resolves its colors and shadows, derived tokens included', () => {
  for (const theme of BUILT_IN_THEMES) {
    const tokens = themeTokens(theme);

    for (const name of ['bg', 'text', 'accent', 'accent-soft', 'danger-border', 'on-accent']) {
      expect(tokens[name]).toBeDefined();
    }

    for (const name of ['surface-hover', 'stage-review', 'shadow-popover']) {
      expect(tokens[name]).toBeDefined();
    }
  }
});

test("One Dark draws its own colors, and a light theme's shadows are softer", () => {
  const [oneDark] = BUILT_IN_THEMES;
  const light = BUILT_IN_THEMES.find((theme) => theme.scheme === 'light');

  if (!oneDark || !light) throw new Error('Missing built-in themes.');

  const tokens = themeTokens(oneDark);

  expect(tokens.accent).toBe(tokens.teal);
  expect(tokens['accent-soft']).toMatch(/^rgba\(\d+, \d+, \d+, 0\.1\)$/);
  expect(tokens['shadow-popover']).toBe('0 8px 24px rgba(0, 0, 0, 0.4)');
  expect(themeTokens(light)['shadow-popover']).toBe('0 8px 24px rgba(0, 0, 0, 0.141)');
  expect(tokens['space-1']).toBeUndefined();
});
