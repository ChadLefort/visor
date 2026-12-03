import { expect, test } from 'bun:test';

import { inferredIcon } from './calendar-icons';

test('infers an icon from whole words in a calendar name, plurals included', () => {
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
