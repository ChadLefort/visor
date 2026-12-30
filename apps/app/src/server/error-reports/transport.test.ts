import { expect, test } from 'bun:test';

import * as Sentry from '@sentry/bun';

import { createErrorReporter } from './sentry';
import type { Reporting } from './sentry';

const running = async () => {
  const sent: unknown[] = [];

  const load = async () =>
    ({
      ...Sentry,
      makeFetchTransport: () => ({
        send: async (envelope: unknown) => {
          sent.push(envelope);

          return {};
        },
        flush: async () => true,
      }),
    }) as typeof Sentry;

  const reporting: Reporting = {
    dsn: 'https://key@o1.ingest.sentry.io/1',
    release: 'visor@test',
    environment: 'development',
    load,
  };

  const reporter = createErrorReporter();

  await reporter.apply(reporting);

  return { reporter, sent, stop: () => reporter.apply(undefined) };
};

type Item = [{ type: string }, Record<string, unknown>];

const itemsOf = (sent: unknown[], type: string) =>
  (sent as [unknown, Item[]][])
    .flatMap(([, items]) => items)
    .filter(([header]) => header.type === type);

test('an error tells Sentry never to infer where it came from', async () => {
  const { reporter, sent, stop } = await running();

  reporter.capture({
    category: 'visor.test',
    level: 'error',
    template: 'It broke',
    error: new Error('boom'),
  });
  await stop();

  const [event] = itemsOf(sent, 'event');

  expect(event?.[1].sdk).toMatchObject({ settings: { infer_ip: 'never' } });
  expect(event?.[1].user).toBeUndefined();
});

test('a trace is never sampled or sent', async () => {
  const { sent, stop } = await running();

  Sentry.startSpan({ name: 'GET /api/chats', op: 'http.server' }, () => {});
  await stop();

  expect(sent).toEqual([]);
});
