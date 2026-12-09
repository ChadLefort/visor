import {
  ExtensionCapabilitySchema,
  ExtensionReceiverPollSchema,
  ExtensionReceiverSchema,
} from '@visor/shared/browser/browser-extension';
import type { ExtensionCapture, ExtensionReceiver } from '@visor/shared/browser/browser-extension';
import { EXTENSION_CLIENT_PATH } from '@visor/shared/browser/browser-extension-client';
import { Hono } from 'hono';

import { apiHeaders, failure } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import {
  createExtensionClientRoutes,
  createExtensionOwnerRoutes,
} from '~/server/browser-extension/route';
import { createBrowserExtension } from '~/server/browser-extension/service';
import { createMemorySecretRows } from '~/server/database/secret-rows';
import { defaultSettings } from '~/server/settings/settings';

import { extensionPick, extensionTicket } from './extension-draft.fixture';

const createBackend = (origin: string) =>
  createBrowserExtension({
    origin,
    row: createMemorySecretRows()('browser-extension'),
    settings: async () => ({
      ...defaultSettings(),
      origin,
      instanceName: 'Fixture Visor',
      instanceColor: '#4ec9b0',
      instanceIcon: 'laptop',
    }),
    dashboard: async () => ({
      tickets: [],
      chats: [
        extensionTicket,
        { ...extensionTicket, key: 'chat-next', summary: 'Next conversation' },
      ],
      jira: { enabled: false, baseline: false },
      archivedCount: 0,
      doneTodos: 0,
      capabilities: { chrome: false },
    }),
    instanceStatus: async () => ({}),
    link: {
      peers: () => [],
      peer: () => undefined,
      current: () => false,
      extensionRequest: async () => {
        throw new Error('This fixture has no linked backend.');
      },
    },
  });

export const OWNER_COOKIE = 'fixture-owner=fixture-session';
const CLIENT_ORIGIN = `chrome-extension://${'a'.repeat(32)}`;
const BASE = '/api/browser-extension';

export const extensionDraftBackend = (
  origin: string,
  { until, changed }: { until: (check: () => boolean) => Promise<void>; changed: () => void },
) => {
  const service = createBackend(origin);
  const unsubscribe = service.pairings.subscribe(changed);

  const owner = new Hono<ApiEnv>()
    .onError(failure)
    .use(apiHeaders)
    .use('*', async (context, next) => {
      if (context.req.header('cookie') !== OWNER_COOKIE) {
        return context.json({ error: 'Fixture owner required.' }, 401);
      }

      context.set('session', {
        owner: { id: 'fixture-owner', username: 'fixture', name: 'Fixture owner' },
        sessionId: 'fixture-session',
      });
      context.set('authorized', async () => true);
      await next();
    })
    .route('/api', createExtensionOwnerRoutes(service));

  const client = new Hono()
    .onError(failure)
    .use(apiHeaders)
    .route(EXTENSION_CLIENT_PATH, createExtensionClientRoutes(service));

  const receivers = new Map<string, ExtensionReceiver>();

  const track = async (path: string, request: Request, response: Response) => {
    if (!response.ok) return;

    if (path.endsWith('/receiver/register')) {
      const receiver = ExtensionReceiverSchema.parse(await request.json());

      receivers.set(receiver.id, receiver);
    } else if (path.endsWith('/receiver/unregister')) {
      receivers.delete(ExtensionReceiverPollSchema.parse(await request.json()).receiverId);
    }
  };

  const handle = async (request: Request) => {
    const path = new URL(request.url).pathname;

    if (!/\/browser-extension\/(?:pairings(?:\/|$)|receiver\/)/.test(path)) {
      return client.fetch(request, { address: '127.0.0.1' });
    }

    const sent = request.clone();
    const response = await owner.fetch(request, { address: '127.0.0.1' });

    await track(path, sent, response);

    return response;
  };

  // Headers are set once it's made, since happy-dom's Request drops Origin and Cookie given to it.
  const send = (path: string, method: string, headers: Record<string, string>, body?: unknown) => {
    const request = new Request(new URL(`${BASE}${path}`, origin), {
      method,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });

    for (const [name, value] of Object.entries({
      ...headers,
      'Content-Type': 'application/json',
    })) {
      request.headers.set(name, value);
    }

    return handle(request);
  };

  const ownerRequest = (path: string, body?: unknown, method = 'POST') =>
    send(path, method, { Cookie: OWNER_COOKIE }, body);

  const issueCode = async () => {
    const response = await ownerRequest('/pairings', { approve: true });

    if (!response.ok) throw new Error(`Fixture pairing code failed: ${response.status}`);

    return (await response.json()).code;
  };

  let token: string | undefined;

  const pair = async () => {
    const response = await send(
      '/client/redeem',
      'POST',
      { Origin: CLIENT_ORIGIN },
      { code: await issueCode() },
    );

    token = ExtensionCapabilitySchema.parse(await response.json()).token;
  };

  // Desktop windows listen once an extension's paired.
  const ready = async () => {
    if (!token) await pair();

    await until(() => receivers.size === 1);
  };

  const deliver = async (
    pick = extensionPick(),
    key = extensionTicket.key,
    id = crypto.randomUUID(),
  ) => {
    if (!token) await pair();

    const capture: ExtensionCapture = { id, origin, key, pick };

    return send(
      '/client/captures',
      'POST',
      { Origin: CLIENT_ORIGIN, Authorization: `Bearer ${token}` },
      capture,
    );
  };

  return {
    service,
    handle,
    receivers: () => [...receivers.values()],
    ready,
    deliver,
    issueCode,
    ownerRequest,
    close: () => {
      unsubscribe();
      service.close();
    },
  };
};
