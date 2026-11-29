import { expect, it } from 'bun:test';

import { dueLabel, FRAME_DUE_CASES, readingText } from './frame-format';

it('says a reading to one decimal, with no space before ° or %, a space before other units', () => {
  expect(readingText('71.42', '°F')).toBe('71.4°');
  expect(readingText('50.9', '%')).toBe('50.9%');
  expect(readingText('1013.25', 'hPa')).toBe('1013.3 hPa');
  expect(readingText('21', '°C')).toBe('21°');
  expect(readingText('4', undefined)).toBe('4');
  expect(readingText('unknown', 'W')).toBe('unknown W');
});

it('says when a todo is due the short way', () => {
  for (const { due, overdue, today, label } of FRAME_DUE_CASES) {
    expect({ due, label: dueLabel(due, overdue, new Date(`${today}T12:00:00`).getTime()) }).toEqual(
      {
        due,
        label,
      },
    );
  }
});
