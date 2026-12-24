import { expect, test } from 'bun:test';

import { NeedsSchema } from '@visor/shared/needs-you/needs-you-rows';
import type { Needs } from '@visor/shared/needs-you/needs-you-rows';

import { mountRoutes } from '~/lib/http/routes.fixture';
import { NOW, ticket } from '~/server/frame/today.fixture';

import { listenToNeeds } from './needs-stream.fixture';
import { jiraDashboard, needsDependencies } from './needs.fixture';
import { createNeedsRoutes } from './route';
import { createNeeds } from './service';
import type { NeedsService } from './service';

const answer = (revision = '0'): Needs => ({
  rows: [],
  dismissed: [],
  loading: false,
  revision,
});

const service = (read: NeedsService['read']): NeedsService => ({
  read,
  shared: async () => ({}),
  forget: () => {},
});

const mount = (needs: NeedsService, { signedIn = true } = {}) => {
  let commits = 0;
  let wake = () => {};
  const finished: string[] = [];
  const streams = new Set<() => void>();

  const routes = mountRoutes(
    '/api',
    createNeedsRoutes(needs, {
      commits: () => commits,
      wake: (woken) => {
        wake = woken;

        return () => {};
      },
      watch: () => () => {},
      streams,
      reads: new Set(),
      authenticated: async () => signedIn,
      finish: (request) => () => finished.push(new URL(request.url).search),
    }),
  );

  return {
    request: routes.request,
    commit: () => {
      commits += 1;
      wake();
    },
    finished,
    streams,
  };
};

test("passes the client's time zone on, and none for one that can't be a zone", async () => {
  const asked: (string | undefined)[] = [];

  const { request } = mount(
    service(async (timeZone) => {
      asked.push(timeZone);

      return answer();
    }),
  );

  const response = await request('/api/needs?timeZone=America%2FNew_York');

  expect(response.status).toBe(200);
  expect(NeedsSchema.safeParse(await response.json()).success).toBe(true);
  expect((await request('/api/needs')).status).toBe(200);
  expect((await request(`/api/needs?timeZone=${'A'.repeat(101)}`)).status).toBe(200);
  expect((await request('/api/needs?timeZone=UTC&timeZone=Asia%2FTokyo')).status).toBe(200);
  expect(asked).toEqual(['America/New_York', undefined, undefined, undefined]);
});

test('streams Needs you at once, and again once the dashboard it reads changes', async () => {
  let dashboard = jiraDashboard({ tickets: [ticket({ status: 'approval' })] });

  const needs = createNeeds(
    needsDependencies({ dashboard: async () => dashboard, now: () => NOW }),
  );

  const { request, commit } = mount(needs);
  const heard = listenToNeeds(await request('/api/needs/events?timeZone=UTC'));
  const first = await heard.needs();

  expect(first?.rows.map(({ id }) => id)).toEqual(['TEST-1']);

  dashboard = jiraDashboard({
    tickets: [
      ticket({ status: 'approval' }),
      ticket({ key: 'TEST-2', status: 'blocked', blocker: 'The tests need a database' }),
    ],
  });
  commit();

  const second = await heard.needs();

  expect(second?.rows.map(({ id, detail }) => [id, detail])).toEqual([
    ['TEST-1', 'Waiting for approval'],
    ['TEST-2', 'The tests need a database'],
  ]);
  expect(second?.revision).not.toBe(first?.revision);
  await heard.cancel();
});

test('streams in one time zone share one read, and each zone gets its own', async () => {
  const asked: (string | undefined)[] = [];

  const { request } = mount(
    service(async (timeZone) => {
      asked.push(timeZone);

      return answer(timeZone);
    }),
  );

  const streams = await Promise.all(
    ['UTC', 'UTC', 'Asia%2FTokyo'].map(async (zone) =>
      listenToNeeds(await request(`/api/needs/events?timeZone=${zone}`)),
    ),
  );

  const answers = await Promise.all(streams.map((each) => each.needs()));

  expect(answers.map((each) => each?.revision)).toEqual(['UTC', 'UTC', 'Asia/Tokyo']);
  expect(asked.toSorted((left, right) => (left ?? '').localeCompare(right ?? ''))).toEqual([
    'Asia/Tokyo',
    'UTC',
  ]);
  await Promise.all(streams.map((each) => each.cancel()));
});

test('a stream ends without a word once the session has, and releases its request', async () => {
  const { request, finished, streams } = mount(
    service(async () => answer()),
    { signedIn: false },
  );

  expect(
    await listenToNeeds(await request('/api/needs/events?timeZone=UTC')).next(),
  ).toBeUndefined();
  expect(finished).toEqual(['?timeZone=UTC']);
  expect(streams.size).toBe(0);
});
