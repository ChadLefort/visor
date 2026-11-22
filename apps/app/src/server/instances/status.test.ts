import { afterEach, expect, test, vi } from 'bun:test';

import { AWAY_RETRY_MS } from '@/server/cache/away';

import { createInstanceStatus } from './status';

afterEach(() => {
  vi.useRealTimers();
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

  // One that's offline isn't asked by a poll, only when the owner asks again.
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

const TIMEOUT_MS = 2500;
const FRESH_MS = 15_000;
const STEP_MS = 250;
/** How long one that's up takes to answer. */
const LAN_MS = 100;

// Lets what the fake timers just started run to its next wait.
const flush = async () => {
  for (let tick = 0; tick < 100; tick += 1) await Promise.resolve();
};

const advance = async (ms: number) => {
  for (let passed = 0; passed < ms; passed += STEP_MS) {
    vi.advanceTimersByTime(Math.min(STEP_MS, ms - passed));
    await flush();
  }
};

type Poll = { at: number; online: boolean; waited: boolean };

/**
 * Polls at `polls` (milliseconds from the start) an instance that answers while `up` says so and
 * otherwise never does, as one that's unreachable, and says what each poll found and whether it
 * had to wait for the clock.
 */
const drive = async (up: (at: number) => boolean, polls: number[]) => {
  vi.useFakeTimers();

  const start = Date.now();
  const url = 'https://flaky.example';

  const fetcher = (async (_input: string | URL | Request, init?: RequestInit) => {
    // One that's up answers as fast as one on the same network does.
    if (up(Date.now() - start)) {
      await new Promise((resolve) => setTimeout(resolve, LAN_MS));

      return new Response(null);
    }

    return new Promise<Response>((_resolve, reject) =>
      init?.signal?.addEventListener('abort', () => reject(new TypeError('fetch failed')), {
        once: true,
      }),
    );
  }) as typeof fetch;

  const status = createInstanceStatus(async () => [{ name: 'Flaky', url }], fetcher);
  const found: Poll[] = [];

  for (const at of polls) {
    await advance(at - (Date.now() - start));

    let answer: Record<string, boolean> | undefined;

    const asked = Date.now();

    void status.all().then((value) => {
      answer = value;
    });
    await flush();

    while (answer === undefined) await advance(LAN_MS);

    found.push({ at, online: answer[url] === true, waited: Date.now() - asked >= TIMEOUT_MS });
  }

  status.close();

  return found;
};

const every = (ms: number, until: number) =>
  Array.from({ length: Math.floor(until / ms) + 1 }, (_, index) => index * ms);

// Whether `up` held the whole time a poll may lag it: one recheck after it came back, or the cache
// before it went.
const settled = (up: (at: number) => boolean, at: number) => {
  const lag = up(at) ? AWAY_RETRY_MS + TIMEOUT_MS : FRESH_MS;

  for (let past = Math.max(0, at - lag); past <= at; past += STEP_MS)
    if (up(past) !== up(at)) return false;

  return true;
};

const expectRecovery = (up: (at: number) => boolean, found: Poll[], downs: number) => {
  for (const poll of found)
    if (settled(up, poll.at))
      expect({ at: poll.at, online: poll.online }).toEqual({
        at: poll.at,
        online: up(poll.at),
      });

  // Only a poll that finds it newly down waits out the check, once each time it goes.
  expect(found.filter(({ waited }) => waited).length).toBeLessThanOrEqual(downs);
};

const downFirst = (at: number) => at >= 40_000;

test.each([
  ['every 15 seconds', every(15_000, 180_000)],
  ['every 30 seconds', every(30_000, 180_000)],
  ['once, then after five minutes with no polls', [0, 300_000, 330_000]],
])(
  'an instance down at first shows online again within one recheck, polled %s',
  async (_name, polls) => {
    const found = await drive(downFirst, polls);

    expectRecovery(downFirst, found, 1);
    expect(found.at(-1)?.online).toBe(true);
  },
);

test('an instance that comes and goes is shown as it is, and a poll never waits on it twice', async () => {
  // Down, up, down, then up for good.
  const flapping = (at: number) => (at >= 40_000 && at < 100_000) || at >= 170_000;
  const found = await drive(flapping, every(15_000, 360_000));

  expectRecovery(flapping, found, 2);
  expect(found.map(({ online }) => online)).toContain(false);
  expect(found.at(-1)?.online).toBe(true);
});
