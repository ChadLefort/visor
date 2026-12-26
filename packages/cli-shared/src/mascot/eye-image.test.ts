import { expect, test } from 'bun:test';

import type { TerminalCapabilities } from '@opentui/core';
import { BLINK } from '@visor/brand/dither/eye';
import { cliColors } from '@visor/cli-shared/theme/colors';
import { BUILT_IN_THEMES, channels } from '@visor/shared/appearance/themes';

import { eyeImage, showsImages } from './eye-image';

const AHEAD = { x: 0, y: 0 };
const [dark] = BUILT_IN_THEMES;

const terminal = (capabilities: Partial<TerminalCapabilities>) =>
  ({
    kitty_graphics: false,
    sixel: false,
    multiplexer: 'none',
    terminal: { name: 'ghostty', version: '1.0', from_xtversion: true },
    ...capabilities,
  }) as TerminalCapabilities;

const colorsOf = (image: ReturnType<typeof eyeImage>) => {
  const { data } = image.raw('rgba8');
  const colors = new Map<string, number>();

  for (let at = 0; at < data.length; at += 4) {
    const color = data.subarray(at, at + 4).join();

    colors.set(color, (colors.get(color) ?? 0) + 1);
  }

  return colors;
};

test('only a terminal that can show an image gets one', () => {
  expect(showsImages(null, true)).toBe(false);
  expect(showsImages(terminal({}), true)).toBe(false);
  expect(showsImages(terminal({ kitty_graphics: true }), false)).toBe(true);
  expect(showsImages(terminal({ kitty_graphics: true, multiplexer: 'tmux' }), true)).toBe(false);
  expect(showsImages(terminal({ sixel: true }), true)).toBe(true);
  expect(showsImages(terminal({ sixel: true }), false)).toBe(false);
});

test.each(BUILT_IN_THEMES.map((theme) => [theme.name, theme] as const))(
  'the image wears %s, with its page around the eye',
  (_name, theme) => {
    const hex = cliColors(theme);
    const image = eyeImage(hex, AHEAD, 0);
    const colors = colorsOf(image);

    expect(image.width).toBe(image.height);
    expect([...colors.keys()].every((color) => color.endsWith(',255'))).toBe(true);
    expect(colors.get([...channels(hex.panel), 255].join())).toBeGreaterThan(image.width ** 2 / 4);
    expect(colors.get([...channels(hex.primary), 255].join())).toBeGreaterThan(1000);
  },
);

test('each look is drawn once per theme', () => {
  const hex = cliColors(dark);
  const ahead = eyeImage(hex, AHEAD, 0);

  expect(eyeImage(hex, AHEAD, 1)).toBe(ahead);
  expect(colorsOf(eyeImage(hex, { x: 1, y: 0 }, 0))).not.toEqual(colorsOf(ahead));
  expect(eyeImage({ ...hex }, AHEAD, 0)).not.toBe(ahead);
});

test('the eye shuts when it blinks', () => {
  const hex = cliColors(dark);
  const accent = [...channels(hex.primary), 255].join();
  const lit = (t: number) => colorsOf(eyeImage(hex, AHEAD, t)).get(accent) ?? 0;

  expect(lit(BLINK / 2)).toBeLessThan(lit(1) / 2);
});
