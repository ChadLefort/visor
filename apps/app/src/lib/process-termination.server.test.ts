import { afterEach, expect, jest, test } from 'bun:test';

import { killWithGrace } from './process-termination.server';

afterEach(() => jest.useRealTimers());

test('termination sends TERM immediately, KILL after grace, then releases pipes', () => {
  const events: string[] = [];

  jest.useFakeTimers();
  killWithGrace(
    (signal) => events.push(signal),
    5,
    () => events.push('release'),
  );

  expect(events).toEqual(['SIGTERM']);
  jest.advanceTimersByTime(4);
  expect(events).toEqual(['SIGTERM']);
  jest.advanceTimersByTime(1);
  expect(events).toEqual(['SIGTERM', 'SIGKILL', 'release']);
});
