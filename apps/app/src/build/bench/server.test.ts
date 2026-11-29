import { afterEach, expect, it, mock, spyOn } from 'bun:test';

import { measureRender, measureServer, recordEvents, settle } from './server';

afterEach(() => mock.restore());

it('counts text tails beside agent metadata as reply traffic', async () => {
  const refresh = { revision: 1, set: { agent: { cacheAgeMs: 1 } } };
  const tail = { ...refresh, revision: 2, text: [['partial', 0, 'Hello']] };
  const block = (value: unknown) => `event: patch\ndata: ${JSON.stringify(value)}\n\n`;

  spyOn(globalThis, 'fetch').mockResolvedValue(new Response(block(refresh) + block(tail)));

  const recorder = recordEvents('http://fixture.invalid', '/events');

  await Bun.sleep(0);
  await recorder.stop();
  expect(recorder.counts.patches).toBe(2);
  expect(recorder.counts.refreshes).toBe(1);
  expect(recorder.counts.bytes - recorder.counts.refreshBytes).toBe(Buffer.byteLength(block(tail)));
});

const timeRounds = (samples: number) => {
  let clock = 0;
  const calls = new Map<string, number>();

  spyOn(performance, 'now').mockImplementation(() => clock);
  spyOn(globalThis, 'fetch').mockImplementation(
    Object.assign(
      async (input: Parameters<typeof fetch>[0]) => {
        const path =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

        const count = calls.get(path) ?? 0;

        calls.set(path, count + 1);
        clock += count < samples + 10 ? 1 : 20;

        return new Response('ok');
      },
      { preconnect: fetch.preconnect },
    ),
  );
};

it('pools request rounds so recurring stalls remain in p50 and p90', async () => {
  timeRounds(40);

  const metrics = await measureServer('http://fixture.invalid');

  expect(metrics).toHaveLength(6);
  expect(metrics.every(({ value }) => value === 20)).toBe(true);
});

it('pools render rounds', async () => {
  timeRounds(20);

  const metrics = await measureRender('http://fixture.invalid');

  expect(metrics).toHaveLength(10);
  expect(metrics.every(({ value }) => value === 20)).toBe(true);
});

it('settles as soon as no tickets or chats are running', async () => {
  const fetcher = spyOn(globalThis, 'fetch').mockImplementation(
    Object.assign(
      async () => Response.json({ tickets: [{ status: 'approval' }], chats: [{ status: 'done' }] }),
      { preconnect: fetch.preconnect },
    ),
  );

  await settle('http://fixture.invalid');
  expect(fetcher).toHaveBeenCalledTimes(1);
});

for (const active of ['tickets', 'chats'] as const) {
  it(`throws at the deadline with running ${active}`, async () => {
    let clock = 0;

    spyOn(performance, 'now').mockImplementation(() => clock);
    spyOn(Bun, 'sleep').mockResolvedValue(undefined);
    spyOn(globalThis, 'fetch').mockImplementation(
      Object.assign(
        async () => {
          clock = 180_001;

          return Response.json({ tickets: [], chats: [], [active]: [{ status: 'running' }] });
        },
        { preconnect: fetch.preconnect },
      ),
    );

    await expect(settle('http://fixture.invalid')).rejects.toThrow(
      'still running after the 180s settling deadline',
    );
  });
}

it('a fixture that takes 100 s still settles inside the 180 s deadline', async () => {
  let clock = 0;
  let calls = 0;

  spyOn(performance, 'now').mockImplementation(() => clock);
  spyOn(Bun, 'sleep').mockResolvedValue(undefined);
  spyOn(globalThis, 'fetch').mockImplementation(
    Object.assign(
      async () => {
        clock = 100_000;
        calls += 1;

        return Response.json({ tickets: calls === 1 ? [{ status: 'running' }] : [], chats: [] });
      },
      { preconnect: fetch.preconnect },
    ),
  );
  await settle('http://fixture.invalid');
  expect(calls).toBe(2);
});
