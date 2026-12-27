import { setTimeout as delay } from 'node:timers/promises';

import type { ConversationId, ToolExecutionApi } from '@earendil-works/pi-durable';

import { ParentDoc } from '~/server/workflow/documents';

type Place = { endpoint: string; contextId?: string; pageIds: string[] };

export const owner = 1 as ConversationId;

const servers: { stop: (force: boolean) => unknown }[] = [];

export const stopFakeChromes = async () => {
  for (const server of servers.splice(0)) await server.stop(true);
};

export const fakeChrome = () => {
  const state = {
    contexts: new Set<string>(),
    targets: new Map<string, string>(),
    openers: new Map<string, string>(),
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

        const contextId =
          typeof params.browserContextId === 'string' ? params.browserContextId : '';

        state.targets.set(targetId, contextId);

        return { targetId };
      }
      case 'Target.getTargets':
        return {
          targetInfos: [...state.targets.keys()].map((targetId) => ({
            targetId,
            type: 'page',
            openerId: state.openers.get(targetId),
          })),
        };
      case 'Target.closeTarget':
        state.targets.delete(String(params.targetId));

        return {};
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

export const fakeApi = () => {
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
