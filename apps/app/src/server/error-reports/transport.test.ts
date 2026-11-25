import { expect, test } from 'bun:test';

import * as Sentry from '@sentry/bun';

import { createErrorReporter, type Reporting } from './reporter';

// The real SDK with the reporter's own options, its network replaced by a list of what it would send.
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

test('spans tell Sentry never to infer an address or a browser from the connection', async () => {
  const { reporter, sent, stop } = await running();

  reporter.startSpan({ name: 'invoke_agent', op: 'gen_ai.invoke_agent', attributes: {} })?.end();
  await stop();

  const [container] = itemsOf(sent, 'span');

  expect(container?.[1].ingest_settings).toEqual({ infer_ip: 'never', infer_user_agent: 'never' });
});
