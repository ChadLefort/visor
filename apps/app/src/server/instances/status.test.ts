import { expect, test } from 'bun:test';

import { createInstanceStatus } from './status';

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
