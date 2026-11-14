import { afterEach, expect, it, jest, spyOn } from 'bun:test';

import { watchSelection } from './selection-watch';

const original = globalThis.document;

afterEach(() => {
  jest.useRealTimers();
  Object.assign(globalThis, { document: original });
});

it('shares one pair of document listeners and settles every message once', () => {
  jest.useFakeTimers();

  const target = new EventTarget();
  const added = spyOn(target, 'addEventListener');
  const removed = spyOn(target, 'removeEventListener');
  const settled: string[] = [];

  Object.assign(globalThis, { document: target });

  const stopFirst = watchSelection(() => settled.push('first'));
  const stopSecond = watchSelection(() => settled.push('second'));

  expect(added.mock.calls.map(([event]) => event)).toEqual(['selectionchange', 'scroll']);

  target.dispatchEvent(new Event('selectionchange'));
  target.dispatchEvent(new Event('scroll'));
  jest.advanceTimersByTime(299);
  expect(settled).toEqual([]);
  jest.advanceTimersByTime(1);
  expect(settled).toEqual(['first', 'second']);

  stopFirst();
  expect(removed).not.toHaveBeenCalled();

  stopSecond();
  expect(removed.mock.calls.map(([event]) => event)).toEqual(['selectionchange', 'scroll']);
});

it('drops a pending settle once the last message stops watching', () => {
  jest.useFakeTimers();

  const target = new EventTarget();
  let settled = 0;

  Object.assign(globalThis, { document: target });

  const stop = watchSelection(() => {
    settled += 1;
  });

  target.dispatchEvent(new Event('selectionchange'));
  stop();
  jest.advanceTimersByTime(60_000);

  expect(settled).toBe(0);
});
