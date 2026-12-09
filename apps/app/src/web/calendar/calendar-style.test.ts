import { expect, it } from 'bun:test';

import {
  BUILT_IN_THEMES,
  contrast,
  readableColor,
  readablePalette,
} from '@visor/shared/appearance/themes';
import { CALENDAR_COLORS, PICKED_CALENDAR_COLORS } from '@visor/shared/calendar/calendar-sources';
import type { CalendarColor } from '@visor/shared/calendar/calendar-sources';

import { calendarLook, colorValue } from './calendar-style';

const asIs = (color: string) => color;

const themed = (id: string) => {
  const theme = BUILT_IN_THEMES.find((item) => item.id === id);

  if (!theme) throw new Error(`No ${id} theme.`);

  return (color: string) => readableColor(color, theme);
};

it("takes the owner's color and icon over Google's color and the inferred icon", () => {
  const work = { key: 'google:work@example.com', name: 'Work', color: '#9fe1e7' };

  expect(calendarLook(work, asIs)).toEqual({ color: '#9fe1e7', icon: 'briefcase' });
  expect(calendarLook({ ...work, style: { color: 'green', icon: 'plane' } }, asIs)).toEqual({
    color: 'var(--green)',
    icon: 'plane',
  });
  expect(calendarLook({ ...work, style: { icon: 'plane' } }, asIs).color).toBe('#9fe1e7');
});

it("makes Google's color readable on the theme on screen, keeping one that already reads", () => {
  const work = { key: 'google:work@example.com', name: 'Work', color: '#9fe1e7' };

  expect(calendarLook(work, themed('one-dark')).color).toBe('#9fe1e7');
  expect(calendarLook(work, themed('github-light')).color).not.toBe('#9fe1e7');
});

const SURFACES = ['bg', 'sidebar', 'panel', 'panelDark'] as const;

it("keeps every calendar's icons and dots readable on every surface of every built-in theme", () => {
  const failures = BUILT_IN_THEMES.flatMap((theme) => {
    const palette = readablePalette(theme);

    const colors = [
      ...CALENDAR_COLORS.map((color) => [color, swatch(palette, color)] as const),
      ...['#9fe1e7', '#f691b2', '#7986cb', '#ffffff', '#000000'].map(
        (color) => [color, readableColor(color, theme)] as const,
      ),
    ];

    return colors.flatMap(([name, color]) =>
      SURFACES.flatMap((surface) => {
        const ratio = contrast(color, palette[surface]);

        return ratio >= 4.5 ? [] : [`${theme.id} ${name} on ${surface}: ${ratio.toFixed(2)}`];
      }),
    );
  });

  expect(failures).toEqual([]);
});

it('colors a calendar with no color of its own from its key', () => {
  const key = 'home-assistant:calendar.birthdays';

  expect(PICKED_CALENDAR_COLORS.map(colorValue)).toContain(
    calendarLook({ key, name: 'Birthdays' }, asIs).color,
  );
});

const channels = (hex: string) =>
  [1, 3, 5].map((index) => Number.parseInt(hex.slice(index, index + 2), 16));

const mix = (bottom: string, top: string, share: number) =>
  `#${channels(bottom)
    .map((value, index) => Math.round(value + ((channels(top)[index] ?? 0) - value) * share))
    .map((value) => value.toString(16).padStart(2, '0'))
    .join('')}`;

const swatch = (palette: ReturnType<typeof readablePalette>, color: CalendarColor) =>
  color === 'rose' ? mix(palette.purple, palette.red, 0.55) : palette[color];

it("keeps chip text readable on every calendar color's tint in every built-in theme", () => {
  const failures = BUILT_IN_THEMES.flatMap((theme) => {
    const palette = readablePalette(theme);

    const colors = [
      ...CALENDAR_COLORS.map((color) => swatch(palette, color)),
      '#ffffff',
      '#000000',
    ];

    // Chips and week blocks tint 12% over the page and the panels, with text in --text.
    return colors.flatMap((color) =>
      (['bg', 'panel'] as const).flatMap((surface) => {
        const ratio = contrast(palette.text, mix(palette[surface], color, 0.12));

        return ratio >= 4.5 ? [] : [`${theme.id} on ${color} over ${surface}: ${ratio}`];
      }),
    );
  });

  expect(failures).toEqual([]);
});
