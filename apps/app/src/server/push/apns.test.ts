import { expect, it } from 'bun:test';
import { verify } from 'node:crypto';

import { createApnsSender, createHttp2Transport, isSigningKey } from './apns';
import { fakeApns, testApnsKey } from './apns.fixture';

const phone = { token: 'ab'.repeat(32), environment: 'production' as const };

const alert = {
  type: 'alert' as const,
  payload: { aps: { alert: { title: 'Hi', body: 'There' } } },
};

const decode = (part: string | undefined): unknown =>
  JSON.parse(Buffer.from(part ?? '', 'base64url').toString());

const bearerOf = (headers: Record<string, string>) =>
  headers.authorization?.replace(/^bearer /, '') ?? '';

it('signs an ES256 provider token with the Key ID and Team ID that the key verifies', async () => {
  const credentials = testApnsKey();
  const apns = fakeApns();
  const time = Date.parse('2026-11-20T12:00:00Z');
  const sender = createApnsSender(apns.transport, () => time);

  expect(await sender.send(credentials, phone, alert)).toBe('sent');

  const [header, claims, signature] = bearerOf(apns.requests[0]?.headers ?? {}).split('.');

  expect(decode(header)).toEqual({ alg: 'ES256', kid: 'ABC123DEFG' });
  expect(decode(claims)).toEqual({ iss: 'TEAM123456', iat: time / 1000 });

  const raw = Buffer.from(signature ?? '', 'base64url');

  expect(raw).toHaveLength(64);
  expect(
    verify(
      'sha256',
      Buffer.from(`${header}.${claims}`),
      { key: credentials.publicKey, dsaEncoding: 'ieee-p1363' },
      raw,
    ),
  ).toBe(true);
});

it('reuses the provider token for 50 minutes, and makes a new one after or when Apple says it expired', async () => {
  const credentials = testApnsKey();
  const apns = fakeApns();
  let time = Date.parse('2026-11-20T12:00:00Z');
  const sender = createApnsSender(apns.transport, () => time);

  const bearer = async () => {
    await sender.send(credentials, phone, alert);

    return bearerOf(apns.requests.at(-1)?.headers ?? {});
  };

  const first = await bearer();

  time += 49 * 60_000;
  expect(await bearer()).toBe(first);

  time += 60_000;

  const second = await bearer();

  expect(second).not.toBe(first);

  apns.answer(() => ({ status: 403, reason: 'ExpiredProviderToken' }));
  time += 1000;
  expect(await bearer()).toBe(second);

  apns.answer(() => ({ status: 200 }));
  expect(await bearer()).not.toBe(second);

  // A new key is signed with at once.
  expect(await sender.send(testApnsKey(), phone, alert)).toBe('sent');
  expect(bearerOf(apns.requests.at(-1)?.headers ?? {})).not.toBe(
    bearerOf(apns.requests.at(-2)?.headers ?? {}),
  );
});

it('posts to the host for the token’s environment with the headers APNs wants', async () => {
  const credentials = testApnsKey();
  const apns = fakeApns();
  const time = Date.parse('2026-11-20T12:00:00Z');
  const sender = createApnsSender(apns.transport, () => time);

  await sender.send(credentials, phone, { ...alert, collapseId: 'chat-1' });
  await sender.send(
    credentials,
    { token: 'cd'.repeat(80), environment: 'development' },
    { type: 'liveactivity', payload: {}, collapseId: 'x'.repeat(65) },
  );

  const [first, second] = apns.requests;

  expect(first?.host).toBe('api.push.apple.com');
  expect(first?.path).toBe(`/3/device/${'ab'.repeat(32)}`);
  expect(first?.headers).toMatchObject({
    'apns-topic': 'dev.visor.app',
    'apns-push-type': 'alert',
    'apns-priority': '10',
    'apns-expiration': String(time / 1000 + 86_400),
    'apns-collapse-id': 'chat-1',
  });

  expect(second?.host).toBe('api.sandbox.push.apple.com');
  expect(second?.headers['apns-topic']).toBe('dev.visor.app.push-type.liveactivity');
  expect(second?.headers['apns-push-type']).toBe('liveactivity');
  expect(second?.headers['apns-collapse-id']).toMatch(/^[\da-f]{64}$/);
});

it('says a token is gone when Apple answers 410 or BadDeviceToken, and failed otherwise', async () => {
  const credentials = testApnsKey();
  const apns = fakeApns();
  const sender = createApnsSender(apns.transport);

  const answers = [
    [{ status: 410, reason: 'Unregistered' }, 'gone'],
    [{ status: 400, reason: 'BadDeviceToken' }, 'gone'],
    [{ status: 400, reason: 'BadCollapseId' }, 'failed'],
    [{ status: 500, reason: 'InternalServerError' }, 'failed'],
  ] as const;

  for (const [response, result] of answers) {
    apns.answer(() => response);
    expect(await sender.send(credentials, phone, alert)).toBe(result);
  }

  apns.answer(() => {
    throw new Error('Connection reset.');
  });
  expect(await sender.send(credentials, phone, alert)).toBe('failed');

  sender.close();
  expect(apns.closed()).toBe(true);
});

it('takes only a P-256 private key as an APNs signing key', () => {
  expect(isSigningKey(testApnsKey().key)).toBe(true);
  expect(isSigningKey('-----BEGIN PRIVATE KEY-----\nnope\n-----END PRIVATE KEY-----')).toBe(false);
  expect(isSigningKey(testApnsKey().publicKey)).toBe(false);
});

it('drops a connection that stalls a push, so the next push opens a new one', async () => {
  let opened = 0;

  // Takes the connection and never answers, as a stalled one doesn't.
  const listener = Bun.listen({
    hostname: '127.0.0.1',
    port: 0,
    socket: {
      open: () => {
        opened++;
      },
      data: () => {},
    },
  });

  const transport = createHttp2Transport(50);

  const request = {
    host: `127.0.0.1:${listener.port}`,
    path: '/3/device/00',
    headers: {},
    body: '{}',
  };

  await expect(transport.send(request)).rejects.toThrow('too long');
  await expect(transport.send(request)).rejects.toThrow('too long');

  expect(opened).toBe(2);

  transport.close();
  listener.stop(true);
});

it('fails a push promptly when the HTTP/2 connection is refused', async () => {
  const listener = Bun.listen({ hostname: '127.0.0.1', port: 0, socket: { data: () => {} } });
  const { port } = listener;

  listener.stop(true);

  const transport = createHttp2Transport();

  await expect(
    transport.send({ host: `127.0.0.1:${port}`, path: '/3/device/00', headers: {}, body: '{}' }),
  ).rejects.toThrow();

  transport.close();
});
