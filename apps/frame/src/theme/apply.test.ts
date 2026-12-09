import { expect, it } from 'bun:test';

import tokens from '@visor/design-system/tokens.json';
import { colorTokens, frameTokensCss } from '@visor/frame/build/tokens';
import { FRAME_WEATHER_COLORS as WEATHER_COLORS } from '@visor/shared/frame/frame-weather-colors';

import { fixtureTheme } from '../testing/sections.fixture';
import { applyRoot } from './apply';
import { derivedTokens } from './derived';
import { DERIVED_CASES } from './derived-cases';

const themeStyle = (theme: NonNullable<Parameters<typeof applyRoot>[0]>) => {
  let style = '';

  const root = {
    setAttribute: (_name: string, value: string) => {
      style = value;
    },
    dataset: {},
  };

  applyRoot(theme, 1, root as unknown as HTMLElement);

  return style;
};

const declarations = (style: string) =>
  Object.fromEntries(style.split('; ').map((part) => part.split(': ') as [string, string]));

it("bakes One Dark's tokens and the frame's own as plain hex and rgba()", () => {
  const css = frameTokensCss();

  expect(css).toContain('--bg-solid: #1b1f24;');
  expect(css).toContain('--accent-dim: #276458;');
  expect(css).toContain('--over-photo: rgba(27, 31, 36, 0.74);');
  expect(css).not.toMatch(/color-mix|#[0-9a-f]{8}\b|#[0-9a-f]{4}\b|\{[\w-]+\}/i);
});

it('applies a light theme with every color from its tokens and a near-black night', () => {
  const theme = fixtureTheme('github-light');
  const style = declarations(themeStyle(theme));

  expect(style['color-scheme']).toBe('light');
  expect(style['--bg-solid']).toBe(theme.tokens['bg-solid']);
  expect(style['--text']).toBe(theme.tokens.text);
  expect(style['--night']).toBe('#000000');
  expect(style['--over-photo']).toMatch(/^rgba\(\d+, \d+, \d+, 0\.74\)$/);
  // A light theme's dim is dark, so the night clock lifts it to read on black.
  expect(style['--night-text']).not.toBe(theme.tokens.dim);
});

it('keeps only plain names with hex or rgba() values from the wire', () => {
  const style = themeStyle({
    scheme: 'dark',
    tokens: {
      accent: '#ff0000',
      text: 'red; background: url(https://example.com)',
      'shadow-raised': '0 1px 2px rgba(0, 0, 0, 0.3)',
      'Bad Name': '#00ff00',
      warning: '#abc',
      'danger-soft': 'rgba(255, 142, 135, 0.08)',
    },
  });

  expect(style).toContain('--accent: #ff0000');
  expect(style).toContain('--danger-soft: rgba(255, 142, 135, 0.08)');
  expect(style).toContain('--accent-dim: #7f0000');
  expect(style).not.toMatch(/example|shadow|Bad|#abc|--text/);
});

it('leaves the defaults when a theme lacks the colors the frame works from', () => {
  expect(derivedTokens({})).toEqual({ night: '#000000', 'night-panel': 'rgba(0, 0, 0, 0.9)' });
  expect(Object.keys(derivedTokens(Object.fromEntries(colorTokens('dracula'))))).toEqual([
    'night',
    'night-panel',
    'over-photo',
    'over-photo-strong',
    'scrim',
    'accent-dim',
    'accent-glow',
    'accent-glow-near',
    'night-accent',
    'night-text',
    'wx-sun',
    'wx-moon',
    'wx-cloud',
    'wx-fog',
    'wx-rain',
    'wx-snow',
    'wx-bolt',
    'wx-wind',
    'wx-alert',
    'series-first',
    'series-second',
  ]);
});

it("derives the frame's own tokens from a theme's ground, accent, dim, blue and orange", () => {
  for (const { name, colors, shows } of DERIVED_CASES) {
    expect({ name, ...derivedTokens(colors) }).toMatchObject({ name, ...shows });
  }
});

const contrastOnBlack = (hex: string) => {
  const [red = 0, green = 0, blue = 0] = [1, 3, 5].map((start) => {
    const share = Number.parseInt(hex.slice(start, start + 2), 16) / 255;

    return share <= 0.03928 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
  });

  return (0.2126 * red + 0.7152 * green + 0.0722 * blue + 0.05) / 0.05;
};

it('keeps the night clock readable on black in every built-in theme', () => {
  for (const { id } of tokens.color.themes) {
    const derived = derivedTokens(Object.fromEntries(colorTokens(id)));

    expect(contrastOnBlack(derived['night-text'] ?? '#000000')).toBeGreaterThanOrEqual(4.5);
    expect(contrastOnBlack(derived['night-accent'] ?? '#000000')).toBeGreaterThanOrEqual(4.5);
  }
});

const contrast = (one: string, other: string) => {
  const luminance = (hex: string) => {
    const [red = 0, green = 0, blue = 0] = [1, 3, 5].map((start) => {
      const share = Number.parseInt(hex.slice(start, start + 2), 16) / 255;

      return share <= 0.03928 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
    });

    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  };

  const [light, dark] = [luminance(one), luminance(other)].sort((a, b) => b - a);

  return ((light ?? 0) + 0.05) / ((dark ?? 0) + 0.05);
};

it('draws the weather in its own colors in a dark theme', () => {
  const derived = derivedTokens(Object.fromEntries(colorTokens('one-dark')));

  expect([derived['wx-sun'], derived['wx-cloud'], derived['wx-rain']]).toEqual([
    WEATHER_COLORS.sun,
    WEATHER_COLORS.cloud,
    WEATHER_COLORS.rain,
  ]);
});

it('keeps every weather icon readable at 3:1 on the page and its cards, in every theme', () => {
  for (const { id } of tokens.color.themes) {
    const colors = Object.fromEntries(colorTokens(id));
    const derived = derivedTokens(colors);

    for (const [name, color] of Object.entries(derived).filter(([key]) => key.startsWith('wx-'))) {
      expect({ id, name, page: contrast(color, colors['bg-solid'] ?? '') >= 3 }).toEqual({
        id,
        name,
        page: true,
      });
      expect({ id, name, card: contrast(color, colors.panel ?? '') >= 3 }).toEqual({
        id,
        name,
        card: true,
      });
    }
  }
});

it('steps the theme’s blue and orange into chart colors the desktop draws too', () => {
  expect(
    derivedTokens({ 'bg-solid': '#1b1f24', blue: '#569cd6', orange: '#ffb86c' }),
  ).toMatchObject({
    'series-first': '#4186be',
    'series-second': '#b9792d',
  });
  expect(
    derivedTokens({ 'bg-solid': '#eaeef2', blue: '#0969da', orange: '#bc4c00' }),
  ).toMatchObject({
    'series-first': '#3270c7',
    'series-second': '#bc5a29',
  });
});
