import { expect, it } from 'bun:test';

import { clockText, localDateKey, untilText, whenText } from './format';
import {
  dimOpacity,
  idleWait,
  isNight,
  nextReload,
  nightClock,
  nightOffset,
  RELOAD_RETRY_MS,
  scheduleDailyReload,
  screenLevel,
} from './schedule';

const local = (hours: number, minutes = 0, day = 11) => new Date(2026, 10, day, hours, minutes);

it('tells night hours that cross midnight and ones that do not', () => {
  const night = { start: '23:00', end: '06:00' };

  expect(isNight(local(23, 30), night)).toBe(true);
  expect(isNight(local(2), night)).toBe(true);
  expect(isNight(local(6), night)).toBe(false);
  expect(isNight(local(12), night)).toBe(false);
  expect(isNight(local(14), { start: '13:00', end: '15:00' })).toBe(true);
  expect(isNight(local(14), { start: '13:00', end: '13:00' })).toBe(false);
  expect(isNight(local(14), { start: 'soon', end: '15:00' })).toBe(false);
  expect(isNight(local(14), undefined)).toBe(false);
});

it('shows the night clock in the night hours unless Stay awake runs, and whenever asked', () => {
  const night = { start: '23:00', end: '06:00' };
  const at = local(23, 30);

  expect(nightClock(at, night, undefined, undefined)).toBe(true);
  expect(nightClock(at, night, at.getTime() + 60_000, undefined)).toBe(false);
  expect(nightClock(at, night, at.getTime() - 60_000, undefined)).toBe(true);
  expect(nightClock(local(12), night, undefined, undefined)).toBe(false);
  expect(nightClock(local(12), night, local(13).getTime(), true)).toBe(true);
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

it('moves the night clock a little each day and keeps it near the middle', () => {
  const offsets = Array.from({ length: 60 }, (_, day) => nightOffset(local(1, 0, day + 1)));

  for (const { x, y } of offsets) {
    expect(Math.abs(x)).toBeLessThanOrEqual(24);
    expect(Math.abs(y)).toBeLessThanOrEqual(12);
  }

  expect(new Set(offsets.map(({ x, y }) => `${x},${y}`)).size).toBeGreaterThan(30);
  expect(nightOffset(local(1))).toEqual(nightOffset(local(23)));
});

const settle = async () => {
  for (let step = 0; step < 5; step++) await Promise.resolve();
};

it('reloads at 3 AM only once Visor serves the page, trying again every five minutes', async () => {
  expect(nextReload(local(2, 59))).toBe(local(3).getTime());
  expect(nextReload(local(3))).toBe(local(3, 0, 12).getTime());

  let now = local(22).getTime();
  const reloads: number[] = [];
  const waits: number[] = [];
  const queue: (() => void)[] = [];
  const answers = [false, false, true];
  const handles: ReturnType<typeof setTimeout>[] = [];

  const timers = {
    set: (run: () => void, ms: number) => {
      const handle = setTimeout(() => undefined, 2 ** 31 - 1);

      handles.push(handle);
      waits.push(ms);
      queue.push(run);

      return handle;
    },
    clear: (handle: ReturnType<typeof setTimeout>) => clearTimeout(handle),
  };

  const stop = scheduleDailyReload(
    () => Promise.resolve(answers.shift() ?? true),
    () => reloads.push(now),
    () => now,
    timers,
  );

  await settle();

  while (queue.length && !reloads.length) {
    now += waits.at(-1) ?? 0;
    queue.shift()?.();
    await settle();
  }

  stop();

  for (const handle of handles) clearTimeout(handle);

  expect(Math.max(...waits)).toBeLessThanOrEqual(3_600_000);
  expect(waits.slice(-2)).toEqual([RELOAD_RETRY_MS, RELOAD_RETRY_MS]);
  expect(reloads).toEqual([local(3, 10, 12).getTime()]);
});

it('formats the clock and waits the short way', () => {
  expect(clockText(local(7, 42))).toBe('7:42');
  expect(clockText(local(19, 5))).toBe('7:05');
  expect(untilText(108 * 60_000)).toBe('in 1 h 48 m');
  expect(untilText(30_000)).toBe('in 1 m');
  expect(localDateKey(local(9))).toBe('2026-11-11');
  expect(whenText(local(12, 21), local(9))).toBe('12:21 PM');
  expect(whenText(local(10, 5), local(9))).toBe('10:05');
  expect(whenText(local(0, 21, 12), local(23))).toBe('Tomorrow 12:21 AM');
  expect(whenText(local(9, 0, 13), local(23))).toBe('Fri 9:00 AM');
  expect(whenText(local(9, 0, 25), local(23))).toBe('Nov 25 9:00 AM');
});

it("waits the owner's choice before going back to the photos, and never past the night", () => {
  const noon = new Date(2026, 10, 12, 12, 0);
  const night = { start: '23:00', end: '06:00' };

  // The owner's seconds; a minute when unset or not one of the choices.
  expect(idleWait(300, night, noon)).toBe(300_000);
  expect(idleWait(undefined, night, noon)).toBe(60_000);
  expect(idleWait(45, night, noon)).toBe(60_000);

  // Never stays up until the night hours start, and with none at all, for good.
  expect(idleWait(0, night, noon)).toBe(11 * 3_600_000);
  expect(idleWait(0, { start: '00:00', end: '00:00' }, noon)).toBeUndefined();
  expect(idleWait(0, undefined, noon)).toBeUndefined();

  // Ten minutes asked two minutes before the night: the night wins.
  expect(idleWait(600, night, new Date(2026, 10, 12, 22, 58))).toBe(120_000);
  // Woken at night, Never waits the default minute.
  expect(idleWait(0, night, new Date(2026, 10, 13, 1, 0))).toBe(60_000);
  expect(idleWait(120, night, new Date(2026, 10, 13, 1, 0))).toBe(120_000);
});
