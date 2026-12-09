import { expect, test } from 'bun:test';
import { runInNewContext } from 'node:vm';

import { moveClock } from './clock';

const YEAR = 365 * 24 * 60 * 60 * 1000;

// oxlint-disable-next-line visor/comments -- a vm realm keeps the patched Date.now out of the test process
// In a realm of its own, from its source, as a page runs it, so this process keeps its clock. The
// realm's own clock reads `clock.now`, so a test moves time instead of waiting for it.
const movedRealm = (offset: number) => {
  const clock = { now: Date.now() };
  const realm = { moveClock: undefined, clock };

  runInNewContext(
    `Date.now = () => clock.now; moveClock = ${moveClock.toString()}; moveClock(${offset});`,
    realm,
  );

  return { clock, run: (code: string): unknown => runInNewContext(code, realm) };
};

test('moves the time a realm reads and keeps it ticking', () => {
  const { clock, run } = movedRealm(YEAR);

  expect(run('Date.now()')).toBe(clock.now + YEAR);
  expect(run('new Date().getTime()')).toBe(clock.now + YEAR);
  expect(String(run('Date()'))).toBe(String(run('new Date(Date.now()).toString()')));

  clock.now += 20;

  expect(run('Date.now()')).toBe(clock.now + YEAR);
});

test('leaves given times, static methods and instanceof as they were', () => {
  const { run } = movedRealm(YEAR);

  expect(run('new Date(0).getTime()')).toBe(0);
  expect(run('new Date(2036, 2, 3).getMonth()')).toBe(2);
  expect(run("Date.parse('2036-03-03T09:30:00Z')")).toBe(Date.parse('2036-03-03T09:30:00Z'));
  expect(run('Date.UTC(2036, 2, 3)')).toBe(Date.UTC(2036, 2, 3));
  expect(run('new Date() instanceof Date')).toBe(true);
  expect(run('class Later extends Date {}; new Later(5).getTime()')).toBe(5);
});
