import { afterAll, expect, test } from 'bun:test';

const realFetch = globalThis.fetch;
const sent: string[] = [];

// The real SDK with the reporter's own options; only the network is a list of what it would send.
globalThis.fetch = Object.assign(
  async (_input: unknown, init?: RequestInit) => {
    sent.push(String(init?.body ?? ''));

    return new Response('{}');
  },
  { preconnect: realFetch.preconnect },
);

afterAll(() => {
  globalThis.fetch = realFetch;
});

const { applyStatus, report } = await import('./reporter');

test('the browser SDK tells Sentry never to infer where an error came from', async () => {
  await applyStatus({
    state: 'on',
    dsn: { web: 'https://key@o1.ingest.sentry.io/1' },
    release: 'visor@test',
    environment: 'development',
  });
  report(new Error('boom'));
  await applyStatus({ state: 'off' });

  const event = sent
    .flatMap((envelope) =>
      envelope
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line)),
    )
    .find((item: { exception?: unknown }) => item.exception);

  expect(event?.sdk).toMatchObject({ settings: { infer_ip: 'never' } });
  expect(event?.user).toBeUndefined();
});
