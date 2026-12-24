import { afterEach, expect, spyOn, test } from 'bun:test';

import { MemoryStorage } from '@earendil-works/pi-durable';
import {
  EXTENSION_DELIVERY_ERRORS,
  ExtensionCapabilitySchema,
  ExtensionConversationsSchema,
  ExtensionDeliveryError,
  ExtensionDeliveryFailureSchema,
  ExtensionInboxSchema,
} from '@visor/shared/browser/browser-extension';
import {
  EXTENSION_CLIENT_OPERATIONS,
  EXTENSION_CLIENT_PATH,
  isExtensionClientOperation,
} from '@visor/shared/browser/browser-extension-client';
import {
  ExtensionControlGrantedSchema,
  ExtensionControlPollSchema,
} from '@visor/shared/browser/browser-extension-control';
import { eventually } from '@visor/testing/eventually.fixture';
import { Hono } from 'hono';

import { failure } from '~/lib/http/middleware.server';
import { createApiHandler } from '~/server/api/api';
import { createLocalFixture } from '~/server/auth/local.fixture';
import { createMemorySecretRows } from '~/server/database/secret-rows';
import { createFixtureModels, openFixtureApplication } from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';

import { createExtensionLinkedRoutes } from './linked-route';

const extensionOrigin = `chrome-extension://${'a'.repeat(32)}`;
const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

const fixture = async (origin?: string) => {
  const local = await createLocalFixture();

  cleanups.push(local.close);

  const config = {
    ...loadConfig({
      HOST: origin ? '0.0.0.0' : '127.0.0.1',
      PUBLIC_ORIGIN: origin ?? local.origin,
    }),
    database: local.database,
  };

  const app = await openFixtureApplication({
    config,
    storage: new MemoryStorage(),
    modelOptions: createFixtureModels().options,
    owner: local.owner,
    secrets: createMemorySecretRows(),
    jiraReader: async () => [],
  });

  cleanups.push(app.close);

  const api = createApiHandler(app, config, local.auth);

  cleanups.push(api.close);

  const login = await local.login();

  login.headers.set('origin', config.origin);

  const request = (path: string, data?: unknown, headers?: HeadersInit, method = 'POST') =>
    api.fetch(
      new Request(`${config.origin}${path}`, {
        method,
        headers: {
          host: new URL(config.origin).host,
          'content-type': 'application/json',
          ...Object.fromEntries(new Headers(headers)),
        },
        ...(data === undefined ? {} : { body: JSON.stringify(data) }),
      }),
      '127.0.0.1',
    );

  const owner = (path: string, data?: unknown, method = 'POST') =>
    request(`/api/browser-extension${path}`, data, login.headers, method);

  const client = (path: string, data?: unknown, token?: string, origin = extensionOrigin) =>
    request(`/api/browser-extension/client${path}`, data, {
      origin,
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    });

  const pair = async () => {
    const created = await owner('/pairings', { approve: true });

    expect(created.status).toBe(200);

    const { code } = await created.json();
    const response = await client('/redeem', { code });

    expect(response.status).toBe(200);

    return ExtensionCapabilitySchema.parse(await response.json());
  };

  return { app, api, local, config, owner, request, client, pair, login };
};

const waitForCapture = (f: Awaited<ReturnType<typeof fixture>>, receiverId: string) =>
  eventually(
    async () => {
      const poll = await f.owner('/receiver/poll', { receiverId });

      return ExtensionInboxSchema.parse(await poll.json()).captures.length > 0;
    },
    { message: 'Expected a queued capture.' },
  );

test('an HTTP origin beyond this machine refuses extension pairing with an actionable error', async () => {
  const network = spyOn(globalThis, 'fetch').mockRejectedValue(
    new Error('No network is permitted in this regression.'),
  );

  try {
    const f = await fixture('http://192.0.2.10:4310');

    expect(f.config.host).toBe('0.0.0.0');
    expect(f.config.origin).toBe('http://192.0.2.10:4310');
    expect((await f.app.dashboard()).tickets).toEqual([]);
    expect((await f.owner('/pairings', undefined, 'GET')).status).toBe(200);

    const denied = await f.owner('/pairings', { approve: true });

    expect(denied.status).toBe(400);
    expect(await denied.json()).toMatchObject({
      error: expect.stringContaining('HTTPS Visor origin or HTTP on loopback'),
    });
    expect((await f.client('/redeem', { code: 'invalid' })).status).toBe(400);
    expect((await f.client('/instances', {}, 'a'.repeat(43))).status).toBe(401);
    expect(network).not.toHaveBeenCalled();
  } finally {
    network.mockRestore();
  }
});

test('owner approval and exact Host/Origin protect pairing, without broad CORS or cookie access', async () => {
  const f = await fixture();

  expect(
    (
      await f.request(
        '/api/browser-extension/pairings',
        { approve: true },
        { origin: f.local.origin },
      )
    ).status,
  ).toBe(401);
  expect((await f.owner('/pairings', {})).status).toBe(400);
  expect(
    (
      await f.request(
        '/api/browser-extension/pairings',
        { approve: true },
        { ...Object.fromEntries(f.login.headers), origin: extensionOrigin },
      )
    ).status,
  ).toBe(403);
  expect(
    (
      await f.request(
        '/api/browser-extension/client/redeem',
        { code: 'invalid' },
        { origin: extensionOrigin, host: 'evil.test' },
      )
    ).status,
  ).toBe(403);
  expect(
    (await f.request('/api/browser-extension/client/redeem', { code: 'invalid' })).status,
  ).toBe(403);
  expect(
    (
      await f.request(
        '/api/browser-extension/client/redeem',
        { code: 'invalid' },
        { origin: extensionOrigin, cookie: 'private=fake' },
      )
    ).status,
  ).toBe(403);
  expect(
    (await f.client('/redeem', { code: 'invalid' }, undefined, 'https://evil.test')).status,
  ).toBe(403);
  expect(
    (await f.request('/api/dashboard', undefined, { origin: extensionOrigin }, 'GET')).status,
  ).toBe(403);

  const preflight = await f.request(
    '/api/browser-extension/client/instances',
    undefined,
    {
      origin: extensionOrigin,
      'access-control-request-method': 'POST',
      'access-control-request-headers': 'authorization,content-type',
    },
    'OPTIONS',
  );

  expect(preflight.status).toBe(204);
  expect(preflight.headers.get('access-control-allow-origin')).toBe(extensionOrigin);
  expect(preflight.headers.get('access-control-allow-credentials')).toBeNull();
  expect(
    (
      await f.request(
        '/api/browser-extension/client/instances',
        undefined,
        { origin: extensionOrigin, 'access-control-request-method': 'GET' },
        'OPTIONS',
      )
    ).status,
  ).toBe(403);
  expect((await f.client('/instances', {})).status).toBe(401);

  const pairing = await f.pair();
  const instances = await f.client('/instances', {}, pairing.token);

  expect(instances.status).toBe(200);
  expect(instances.headers.get('access-control-allow-origin')).toBe(extensionOrigin);
  expect(JSON.stringify(await instances.json())).not.toContain(pairing.token);
  expect(
    (await f.client('/instances', {}, pairing.token, `chrome-extension://${'b'.repeat(32)}`))
      .status,
  ).toBe(401);
  expect(
    (await f.client(`/instances?authorization=${pairing.token}`, {}, pairing.token)).status,
  ).toBe(400);
  expect((await f.client('/instances', { extra: true }, pairing.token)).status).toBe(400);
  expect(
    (await f.client('/conversations', { origin: 'https://unlinked.example' }, pairing.token))
      .status,
  ).toBe(503);
});

test('every shared client operation is a POST route its preflight allows, and nothing else is', async () => {
  const f = await fixture();

  const preflight = (path: string) =>
    f.request(
      path,
      undefined,
      { origin: extensionOrigin, 'access-control-request-method': 'POST' },
      'OPTIONS',
    );

  const post = (path: string) => f.request(path, {}, { origin: extensionOrigin });

  for (const operation of Object.keys(EXTENSION_CLIENT_OPERATIONS).filter(
    isExtensionClientOperation,
  )) {
    expect((await preflight(EXTENSION_CLIENT_OPERATIONS[operation].path)).status).toBe(204);
    expect((await post(EXTENSION_CLIENT_OPERATIONS[operation].path)).status).not.toBe(404);
  }

  expect((await preflight(`${EXTENSION_CLIENT_PATH}/unknown`)).status).toBe(403);
  expect((await post(`${EXTENSION_CLIENT_PATH}/unknown`)).status).toBe(404);
});

test('rejects unauthenticated stalled bodies before reading and bounds pairing request bytes', async () => {
  const f = await fixture();
  const cancelled = Promise.withResolvers<void>();

  const pending = f.api.fetch(
    new Request(`${f.local.origin}/api/browser-extension/client/captures`, {
      method: 'POST',
      headers: {
        host: new URL(f.local.origin).host,
        origin: extensionOrigin,
        'content-type': 'application/json',
      },
      body: new ReadableStream({
        cancel: () => cancelled.resolve(),
      }),
    }),
  );

  // The body never ends, so an answer at all shows it wasn't read.
  expect((await pending).status).toBe(401);
  await cancelled.promise;
  expect((await f.client('/redeem', { code: 'x'.repeat(16_384) })).status).toBe(400);
});

test('disconnect revokes only the current capability and owner revocation persists', async () => {
  const f = await fixture();
  const first = await f.pair();
  const second = await f.pair();

  expect((await f.client('/disconnect', { id: second.id }, first.token)).status).toBe(400);
  expect((await f.client('/disconnect', {}, first.token)).status).toBe(200);
  expect((await f.client('/instances', {}, first.token)).status).toBe(401);
  expect((await f.client('/instances', {}, second.token)).status).toBe(200);

  const listed = (await (await f.owner('/pairings', undefined, 'GET')).json()) as {
    pairings: { id: string; revokedAt: number | null }[];
  };

  expect(listed.pairings.find(({ id }) => id === first.id)?.revokedAt).toBeNumber();
  expect((await f.owner(`/pairings/${second.id}`, undefined, 'DELETE')).status).toBe(200);
  expect((await f.client('/instances', {}, second.token)).status).toBe(401);
});

test('capture succeeds only after the desktop showing its conversation acknowledges it', async () => {
  const f = await fixture();
  const pairing = await f.pair();

  const chat = await f.app.chats.createChat({
    content: 'Private title fixture\nNever expose description',
    mode: 'folder',
  });

  const first = { id: crypto.randomUUID(), key: chat.key };
  const second = { id: crypto.randomUUID(), key: null };

  expect((await f.owner('/receiver/register', first)).status).toBe(200);
  expect((await f.owner('/receiver/register', second)).status).toBe(200);

  const found = ExtensionConversationsSchema.parse(
    await (await f.client('/conversations', { origin: f.local.origin }, pairing.token)).json(),
  );

  expect(found.conversations).toContainEqual({ key: chat.key, title: 'Private title fixture' });

  const input = {
    id: crypto.randomUUID(),
    origin: f.local.origin,
    key: chat.key,
    pick: {
      kind: 'view',
      url: 'https://fixture.test/page',
      title: 'Fixture',
      image: 'iVBORw0KGgoAAAAAAAAA',
      size: { width: 800, height: 600 },
    },
  };

  let completed = false;

  const delivery = f.client('/captures', input, pairing.token).then((response) => {
    completed = true;

    return response;
  });

  await waitForCapture(f, first.id);

  expect(completed).toBe(false);
  expect(await (await f.owner('/receiver/poll', { receiverId: second.id })).json()).toEqual({
    captures: [],
  });
  expect((await f.owner('/receiver/ack', { receiverId: second.id, id: input.id })).status).toBe(
    503,
  );
  expect((await f.owner('/receiver/ack', { receiverId: first.id, id: input.id })).status).toBe(200);
  expect(await (await delivery).json()).toEqual({ id: input.id, delivered: true });
  expect(await (await f.client('/captures', input, pairing.token)).json()).toEqual({
    id: input.id,
    delivered: true,
  });
  expect((await f.client('/captures', { ...input, key: 'missing' }, pairing.token)).status).toBe(
    503,
  );

  const fullId = crypto.randomUUID();
  const full = f.client('/captures', { ...input, id: fullId }, pairing.token);

  await waitForCapture(f, first.id);
  expect(
    (await f.owner('/receiver/ack', { receiverId: first.id, id: fullId, error: 'full' })).status,
  ).toBe(200);

  const fullResponse = await full;

  const fullBody = await fullResponse.json();

  expect(fullResponse.status).toBe(409);
  expect(fullBody).toEqual({ error: EXTENSION_DELIVERY_ERRORS.full });
  expect(ExtensionDeliveryFailureSchema.parse({ ...fullBody, status: 409 })).toEqual({
    status: 409,
    code: 'full',
  });
  expect((await f.owner('/receiver/unregister', { receiverId: first.id })).status).toBe(200);
  expect((await f.owner('/receiver/unregister', { receiverId: second.id })).status).toBe(200);

  const absent = await f.client('/captures', { ...input, id: crypto.randomUUID() }, pairing.token);

  expect(absent.status).toBe(503);
  expect(
    ExtensionDeliveryFailureSchema.parse({ ...(await absent.json()), status: absent.status }),
  ).toEqual({ status: 503, code: 'receiverMissing' });
});

test('linked capture failures keep the strict delivery envelope', async () => {
  const f = await fixture();

  const routes = new Hono().onError(failure).route(
    '/linked',
    createExtensionLinkedRoutes(f.app.browserExtension, {
      claimed: () => true,
      verified: () => ({ url: 'https://peer.example', name: 'Peer', key: 'fixture' }),
    }),
  );

  const capture = {
    id: crypto.randomUUID(),
    key: 'fixture',
    pick: {
      kind: 'view',
      url: 'https://fixture.test/page',
      title: 'Fixture',
      image: 'iVBORw0KGgoAAAAAAAAA',
      size: { width: 800, height: 600 },
    },
  };

  for (const [code, status] of [
    ['full', 409],
    ['receiverMissing', 503],
  ] as const) {
    const mocked = spyOn(f.app.browserExtension, 'linkedCapture').mockRejectedValue(
      new ExtensionDeliveryError(code),
    );

    try {
      const response = await routes.request('/linked/capture', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ authorization: crypto.randomUUID(), capture }),
      });

      expect(response.status).toBe(status);
      expect(await response.json()).toEqual({ error: EXTENSION_DELIVERY_ERRORS[code] });
    } finally {
      mocked.mockRestore();
    }
  }
});

test('twenty approved tabs can poll without consuming the unauthenticated request budget', async () => {
  const f = await fixture();
  const pairing = await f.pair();
  const chat = await f.app.chats.createChat({ content: 'Polling fixture', mode: 'folder' });

  for (let index = 0; index < 119; index++) {
    expect((await f.client('/instances', {})).status).toBe(401);
  }

  expect((await f.client('/instances', {})).status).toBe(429);

  const grants: string[] = [];

  for (let index = 0; index < 20; index++) {
    const response = await f.client(
      '/control-grant',
      { origin: f.local.origin, key: chat.key, approve: true },
      pairing.token,
    );

    expect(response.status).toBe(200);
    grants.push(ExtensionControlGrantedSchema.parse(await response.json()).grantId);
  }

  for (let tick = 0; tick < 11; tick++) {
    const polls = await Promise.all(
      grants.map((grantId) => f.client('/control-poll', { grantId, renew: true }, pairing.token)),
    );

    expect(polls.map((response) => response.status)).toEqual(Array(20).fill(200));
  }

  const held = grants.map((grantId) => f.client('/control-poll', { grantId }, pairing.token));

  const result = f.app.browserExtension.control.execute(
    chat.key,
    { type: 'snapshot' },
    undefined,
    grants.at(-1),
  );

  const answered = ExtensionControlPollSchema.parse(await (await held.at(-1))?.json());

  expect(answered.command?.action).toEqual({ type: 'snapshot' });

  const others = await Promise.all(
    Array.from({ length: 20 }, () => f.client('/instances', {}, pairing.token)),
  );

  expect(others.map((response) => response.status)).toEqual(Array(20).fill(200));
  expect((await f.owner(`/pairings/${pairing.id}`, undefined, 'DELETE')).status).toBe(200);
  expect(await result).toEqual({ type: 'error', code: 'uncertain' });
  expect((await Promise.all(held)).slice(0, -1).map((response) => response.status)).toEqual(
    Array(19).fill(503),
  );
});

test('paired control requires opt-in, exact origin and scoped grant; revoked grants do not revoke pairing', async () => {
  const f = await fixture();
  const pairing = await f.pair();
  const other = await f.pair();
  const chat = await f.app.chats.createChat({ content: 'Control fixture', mode: 'folder' });
  const input = { origin: f.local.origin, key: chat.key, approve: true };

  expect(
    (await f.client('/control-grant', { ...input, approve: false }, pairing.token)).status,
  ).toBe(400);
  expect((await f.client('/control-grant', input)).status).toBe(401);
  expect(
    (await f.client('/control-grant', input, pairing.token, `chrome-extension://${'b'.repeat(32)}`))
      .status,
  ).toBe(401);
  expect(
    (await f.client('/control-grant', input, pairing.token, 'https://evil.example')).status,
  ).toBe(403);
  expect(
    (await f.client('/control-poll', { grantId: crypto.randomUUID() }, pairing.token)).status,
  ).toBe(503);

  const granted = await f.client('/control-grant', input, pairing.token);

  expect(granted.status).toBe(200);

  const { grantId } = ExtensionControlGrantedSchema.parse(await granted.json());

  expect((await f.client('/control-poll', { grantId }, other.token)).status).toBe(503);

  const result = f.app.browserExtension.control.execute(chat.key, { type: 'click', node: 'e1' });

  const command = await eventually(
    async () =>
      ExtensionControlPollSchema.parse(
        await (await f.client('/control-poll', { grantId }, pairing.token)).json(),
      ).command,
    { message: 'Expected command' },
  );

  const completed = { grantId, id: command.id, output: { type: 'text', text: 'clicked' } };

  expect(
    (
      await f.client(
        '/control-result',
        { ...completed, output: { type: 'text', text: 'x'.repeat(100_001) } },
        pairing.token,
      )
    ).status,
  ).toBe(400);
  expect(
    (
      await f.client(
        '/control-result',
        {
          ...completed,
          output: { type: 'image', mimeType: 'image/png', data: 'x'.repeat(2_200_000) },
        },
        pairing.token,
      )
    ).status,
  ).toBe(400);
  expect((await f.client('/control-result', completed, other.token)).status).toBe(503);
  expect((await f.client('/control-result', completed, pairing.token)).status).toBe(200);
  expect(await result).toEqual({ type: 'text', text: 'clicked' });
  expect((await f.client('/control-result', completed, pairing.token)).status).toBe(503);
  expect((await f.client('/control-revoke', { grantId }, pairing.token)).status).toBe(200);
  expect((await f.client('/control-poll', { grantId }, pairing.token)).status).toBe(503);
  expect((await f.client('/instances', {}, pairing.token)).status).toBe(200);

  const second = ExtensionControlGrantedSchema.parse(
    await (await f.client('/control-grant', input, pairing.token)).json(),
  );

  const pending = f.app.browserExtension.control.execute(chat.key, { type: 'snapshot' });

  await eventually(
    async () =>
      ExtensionControlPollSchema.parse(
        await (await f.client('/control-poll', { grantId: second.grantId }, pairing.token)).json(),
      ).command,
    { message: 'Expected the snapshot command' },
  );
  expect((await f.owner(`/pairings/${pairing.id}`, undefined, 'DELETE')).status).toBe(200);
  expect(await pending).toEqual({ type: 'error', code: 'uncertain' });
  expect((await f.client('/control-poll', { grantId: second.grantId }, pairing.token)).status).toBe(
    401,
  );
  expect((await f.client('/instances', {}, other.token)).status).toBe(200);
});

test('the owner sees which site an agent can control in a conversation until the grant ends', async () => {
  const f = await fixture();
  const pairing = await f.pair();
  const chat = await f.app.chats.createChat({ content: 'Control fixture', mode: 'folder' });
  const path = `/tabs/${encodeURIComponent(chat.key)}`;
  const tabs = async () => (await f.owner(path, undefined, 'GET')).json();

  expect(await tabs()).toEqual({ tabs: [] });

  const granted = await f.client(
    '/control-grant',
    {
      origin: f.local.origin,
      key: chat.key,
      approve: true,
      page: { sourceOrigin: 'https://source.test', title: 'Source' },
    },
    pairing.token,
  );

  const { grantId } = ExtensionControlGrantedSchema.parse(await granted.json());

  expect(await tabs()).toEqual({ tabs: [{ sourceOrigin: 'https://source.test' }] });
  expect(
    (await f.request(`/api/browser-extension${path}`, undefined, undefined, 'GET')).status,
  ).toBe(401);
  expect((await f.client('/control-revoke', { grantId }, pairing.token)).status).toBe(200);
  expect(await tabs()).toEqual({ tabs: [] });
});
