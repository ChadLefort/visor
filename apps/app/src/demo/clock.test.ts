import { expect, test } from 'bun:test';
import { runInNewContext } from 'node:vm';

import { moveClock } from './clock';

const YEAR = 365 * 24 * 60 * 60 * 1000;

// In a realm of its own, from its source, as a page runs it, so this process keeps its clock.
const movedRealm = (offset: number) => {
  const realm = { moveClock: undefined };

  runInNewContext(`moveClock = ${moveClock.toString()}; moveClock(${offset});`, realm);

  return (code: string): unknown => runInNewContext(code, realm);
};

test('moves the time a realm reads and keeps it ticking', async () => {
  const run = movedRealm(YEAR);
  const before = Date.now();
  const moved = Number(run('Date.now()'));

  expect(moved - before).toBeGreaterThanOrEqual(YEAR);
  expect(moved - before).toBeLessThan(YEAR + 1000);
  expect(Number(run('new Date().getTime()')) - moved).toBeGreaterThanOrEqual(0);
  expect(String(run('Date()'))).toBe(String(run('new Date(Date.now()).toString()')));

  await Bun.sleep(20);

  expect(Number(run('Date.now()')) - moved).toBeGreaterThanOrEqual(20);
});

test('leaves given times, static methods and instanceof as they were', () => {
  const run = movedRealm(YEAR);

  expect(run('new Date(0).getTime()')).toBe(0);
  expect(run('new Date(2036, 2, 3).getMonth()')).toBe(2);
  expect(run("Date.parse('2036-03-03T09:30:00Z')")).toBe(Date.parse('2036-03-03T09:30:00Z'));
  expect(run('Date.UTC(2036, 2, 3)')).toBe(Date.UTC(2036, 2, 3));
  expect(run('new Date() instanceof Date')).toBe(true);
  expect(run('class Later extends Date {}; new Later(5).getTime()')).toBe(5);
});
