import { afterEach, beforeEach, expect, spyOn, test, vi } from 'bun:test';

import { pipedText } from './piped-text';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const MINUTE = 60_000;

const pipe = () => {
  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
  const writer = writable.getWriter();

  return { readable, write: (bytes: Uint8Array) => writer.write(bytes), end: () => writer.close() };
};

test('a pipe nobody writes to stops holding up a message', async () => {
  using told = spyOn(process.stderr, 'write').mockReturnValue(true);

  const read = pipedText(['Hello'], pipe().readable);

  vi.advanceTimersByTime(MINUTE);

  expect(await read).toBe('');
  expect(told).toHaveBeenCalledTimes(1);
});

test('text that has started is read to its end, however long that takes', async () => {
  const { readable, write, end } = pipe();
  const bytes = new TextEncoder().encode('naïve diff');
  const read = pipedText(['Review this'], readable);

  await write(bytes.slice(0, 3));
  vi.advanceTimersByTime(MINUTE);
  await write(bytes.slice(3));
  await end();

  expect(await read).toBe('naïve diff');
});

test('without a message, the piped text is the message, so it has all the time it needs', async () => {
  const { readable, write, end } = pipe();
  const read = pipedText([], readable);

  vi.advanceTimersByTime(MINUTE);
  await write(new TextEncoder().encode('Fix it'));
  await end();

  expect(await read).toBe('Fix it');
});
