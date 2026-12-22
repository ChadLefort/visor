import { afterEach, expect, it, vi } from 'bun:test';

import { FRAME_NIGHT_CASES } from '@visor/frame-shared/wire/frame';

import { settle } from '../testing/settle.fixture';
import { localDateKey } from './format';
import { dimOpacity, idleWait, nightClock, scheduleDailyReload, screenLevel } from './schedule';

const local = (hours: number, minutes = 0, day = 11) => new Date(2026, 10, day, hours, minutes);

it('tells night hours that cross midnight and ones that do not, by the local clock', () => {
  for (const { name, night, minute, dark } of FRAME_NIGHT_CASES) {
    expect(nightClock(local(0, minute), night, undefined, undefined), name).toBe(dark);
  }

  expect(nightClock(local(14), undefined, undefined, undefined)).toBe(false);
});

it('shows the night clock in the night hours unless Stay awake runs, and whenever asked', () => {
  const night = { start: '23:00', end: '06:00' };
  const at = local(23, 30);

  expect(nightClock(at, night, undefined, undefined)).toBe(true);
  expect(nightClock(at, night, true, undefined)).toBe(false);
  expect(nightClock(local(12), night, undefined, undefined)).toBe(false);
  expect(nightClock(local(12), night, true, true)).toBe(true);
});

it("dims to the dragged level, then the night's or the day's, and keeps the system's without a day", () => {
  expect(screenLevel({ day: 60, night: 5 }, false, undefined)).toBe(60);
  expect(screenLevel({ day: 60, night: 5 }, true, undefined)).toBe(5);
  expect(screenLevel({ night: 5 }, false, undefined)).toBeUndefined();
  expect(screenLevel({ night: 5 }, false, 30)).toBe(30);
  expect(screenLevel(undefined, true, undefined)).toBeUndefined();
  expect(dimOpacity(undefined)).toBe(0);
  expect(dimOpacity(100)).toBe(0);
  expect(dimOpacity(5)).toBe(0.76);
  expect(dimOpacity(50)).toBe(0.4);
});

afterEach(() => vi.useRealTimers());

const HOUR = 3_600_000;
const FIVE_MINUTES = 5 * 60_000;

const dailyReload = (start: Date) => {
  let now = start.getTime();
  const reloads: number[] = [];

  const stop = scheduleDailyReload(
    () => Promise.resolve(true),
    () => reloads.push(now),
    () => now,
  );

  const pass = async (ms: number) => {
    now += ms;
    vi.advanceTimersByTime(ms);
    await settle();
  };

  return { reloads, stop, pass };
};

it('reloads at the next 3 AM, a day on when it is 3 AM already', async () => {
  vi.useFakeTimers();

  const soon = dailyReload(local(2, 59));

  await soon.pass(60_000);
  expect(soon.reloads).toEqual([local(3).getTime()]);
  soon.stop();

  const atThree = dailyReload(local(3));

  await atThree.pass(23 * HOUR);
  expect(atThree.reloads).toEqual([]);
  await atThree.pass(HOUR);
  expect(atThree.reloads).toEqual([local(3, 0, 12).getTime()]);
  atThree.stop();
});

it('reloads at 3 AM only once Visor serves the page, trying again every five minutes', async () => {
  vi.useFakeTimers();

  let now = local(22).getTime();
  const reloads: number[] = [];
  const answers = [false, false, true];

  const pass = async (ms: number) => {
    now += ms;
    vi.advanceTimersByTime(ms);
    await settle();
  };

  const stop = scheduleDailyReload(
    () => Promise.resolve(answers.shift() ?? true),
    () => reloads.push(now),
    () => now,
  );

  await settle();
  await pass(HOUR);
  expect(reloads).toEqual([]);

  now = local(3, 0, 12).getTime();
  vi.advanceTimersByTime(HOUR);
  await settle();
  expect(reloads).toEqual([]);

  await pass(FIVE_MINUTES);
  expect(reloads).toEqual([]);

  await pass(FIVE_MINUTES);
  expect(reloads).toEqual([local(3, 10, 12).getTime()]);

  stop();
});

it('keys a day by its local date', () => {
  expect(localDateKey(local(9))).toBe('2026-11-11');
});

it("waits the owner's choice before going back to the photos, and never past the night", () => {
  const noon = new Date(2026, 10, 12, 12, 0);
  const night = { start: '23:00', end: '06:00' };

  expect(idleWait(300, night, noon)).toBe(300_000);
  expect(idleWait(undefined, night, noon)).toBe(60_000);

  expect(idleWait(0, night, noon)).toBe(11 * 3_600_000);
  expect(idleWait(0, { start: '00:00', end: '00:00' }, noon)).toBeUndefined();
  expect(idleWait(0, undefined, noon)).toBeUndefined();

  expect(idleWait(600, night, new Date(2026, 10, 12, 22, 58))).toBe(120_000);
  expect(idleWait(0, night, new Date(2026, 10, 13, 1, 0))).toBe(60_000);
  expect(idleWait(120, night, new Date(2026, 10, 13, 1, 0))).toBe(120_000);
});
