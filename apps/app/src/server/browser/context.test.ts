import { afterEach, expect, test } from 'bun:test';
import { setTimeout as delay } from 'node:timers/promises';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { ConversationId, ToolExecutionApi } from '@earendil-works/pi-durable';

import { ParentDoc } from '@/server/workflow/documents';

import { chromePages, disposeChromeContext, openChromePage } from './context';

type Place = { endpoint: string; contextId?: string; pageIds: string[] };

const owner = 1 as ConversationId;
const servers: { stop: (force: boolean) => unknown }[] = [];

afterEach(async () => {
  for (const server of servers.splice(0)) await server.stop(true);
});

// A Chrome that answers the Target commands the context opens and closes pages with.
const fakeChrome = () => {
  const state = {
    contexts: new Set<string>(),
    targets: new Map<string, string>(),
    disposed: [] as string[],
  };

  let next = 0;

  const result = (method: string, params: Record<string, unknown>) => {
    switch (method) {
      case 'Target.getBrowserContexts':
        return { browserContextIds: [...state.contexts] };
      case 'Target.createBrowserContext': {
        const contextId = `context-${++next}`;

        state.contexts.add(contextId);

        return { browserContextId: contextId };
      }
      case 'Target.disposeBrowserContext':
        state.contexts.delete(String(params.browserContextId));
        state.disposed.push(String(params.browserContextId));

        return {};
      case 'Target.createTarget': {
        const targetId = `page-${++next}`;

        state.targets.set(targetId, String(params.browserContextId ?? ''));

        return { targetId };
      }
      default:
        return {};
    }
  };

  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch(request, server) {
      if (new URL(request.url).pathname.startsWith('/devtools/browser/')) {
        if (server.upgrade(request)) return;

        return new Response('upgrade failed', { status: 400 });
      }

      return Response.json({
        webSocketDebuggerUrl: `ws://127.0.0.1:${server.port}/devtools/browser/browser-1`,
      });
    },
    websocket: {
      async message(socket, message) {
        const { id, method, params } = JSON.parse(String(message)) as {
          id: number;
          method: string;
          params?: Record<string, unknown>;
        };

        // A little latency lets two opens interleave, as a primary and its subagent's do.
        await delay(5);
        socket.send(JSON.stringify({ id, result: result(method, params ?? {}) }));
      },
    },
  });

  servers.push(server);

  return { state, server, endpoint: `http://127.0.0.1:${server.port}` };
};

// One conversation's browser record, committed one change at a time as Pi Durable does.
const fakeApi = () => {
  const doc: { context?: Place } = {};
  let line = Promise.resolve();

  const api = {
    conversationId: owner,
    snapshot: async (token: unknown) =>
      token === ParentDoc ? undefined : structuredClone({ ...doc }),
    commit: (change: (tx: { doc: () => Promise<typeof doc> }) => Promise<unknown>) => {
      const run = line.then(() => change({ doc: async () => doc }));

      line = run.then(
        () => undefined,
        () => undefined,
      );

      return run;
    },
  } as unknown as ToolExecutionApi;

  return { api, doc };
};

test('a primary and its subagent opening at once share one private context', async () => {
  const chrome = fakeChrome();
  const { api, doc } = fakeApi();

  const pages = await Promise.all([
    openChromePage(api, chrome.endpoint, 'http://localhost:3000/', BACKGROUND_CONTEXT),
    openChromePage(api, chrome.endpoint, 'http://localhost:3000/a', BACKGROUND_CONTEXT),
  ]);

  const contextId = doc.context?.contextId;

  expect(doc.context?.pageIds.toSorted()).toEqual(pages.toSorted());
  expect([...chrome.state.contexts]).toEqual([contextId ?? '']);

  for (const page of pages) expect(chrome.state.targets.get(page)).toBe(contextId ?? '');
});

test('a chat that moved into a project no longer reaches its shared pages', async () => {
  const chrome = fakeChrome();
  const { api } = fakeApi();

  const page = await openChromePage(
    api,
    chrome.endpoint,
    'http://a.test/',
    BACKGROUND_CONTEXT,
    true,
  );

  expect([...(await chromePages(api, BACKGROUND_CONTEXT, true))]).toEqual([page]);
  expect((await chromePages(api, BACKGROUND_CONTEXT, false)).size).toBe(0);
});

test('closing uses the Chrome the context was opened in, and keeps it when that fails', async () => {
  const chrome = fakeChrome();
  const { api, doc } = fakeApi();

  await openChromePage(api, chrome.endpoint, 'http://a.test/', BACKGROUND_CONTEXT);

  const contextId = doc.context?.contextId ?? '';

  await disposeChromeContext(api, owner, BACKGROUND_CONTEXT);

  expect(chrome.state.disposed).toEqual([contextId]);
  expect(doc.context).toBeUndefined();

  await openChromePage(api, chrome.endpoint, 'http://a.test/', BACKGROUND_CONTEXT);
  await chrome.server.stop(true);

  await expect(disposeChromeContext(api, owner, BACKGROUND_CONTEXT)).rejects.toThrow();
  expect(doc.context?.pageIds).toHaveLength(1);
});
