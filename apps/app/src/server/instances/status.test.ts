import { afterEach, expect, setSystemTime, test } from 'bun:test';

import { createInstanceStatus } from './status';

afterEach(() => {
  setSystemTime();
});

test('an instance counts only when it answers, not when its proxy says it is down', async () => {
  const replies: Record<string, number | 'offline'> = {
    'https://up.example': 401,
    'https://proxied.example': 502,
    'https://gone.example': 'offline',
  };

  let calls = 0;

  const fetcher = (async (input: string | URL | Request) => {
    calls += 1;

    const reply = replies[new URL(String(input)).origin];

    if (reply === 'offline' || reply === undefined) throw new TypeError('fetch failed');

    return new Response(null, { status: reply });
  }) as typeof fetch;

  const status = createInstanceStatus(
    async () => Object.keys(replies).map((url) => ({ name: url, url })),
    fetcher,
  );

  expect(await status.all()).toEqual({
    'https://up.example': true,
    'https://proxied.example': false,
    'https://gone.example': false,
  });
  await status.all();
  expect(calls).toBe(3);

  // A check before switching asks again, and never an address that isn't listed.
  expect(await status.check('https://up.example')).toBe(true);
  expect(await status.check('https://gone.example')).toBe(false);
  expect(await status.check('https://elsewhere.example')).toBe(false);
  expect(calls).toBe(5);

  replies['https://gone.example'] = 200;
  await status.all();
  replies['https://gone.example'] = 'offline';
  expect((await status.all())['https://gone.example']).toBe(true);
  expect((await status.all(true))['https://gone.example']).toBe(false);
});

test('failed status reads stay cached until explicitly refreshed', async () => {
  let reads = 0;

  const status = createInstanceStatus(async () => {
    if (++reads === 1) throw new Error('fixture unavailable');

    return [];
  });

  const failed = status.all();

  expect(status.all()).toBe(failed);
  await expect(failed).rejects.toThrow('fixture unavailable');
  expect(status.all()).toBe(failed);
  expect(await status.all(true)).toEqual({});
  expect(reads).toBe(2);
});

test('a poll answers with the last check while an instance that hangs is checked again', async () => {
  let calls = 0;

  // The hanging one answers only when its probe gives up, as an unreachable address does.
  const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
    calls += 1;

    if (new URL(String(input)).origin === 'https://up.example') return new Response(null);

    return new Promise<Response>((_resolve, reject) =>
      init?.signal?.addEventListener('abort', () => reject(new TypeError('fetch failed')), {
        once: true,
      }),
    );
  }) as typeof fetch;

  const status = createInstanceStatus(
    async () => ['https://up.example', 'https://hangs.example'].map((url) => ({ name: url, url })),
    fetcher,
  );

  const timed = async (refresh?: boolean) => {
    const started = performance.now();
    const answer = await status.all(refresh);

    return { answer, ms: performance.now() - started };
  };

  const checked = { 'https://up.example': true, 'https://hangs.example': false };
  const first = await timed();

  expect(first.answer).toEqual(checked);
  expect(first.ms).toBeGreaterThan(2000);

  // Past the cache, the next poll starts a check and answers with the last one at once, since that
  // one found an instance down.
  setSystemTime(new Date(Date.now() + 60_000));

  const polled = await timed();

  expect(polled.answer).toEqual(checked);
  expect(polled.ms).toBeLessThan(100);
  expect(calls).toBe(4);

  // Asking again on purpose waits for the new check.
  expect((await timed(true)).ms).toBeGreaterThan(2000);
}, 15_000);
