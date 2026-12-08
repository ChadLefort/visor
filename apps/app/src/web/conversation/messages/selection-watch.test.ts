import { afterEach, expect, it, vi } from 'bun:test';

import { watchSelection } from './selection-watch';

const original = globalThis.document;

afterEach(() => {
  vi.useRealTimers();
  Object.assign(globalThis, { document: original });
});

it('settles every watching message once the selection and scroll go quiet, and a stopped one no more', () => {
  vi.useFakeTimers();

  const target = new EventTarget();
  const settled: string[] = [];

  Object.assign(globalThis, { document: target });

  const stopFirst = watchSelection(() => settled.push('first'));
  const stopSecond = watchSelection(() => settled.push('second'));

  target.dispatchEvent(new Event('selectionchange'));
  target.dispatchEvent(new Event('scroll'));
  expect(settled).toEqual([]);
  vi.runOnlyPendingTimers();
  expect(settled).toEqual(['first', 'second']);

  stopFirst();
  target.dispatchEvent(new Event('scroll'));
  vi.runOnlyPendingTimers();
  expect(settled).toEqual(['first', 'second', 'second']);

  stopSecond();
  target.dispatchEvent(new Event('selectionchange'));
  vi.runOnlyPendingTimers();
  expect(settled).toEqual(['first', 'second', 'second']);
});

it('drops a pending settle once the last message stops watching', () => {
  vi.useFakeTimers();

  const target = new EventTarget();
  let settled = 0;

  Object.assign(globalThis, { document: target });

  const stop = watchSelection(() => {
    settled += 1;
  });

  target.dispatchEvent(new Event('selectionchange'));
  stop();
  vi.runOnlyPendingTimers();

  expect(settled).toBe(0);
});
