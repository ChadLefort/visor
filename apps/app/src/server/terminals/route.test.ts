import { expect, test, vi } from 'bun:test';

import type { StreamHooks } from '~/lib/http/response.server';
import { mountRoutes } from '~/lib/http/routes.fixture';
import type { TerminalChatService } from '~/server/terminal-chat/service';
import type { Terminals } from '~/server/terminals/sessions';

import { createTerminalRoutes } from './route';

const homeEvents = (terminals: Terminals, hooks: StreamHooks) =>
  mountRoutes(
    '/api',
    createTerminalRoutes(
      {} as Parameters<typeof createTerminalRoutes>[0],
      terminals,
      () => hooks,
      {} as TerminalChatService,
      async () => false,
    ),
  ).request('/api/terminals/home/events');

test('a terminal stream nobody reads ends instead of piling up output', async () => {
  let write = (_text: string) => {};
  const unsubscribe = vi.fn();
  const streams = new Set<() => void>();

  const terminals = {
    folder: () => '/tmp',
    subscribe: (_id: string, listener: { data: (text: string) => void }) => {
      write = listener.data;

      return unsubscribe;
    },
  } as unknown as Terminals;

  const response = await homeEvents(terminals, { streams, authorized: async () => true });

  // Like `yes` on a phone that has stopped reading: far more than the stream holds.
  for (let count = 0; count < 40; count++) write('y\n'.repeat(32 * 1024));

  const ended = await response.body?.getReader().closed.then(
    () => 'closed',
    (error: unknown) => (error instanceof Error ? error.message : ''),
  );

  expect(ended).toContain('Stream consumer is too slow');
  expect(unsubscribe).toHaveBeenCalledTimes(1);
  expect(streams.size).toBe(0);
});

test('a quiet terminal stream pings by name, so the apps can tell it from a dead one', async () => {
  const terminals = { folder: () => '/tmp', subscribe: () => () => {} } as unknown as Terminals;

  const response = await homeEvents(terminals, {
    streams: new Set(),
    authorized: async () => true,
    heartbeat: 5,
  });

  const reader = response.body?.getReader();

  expect(new TextDecoder().decode((await reader?.read())?.value)).toBe('event: ping\ndata: {}\n\n');
  await reader?.cancel();
});

test('a terminal stream ends once its session has expired', async () => {
  vi.useFakeTimers();

  try {
    const terminals = { folder: () => '/tmp', subscribe: () => () => {} } as unknown as Terminals;

    const response = await homeEvents(terminals, {
      streams: new Set(),
      authorized: async () => false,
    });

    const reader = response?.body?.getReader();

    vi.advanceTimersByTime(5000);

    expect((await reader?.read())?.done).toBe(true);
  } finally {
    vi.useRealTimers();
  }
});

test('a terminal events request for a shell that is not running answers 404 instead of faking exit', async () => {
  const streams = new Set<() => void>();
  let subscribed = false;

  const terminals = {
    folder: () => undefined,
    subscribe: () => {
      subscribed = true;

      return () => {};
    },
  } as unknown as Terminals;

  const response = await homeEvents(terminals, { streams, authorized: async () => true });

  expect(response.status).toBe(404);
  expect(await response.json()).toEqual({ error: 'Unknown terminal.' });
  expect(subscribed).toBe(false);
  expect(streams.size).toBe(0);
});
