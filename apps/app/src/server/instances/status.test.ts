import { expect, test } from 'bun:test';

import { awayClock, downFirst, every, expectRecovery, flapping } from '~/server/cache/away.fixture';

import { createInstanceStatus, FRESH_MS } from './status';

test('an instance counts only when it answers, not when its proxy says it is down', async () => {
  const replies: Record<string, number | 'offline'> = {
    'https://up.example': 401,
    'https://proxied.example': 502,
    'https://gone.example': 'offline',
  };

  let calls = 0;

  const fetcher = (async (input: string | URL | Request) => {
    calls += 1;

    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const reply = replies[new URL(url).origin];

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

  expect(await status.check('https://up.example')).toBe(true);
  expect(await status.check('https://gone.example')).toBe(false);
  expect(await status.check('https://elsewhere.example')).toBe(false);
  expect(calls).toBe(5);

  replies['https://gone.example'] = 200;
  expect((await status.all())['https://gone.example']).toBe(false);
  expect(calls).toBe(6);
  expect((await status.all(true))['https://gone.example']).toBe(true);
  replies['https://gone.example'] = 'offline';
  expect((await status.all())['https://gone.example']).toBe(true);
  expect((await status.all(true))['https://gone.example']).toBe(false);
  status.close();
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

const drive = async (up: (at: number) => boolean, polls: number[]) => {
  const clock = awayClock();
  const url = 'https://flaky.example';

  const fetcher = (async (_input: string | URL | Request, init?: RequestInit) => {
    if (up(clock.elapsed())) return new Response(null);

    return new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new TypeError('fetch failed')), {
        once: true,
      });
    });
  }) as typeof fetch;

  const status = createInstanceStatus(async () => [{ name: 'Flaky', url }], fetcher);
  const found = await clock.poll(polls, () => status.all());

  status.close();

  return found.map(({ at, answer, waited }) => ({ at, online: answer[url] ?? false, waited }));
};

test.each([
  ['every 15 seconds', every(15_000, 180_000)],
  ['every 30 seconds', every(30_000, 180_000)],
  ['once, then after five minutes with no polls', [0, 300_000, 330_000]],
])(
  'an instance down at first shows online again within one recheck, polled %s',
  async (_name, polls) => {
    const found = await drive(downFirst, polls);

    expectRecovery(downFirst, found, { downs: 1, freshMs: FRESH_MS });
    expect(found.at(-1)?.online).toBe(true);
  },
);

test('an instance that comes and goes is shown as it is, and a poll never waits on it twice', async () => {
  const found = await drive(flapping, every(15_000, 360_000));

  expectRecovery(flapping, found, { downs: 2, freshMs: FRESH_MS });
  expect(found.map(({ online }) => online)).toContain(false);
  expect(found.at(-1)?.online).toBe(true);
});
