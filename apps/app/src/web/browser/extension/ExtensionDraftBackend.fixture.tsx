import { ExtensionCapabilitySchema, type ExtensionCapture } from '@visor/shared/browser-extension';
import { EXTENSION_CLIENT_PATH } from '@visor/shared/browser-extension-client';
import { Hono } from 'hono';

import { type ApiEnv, apiHeaders, failure } from '@/lib/http/middleware.server';
import {
  createExtensionClientRoutes,
  createExtensionOwnerRoutes,
} from '@/server/browser-extension/route';
import { createBrowserExtension } from '@/server/browser-extension/service';
import { createMemorySecretRows } from '@/server/database/secret-rows';
import { defaultSettings } from '@/server/settings/settings';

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
      archivedTickets: 0,
      doneTodos: 0,
      capabilities: { worktrees: false, chrome: false },
    }),
    link: {
      view: () => ({ linked: false }),
      sender: () => undefined,
      extensionRequest: async () => {
        throw new Error('This fixture has no linked backend.');
      },
    },
  });

export const OWNER_COOKIE = 'fixture-owner=fixture-session';
const CLIENT_ORIGIN = `chrome-extension://${'a'.repeat(32)}`;
const BASE = '/api/browser-extension';

/**
 * The extension's real backend routes for a desktop window at `origin`, and the extension's side of
 * them: pairing, then delivering captures to the window's receiver. `until` waits for a check to
 * pass, and `changed` hears pairings change, as the dashboard's stream would tell the window.
 */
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
      if (context.req.header('cookie') !== OWNER_COOKIE)
        return context.json({ error: 'Fixture owner required.' }, 401);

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

  /** Answers a request to the extension's routes, from the window or the extension. */
  const handle = async (request: Request) =>
    /\/browser-extension\/(?:pairings(?:\/|$)|receiver\/)/.test(new URL(request.url).pathname)
      ? owner.fetch(request, { address: '127.0.0.1' })
      : client.fetch(request, { address: '127.0.0.1' });

  // Headers are set once it's made, since happy-dom's Request drops Origin and Cookie given to it.
  const send = (path: string, method: string, headers: Record<string, string>, body?: unknown) => {
    const request = new Request(new URL(`${BASE}${path}`, origin), {
      method,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });

    for (const [name, value] of Object.entries({ ...headers, 'Content-Type': 'application/json' }))
      request.headers.set(name, value);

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

    await until(() => service.inbox.receivers().length === 1);
  };

  const deliver = async (
    pick = extensionPick(),
    key = extensionTicket.key,
    id = crypto.randomUUID(),
  ) => {
    if (!token) await pair();

    const receiver = service.inbox.receivers()[0];

    if (!receiver) throw new Error('No fixture desktop receiver registered.');

    const capture: ExtensionCapture = { id, origin, key, receiverId: receiver.id, pick };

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
