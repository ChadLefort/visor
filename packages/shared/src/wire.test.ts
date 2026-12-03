import { expect, test } from 'bun:test';

import * as z from 'zod/mini';

import { CalendarInstantSchema } from './calendar/calendar';
import { SnoozeRequestSchema } from './notifications/snooze';
import { isDateString, isIsoInstant, isWebOrigin, keepValid, reportOnce, webUrl } from './wire';

test('canonical instants reject normalized, invalid and offset dates', () => {
  for (const value of ['2026-11-07T12:00:00.000Z', '2024-02-29T00:00:00.000Z']) {
    expect(CalendarInstantSchema.safeParse(value).success).toBe(true);
    expect(SnoozeRequestSchema.safeParse({ key: 'PROJ-1', until: value }).success).toBe(true);
  }

  for (const value of [
    '2026-11-07',
    '2026-11-07T12:00:00Z',
    '2026-11-07T12:00:00.000+00:00',
    '2026-02-30T00:00:00.000Z',
    'invalid',
  ]) {
    expect(CalendarInstantSchema.safeParse(value).success).toBe(false);
    expect(SnoozeRequestSchema.safeParse({ key: 'PROJ-1', until: value }).success).toBe(false);
  }

  expect(
    SnoozeRequestSchema.safeParse({ key: 'PROJ-1', until: '+010000-01-01T00:00:00.000Z' }).success,
  ).toBe(true);
  expect(CalendarInstantSchema.safeParse('+010000-01-01T00:00:00.000Z').success).toBe(false);
});

test('parseable date fields remain more permissive than canonical instants', () => {
  expect(isDateString('2026-11-07')).toBe(true);
  expect(isIsoInstant('2026-11-07')).toBe(false);
  expect(isIsoInstant('invalid')).toBe(false);
});

test('a web URL is http or https with no user or password, and an origin is only that', () => {
  expect(webUrl('https://example.com/a?b')?.href).toBe('https://example.com/a?b');
  expect(webUrl('http://127.0.0.1:3000')?.origin).toBe('http://127.0.0.1:3000');

  for (const value of [
    'javascript:alert(1)',
    'file:///etc/hosts',
    'https://me:pw@example.com',
    'example.com',
  ]) {
    expect(webUrl(value)).toBeUndefined();
  }

  expect(isWebOrigin('https://example.com')).toBe(true);
  expect(isWebOrigin('https://example.com/')).toBe(false);
  expect(isWebOrigin('https://me@example.com')).toBe(false);
});

test('one bad item is dropped and reported while the good ones around it are kept', () => {
  const dropped: { index: number; problem: string }[] = [];

  const kept = keepValid(
    [{ id: 'a' }, { id: 7 }, null, { id: 'b' }],
    z.object({ id: z.string() }),
    (invalid) => dropped.push(invalid),
  );

  expect(kept).toEqual([{ id: 'a' }, { id: 'b' }]);
  expect(dropped.map(({ index }) => index)).toEqual([1, 2]);
  expect(dropped[0]?.problem).toStartWith('id: ');
});

test('a problem is reported once for the same item, and again for another item or problem', () => {
  const report = reportOnce();
  const reported: string[] = [];

  for (const [id, problem] of [
    ['light.kitchen', 'state: Required'],
    ['light.kitchen', 'state: Required'],
    ['light.kitchen', 'attributes: Required'],
    ['light.porch', 'state: Required'],
  ]) {
    report([id, problem], () => reported.push(`${id} ${problem}`));
  }

  expect(reported).toEqual([
    'light.kitchen state: Required',
    'light.kitchen attributes: Required',
    'light.porch state: Required',
  ]);
});

test('reports long forgotten are reported again, so the set it keeps stays bounded', () => {
  const report = reportOnce();
  let reported = 0;

  for (let item = 0; item <= 500; item += 1) report([item], () => (reported += 1));

  report([0], () => (reported += 1));
  report([500], () => (reported += 1));

  expect(reported).toBe(502);
});
