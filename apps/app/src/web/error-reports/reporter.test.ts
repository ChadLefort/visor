import { afterAll, afterEach, beforeEach, expect, test } from 'bun:test';

import { CancelledError, QueryClient } from '@tanstack/react-query';
import type { AnyRouter } from '@tanstack/react-router';
import type { ErrorReportsStatus } from '@visor/shared/error-reports/error-reports';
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

const { flush, getClient } = await import('@sentry/browser');
const { startReports } = await import('./reporter');

const ON = {
  state: 'on',
  dsn: { web: 'https://key@o1.ingest.sentry.io/1' },
  release: 'visor@test',
  environment: 'development',
} as const;

type RouterOptions = { defaultOnCatch?: (error: unknown) => void };

const router = {
  options: {} as RouterOptions,
  update: (options: RouterOptions) => void (router.options = options),
};

const client = new QueryClient();
let stop: (() => void) | undefined;

const start = (status: ErrorReportsStatus | undefined) => {
  stop = startReports(status, client, router as unknown as AnyRouter);
};

const failQuery = (error: Error) =>
  client
    .query({
      // oxlint-disable-next-line visor/no-inline-query-keys -- a throwaway query that fails on purpose, nothing else reads it
      queryKey: ['failing', error.message],
      queryFn: () => Promise.reject(error),
      retry: false,
    })
    .catch(() => {});

const sentEvents = async () => {
  await flush();

  return sent
    .flatMap((envelope) =>
      envelope
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line)),
    )
    .filter((item: { exception?: unknown }) => item.exception);
};

const reported = async () =>
  (await sentEvents()).map((event) => event.exception.values[0].value as string);

beforeEach(() => {
  sent.length = 0;
});

afterEach(() => stop?.());

test('nothing starts or is reported until the server says reports are on', async () => {
  for (const status of [
    undefined,
    { state: 'off' },
    { state: 'unavailable' },
    { state: 'blocked', variable: 'DO_NOT_TRACK' },
    { ...ON, dsn: {} },
  ] as const) {
    start(status);
  }

  await failQuery(new Error('boom'));

  expect(getClient()).toBeUndefined();
  expect(sent).toEqual([]);
  expect(router.options.defaultOnCatch).toBeUndefined();
});

test('reports on start errors-only Sentry, and off stops reporting', async () => {
  start(ON);

  expect(getClient()?.getOptions()).toMatchObject({
    dsn: ON.dsn.web,
    release: 'visor@test',
    environment: 'development',
    defaultIntegrations: false,
    maxBreadcrumbs: 0,
    sendClientReports: false,
    dataCollection: { userInfo: false, cookies: false },
  });
  expect(getClient()?.getOptions().beforeBreadcrumb?.({})).toBeNull();

  await failQuery(new Error('boom'));
  router.options.defaultOnCatch?.(new Error('a page threw'));

  expect(await reported()).toEqual(['boom', 'a page threw']);

  stop?.();
  await failQuery(new Error('after'));

  expect(await reported()).toHaveLength(2);
  expect(router.options.defaultOnCatch).toBeUndefined();
});

test('the browser SDK tells Sentry never to infer where an error came from', async () => {
  start(ON);
  await failQuery(new Error('located'));

  const [event] = await sentEvents();

  expect(event?.sdk).toMatchObject({ settings: { infer_ip: 'never' } });
  expect(event?.user).toBeUndefined();
});

test('expected failures are dropped and the rest are scrubbed before sending', async () => {
  start(ON);

  for (const error of [
    new ApiError('Not found', 404),
    new ApiError('Server error', 500),
    new CancelledError(),
    new TypeError('Failed to fetch'),
    new Error('Failed to fetch dynamically imported module: /assets/x.js'),
    new Error("open '/Users/person/notes.md'"),
    'a rejection that was not an Error',
  ]) {
    router.options.defaultOnCatch?.(error);
  }

  expect(await reported()).toEqual(['open <text>', 'a rejection that was not an Error']);
});
