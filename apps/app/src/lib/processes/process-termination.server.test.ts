import { afterEach, expect, test, vi } from 'bun:test';

import { killWithGrace } from './process-termination.server';

afterEach(() => vi.useRealTimers());

test('termination sends TERM immediately, then KILL after grace', () => {
  const events: string[] = [];

  vi.useFakeTimers();
  killWithGrace((signal) => events.push(signal), 5);

  expect(events).toEqual(['SIGTERM']);
  vi.advanceTimersByTime(4);
  expect(events).toEqual(['SIGTERM']);
  vi.advanceTimersByTime(1);
  expect(events).toEqual(['SIGTERM', 'SIGKILL']);
});
