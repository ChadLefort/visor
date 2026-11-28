import { expect, it } from 'bun:test';

import { APNS_RELAY_PUSH_PATH } from '@visor/shared/push';

import { createRelayHandler, type RateLimit, type RelayEnv } from './index';

const allowAll: RateLimit = { limit: async () => ({ success: true }) };

const makeSigningEnv = async (): Promise<{ env: RelayEnv; publicKey: CryptoKey }> => {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
    'verify',
  ]);

  const pkcs8 = await crypto.subtle.exportKey('pkcs8', pair.privateKey);
  const b64 = Buffer.from(pkcs8)
    .toString('base64')
    .replace(/(.{64})/g, '$1\n');

  return {
    env: {
      APNS_KEY: `-----BEGIN PRIVATE KEY-----\n${b64}\n-----END PRIVATE KEY-----`,
      APNS_KEY_ID: 'ABC123DEFG',
      APNS_TEAM_ID: 'N4VK8ABGJL',
      APNS_TOPIC: 'com.visor.ios',
      IP_LIMIT: allowAll,
      TOKEN_LIMIT: allowAll,
    },
    publicKey: pair.publicKey,
  };
};

const rawRequest = (text: string, headers: Record<string, string> = {}) =>
  new Request(`https://visor.chadlefort.com${APNS_RELAY_PUSH_PATH}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'content-length': String(Buffer.byteLength(text)),
      'cf-connecting-ip': '203.0.113.7',
      ...headers,
    },
    body: text,
  });

const pushRequest = (body: unknown) => rawRequest(JSON.stringify(body));

const alertTo = (token: string, payload: Record<string, unknown> = {}) => ({
  token,
  environment: 'production',
  type: 'alert',
  payload: { aps: { alert: { title: 'Hi' } }, ...payload },
});

const fromBase64Url = (value: string) => {
  const padded = value.replaceAll('-', '+').replaceAll('_', '/');

  return Buffer.from(padded, 'base64');
};

it('signs ES256 provider tokens, routes by environment, and forwards Apple responses', async () => {
  const { env, publicKey } = await makeSigningEnv();
  const sent: { url: string; headers: Headers; body: string }[] = [];
  let time = Date.parse('2026-11-26T18:00:00Z');
  let nextResponse = () => new Response('', { status: 200 });

  const handler = createRelayHandler({
    now: () => time,
    fetch: (async (input, init) => {
      sent.push({
        url: String(input),
        headers: new Headers(init?.headers),
        body: String(init?.body ?? ''),
      });

      return nextResponse();
    }) as typeof fetch,
  });

  const token = 'ab'.repeat(32);
  const first = await handler.fetch(
    pushRequest({
      token,
      environment: 'development',
      type: 'alert',
      payload: { aps: { alert: { title: 'Hi', body: 'Ready' } } },
      collapseId: 'rex:block-1',
    }),
    env,
  );

  expect(first.status).toBe(200);
  expect(await first.json()).toEqual({ status: 200, environment: 'development' });
  expect(sent[0]?.url).toBe(`https://api.sandbox.push.apple.com/3/device/${token}`);
  expect(sent[0]?.headers.get('apns-topic')).toBe('com.visor.ios');
  expect(sent[0]?.headers.get('apns-push-type')).toBe('alert');
  expect(sent[0]?.headers.get('apns-collapse-id')).toBe('rex:block-1');

  const bearer = sent[0]?.headers.get('authorization')?.replace(/^bearer /, '') ?? '';
  const [header, claims, signature] = bearer.split('.');

  expect(JSON.parse(fromBase64Url(header ?? '').toString())).toEqual({
    alg: 'ES256',
    kid: 'ABC123DEFG',
  });
  expect(JSON.parse(fromBase64Url(claims ?? '').toString())).toEqual({
    iss: 'N4VK8ABGJL',
    iat: time / 1000,
  });

  const verified = await crypto.subtle.verify(
    { name: 'ECDSA', hash: 'SHA-256' },
    publicKey,
    fromBase64Url(signature ?? ''),
    new TextEncoder().encode(`${header}.${claims}`),
  );

  expect(verified).toBe(true);

  // Live Activities use the liveactivity topic suffix and hash long collapse IDs.
  time += 10_000;
  nextResponse = () =>
    new Response(JSON.stringify({ reason: 'ExpiredProviderToken' }), { status: 403 });

  const second = await handler.fetch(
    pushRequest({
      token: 'cd'.repeat(64),
      environment: 'production',
      type: 'liveactivity',
      payload: { aps: { event: 'update' } },
      collapseId: 'x'.repeat(80),
    }),
    env,
  );

  expect(await second.json()).toEqual({
    status: 403,
    reason: 'ExpiredProviderToken',
    environment: 'production',
  });
  expect(sent[1]?.url).toBe(`https://api.push.apple.com/3/device/${'cd'.repeat(64)}`);
  expect(sent[1]?.headers.get('apns-topic')).toBe('com.visor.ios.push-type.liveactivity');
  expect(sent[1]?.headers.get('apns-collapse-id')).toMatch(/^[\da-f]{64}$/);
  expect(sent[1]?.headers.get('authorization')).toBe(`bearer ${bearer}`);

  // ExpiredProviderToken clears the cached JWT so the next request signs a fresh one.
  time += 1000;
  nextResponse = () => new Response('', { status: 200 });
  await handler.fetch(
    pushRequest({
      token,
      environment: 'production',
      type: 'alert',
      payload: { aps: { alert: { title: 'Again' } } },
    }),
    env,
  );
  expect(sent[2]?.headers.get('authorization')).not.toBe(`bearer ${bearer}`);
});

it('rejects invalid payloads, reports health, and returns 503 when secrets are missing', async () => {
  const { env } = await makeSigningEnv();
  const handler = createRelayHandler();

  const health = await handler.fetch(
    new Request(`https://visor.chadlefort.com${APNS_RELAY_PUSH_PATH}/health`),
    env,
  );

  expect(health.status).toBe(200);
  expect(await health.json()).toEqual({ ok: true, configured: true });

  const notFound = await handler.fetch(
    new Request(`https://visor.chadlefort.com${APNS_RELAY_PUSH_PATH}`, { method: 'GET' }),
    env,
  );

  expect(notFound.status).toBe(404);

  const unknownPath = await handler.fetch(
    new Request('https://visor.chadlefort.com/other', { method: 'POST' }),
    env,
  );

  expect(unknownPath.status).toBe(404);

  const missing = await handler.fetch(
    pushRequest({
      token: 'ab'.repeat(32),
      environment: 'production',
      type: 'alert',
      payload: { aps: { alert: { title: 'Hi' } } },
    }),
    {},
  );

  expect(missing.status).toBe(503);

  const tooLarge = await handler.fetch(
    pushRequest({
      token: 'ab'.repeat(32),
      environment: 'production',
      type: 'alert',
      payload: { aps: { alert: { title: 'Hi', body: 'x'.repeat(8 * 1024) } } },
    }),
    env,
  );

  expect(tooLarge.status).toBe(413);

  const invalidJson = await handler.fetch(rawRequest('{not-json'), env);

  expect(invalidJson.status).toBe(400);

  const noAps = await handler.fetch(
    pushRequest({
      token: 'ab'.repeat(32),
      environment: 'production',
      type: 'alert',
      payload: { hello: 'world' },
    }),
    env,
  );

  expect(noAps.status).toBe(400);

  const badToken = await handler.fetch(
    pushRequest({
      token: 'not-hex',
      environment: 'production',
      type: 'alert',
      payload: { aps: { alert: { title: 'Hi' } } },
    }),
    env,
  );

  expect(badToken.status).toBe(400);
});

it('returns 502 when Apple cannot be reached', async () => {
  const { env } = await makeSigningEnv();

  const handler = createRelayHandler({
    fetch: (async () => {
      throw new Error('network down');
    }) as unknown as typeof fetch,
  });

  const response = await handler.fetch(
    pushRequest({
      token: 'ab'.repeat(32),
      environment: 'production',
      type: 'alert',
      payload: { aps: { alert: { title: 'Hi' } } },
    }),
    env,
  );

  expect(response.status).toBe(502);
});

it('retries once on the alternate APNs environment when Apple returns BadDeviceToken', async () => {
  const { env } = await makeSigningEnv();
  const urls: string[] = [];

  const handler = createRelayHandler({
    fetch: (async (input) => {
      const url = String(input);

      urls.push(url);

      return url.includes('sandbox')
        ? new Response('', { status: 200 })
        : new Response(JSON.stringify({ reason: 'BadDeviceToken' }), { status: 400 });
    }) as typeof fetch,
  });

  const token = 'ef'.repeat(32);
  const response = await handler.fetch(
    pushRequest({
      token,
      environment: 'production',
      type: 'alert',
      payload: { aps: { alert: { title: 'Hi', body: 'Sandbox token in Release build' } } },
    }),
    env,
  );

  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ status: 200, environment: 'development' });
  expect(urls).toEqual([
    `https://api.push.apple.com/3/device/${token}`,
    `https://api.sandbox.push.apple.com/3/device/${token}`,
  ]);
});

it('refuses a body with no declared size, one declared too large, or one that is not JSON, unread', async () => {
  const { env } = await makeSigningEnv();
  const sent: string[] = [];

  const handler = createRelayHandler({
    fetch: (async (input) => {
      sent.push(String(input));

      return new Response('', { status: 200 });
    }) as typeof fetch,
  });

  const text = JSON.stringify(alertTo('ab'.repeat(32)));

  const refused = [
    [rawRequest(text, { 'content-length': '' }), 411],
    [rawRequest(text, { 'content-length': 'many' }), 411],
    [rawRequest(text, { 'content-length': String(8 * 1024 + 1) }), 413],
    // A page in someone's browser can post text or a form without asking first, but not JSON.
    [rawRequest(text, { 'content-type': 'text/plain' }), 415],
  ] as const;

  for (const [request, status] of refused) {
    expect((await handler.fetch(request, env)).status).toBe(status);
    expect(request.bodyUsed).toBe(false);
  }

  // A body longer than it said is still refused.
  const longer = alertTo('ab'.repeat(32), { path: `/${'x'.repeat(8 * 1024)}` });

  expect(
    (await handler.fetch(rawRequest(JSON.stringify(longer), { 'content-length': '10' }), env))
      .status,
  ).toBe(413);

  expect(sent).toEqual([]);
  expect((await handler.fetch(rawRequest(text), env)).status).toBe(200);
});

it('limits pushes by the caller’s address and by device token, before Apple hears of them', async () => {
  const signing = await makeSigningEnv();
  const asked: [string, string][] = [];
  const refusedKeys = new Set<string>();
  const sent: string[] = [];

  const limiter = (name: string): RateLimit => ({
    limit: async ({ key }) => {
      asked.push([name, key]);

      return { success: !refusedKeys.has(key) };
    },
  });

  const env = { ...signing.env, IP_LIMIT: limiter('ip'), TOKEN_LIMIT: limiter('token') };

  const handler = createRelayHandler({
    fetch: (async (input) => {
      sent.push(String(input));

      return new Response('', { status: 200 });
    }) as typeof fetch,
  });

  const token = 'ab'.repeat(32);

  expect((await handler.fetch(pushRequest(alertTo(token.toUpperCase())), env)).status).toBe(200);
  expect(asked).toEqual([
    ['ip', '203.0.113.7'],
    ['token', token],
  ]);

  refusedKeys.add(token);

  expect((await handler.fetch(pushRequest(alertTo(token)), env)).status).toBe(429);
  expect((await handler.fetch(pushRequest(alertTo('cd'.repeat(32))), env)).status).toBe(200);

  refusedKeys.add('203.0.113.7');

  const flooding = pushRequest(alertTo('cd'.repeat(32)));

  expect((await handler.fetch(flooding, env)).status).toBe(429);
  expect(flooding.bodyUsed).toBe(false);
  expect(sent).toHaveLength(2);

  // Without both limiters the relay isn't ready to face the internet.
  const { IP_LIMIT: _ip, ...unlimited } = env;
  const health = await handler.fetch(
    new Request(`https://visor.chadlefort.com${APNS_RELAY_PUSH_PATH}/health`),
    unlimited,
  );

  expect(await health.json()).toEqual({ ok: true, configured: false });
  expect((await handler.fetch(pushRequest(alertTo('ef'.repeat(32))), unlimited)).status).toBe(503);
});

it('forwards only aps and the notification fields Visor signs', async () => {
  const { env } = await makeSigningEnv();
  const bodies: unknown[] = [];

  const handler = createRelayHandler({
    fetch: (async (_input, init) => {
      bodies.push(JSON.parse(String(init?.body)));

      return new Response('', { status: 200 });
    }) as typeof fetch,
  });

  const token = 'ab'.repeat(32);
  const signed = {
    key: 'PROJ-7',
    path: '/development/PROJ-7',
    url: 'https://mac.example.com/calendar',
    promptId: '0123456789abcdef',
    stage: 'plan',
    exp: 1_800_000_000,
    sig: 'c2lnbmF0dXJl',
  };

  expect((await handler.fetch(pushRequest(alertTo(token, signed)), env)).status).toBe(200);
  expect(bodies).toEqual([{ aps: { alert: { title: 'Hi' } }, ...signed }]);

  for (const extra of [{ 'mutable-content': 1 }, { command: 'rm -rf' }, { acme: { nested: true } }])
    expect((await handler.fetch(pushRequest(alertTo(token, extra)), env)).status).toBe(400);

  expect(bodies).toHaveLength(1);
});
