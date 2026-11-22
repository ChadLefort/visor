import { expect, it } from 'bun:test';

import {
  BUILT_IN_THEMES,
  contrast,
  readableColor,
  readablePalette,
} from '@visor/shared/appearance/themes';
import { CALENDAR_COLORS, type CalendarColor } from '@visor/shared/calendar-sources';

import { calendarLook, colorValue, hashedColor, inferredIcon } from './calendar-style';

it('infers an icon from whole words in a calendar name, plurals included', () => {
  expect(
    [
      'Birthdays',
      'Garbage Collection',
      'Recycling',
      'Bins',
      'Holidays',
      'Parents',
      'Personal',
      'Me',
      'Work',
      'Classes',
      'Sports',
      'Trips',
      'Doctor',
      'Dogs',
      'Bills',
      'Church',
      'Homework',
      'Chell',
    ].map(inferredIcon),
  ).toEqual([
    'cake',
    'trash',
    'recycle',
    'trash',
    'party',
    'users',
    'user',
    'user',
    'briefcase',
    'school',
    'trophy',
    'plane',
    'health',
    'pet',
    'receipt',
    'church',
    'calendar',
    'calendar',
  ]);
});

// Leaves a color as it is, for the cases about which color wins.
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

    // Theme swatches draw from the readable palette; Google's colors go through readableColor.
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

it('picks the same theme color for a calendar every time, and spreads calendars across them', () => {
  const keys = ['birthdays', 'garbage_collection', 'holidays', 'parents', 'personal', 'work'].map(
    (id) => `home-assistant:calendar.${id}`,
  );

  expect(keys.map(hashedColor)).toEqual(keys.map(hashedColor));
  expect(hashedColor('home-assistant:calendar.work')).toBe('rose');
  expect(new Set(keys.map(hashedColor)).size).toBeGreaterThan(2);
  expect(calendarLook({ key: keys[0] ?? '', name: 'Birthdays' }, asIs).color).toBe(
    colorValue(hashedColor(keys[0] ?? '')),
  );
});

it("never picks a color Visor's own kinds use, so a calendar can't pass for events, todos, wakes or runs", () => {
  const keys = Array.from({ length: 200 }, (_, index) => `google:calendar-${index}@example.com`);

  expect(new Set(keys.map(hashedColor))).toEqual(new Set(['orange', 'green', 'cyan', 'rose']));
});

const channels = (hex: string) =>
  [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16));

// What color-mix(in srgb) draws: `share` of `top` over `bottom`.
const mix = (bottom: string, top: string, share: number) =>
  `#${channels(bottom)
    .map((value, index) => Math.round(value + ((channels(top)[index] ?? 0) - value) * share))
    .map((value) => value.toString(16).padStart(2, '0'))
    .join('')}`;

// A swatch as the theme draws it; rose mixes red and purple.
const swatch = (palette: ReturnType<typeof readablePalette>, color: CalendarColor) =>
  color === 'rose' ? mix(palette.purple, palette.red, 0.55) : palette[color];

it("keeps chip text readable on every calendar color's tint in every built-in theme", () => {
  const failures = BUILT_IN_THEMES.flatMap((theme) => {
    const palette = readablePalette(theme);

    const colors = [
      ...CALENDAR_COLORS.map((color) => swatch(palette, color)),
      // Google's own colors can be anything, so the extremes too.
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
