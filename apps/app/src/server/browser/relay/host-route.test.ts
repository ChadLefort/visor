import { afterEach, expect, test } from 'bun:test';

import { MemoryStorage } from '@earendil-works/pi-durable';
import { PANE_CHECK_PATH, type PaneSeen } from '@visor/shared/browser-pane-check';
import {
  PANE_LINK_PATH,
  PANE_OPERATIONS,
  type PaneOperation,
} from '@visor/shared/browser-pane-relay';
import { eventually } from '@visor/testing/eventually.fixture';
import { Hono } from 'hono';
import * as z from 'zod/mini';

import { failure } from '@/lib/http/middleware.server';
import { createApiHandler } from '@/server/api';
import { createLocalFixture } from '@/server/auth/local.fixture';
import { createFixtureModels, openFixtureApplication } from '@/server/runtime/application.fixture';
import { loadConfig } from '@/server/runtime/config.fixture';

import { createLentPanes } from './host';
import { createPaneLinkedRoutes } from './host-route';
import { CAKE, fakeLink, fakePane, MAC, OTHER } from './pane.fixture';
import { linkedPartition } from './partition';

const cleanups: (() => unknown)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

test('the check address answers 204 to a cross-site navigation with no session, for any nonce', async () => {
  const local = await createLocalFixture();

  cleanups.push(local.close);

  const config = { ...loadConfig({ PUBLIC_ORIGIN: local.origin }), database: local.database };

  const app = await openFixtureApplication({
    config,
    storage: new MemoryStorage(),
    modelOptions: createFixtureModels().options,
    owner: local.owner,
  });

  cleanups.push(app.close);

  const api = createApiHandler(app, config, local.auth);

  cleanups.push(api.close);

  const navigate = (path: string, method = 'GET') =>
    api.fetch(
      new Request(`${config.origin}${path}`, {
        method,
        headers: {
          host: new URL(config.origin).host,
          'sec-fetch-site': 'cross-site',
          'sec-fetch-mode': 'navigate',
          'sec-fetch-dest': 'iframe',
        },
      }),
    );

  for (const nonce of ['0123456789abcdef0123456789abcdef', 'f'.repeat(32)]) {
    const answer = await navigate(`${PANE_CHECK_PATH}/${nonce}`);

    expect(answer.status).toBe(204);
    expect(answer.headers.get('cache-control')).toBe('no-store');
    expect(await answer.text()).toBe('');
  }

  for (const path of [
    `${PANE_CHECK_PATH}/${'A'.repeat(32)}`,
    `${PANE_CHECK_PATH}/${'a'.repeat(31)}`,
    `${PANE_CHECK_PATH}/${'a'.repeat(32)}/more`,
  ])
    expect((await navigate(path)).status).toBe(404);

  expect((await navigate(`${PANE_CHECK_PATH}/${'a'.repeat(32)}`, 'POST')).status).toBe(404);
});

const routes = () => {
  const links = fakeLink();
  let seen = (_report: PaneSeen) => {};
  const pane = fakePane(MAC, (report) => seen(report));

  cleanups.push(pane.stop);

  const host = createLentPanes({
    endpoint: pane.endpoint,
    origin: MAC,
    readSettings: async () => ({ linkedBrowserPane: true }),
    link: links.link,
    checkWaitMs: 300,
  });

  seen = host.seen;

  const app = new Hono()
    .onError(failure)
    .route(PANE_LINK_PATH, createPaneLinkedRoutes(host, links.link));

  const call = (
    operation: PaneOperation | string,
    body: unknown,
    headers = links.headers(CAKE),
    query = '',
  ) =>
    app.request(
      `${PANE_LINK_PATH}${operation.startsWith('/') ? operation : PANE_OPERATIONS[operation as PaneOperation].suffix}${query}`,
      {
        method: 'POST',
        headers: { ...Object.fromEntries(headers), 'content-type': 'application/json' },
        body: typeof body === 'string' ? body : JSON.stringify(body),
      },
    );

  return { app, pane, links, call };
};

test('a member drives its pane through every route, and each reply parses with its schema', async () => {
  const { app, pane, call } = routes();

  expect(
    [
      ...new Set(app.routes.filter(({ method }) => method === 'POST').map(({ path }) => path)),
    ].toSorted(),
  ).toEqual(
    Object.values(PANE_OPERATIONS)
      .map(({ suffix }) => `${PANE_LINK_PATH}${suffix}`)
      .toSorted(),
  );

  const parsed = async <S extends z.core.$ZodType>(
    contract: { suffix: string; response: S },
    body: unknown,
  ) => {
    const answer = await call(contract.suffix, body);

    expect(answer.status).toBe(200);

    return z.parse(contract.response, await answer.json());
  };

  const opening = parsed(PANE_OPERATIONS.open, {
    conversation: 'chat-a',
    url: 'https://example.com/',
  });

  const browser = await eventually(
    async () =>
      (await parsed(PANE_OPERATIONS.state, { conversations: ['chat-a'] })).browsers['chat-a'],
  );

  const view = pane.mount(browser.active, linkedPartition(CAKE, 'chat-a'));
  const page = { conversation: 'chat-a', screen: view.id };

  expect((await opening).screen).toBe(view.id);
  expect((await parsed(PANE_OPERATIONS.list, { conversation: 'chat-a' })).pages).toHaveLength(1);
  await parsed(PANE_OPERATIONS.snapshot, page);
  await parsed(PANE_OPERATIONS.click, { ...page, node: 'e1' });
  await parsed(PANE_OPERATIONS.type, { ...page, node: 'e1', text: 'hello' });
  await parsed(PANE_OPERATIONS.navigate, { ...page, url: 'https://example.com/next' });
  await parsed(PANE_OPERATIONS.screenshot, page);
  await parsed(PANE_OPERATIONS.tab, {
    conversation: 'chat-a',
    action: 'select',
    tab: browser.active,
  });
  await parsed(PANE_OPERATIONS.close, { conversation: 'chat-a' });

  const refused = await call('snapshot', page);

  expect(refused.status).toBe(404);
  expect(await refused.json()).toEqual({ code: 'not-found' });
});

test('an unknown key, a query, an unknown path and a body past its limit are refused', async () => {
  const { call } = routes();

  // Not JSON at all, so a 401 means the key was checked before the body was read.
  const stranger = await call('list', '{', new Headers({ authorization: 'Bearer pil_nobody' }));

  expect(stranger.status).toBe(401);
  expect(await stranger.json()).toEqual({ error: 'Unknown linked instance.' });
  expect((await call('list', { conversation: 'chat-a' }, undefined, '?x=1')).status).toBe(400);
  expect((await call('/secrets', {})).status).toBe(404);

  const large = await call('list', {
    conversation: 'chat-a',
    padding: 'x'.repeat(PANE_OPERATIONS.list.limit),
  });

  expect(large.status).toBe(400);
  expect(await large.json()).toMatchObject({ error: 'Request is too large.' });
  expect((await call('snapshot', { conversation: 'chat-a', screen: 'a/b' })).status).toBe(400);
});

test("a member that leaves is turned away, and the next member's call drops its panes", async () => {
  const { pane, links, call } = routes();
  const opening = call('open', { conversation: 'chat-a', url: 'https://example.com/' });

  const browser = await eventually(async () => {
    const answer = await call('state', { conversations: ['chat-a'] });

    return answer.status === 200
      ? z.parse(PANE_OPERATIONS.state.response, await answer.json()).browsers['chat-a']
      : undefined;
  });

  pane.mount(browser.active, linkedPartition(CAKE, 'chat-a'));
  expect((await opening).status).toBe(200);

  links.members.splice(links.members.indexOf(CAKE), 1);

  const removed = await call('list', { conversation: 'chat-a' });

  expect(removed.status).toBe(401);
  expect(await removed.json()).toEqual({ error: 'Unknown linked instance.' });

  expect((await call('list', { conversation: 'chat-a' }, links.headers(OTHER))).status).toBe(200);

  links.members.push(CAKE);

  const list = await call('list', { conversation: 'chat-a' });

  expect(await list.json()).toEqual({ pages: [] });
});
