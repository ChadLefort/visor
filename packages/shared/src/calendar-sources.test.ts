import { expect, test } from 'bun:test';

import { calendarHidden, CalendarInfoSchema, calendarKey } from './calendar-sources';
import cases from './calendar-sources.fixtures.json';

test.each(cases)('a $source calendar keys as $key', ({ source, id, key }) => {
  expect(calendarKey(CalendarInfoSchema.shape.source.parse(source), id)).toBe(key);
});

test('a calendar is hidden by its own switch or its whole source’s, even one it adds later', () => {
  const hidden = new Set(['google', 'home-assistant:calendar.work', 'pi']);

  expect(calendarHidden(hidden, 'google', 'brand-new@group.calendar.google.com')).toBe(true);
  expect(calendarHidden(hidden, 'home-assistant', 'calendar.work')).toBe(true);
  expect(calendarHidden(hidden, 'home-assistant', 'calendar.family')).toBe(false);
  expect(calendarHidden(hidden, 'pi')).toBe(true);
  expect(calendarHidden(new Set(['home-assistant']), 'pi')).toBe(false);
});
