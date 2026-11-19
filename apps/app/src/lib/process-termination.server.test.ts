import { afterEach, expect, test, vi } from 'bun:test';

import { killWithGrace } from './process-termination.server';

afterEach(() => vi.useRealTimers());

test('termination sends TERM immediately, KILL after grace, then releases pipes', () => {
  const events: string[] = [];

  vi.useFakeTimers();
  killWithGrace(
    (signal) => events.push(signal),
    5,
    () => events.push('release'),
  );

  expect(events).toEqual(['SIGTERM']);
  vi.advanceTimersByTime(4);
  expect(events).toEqual(['SIGTERM']);
  vi.advanceTimersByTime(1);
  expect(events).toEqual(['SIGTERM', 'SIGKILL', 'release']);
});
