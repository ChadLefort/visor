import { afterAll, beforeEach, expect, mock, test } from 'bun:test';

import { CancelledError, QueryClient } from '@tanstack/react-query';
import type { AnyRouter } from '@tanstack/react-router';
import { ApiError } from '@visor/ui/api';

type Options = {
  beforeSend: (event: object, hint: { originalException?: unknown }) => object | null;
  beforeBreadcrumb: () => null;
} & Record<string, unknown>;

// The module as it is, for the tests in other files that need the real one.
const real = await import('@sentry/browser');

afterAll(async () => {
  await mock.module('@sentry/browser', () => real);
});

const calls = { inits: [] as Options[], closes: 0, captured: [] as unknown[] };
const integration = () => ({ name: 'integration' });

await mock.module('@sentry/browser', () => ({
  init: (options: Options) => calls.inits.push(options),
  close: async () => void (calls.closes += 1),
  captureException: (error: unknown) => calls.captured.push(error),
  globalHandlersIntegration: integration,
  eventFiltersIntegration: integration,
  linkedErrorsIntegration: integration,
  dedupeIntegration: integration,
}));

const { applyErrorReports } = await import('./apply');

const on = {
  state: 'on',
  dsn: { web: 'https://abc@o1.ingest.sentry.io/2' },
  release: 'visor@1',
  environment: 'production',
} as const;

type RouterOptions = { defaultOnCatch?: (error: unknown) => void };

const fakeRouter = () => {
  const router = {
    options: {} as RouterOptions,
    update: (options: RouterOptions) => void (router.options = options),
  };

  return router;
};

const client = new QueryClient();

const failQuery = (error: Error) =>
  client
    .query({
      // oxlint-disable-next-line visor/no-inline-query-keys -- a throwaway query that fails on purpose, nothing else reads it
      queryKey: ['failing', error.message],
      queryFn: () => Promise.reject(error),
      retry: false,
    })
    .catch(() => {});

const router = fakeRouter();

const apply = (status: Parameters<typeof applyErrorReports>[0]) =>
  applyErrorReports(status, client, router as unknown as AnyRouter);

beforeEach(async () => {
  await apply({ state: 'off' });
  Object.assign(calls, { inits: [], closes: 0, captured: [] });
});

test('nothing starts or is reported until the server says reports are on', async () => {
  for (const status of [undefined, { state: 'off' }, { state: 'unavailable' }] as const) {
    await apply(status);
  }

  await failQuery(new Error('boom'));

  expect(calls).toEqual({ inits: [], closes: 0, captured: [] });
  expect(router.options.defaultOnCatch).toBeUndefined();
});

test('reports on start errors-only Sentry once, and off stops reporting', async () => {
  await apply(on);
  await apply(on);

  expect(calls.inits).toHaveLength(1);
  expect(calls.inits[0]).toMatchObject({
    dsn: on.dsn.web,
    release: 'visor@1',
    environment: 'production',
    defaultIntegrations: false,
    maxBreadcrumbs: 0,
    sendClientReports: false,
    dataCollection: { userInfo: false, cookies: false },
  });
  expect(calls.inits[0]?.beforeBreadcrumb()).toBeNull();

  const error = new Error('boom');

  await failQuery(error);
  router.options.defaultOnCatch?.(new Error('a page threw'));

  expect(calls.captured).toEqual([error, new Error('a page threw')]);

  await apply({ state: 'blocked', variable: 'DO_NOT_TRACK' });
  await failQuery(new Error('after'));

  expect(calls.closes).toBe(1);
  expect(calls.captured).toHaveLength(2);
  expect(router.options.defaultOnCatch).toBeUndefined();
});

test('expected failures are dropped and the rest are scrubbed before sending', async () => {
  await apply(on);

  const send = (originalException: unknown) =>
    calls.inits[0]?.beforeSend(
      { exception: { values: [{ value: "open '/Users/person/notes.md'" }] }, user: { id: 1 } },
      { originalException },
    );

  expect(send(new ApiError('Not found', 404))).toBeNull();
  expect(send(new ApiError('Server error', 500))).toBeNull();
  expect(send(new CancelledError())).toBeNull();
  expect(send(new TypeError('Failed to fetch'))).toBeNull();
  expect(send(new Error('Failed to fetch dynamically imported module: /assets/x.js'))).toBeNull();
  expect(send(new Error('boom'))).toEqual({
    exception: { values: [{ value: 'open <text>' }] },
  });
  expect(send('a rejection that was not an Error')).not.toBeNull();
});
