/** @vitest-environment happy-dom */
import { expect, test } from 'bun:test';

import * as Sentry from '@sentry/browser';
import { REPORT_DATA_COLLECTION } from '@visor/shared/error-report-scrub';

// The real browser SDK with what Visor collects, its network replaced by a list of what it would send.
test('the browser SDK tells Sentry never to infer where an error came from', async () => {
  const sent: unknown[] = [];

  Sentry.init({
    dsn: 'https://key@o1.ingest.sentry.io/1',
    defaultIntegrations: false,
    dataCollection: REPORT_DATA_COLLECTION,
    transport: () => ({
      send: async (envelope) => {
        sent.push(envelope);

        return {};
      },
      flush: async () => true,
    }),
  });
  Sentry.captureException(new Error('boom'));
  await Sentry.close();

  const items = (sent as [unknown, [{ type: string }, Record<string, unknown>][]][]).flatMap(
    ([, parts]) => parts,
  );

  const [event] = items.filter(([header]) => header.type === 'event');

  expect(event?.[1].sdk).toMatchObject({ settings: { infer_ip: 'never' } });
});
