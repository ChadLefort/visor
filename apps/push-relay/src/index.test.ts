import { expect, it } from 'bun:test';

import { APNS_RELAY_PUSH_PATH } from '@visor/shared/push';

import { createRelayHandler, type RelayEnv } from './index';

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
    },
    publicKey: pair.publicKey,
  };
};

const pushRequest = (body: unknown) =>
  new Request(`https://visor.chadlefort.com${APNS_RELAY_PUSH_PATH}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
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
  expect(await first.json()).toEqual({ status: 200 });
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

  expect(await second.json()).toEqual({ status: 403, reason: 'ExpiredProviderToken' });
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

  const invalidJson = await handler.fetch(
    new Request(`https://visor.chadlefort.com${APNS_RELAY_PUSH_PATH}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{not-json',
    }),
    env,
  );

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
  expect(await response.json()).toEqual({ status: 200 });
  expect(urls).toEqual([
    `https://api.push.apple.com/3/device/${token}`,
    `https://api.sandbox.push.apple.com/3/device/${token}`,
  ]);
});
