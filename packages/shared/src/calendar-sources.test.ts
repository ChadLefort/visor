import { expect, test } from 'bun:test';

import { calendarHidden } from './calendar-sources';

test('a calendar is hidden by its own switch or its whole source’s, even one it adds later', () => {
  const hidden = new Set(['google', 'home-assistant:calendar.work', 'pi']);

  expect(calendarHidden(hidden, 'google', 'brand-new@group.calendar.google.com')).toBe(true);
  expect(calendarHidden(hidden, 'home-assistant', 'calendar.work')).toBe(true);
  expect(calendarHidden(hidden, 'home-assistant', 'calendar.family')).toBe(false);
  expect(calendarHidden(hidden, 'pi')).toBe(true);
  expect(calendarHidden(new Set(['home-assistant']), 'pi')).toBe(false);
});
