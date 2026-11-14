import { expect, jest, test } from 'bun:test';

import type { Terminals } from '@/server/terminals/sessions';

import { terminalEvents } from './route';

test('a terminal stream nobody reads ends instead of piling up output', async () => {
  let write = (_text: string) => {};

  const terminals = {
    subscribe: (_id: string, listener: { data: (text: string) => void }) => {
      write = listener.data;

      return () => {};
    },
  } as unknown as Terminals;

  const response = terminalEvents(
    terminals,
    new Request('http://127.0.0.1/api/terminals/home/events'),
    'home',
    { streams: new Set(), authorized: async () => true },
  );

  // Like `yes` on a phone that has stopped reading: far more than the stream holds.
  for (let count = 0; count < 40; count++) write('y\n'.repeat(32 * 1024));

  let received = 0;
  const reader = response?.body?.getReader();

  for (let chunk = await reader?.read(); chunk && !chunk.done; chunk = await reader?.read())
    received += chunk.value.byteLength;

  expect(received).toBeGreaterThan(0);
  expect(received).toBeLessThan(1.5 * 1024 * 1024);
});

test('a terminal stream ends once its session has expired', async () => {
  jest.useFakeTimers();

  try {
    const terminals = { subscribe: () => () => {} } as unknown as Terminals;

    const response = terminalEvents(
      terminals,
      new Request('http://127.0.0.1/api/terminals/home/events'),
      'home',
      { streams: new Set(), authorized: async () => false },
    );

    const reader = response?.body?.getReader();

    jest.advanceTimersByTime(5_000);

    expect((await reader?.read())?.done).toBe(true);
  } finally {
    jest.useRealTimers();
  }
});
