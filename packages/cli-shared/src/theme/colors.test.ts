import { expect, it } from 'bun:test';

import { BUILT_IN_THEMES, contrast } from '@visor/shared/appearance/themes';
import type { Theme } from '@visor/shared/appearance/themes';

import {
  cliColors,
  currentColors,
  DEFAULT_THEME,
  paint,
  providerColors,
  wearTheme,
} from './colors';

const builtIn = (id: string) => BUILT_IN_THEMES.find((theme) => theme.id === id) as Theme;

it('wears a built-in theme by default, with focus raised off the panel it paints itself', () => {
  const colors = cliColors(DEFAULT_THEME);

  expect(builtIn(DEFAULT_THEME.id)).toEqual(DEFAULT_THEME);
  expect(colors.panel).toBe(DEFAULT_THEME.palette.panel);
  expect(colors.focusBg).not.toBe(colors.panel);
});

it("maps any theme's palette to the roles, its text readable on its own panel", () => {
  const custom: Theme = {
    ...builtIn('github-light'),
    id: 'custom-pale',
    name: 'Pale',
    palette: { ...builtIn('github-light').palette, accent: '#ffd866', text: '#cccccc' },
  };

  const colors = cliColors(custom);

  expect(colors.panel).toBe(custom.palette.panel);
  expect(colors.border).toBe(custom.palette.border);

  for (const role of ['primary', 'text', 'secondary', 'muted', 'error'] as const) {
    expect(contrast(colors[role], colors.panel)).toBeGreaterThanOrEqual(4.5);
  }
});

it('paints a role in the given colours and leaves a provider colour as it is', () => {
  const nord = cliColors(builtIn('nord'));

  expect(paint(nord, 'primary')).toBe(nord.primary);
  expect(paint(nord, providerColors.jira)).toBe('#2684FF');
});

it('wears new colours for every reader, and leaves the same ones alone', () => {
  const before = currentColors();

  try {
    wearTheme({ ...DEFAULT_THEME });
    expect(currentColors()).toBe(before);
    wearTheme(builtIn('nord'));
    expect(currentColors()).toEqual(cliColors(builtIn('nord')));
  } finally {
    wearTheme(DEFAULT_THEME);
  }
});
