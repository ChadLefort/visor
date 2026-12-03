import { expect, test } from 'bun:test';

import { NEEDS_EVENT, NeedsSchema } from '@visor/shared/needs-you/needs-you-rows';
import type { Needs } from '@visor/shared/needs-you/needs-you-rows';

import { mountRoutes } from '~/lib/http/routes.fixture';
import { NOW, ticket } from '~/server/frame/today.fixture';

import { jiraDashboard, needsDependencies } from './needs.fixture';
import { createNeedsRoutes } from './route';
import { createNeeds } from './service';
import type { NeedsService } from './service';

const answer = (revision = '0'): Needs => ({
  rows: [],
  dismissed: [],
  stale: [],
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
  const finished: string[] = [];
  const streams = new Set<() => void>();

  const routes = mountRoutes(
    '/api',
    createNeedsRoutes(needs, {
      commits: () => commits,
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
    },
    finished,
    streams,
  };
};

const listen = (response: Response) => {
  const reader = response.body?.getReader();
  const decoder = new TextDecoder();
  let text = '';

  if (!reader) throw new Error('The stream has no body.');

  const next = async (): Promise<{ event: string; data: string } | undefined> => {
    for (let end = text.indexOf('\n\n'); end === -1; end = text.indexOf('\n\n')) {
      const { done, value } = await reader.read();

      if (done) return undefined;

      text += decoder.decode(value, { stream: true });
    }

    const end = text.indexOf('\n\n');
    const block = text.slice(0, end);

    text = text.slice(end + 2);

    return {
      event: /^event: (.*)$/m.exec(block)?.[1] ?? 'message',
      data: /^data: ?(.*)$/m.exec(block)?.[1] ?? '',
    };
  };

  const needs = async () => {
    for (let heard = await next(); heard; heard = await next()) {
      if (heard.event === NEEDS_EVENT) return NeedsSchema.parse(JSON.parse(heard.data));
    }

    return undefined;
  };

  return { next, needs, cancel: () => reader.cancel() };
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
  const heard = listen(await request('/api/needs/events?timeZone=UTC'));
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
      listen(await request(`/api/needs/events?timeZone=${zone}`)),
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

  expect(await listen(await request('/api/needs/events?timeZone=UTC')).next()).toBeUndefined();
  expect(finished).toEqual(['?timeZone=UTC']);
  expect(streams.size).toBe(0);
});
