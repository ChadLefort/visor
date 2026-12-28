import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { MemoryStorage } from '@earendil-works/pi-durable';
import type { ToolExecutionApi } from '@earendil-works/pi-durable';
import { desktopBrowserMarker } from '@visor/shared/browser/browser-marker';
import {
  BROWSER_RELAY_ERROR_TOO_LARGE,
  BROWSER_RELAY_ROUTES,
} from '@visor/shared/browser/native-browser-relay';
import type { BrowserRelayCommand } from '@visor/shared/browser/native-browser-relay';
import { eventually } from '@visor/testing/eventually.fixture';
import { Hono } from 'hono';

import { apiHeaders, failure } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import { createApiHandler } from '~/server/api/api';
import { createAuthFixture } from '~/server/auth/auth.fixture';
import { noDeviceScreens } from '~/server/devices/screens.fixture';
import { createConfinement } from '~/server/files/confinement';
import {
  createFixtureModels,
  FIXTURE_OWNER,
  openFixtureApplication,
} from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';

import { ResponseTooLarge } from './cdp';
import { createDesktopBrowsers } from './desktop';
import { createBrowserRelay } from './native-relay';
import { createBrowserRelayRoutes } from './native-relay-route';
import { evaluated } from './page-answers.fixture';
import { createBrowserTools } from './tools';

const HOST = '4a8f12c0-7d3e-4b2a-9c51-6e0f3d1a2b4c';
const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const readCommands = (response: Response) => {
  const reader = response.body?.getReader();
  const decoder = new TextDecoder();
  let buffered = '';

  return async (): Promise<BrowserRelayCommand> => {
    for (;;) {
      const match = /event: command\ndata: (.*)\n\n/.exec(buffered);

      if (match) {
        buffered = buffered.slice(match.index + match[0].length);

        return JSON.parse(match[1] ?? '') as BrowserRelayCommand;
      }

      const chunk = await reader?.read();

      if (!chunk || chunk.done) throw new Error('Relay stream ended.');

      buffered += decoder.decode(chunk.value, { stream: true });
    }
  };
};

const createRelayHarness = () => {
  const desktopBrowsers = createDesktopBrowsers();
  const relay = createBrowserRelay(desktopBrowsers.connect);
  const streams = new Set<() => void>();

  const api = new Hono<ApiEnv>()
    .onError(failure)
    .use(apiHeaders)
    .use(async (c, next) => {
      c.set('session', { owner: FIXTURE_OWNER, sessionId: c.req.header('x-session') ?? 'mac' });
      c.set('authorized', async () => true);
      await next();
    })
    .route(
      '/api',
      createBrowserRelayRoutes(relay, (c) => ({ streams, authorized: c.var.authorized })),
    );

  const post = (path: string, body: unknown, session = 'mac') =>
    api.request(`/api${path}`, {
      method: 'POST',
      headers: { 'x-session': session, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });

  const openHost = async (host = HOST, session = 'mac') => {
    const abort = new AbortController();

    const response = await api.request(
      new Request(`http://visor.test/api${BROWSER_RELAY_ROUTES.events}?host=${host}`, {
        headers: { 'x-session': session },
        signal: abort.signal,
      }),
    );

    return {
      response,
      nextCommand: readCommands(response),
      reply: (requestId: string, body: { result?: unknown; error?: string }) =>
        post(BROWSER_RELAY_ROUTES.reply, { host, requestId, ...body }, session),
      emit: (
        sessionId: string,
        body: { method?: string; params?: Record<string, unknown>; detached?: boolean },
      ) => post(BROWSER_RELAY_ROUTES.event, { host, sessionId, ...body }, session),
      close: () => abort.abort(),
    };
  };

  cleanups.push(async () => {
    relay.close();

    for (const close of streams) close();
  });

  return { desktopBrowsers, relay, post, openHost };
};

test('unauthenticated callers cannot open or answer the browser relay', async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-browser-relay-'));
  const config = { ...loadConfig({}), database: join(root, 'state.sqlite') };
  const owner = await createAuthFixture(config.origin);

  const app = await openFixtureApplication({
    config,
    storage: new MemoryStorage(),
    modelOptions: createFixtureModels().options,
  });

  const api = createApiHandler(app, config, owner.auth);

  cleanups.push(async () => {
    await api.close();
    await app.close();
    await owner.close();
    await rm(root, { recursive: true, force: true });
  });

  const call = (path: string, init?: { method?: string; body?: string }) =>
    api.fetch(
      new Request(`${config.origin}${path}`, {
        ...init,
        headers: { Host: new URL(config.origin).host, Origin: config.origin },
      }),
    );

  expect((await call(`/api${BROWSER_RELAY_ROUTES.events}?host=${HOST}`)).status).toBe(401);
  expect(
    (
      await call(`/api${BROWSER_RELAY_ROUTES.reply}`, {
        method: 'POST',
        body: JSON.stringify({ host: HOST, requestId: HOST, result: {} }),
      })
    ).status,
  ).toBe(401);
  expect(
    (
      await call(`/api${BROWSER_RELAY_ROUTES.event}`, {
        method: 'POST',
        body: JSON.stringify({ host: HOST, sessionId: HOST, detached: true }),
      })
    ).status,
  ).toBe(401);
});

test('replies from another session are rejected and do not settle pending relay requests', async () => {
  const { desktopBrowsers, openHost, post } = createRelayHarness();
  const host = await openHost(HOST, 'owner-session');

  expect(host.response.status).toBe(200);
  expect(desktopBrowsers.available()).toBe(true);

  const listing = desktopBrowsers.transport!.listTargets(AbortSignal.timeout(5000));
  const command = await host.nextCommand();

  expect(command.kind).toBe('list');

  const requestId = command.kind === 'list' ? command.requestId : '';

  const wrong = await post(
    BROWSER_RELAY_ROUTES.reply,
    { host: HOST, requestId, result: { targets: [] } },
    'other-session',
  );

  expect(wrong.status).toBe(404);

  const right = await host.reply(requestId, { result: { targets: [] } });

  expect(right.status).toBe(200);
  expect(await listing).toEqual([]);
  host.close();
  expect(desktopBrowsers.available()).toBe(false);
});

test('screen tools drive a browser tab end to end through the authenticated relay without a port', async () => {
  const { desktopBrowsers, openHost } = createRelayHarness();
  const host = await openHost();
  const tabs: { id: string; title: string; url: string }[] = [];
  let running = true;

  const pump = (async () => {
    while (running) {
      let command: BrowserRelayCommand;

      try {
        command = await host.nextCommand();
      } catch {
        break;
      }

      if (command.kind === 'list') {
        await host.reply(command.requestId, { result: { targets: tabs } });
      } else if (command.kind === 'open') {
        await host.reply(command.requestId, { result: { ok: true } });
      } else if (command.kind === 'send') {
        const target = tabs[0];

        if (command.method === 'Page.navigate' && target) {
          target.url = String(command.params.url);
          target.title = 'Log on';
          await host.reply(command.requestId, { result: { frameId: 'main' } });
        } else if (command.method === 'Page.getFrameTree' && target) {
          await host.reply(command.requestId, {
            result: { frameTree: { frame: { id: 'main', loaderId: '1', url: target.url } } },
          });
        } else if (command.method === 'Page.createIsolatedWorld') {
          await host.reply(command.requestId, { result: { executionContextId: 3 } });
        } else if (command.method === 'Runtime.evaluate') {
          await host.reply(command.requestId, {
            result: { result: { value: evaluated(command.params.expression) } },
          });
        } else if (command.method === 'Page.setLifecycleEventsEnabled') {
          await host.emit(command.sessionId, {
            method: 'Page.lifecycleEvent',
            params: { name: 'networkIdle', loaderId: '1' },
          });
          await host.reply(command.requestId, { result: {} });
        } else if (command.method === 'Accessibility.getFullAXTree') {
          await host.reply(command.requestId, {
            result: {
              nodes: [{ nodeId: '1', role: { value: 'button' }, name: { value: 'Log on' } }],
            },
          });
        } else {
          await host.reply(command.requestId, { result: {} });
        }
      }
    }
  })();

  const tools = createBrowserTools(
    async () => ({
      transport: desktopBrowsers.transport,
      workspace: '/tmp/workspace',
      owned: {
        list: async () => desktopBrowsers.pages('chat-1'),
        open: async (url, signal) => ({
          page: await desktopBrowsers.open('chat-1', url, signal ?? AbortSignal.timeout(5000)),
        }),
      },
    }),
    createConfinement('/memory'),
    noDeviceScreens,
  );

  const screen = tools.find((tool) => tool.name === 'screen')!;

  const call = (args: Record<string, unknown>) =>
    screen.execute(args, {} as ToolExecutionApi, BACKGROUND_CONTEXT);

  const opening = call({ action: 'open', url: 'http://127.0.0.1:41234/login' });
  const tabId = (await eventually(() => desktopBrowsers.get('chat-1'))).id;

  tabs.push({ id: 'tab-native-1', title: desktopBrowserMarker(tabId), url: 'about:blank' });

  const opened = JSON.parse(
    ((await opening).output?.[0] as { type: 'text'; text: string }).text,
  ) as { screen: string };

  expect(opened.screen).toBe('page:tab-native-1');

  const snapshot = (
    (await call({ action: 'snapshot' })).output?.[0] as {
      type: 'text';
      text: string;
    }
  ).text;

  expect(snapshot).toBe('http://127.0.0.1:41234/login\n- button "Log on"');

  running = false;
  host.close();
  await pump;
});

test('one tab with a very long address, title or icon leaves every tab listed', async () => {
  const { desktopBrowsers, openHost } = createRelayHarness();
  const host = await openHost();
  const listing = desktopBrowsers.transport!.listTargets(AbortSignal.timeout(5000));
  const command = await host.nextCommand();
  const long = 'a'.repeat(9000);

  await host.reply(command.kind === 'list' ? command.requestId : '', {
    result: {
      targets: [
        { id: 'tab-1', title: 'Page', url: 'https://example.test/' },
        {
          id: 'tab-2',
          title: long,
          url: `https://example.test/${long}`,
          faviconUrl: `data:image/png;base64,${long}`,
        },
      ],
    },
  });

  expect((await listing).map(({ id }) => id)).toEqual(['tab-1', 'tab-2']);
  host.close();
});

test('relay forwards CDP events and maps oversized replies to ResponseTooLarge', async () => {
  const { desktopBrowsers, openHost } = createRelayHarness();
  const host = await openHost();
  const seenEvents: Record<string, unknown>[] = [];
  let openedSessionId = '';

  const pump = (async () => {
    for (;;) {
      let command: BrowserRelayCommand;

      try {
        command = await host.nextCommand();
      } catch {
        break;
      }

      if (command.kind === 'list') {
        await host.reply(command.requestId, {
          result: { targets: [{ id: 'tab-1', title: 'Page', url: 'https://example.test/' }] },
        });
      } else if (command.kind === 'open') {
        openedSessionId = command.sessionId;
        await host.reply(command.requestId, { result: { ok: true } });
      } else if (command.kind === 'send') {
        if (command.method === 'Target.setAutoAttach') {
          await host.emit(openedSessionId, {
            method: 'Target.attachedToTarget',
            params: { sessionId: 'child-1', targetInfo: { type: 'iframe', url: 'https://a.test' } },
          });
          await host.reply(command.requestId, { result: {} });
        } else if (command.method === 'Accessibility.getFullAXTree') {
          await host.reply(command.requestId, { error: BROWSER_RELAY_ERROR_TOO_LARGE });
        }
      }
    }
  })();

  const [target] = await desktopBrowsers.transport!.listTargets(AbortSignal.timeout(5000));
  const cdp = await target.connect(AbortSignal.timeout(5000));

  cdp.on('Target.attachedToTarget', (params) => seenEvents.push(params));
  await cdp.send('Target.setAutoAttach', { autoAttach: true, flatten: true });
  expect(seenEvents).toEqual([
    { sessionId: 'child-1', targetInfo: { type: 'iframe', url: 'https://a.test' } },
  ]);

  await expect(cdp.send('Accessibility.getFullAXTree')).rejects.toBeInstanceOf(ResponseTooLarge);

  cdp.close();
  host.close();
  await pump;
});
