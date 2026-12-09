import { expect, test } from 'bun:test';

import { BUILT_IN_THEMES, mixHex, readablePalette } from '../appearance/themes';
import colors from './calendar-colors.fixtures.json';
import {
  CALENDAR_COLORS,
  CALENDAR_SOURCES,
  calendarColor,
  calendarHidden,
  calendarKey,
  CalendarStylesSchema,
  ROSE_RED_SHARE,
} from './calendar-sources';
import cases from './calendar-sources.fixtures.json';

test.each(cases)('a $source calendar keys as $key', ({ source, id, key }) => {
  const known = CALENDAR_SOURCES.find((item) => item.id === source);

  if (!known) throw new Error(`No ${source} source.`);

  expect(calendarKey(known.id, id)).toBe(key);
});

test('a calendar is hidden by its own switch or its whole source’s, even one it adds later', () => {
  const hidden = new Set(['google', 'home-assistant:calendar.work', 'pi']);

  expect(calendarHidden(hidden, 'google', 'brand-new@group.calendar.google.com')).toBe(true);
  expect(calendarHidden(hidden, 'home-assistant', 'calendar.work')).toBe(true);
  expect(calendarHidden(hidden, 'home-assistant', 'calendar.family')).toBe(false);
  expect(calendarHidden(hidden, 'pi')).toBe(true);
  expect(calendarHidden(new Set(['home-assistant']), 'pi')).toBe(false);
});

const keyColor = (key: string) => {
  const color = calendarColor({ key });

  return 'named' in color ? color.named : color.source;
};

test('picks the same color for a calendar every time, and spreads calendars across them', () => {
  const keys = ['birthdays', 'garbage_collection', 'holidays', 'parents', 'personal', 'work'].map(
    (id) => `home-assistant:calendar.${id}`,
  );

  expect(keys.map(keyColor)).toEqual(keys.map(keyColor));
  expect(new Set(keys.map(keyColor)).size).toBeGreaterThan(2);
});

test("never picks a color Visor's own kinds use, so a calendar can't pass for events, todos, wakes or runs", () => {
  const keys = Array.from({ length: 200 }, (_, index) => `google:calendar-${index}@example.com`);

  expect(new Set(keys.map(keyColor))).toEqual(new Set(['orange', 'green', 'cyan', 'rose']));
});

test.each(colors.calendars)('a calendar color: $name', ({ key, color, style, expected }) => {
  const picked: unknown = calendarColor({
    key,
    color,
    style: style && CalendarStylesSchema.parse({ [key]: style })[key],
  });

  expect(picked).toEqual(expected);
});

test.each(colors.looks)('a calendar look: $name', ({ theme: id, named, hex }) => {
  const theme = BUILT_IN_THEMES.find((item) => item.id === id);
  const color = CALENDAR_COLORS.find((item) => item === named);

  if (!theme || !color) throw new Error(`No ${id} theme or ${named} color.`);

  const palette = readablePalette(theme);

  expect(
    color === 'rose' ? mixHex(palette.purple, palette.red, ROSE_RED_SHARE) : palette[color],
  ).toBe(hex);
});
