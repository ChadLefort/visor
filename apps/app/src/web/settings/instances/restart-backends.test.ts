import { afterEach, beforeEach, expect, jest, spyOn, test } from 'bun:test';

import { QueryClient } from '@tanstack/react-query';
import type { BackendStatus } from '@visor/shared/link';

import { restartLinkedBackends } from './restart-backends';

const status = (bootId: string): BackendStatus => ({ bootId, available: true, restarting: false });

type Restart = (url: string, bootId: string) => Response;

// The backends answer through fetch; a restart boots a new one unless the test says otherwise.
const backends = (restart?: Restart) => {
  const states: Record<string, BackendStatus | undefined> = {
    self: status('self-1'),
    peer: status('peer-1'),
    offline: undefined,
  };

  const requests: string[] = [];
  const messages: Record<string, string> = {};

  const fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input);

    if (path.startsWith('/api/link/backends')) {
      const url = new URL(path, 'http://pi.test').searchParams.get('url') ?? '';

      return Response.json([{ url, backend: states[url] }]);
    }

    const { url, bootId } = JSON.parse(String(init?.body)) as { url: string; bootId: string };

    requests.push(url);

    if (restart) return restart(url, bootId);

    states[url] = status(`${bootId}-new`);

    return Response.json({ ...status(bootId), restarting: true });
  };

  spyOn(globalThis, 'fetch').mockImplementation(
    Object.assign(fetch, { preconnect: globalThis.fetch.preconnect }),
  );

  return {
    states,
    requests,
    messages,
    progress: (url: string, message: string) => {
      messages[url] = message;
    },
  };
};

// Runs a restart to the end, moving the clock past each wait between reconnect checks.
const settle = async (restart: Promise<void>) => {
  let done = false;

  void restart.finally(() => {
    done = true;
  });

  while (!done) {
    await new Promise((resolve) => queueMicrotask(() => resolve(undefined)));
    jest.advanceTimersByTime(500);
  }

  await restart;
};

beforeEach(() => jest.useFakeTimers());

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

test('group restart skips offline members and reconnects peers before self', async () => {
  const f = backends();

  await settle(
    restartLinkedBackends(
      new QueryClient(),
      ['self', 'peer', 'offline', 'peer'],
      'self',
      f.progress,
    ),
  );
  expect(f.requests).toEqual(['peer', 'self']);
  expect(f.messages).toEqual({
    self: 'Connected',
    peer: 'Connected',
    offline: 'Skipped: not reachable',
  });
});

test('a lost response checks the new boot without sending restart again', async () => {
  const f = backends((url, bootId) => {
    f.states[url] = status(`${bootId}-new`);

    throw new TypeError('connection lost');
  });

  await settle(restartLinkedBackends(new QueryClient(), ['peer'], 'self', f.progress));
  expect(f.requests).toEqual(['peer']);
  expect(f.messages.peer).toBe('Connected');
});

test('unchanged boots time out and explicit refusals are reported without retries', async () => {
  const f = backends((url, bootId) =>
    url === 'self'
      ? Response.json({ error: 'Shutdown blocked.' }, { status: 409 })
      : Response.json({ ...status(bootId), restarting: true }),
  );

  await settle(restartLinkedBackends(new QueryClient(), ['self', 'peer'], 'self', f.progress));
  expect(f.requests).toEqual(['peer', 'self']);
  expect(f.messages.peer).toContain('Did not reconnect');
  expect(f.messages.self).toContain('Shutdown blocked');
});
