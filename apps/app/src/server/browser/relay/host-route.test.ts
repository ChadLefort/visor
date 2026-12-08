import { afterEach, expect, test } from 'bun:test';

import { MemoryStorage } from '@earendil-works/pi-durable';
import { PANE_CHECK_PATH } from '@visor/shared/browser/browser-pane-check';
import type { PaneSeen } from '@visor/shared/browser/browser-pane-check';
import { PANE_LINK_PATH, PANE_OPERATIONS } from '@visor/shared/browser/browser-pane-relay';
import type { PaneOperation } from '@visor/shared/browser/browser-pane-relay';
import { eventually } from '@visor/testing/eventually.fixture';
import { Hono } from 'hono';
import * as z from 'zod/mini';

import { failure } from '~/lib/http/middleware.server';
import { createApiHandler } from '~/server/api/api';
import { createLocalFixture } from '~/server/auth/local.fixture';
import { createDesktopBrowsers } from '~/server/browser/desktop';
import { createFixtureModels, openFixtureApplication } from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';

import { createLentPanes } from './host';
import { createPaneLinkedRoutes } from './host-route';
import { CAKE, MAC } from './link.fixture';
import { fakeLink, fakePane, fixtureResolve } from './pane.fixture';
import { linkedPartition } from './partition';

const cleanups: (() => unknown)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

test('the check address answers a cross-site navigation with no session', async () => {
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

  const answer = await api.fetch(
    new Request(`${config.origin}${PANE_CHECK_PATH}/${'0'.repeat(32)}`, {
      headers: {
        host: new URL(config.origin).host,
        'sec-fetch-site': 'cross-site',
        'sec-fetch-mode': 'navigate',
        'sec-fetch-dest': 'iframe',
      },
    }),
  );

  expect(answer.status).toBe(204);
});

const routes = async () => {
  const links = await fakeLink();
  let seen = (_report: PaneSeen) => {};
  const pane = fakePane(MAC, (report) => seen(report));

  cleanups.push(pane.stop, links.link.close);

  const host = createLentPanes({
    desktop: createDesktopBrowsers(pane.endpoint),
    origin: MAC,
    readSettings: async () => ({ linkedBrowserPane: true }),
    link: links.link,
    checkWaitMs: 300,
    resolve: fixtureResolve,
  });

  seen = host.seen;

  const app = new Hono()
    .onError(failure)
    .route(PANE_LINK_PATH, createPaneLinkedRoutes(host, links.link));

  const call = (operation: string, body: unknown, headers?: Headers, query = '') => {
    const suffix = operation.startsWith('/')
      ? operation
      : PANE_OPERATIONS[operation as PaneOperation].suffix;

    const path = `${PANE_LINK_PATH}${suffix}${query}`;
    const text = typeof body === 'string' ? body : JSON.stringify(body);

    return app.request(`${MAC}${path}`, {
      method: 'POST',
      headers: {
        ...Object.fromEntries(headers ?? links.signed(CAKE, path, text)),
        'content-type': 'application/json',
      },
      body: text,
    });
  };

  return { pane, links, call };
};

test('a member drives its pane through every route, and each reply parses with its schema', async () => {
  const { pane, call } = await routes();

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
  const { call } = await routes();

  // Not JSON at all, so a 401 means who it names was checked before the body was read.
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

test('a call counts only as signed: once, with the body it was signed over', async () => {
  const { links, call } = await routes();
  const path = `${PANE_LINK_PATH}${PANE_OPERATIONS.list.suffix}`;
  const body = JSON.stringify({ conversation: 'chat-a' });
  const signed = links.signed(CAKE, path, body);

  expect((await call('list', body, signed)).status).toBe(200);
  expect((await call('list', body, signed)).status).toBe(401);
  expect(
    (await call('list', { conversation: 'chat-b' }, links.signed(CAKE, path, body))).status,
  ).toBe(401);
});

test('a member that leaves is turned away', async () => {
  const { links, call } = await routes();

  await links.remove(CAKE);

  const removed = await call('list', { conversation: 'chat-a' });

  expect(removed.status).toBe(401);
  expect(await removed.json()).toEqual({ error: 'Unknown linked instance.' });
});
