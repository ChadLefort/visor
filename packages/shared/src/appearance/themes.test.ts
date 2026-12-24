import { expect, test } from 'bun:test';

import ink from './ink.fixtures.json';
import {
  badgeInk,
  BUILT_IN_THEMES,
  contrast,
  DEFAULT_APPEARANCE,
  onAccent,
  PALETTE_KEYS,
  parseAppearance,
  readableColor,
  readablePalette,
  resolveTheme,
} from './themes';
import type { Theme } from './themes';

const isCustomTheme = (value: unknown) =>
  parseAppearance({ theme: 'one-dark', custom: [value] }) !== undefined;

const custom = (change: Partial<Theme> = {}): Theme => ({
  ...BUILT_IN_THEMES[1],
  id: 'custom-mine',
  name: 'Mine',
  ...change,
});

test('every built-in theme has a full palette, a unique id and a known syntax theme', () => {
  expect(new Set(BUILT_IN_THEMES.map((theme) => theme.id)).size).toBe(BUILT_IN_THEMES.length);

  for (const theme of BUILT_IN_THEMES) {
    expect(isCustomTheme({ ...theme, id: `custom-${theme.id}` })).toBe(true);
    expect(Object.keys(theme.palette).sort()).toEqual([...PALETTE_KEYS].sort());
  }
});

test('custom themes need a custom id, a name, hex colors and a known syntax theme', () => {
  expect(isCustomTheme(custom())).toBe(true);
  expect(isCustomTheme(custom({ id: 'one-dark' }))).toBe(false);
  expect(isCustomTheme(custom({ name: '  ' }))).toBe(false);
  expect(isCustomTheme(custom({ syntax: 'neon' as Theme['syntax'] }))).toBe(false);
  expect(isCustomTheme(custom({ palette: { ...custom().palette, text: 'red' } }))).toBe(false);
  expect(isCustomTheme(custom({ palette: { ...custom().palette, text: '#FFF' } }))).toBe(false);
});

test('an appearance picks a built-in or custom theme it has, and keeps only what themes need', () => {
  expect(parseAppearance({ theme: 'nord', custom: [] })).toEqual({ theme: 'nord', custom: [] });
  expect(parseAppearance({ theme: 'custom-mine', custom: [custom()] })?.custom).toHaveLength(1);
  expect(parseAppearance({ theme: 'custom-gone', custom: [] })).toBeUndefined();
  expect(parseAppearance({ theme: 'nord', custom: [custom(), custom()] })).toBeUndefined();
  expect(parseAppearance({ theme: 'nord' })).toBeUndefined();

  const kept = parseAppearance({
    theme: 'custom-mine',
    custom: [{ ...custom({ name: ' Mine ' }), extra: true }],
  });

  expect(kept?.custom[0]).toEqual({ ...custom() });
});

test('a chosen theme draws, and a missing one falls back to One Dark', () => {
  expect(resolveTheme({ theme: 'custom-mine', custom: [custom()] }).name).toBe('Mine');
  expect(resolveTheme({ theme: 'dracula', custom: [] }).name).toBe('Dracula');
  expect(resolveTheme({ theme: 'gone', custom: [] }).id).toBe('one-dark');
});

test("Auto is what nobody picked yet, and draws in the device's scheme, dark when it can't tell", () => {
  expect(parseAppearance(DEFAULT_APPEARANCE)?.theme).toBe('auto');
  expect(resolveTheme(DEFAULT_APPEARANCE, 'light').id).toBe('github-light');
  expect(resolveTheme(DEFAULT_APPEARANCE, 'dark').id).toBe('one-dark');
  expect(resolveTheme(DEFAULT_APPEARANCE).id).toBe('one-dark');
  expect(resolveTheme({ theme: 'dracula', custom: [] }, 'light').id).toBe('dracula');
});

test('every built-in theme draws text that reads at AA on each surface, accent buttons included', () => {
  for (const theme of BUILT_IN_THEMES) {
    const palette = readablePalette(theme);

    for (const key of ['text', 'muted', 'dim', 'accent', 'yellow', 'red', 'string'] as const) {
      for (const surface of ['bg', 'sidebar', 'panel', 'panelDark'] as const) {
        expect([theme.id, key, surface, contrast(palette[key], palette[surface]) >= 4.5]).toEqual([
          theme.id,
          key,
          surface,
          true,
        ]);
      }
    }

    expect([theme.id, contrast(onAccent(palette), palette.accent) >= 4.5]).toEqual([
      theme.id,
      true,
    ]);
  }

  const oneDark = BUILT_IN_THEMES[0];

  expect(readablePalette(oneDark)).toEqual(oneDark.palette);
});

// The iPhone app's `onAccent` and `BadgeInk` read the same cases.
test.each(ink.onAccent)('text on the accent: $name', ({ palette, ink: expected }) => {
  expect(onAccent({ ...BUILT_IN_THEMES[0].palette, ...palette })).toBe(expected);
});

test.each(ink.badgeInk)('a badge: $name', ({ badge, ink: expected }) => {
  expect(badgeInk(badge)).toBe(expected);
});

test.each(ink.readable)('a readable color: $name', ({ theme: id, color, readable }) => {
  const theme = BUILT_IN_THEMES.find((item) => item.id === id);

  expect(theme && readableColor(color, theme)).toBe(readable);
});
