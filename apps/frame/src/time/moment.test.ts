import { expect, test } from 'bun:test';

import { momentText } from './moment';

test('a past moment says its time in full, with its day once it is not today', () => {
  const now = new Date(2026, 10, 13, 18, 0);
  const at = (day: number, hour: number, minute = 0) => new Date(2026, 10, day, hour, minute);

  expect(momentText(at(13, 16, 57), now)).toBe('4:57 PM');
  expect(momentText(at(13, 13, 12), now, true)).toBe('Today, 1:12 PM');
  expect(momentText(at(12, 19, 30), now)).toBe('Yesterday, 7:30 PM');
  expect(momentText(at(10, 19, 30), now)).toBe('Tuesday, 7:30 PM');
  expect(momentText(at(3, 7, 5), now)).toBe('Nov 3, 7:05 AM');
});
