/** @vitest-environment happy-dom */
import { afterEach, expect, test, vi } from 'bun:test';

import { act, renderHook } from '@testing-library/react';

import { reportStream, useConnectionHealth } from './connection-health';

afterEach(() => {
  vi.useRealTimers();
});

const wait = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });

const drop = (down: boolean) => act(() => reportStream('dashboard', down));

test('a drop says nothing for its first moments, then reconnecting, then offline', () => {
  vi.useFakeTimers({ now: 10_000 });

  const { result } = renderHook(() => useConnectionHealth());

  expect(result.current).toBe('live');
  drop(true);
  wait(3000);
  expect(result.current).toBe('live');
  wait(2000);
  expect(result.current).toBe('reconnecting');
  wait(25_000);
  expect(result.current).toBe('offline');
  drop(false);
  expect(result.current).toBe('live');
});

test('coming back to the screen gives the streams a moment to reconnect first', () => {
  vi.useFakeTimers({ now: 1000 });

  const { result } = renderHook(() => useConnectionHealth());

  drop(true);
  wait(59_000);
  expect(result.current).toBe('offline');
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
  wait(2000);
  expect(result.current).toBe('live');
  wait(3000);
  expect(result.current).toBe('reconnecting');
  wait(30_000);
  expect(result.current).toBe('offline');
  drop(false);
  expect(result.current).toBe('live');
});
