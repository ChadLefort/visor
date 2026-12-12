import { afterAll, expect, test } from 'bun:test';

import { ApiError } from '@visor/ui/api';

const realFetch = globalThis.fetch;
const sent: string[] = [];

globalThis.fetch = Object.assign(
  async (_input: unknown, init?: RequestInit) => {
    sent.push(typeof init?.body === 'string' ? init.body : '');

    return new Response('{}');
  },
  { preconnect: realFetch.preconnect },
);

afterAll(() => {
  globalThis.fetch = realFetch;
});

const { applyStatus, report } = await import('./reporter');

const ON = {
  state: 'on',
  dsn: { web: 'https://key@o1.ingest.sentry.io/1' },
  release: 'visor@test',
  environment: 'development',
} as const;

const sentEvents = () =>
  sent
    .flatMap((envelope) =>
      envelope
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line)),
    )
    .filter((item: { exception?: unknown }) => item.exception);

test('the browser SDK tells Sentry never to infer where an error came from', async () => {
  await applyStatus(ON);
  report(new Error('boom'));
  await applyStatus({ state: 'off' });

  const event = sentEvents()[0];

  expect(event?.sdk).toMatchObject({ settings: { infer_ip: 'never' } });
  expect(event?.user).toBeUndefined();
});

test('API failures stay with the server, which reports its own', async () => {
  sent.length = 0;
  await applyStatus(ON);
  report(new ApiError('GitHub read failed.', 502));
  report(new ApiError('Something broke.', 500));
  report(new Error('kaboom'));
  await applyStatus({ state: 'off' });

  expect(sentEvents().map((event) => event.exception.values[0].value)).toEqual(['kaboom']);
});
