import { expect, it } from 'bun:test';

import { fixtureToday } from '../testing/sections.fixture';
import { startsSoon, todaysEvents } from './agenda';
import { dayLine, nextUp } from './day-line';
import { dueLineText } from './due-line';

// Nine in the morning, local, so the fixture's day stays on one date.
const now = new Date(2026, 10, 11, 9).getTime();
const today = fixtureToday(now);
const HOUR = 3_600_000;

it('keeps each event until its end, in start order', () => {
  expect(todaysEvents(today.events, now).map(({ id }) => id)).toEqual([
    'standup',
    'dentist',
    'soccer',
  ]);
  // Standup ends at 2 h, so at 1.9 h it is still on although it began.
  expect(todaysEvents(today.events, now + 1.9 * HOUR).map(({ id }) => id)).toEqual([
    'standup',
    'dentist',
    'soccer',
  ]);
  expect(todaysEvents(today.events, now + 5 * HOUR).map(({ id }) => id)).toEqual(['soccer']);
});

it('keeps an event without an end until Visor drops it, and all-day ones last', () => {
  const events = [
    {
      id: 'open',
      title: 'Open ended',
      start: new Date(now - 5 * HOUR).toISOString(),
      allDay: false,
    },
    { id: 'day', title: 'Holiday', start: new Date(now - 9 * HOUR).toISOString(), allDay: true },
    ...today.events,
  ];

  expect(todaysEvents(events, now + 13 * HOUR).map(({ id }) => id)).toEqual(['open', 'day']);
});

it('says how soon only the events within three hours', () => {
  const [standup, dentist] = today.events;

  expect(standup && startsSoon(standup, now)).toBe(true);
  expect(dentist && startsSoon(dentist, now)).toBe(false);
});

it('puts the next event first, the one after it second, and the day on a line around now', () => {
  const sunset = new Date(2026, 10, 11, 17).toISOString();
  const sunrise = new Date(2026, 10, 12, 7).toISOString();

  expect(nextUp(today.events, now)).toMatchObject({
    next: { id: 'standup' },
    then: { id: 'dentist' },
  });

  // From 8 AM to 8 PM: standup at 10:48, the dentist at 1:18, soccer cut at the line's end.
  const line = dayLine(today.events, now, sunrise, sunset);
  const round = (value: number) => Math.round(value * 10) / 10;

  expect(round(line.now)).toBe(8.3);
  expect(line.blocks.map(({ id, left, width }) => [id, round(left), round(width)])).toEqual([
    ['standup', 23.3, 1.7],
    ['dentist', 44.2, 5.8],
    ['soccer', 98.3, 1.7],
  ]);
  expect(line.hours.map(({ text }) => text)).toEqual(['10 AM', '12 PM', '2 PM', '4 PM', '6 PM']);
  // Dark from sunset at 5 PM to the line's end.
  expect(line.nights).toEqual([{ left: 75, width: 25 }]);
  expect(line.dusk).toBe(75);

  // Before sunrise and after sunset at night; none without the sun's times.
  const night = dayLine(
    [],
    new Date(2026, 10, 11, 4).getTime(),
    new Date(2026, 10, 11, 7).toISOString(),
    new Date(2026, 10, 11, 17).toISOString(),
  );

  expect(night.nights.map(({ left, width }) => [round(left), round(width)])).toEqual([[0, 33.3]]);
  expect(dayLine(today.events, now).nights).toEqual([]);
});

it('says when a to-do is due under its title', () => {
  const wednesday = new Date(2026, 10, 11, 9);

  expect(dueLineText('2026-11-12', false, wednesday)).toBe('Tomorrow');
  expect(dueLineText('2026-11-13', false, wednesday)).toBe('Friday');
  expect(dueLineText('2026-11-27', false, wednesday)).toBe('Fri, Nov 27 · in 2 weeks');
  expect(dueLineText('2026-11-01', true, wednesday)).toBe('Overdue');
  expect(dueLineText(undefined, false, wednesday)).toBeUndefined();
});
