import { expect, test } from 'bun:test';

import { BUILT_IN_THEMES } from '@visor/shared/appearance/themes';

import { concreteTokens } from './tokens';

test("a color the server can't work out stops the tokens rather than going missing", () => {
  const [theme] = BUILT_IN_THEMES;

  if (!theme) throw new Error('Missing built-in themes.');

  for (const value of [
    'color-mix(in oklab, var(--accent) 10%, transparent)',
    'color-mix(in srgb, var(--accent, #000) 10%, transparent)',
    'color-mix(in srgb, var(--accent), var(--missing))',
  ]) {
    expect(() => concreteTokens(theme, new Map([['tint', value]]))).toThrow();
  }
});
