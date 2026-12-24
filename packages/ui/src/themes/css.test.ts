import { expect, test } from 'bun:test';

import { STAGE_COLORS } from '@visor/shared/appearance/stage-colors';
import { BUILT_IN_THEMES, PALETTE_KEYS } from '@visor/shared/appearance/themes';
import type { Theme } from '@visor/shared/appearance/themes';

import { themeCss } from './css';

test('a theme sets every palette variable, its color scheme and shadows that suit it', () => {
  const light = BUILT_IN_THEMES.find((theme) => theme.scheme === 'light') as Theme;
  const css = themeCss(light);

  expect(css.startsWith(':root{')).toBe(true);
  expect(
    css
      .replaceAll(/--(?:terminal|code)-[a-z-]+:#[0-9a-f]{6};/g, '')
      .match(/--[a-z-]+:#[0-9a-f]{6}/g),
  ).toHaveLength(PALETTE_KEYS.length + 1);
  expect(css).toContain(`--bg-solid:${light.palette.bg}`);
  expect(css).toContain(`--panel-dark-solid:${light.palette.panelDark}`);
  expect(css).toContain('color-scheme:light');

  const shadow = (text: string) => text.match(/--shadow-popover:([^;}]+)/)?.[1];
  const dark = BUILT_IN_THEMES.find((theme) => theme.scheme === 'dark') as Theme;

  expect(shadow(css)).toBeDefined();
  expect(shadow(css)).not.toBe(shadow(themeCss(dark)));
});

test('gives the terminal its own tokens: Dark+ Pro on One Dark, the palette elsewhere', () => {
  const css = (id: string) => {
    const theme = BUILT_IN_THEMES.find((candidate) => candidate.id === id);

    if (!theme) throw new Error(`No theme ${id}.`);

    return { css: themeCss(theme), palette: theme.palette };
  };

  const oneDark = css('one-dark');

  expect(oneDark.css).toContain('--terminal-green:#4ec9b0');
  expect(oneDark.css).toContain('--terminal-bright-magenta:#d970d6');
  expect(oneDark.css).toContain(`--terminal-background:${oneDark.palette.panel}`);

  const dracula = css('dracula');

  expect(dracula.css).toContain(`--terminal-background:${dracula.palette.panel}`);
  expect(dracula.css).not.toContain('--terminal-green:#4ec9b0');
  expect(dracula.css).toMatch(/--terminal-green:#[0-9a-f]{6}/);
});

test("base.css's defaults are One Dark's palette, as a theme sets it", async () => {
  const base = await Bun.file(`${import.meta.dir}/../assets/styles/base.css`).text();
  const root = base.slice(base.indexOf(':root {'), base.indexOf('}', base.indexOf(':root {')));

  const defaults = [...root.matchAll(/(--[a-z-]+): (#[0-9a-f]{6});/g)].map(
    ([, name, value]) => `${name}:${value}`,
  );

  const oneDark = themeCss(BUILT_IN_THEMES[0]);

  const codeHighlights = 3;

  // Every palette color but the accent, which tokens.css draws from teal.
  expect(defaults).toHaveLength(PALETTE_KEYS.length - 1 + codeHighlights);

  for (const declaration of defaults) expect(oneDark).toContain(`${declaration};`);
});

test("tokens.css colours each stage as the iPhone app does, from the stage's palette colour", async () => {
  const tokens = await Bun.file(`${import.meta.dir}/../assets/styles/tokens.css`).text();

  const stages = Object.fromEntries(
    [...tokens.matchAll(/--stage-([a-z]+): var\(--([a-z]+)\);/g)].map(([, stage, color]) => [
      stage,
      color,
    ]),
  );

  expect(stages).toEqual(STAGE_COLORS);
});
