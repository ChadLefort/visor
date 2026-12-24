import { expect, test } from 'bun:test';

import { getSharedHighlighter } from '@pierre/diffs';
import type { ThemeSyntaxSettings } from '@pierre/highlights';
import dracula from '@pierre/highlights/themes/dracula';
import nord from '@pierre/highlights/themes/nord';
import { codeSurfaces } from '@visor/shared/appearance/code-surfaces';
import {
  autoTheme,
  BUILT_IN_THEMES,
  contrast,
  mixHex,
  READABLE_CONTRAST,
  SYNTAX_THEMES,
} from '@visor/shared/appearance/themes';
import type { SyntaxTheme } from '@visor/shared/appearance/themes';

import './diff-themes';
import { loadHighlightTheme } from './highlights';
import { readableCodeTheme } from './readable-code';

const surfacesOf = (id: SyntaxTheme) =>
  codeSurfaces(
    BUILT_IN_THEMES.find(({ syntax }) => syntax === id) ??
      autoTheme(SYNTAX_THEMES.find(([known]) => known === id)?.[2] ?? 'dark'),
  );

const drawnOn = (color: string, surface: string) =>
  mixHex(surface, color.slice(0, 7), Number.parseInt(color.slice(7) || 'ff', 16) / 255);

const colorOf = (set: string | ThemeSyntaxSettings | undefined) =>
  (typeof set === 'string' ? set : set?.color) ?? '';

const colorsOf = async (id: SyntaxTheme) => {
  const { style } = await loadHighlightTheme(id);

  return new Map([
    ['foreground', style['editor.foreground'] ?? ''],
    ...Object.entries(style.syntax ?? {}).map(([scope, set]) => [scope, colorOf(set)] as const),
  ]);
};

const themes = SYNTAX_THEMES.map(([id]) => id);

test.each(themes)('%s reads on every background code is drawn on', async (id) => {
  const surfaces = surfacesOf(id);
  const colors = [...(await colorsOf(id))].filter(([, color]) => color);

  const hard = Object.entries(surfaces).flatMap(([name, surface]) =>
    colors
      .filter(([, color]) => contrast(drawnOn(color, surface), surface) < READABLE_CONTRAST)
      .map(([scope, color]) => `${scope} ${color} on ${name} ${surface}`),
  );

  expect(colors.length).toBeGreaterThan(10);
  expect(hard).toEqual([]);
});

test.each(themes)('%s keeps comments quieter than its code', async (id) => {
  const { panel } = surfacesOf(id);
  const colors = await colorsOf(id);
  const loudness = (scope: string) => contrast((colors.get(scope) ?? '').slice(0, 7), panel);

  for (const scope of ['foreground', 'keyword', 'string', 'function', 'type']) {
    expect([scope, loudness(scope) > loudness('comment')]).toEqual([scope, true]);
  }
});

test('a color that already reads is left exactly as its theme has it', () => {
  const readable = readableCodeTheme('dracula', dracula).style.syntax;

  expect(colorOf(readable?.string)).toBe(colorOf(dracula.style.syntax?.string));
  expect(colorOf(readable?.comment)).not.toBe(colorOf(dracula.style.syntax?.comment));
});

test('diffs draw with the same colors as the editor', async () => {
  const highlighter = await getSharedHighlighter({
    themes: ['nord'],
    langs: [],
    preferredHighlighter: 'highlights',
  });

  const [resolved] = highlighter.themeResolver.getResolvedThemes(['nord']);
  const comment = colorOf(resolved?.zed?.style.syntax?.comment);

  expect(comment).toBe((await colorsOf('nord')).get('comment') ?? 'none');
  expect(comment).not.toBe(colorOf(nord.style.syntax?.comment));
});
