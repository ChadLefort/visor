import { expect, it } from 'bun:test';

import {
  ALERT_PLACEHOLDER,
  APNS_ENVELOPE_MAX,
  APNS_RELAY_CHALLENGE_PATH,
  APNS_RELAY_PUSH_PATH,
  APNS_RELAY_REGISTER_PATH,
  PUSH_ENVELOPE,
  RELAY_CREDENTIAL,
} from '@visor/shared/notifications/push';
import type { ApnsEnvironment } from '@visor/shared/notifications/push';

import { createTestAuthority } from './app-attest.fixture';
import { credentialFor } from './credentials';
import { createRelayHandler } from './relay';

type RelayEnv = Parameters<ReturnType<typeof createRelayHandler>['fetch']>[1];

type RateLimit = NonNullable<RelayEnv['IP_LIMIT']>;

const allowAll: RateLimit = { limit: async () => ({ success: true }) };

const RELAY_SECRET = 'relay-secret-for-tests-long-enough-to-take';

const NOW = Date.parse('2026-11-27T12:00:00Z');
const ISSUED = Date.parse('2026-11-26T00:00:00Z');

const credential = (
  token: string,
  environment: ApnsEnvironment = 'production',
  at: number = ISSUED,
) => credentialFor(RELAY_SECRET, token.toLowerCase(), environment, at);

const ENC = 'AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8';

const makeSigningEnv = async (): Promise<{ env: RelayEnv; publicKey: CryptoKey }> => {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
    'verify',
  ]);

  const pkcs8 = await crypto.subtle.exportKey('pkcs8', pair.privateKey);

  const b64 = Buffer.from(pkcs8)
    .toString('base64')
    .replaceAll(/(.{64})/g, '$1\n');

  return {
    env: {
      APNS_KEY: `-----BEGIN PRIVATE KEY-----\n${b64}\n-----END PRIVATE KEY-----`,
      APNS_KEY_ID: 'ABC123DEFG',
      APNS_TEAM_ID: 'N4VK8ABGJL',
      APNS_TOPIC: 'com.visor.ios',
      APP_ID: 'N4VK8ABGJL.com.visor.ios',
      RELAY_SECRET,
      IP_LIMIT: allowAll,
      TOKEN_LIMIT: allowAll,
    },
    publicKey: pair.publicKey,
  };
};

const rawRequest = (
  text: string,
  headers: Record<string, string> = {},
  path = APNS_RELAY_PUSH_PATH,
) =>
  new Request(`https://visor.chadlefort.com${path}`, {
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

const alertTo = async (token: string, extra: Record<string, unknown> = {}) => ({
  token,
  environment: 'production',
  type: 'alert',
  credential: await credential(token),
  enc: ENC,
  ...extra,
});

const fromBase64Url = (value: string) => {
  const padded = value.replaceAll('-', '+').replaceAll('_', '/');

  return Buffer.from(padded, 'base64');
};

const content = {
  runs: [
    {
      key: 'PROJ-7',
      title: 'Add phone pushes',
      stage: 'Implement',
      stageIndex: 1,
      stageCount: 3,
      status: 'running',
      startedAt: 1_795_000_000,
    },
  ],
  running: 1,
  needs: 0,
  detail: 'Implement',
};

const activityTo = async (
  token: string,
  device: string,
  aps: Record<string, unknown> = { timestamp: 1, event: 'update', 'content-state': content },
) => ({
  token,
  device,
  environment: 'production',
  type: 'liveactivity',
  credential: await credential(device),
  payload: { aps },
});

const placeholder = {
  aps: {
    alert: { title: ALERT_PLACEHOLDER.title, body: ALERT_PLACEHOLDER.body },
    sound: 'default',
    'mutable-content': 1,
  },
};

const requestUrl = (input: RequestInfo | URL) =>
  typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

const recordingApple = () => {
  const sent: { url: string; headers: Headers; body: unknown }[] = [];

  return {
    sent,
    fetch: (async (input, init) => {
      sent.push({
        url: requestUrl(input),
        headers: new Headers(init?.headers),
        body: JSON.parse(typeof init?.body === 'string' ? init.body : ''),
      });

      return new Response('', { status: 200 });
    }) as typeof fetch,
  };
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
        url: requestUrl(input),
        headers: new Headers(init?.headers),
        body: typeof init?.body === 'string' ? init.body : '',
      });

      return nextResponse();
    }) as typeof fetch,
  });

  const token = 'ab'.repeat(32);

  const first = await handler.fetch(
    pushRequest({
      ...(await alertTo(token)),
      environment: 'development',
      credential: await credential(token, 'development'),
      collapseId: 'rex:block-1',
    }),
    env,
  );

  expect(first.status).toBe(200);
  expect(await first.json()).toEqual({ status: 200 });
  expect(sent[0]?.url).toBe(`https://api.sandbox.push.apple.com/3/device/${token}`);
  expect(sent[0]?.headers.get('apns-topic')).toBe('com.visor.ios');
  expect(sent[0]?.headers.get('apns-push-type')).toBe('alert');

  const collapsed = sent[0]?.headers.get('apns-collapse-id');

  expect(collapsed).toMatch(/^[\da-f]{64}$/);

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

  time += 10_000;
  nextResponse = () =>
    new Response(JSON.stringify({ reason: 'ExpiredProviderToken' }), { status: 403 });

  const second = await handler.fetch(
    pushRequest({ ...(await activityTo('cd'.repeat(64), token)), collapseId: 'x'.repeat(80) }),
    env,
  );

  expect(await second.json()).toEqual({ status: 403, reason: 'ExpiredProviderToken' });
  expect(sent[1]?.url).toBe(`https://api.push.apple.com/3/device/${'cd'.repeat(64)}`);
  expect(sent[1]?.headers.get('apns-topic')).toBe('com.visor.ios.push-type.liveactivity');
  expect(sent[1]?.headers.get('apns-collapse-id')).toMatch(/^[\da-f]{64}$/);
  expect(sent[1]?.headers.get('authorization')).toBe(`bearer ${bearer}`);

  time += 1000;
  nextResponse = () => new Response('', { status: 200 });
  await handler.fetch(pushRequest(await alertTo(token)), env);
  expect(sent[2]?.headers.get('authorization')).not.toBe(`bearer ${bearer}`);
  expect(sent[2]?.headers.get('apns-collapse-id')).toBeNull();
});

it('hands Apple a collapse id it cannot read, the same each time for the same phone and notice', async () => {
  const { env } = await makeSigningEnv();
  const apple = recordingApple();
  const handler = createRelayHandler({ now: () => NOW, fetch: apple.fetch });
  const token = 'ab'.repeat(32);
  const other = 'cd'.repeat(32);
  const tag = 'https://mac.local:7400 PROJ-7 approval implement';

  for (const [to, collapseId] of [
    [token, tag],
    [token, tag],
    [token, 'PROJ-8'],
    [other, tag],
  ] as const) {
    expect((await handler.fetch(pushRequest(await alertTo(to, { collapseId })), env)).status).toBe(
      200,
    );
  }

  const ids = apple.sent.map(({ headers }) => headers.get('apns-collapse-id') ?? '');

  expect(ids[0]).toBe(ids[1]);
  expect(new Set(ids).size).toBe(3);

  for (const id of ids) expect(id).not.toContain('PROJ');
});

it('rejects invalid payloads, reports health, and returns 503 when secrets are missing', async () => {
  const { env } = await makeSigningEnv();
  const handler = createRelayHandler({ now: () => NOW });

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

  const token = 'ab'.repeat(32);

  for (const missing of [
    {},
    { ...env, RELAY_SECRET: '' },
    { ...env, RELAY_SECRET: 'x'.repeat(31) },
    { ...env, APP_ID: undefined },
  ]) {
    expect((await handler.fetch(pushRequest(await alertTo(token)), missing)).status).toBe(503);
  }

  const tooLarge = await handler.fetch(
    pushRequest(await alertTo(token, { enc: 'x'.repeat(8 * 1024) })),
    env,
  );

  expect(tooLarge.status).toBe(413);

  const invalidJson = await handler.fetch(rawRequest('{not-json'), env);

  expect(invalidJson.status).toBe(400);

  for (const bad of [
    await alertTo('not-hex'),
    await alertTo(token, { enc: undefined }),
    await alertTo(token, { enc: 'not base64url!' }),
    await alertTo(token, { type: 'background', enc: 'not base64url!' }),
  ]) {
    expect((await handler.fetch(pushRequest(bad), env)).status).toBe(400);
  }
});

it('returns 502 when Apple cannot be reached', async () => {
  const { env } = await makeSigningEnv();

  const handler = createRelayHandler({
    now: () => NOW,
    fetch: (async () => {
      throw new Error('network down');
    }) as unknown as typeof fetch,
  });

  const response = await handler.fetch(pushRequest(await alertTo('ab'.repeat(32))), env);

  expect(response.status).toBe(502);
});

it('retries once on the alternate APNs environment when Apple returns BadDeviceToken', async () => {
  const { env } = await makeSigningEnv();
  const urls: string[] = [];

  const handler = createRelayHandler({
    now: () => NOW,
    fetch: (async (input) => {
      const url = requestUrl(input);

      urls.push(url);

      return url.includes('sandbox')
        ? new Response('', { status: 200 })
        : new Response(JSON.stringify({ reason: 'BadDeviceToken' }), { status: 400 });
    }) as typeof fetch,
  });

  const token = 'ef'.repeat(32);
  const response = await handler.fetch(pushRequest(await alertTo(token)), env);

  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ status: 200 });
  expect(urls).toEqual([
    `https://api.push.apple.com/3/device/${token}`,
    `https://api.sandbox.push.apple.com/3/device/${token}`,
  ]);
});

it('refuses a body with no declared size, one declared too large, or one that is not JSON, unread', async () => {
  const { env } = await makeSigningEnv();
  const apple = recordingApple();

  const handler = createRelayHandler({
    now: () => NOW,
    fetch: apple.fetch,
  });

  const text = JSON.stringify(await alertTo('ab'.repeat(32)));

  const refused = [
    [rawRequest(text, { 'content-length': '' }), 411],
    [rawRequest(text, { 'content-length': 'many' }), 411],
    [rawRequest(text, { 'content-length': String(8 * 1024 + 1) }), 413],
    [rawRequest(text, { 'content-type': 'text/plain' }), 415],
  ] as const;

  for (const [request, status] of refused) {
    expect((await handler.fetch(request, env)).status).toBe(status);
    expect(request.bodyUsed).toBe(false);
  }

  const longer = await alertTo('ab'.repeat(32), { collapseId: 'x'.repeat(8 * 1024) });

  expect(
    (await handler.fetch(rawRequest(JSON.stringify(longer), { 'content-length': '10' }), env))
      .status,
  ).toBe(413);

  expect(apple.sent).toEqual([]);
  expect((await handler.fetch(rawRequest(text), env)).status).toBe(200);
});

it('limits pushes by the caller’s address and by device token, before Apple hears of them', async () => {
  const signing = await makeSigningEnv();
  const asked: [string, string][] = [];
  const refusedKeys = new Set<string>();
  const apple = recordingApple();

  const limiter = (name: string): RateLimit => ({
    limit: async ({ key }) => {
      asked.push([name, key]);

      return { success: !refusedKeys.has(key) };
    },
  });

  const env = { ...signing.env, IP_LIMIT: limiter('ip'), TOKEN_LIMIT: limiter('token') };

  const handler = createRelayHandler({
    now: () => NOW,
    fetch: apple.fetch,
  });

  const token = 'ab'.repeat(32);

  expect((await handler.fetch(pushRequest(await alertTo(token.toUpperCase())), env)).status).toBe(
    200,
  );
  expect(asked).toEqual([
    ['ip', '203.0.113.7'],
    ['token', token],
  ]);

  const activity = 'ef'.repeat(64);

  asked.length = 0;
  expect((await handler.fetch(pushRequest(await activityTo(activity, token)), env)).status).toBe(
    200,
  );
  expect(asked).toEqual([
    ['ip', '203.0.113.7'],
    ['token', token],
    ['token', activity],
  ]);

  refusedKeys.add(token);

  expect((await handler.fetch(pushRequest(await alertTo(token)), env)).status).toBe(429);
  expect((await handler.fetch(pushRequest(await alertTo('cd'.repeat(32))), env)).status).toBe(200);

  refusedKeys.add('203.0.113.7');

  const flooding = pushRequest(await alertTo('cd'.repeat(32)));

  expect((await handler.fetch(flooding, env)).status).toBe(429);
  expect(flooding.bodyUsed).toBe(false);
  expect(apple.sent).toHaveLength(3);

  refusedKeys.delete('203.0.113.7');
  refusedKeys.add('12'.repeat(32));

  expect(
    (await handler.fetch(pushRequest(await activityTo('34'.repeat(64), '12'.repeat(32))), env))
      .status,
  ).toBe(429);
  expect(apple.sent).toHaveLength(3);

  const { IP_LIMIT: _ip, ...unlimited } = env;

  const health = await handler.fetch(
    new Request(`https://visor.chadlefort.com${APNS_RELAY_PUSH_PATH}/health`),
    unlimited,
  );

  expect(await health.json()).toEqual({ ok: true, configured: false });
  expect((await handler.fetch(pushRequest(await alertTo('ef'.repeat(32))), unlimited)).status).toBe(
    503,
  );
});

it('sends Apple only its own placeholder and the sealed alert, and takes nothing else beside it', async () => {
  const { env } = await makeSigningEnv();
  const apple = recordingApple();

  const handler = createRelayHandler({
    now: () => NOW,
    fetch: apple.fetch,
  });

  const token = 'ab'.repeat(32);

  expect((await handler.fetch(pushRequest(await alertTo(token)), env)).status).toBe(200);
  expect(apple.sent.map(({ body }) => body)).toEqual([{ ...placeholder, enc: ENC }]);

  const longest = 'A'.repeat(APNS_ENVELOPE_MAX);

  expect(
    (await handler.fetch(pushRequest(await alertTo(token, { enc: longest })), env)).status,
  ).toBe(200);
  expect(Buffer.byteLength(JSON.stringify(apple.sent[1]?.body))).toBeLessThan(4096);
  expect(
    (await handler.fetch(pushRequest(await alertTo(token, { enc: `${longest}A` })), env)).status,
  ).toBe(400);

  for (const extra of [
    { aps: { alert: { title: 'Approve?' }, category: 'VISOR_APPROVAL' } },
    { payload: { aps: {} } },
    { path: '/development/PROJ-7' },
    { device: token },
  ]) {
    expect((await handler.fetch(pushRequest(await alertTo(token, extra)), env)).status).toBe(400);
  }

  expect(apple.sent).toHaveLength(2);
});

it('refuses a push without a credential this relay gave that phone, before Apple hears of it', async () => {
  const { env } = await makeSigningEnv();
  const apple = recordingApple();

  const handler = createRelayHandler({
    now: () => NOW,
    fetch: apple.fetch,
  });

  const token = 'ab'.repeat(32);
  const other = 'cd'.repeat(32);

  const refused = [
    [await alertTo(token, { credential: undefined }), 400],
    [await alertTo(token, { credential: 'A'.repeat(43) }), 401],
    [await alertTo(token, { credential: await credential(other) }), 401],
    [await alertTo(token, { credential: await credential(token, 'development') }), 401],
    [
      await alertTo(token, {
        credential: await credentialFor('another relay', token, 'production', ISSUED),
      }),
      401,
    ],
    [{ ...(await activityTo(other, token)), credential: await credential(other) }, 401],
    [{ ...(await activityTo(other, token)), device: other }, 401],
  ] as const;

  for (const [body, status] of refused) {
    expect((await handler.fetch(pushRequest(body), env)).status).toBe(status);
  }

  expect(apple.sent).toEqual([]);
});

it('forwards a Live Activity only as Visor makes one: known fields, within its limits', async () => {
  const { env } = await makeSigningEnv();
  const apple = recordingApple();

  const handler = createRelayHandler({
    now: () => NOW,
    fetch: apple.fetch,
  });

  const phone = 'ab'.repeat(32);
  const activity = 'cd'.repeat(80);
  const run = content.runs[0];

  const start = {
    timestamp: 1,
    event: 'start',
    'content-state': content,
    'attributes-type': 'VisorActivityAttributes',
    attributes: {},
    alert: { title: 'Add phone pushes', body: 'Implement' },
  };

  const end = { timestamp: 1, event: 'end', 'content-state': content, 'dismissal-date': 2 };

  for (const aps of [start, end]) {
    expect(
      (await handler.fetch(pushRequest(await activityTo(activity, phone, aps)), env)).status,
    ).toBe(200);
  }

  expect(apple.sent.map(({ body }) => body)).toEqual([{ aps: start }, { aps: end }]);

  const state = (patch: Record<string, unknown>) => ({
    timestamp: 1,
    event: 'update',
    'content-state': { ...content, ...patch },
  });

  for (const aps of [
    state({ detail: 'x'.repeat(201) }),
    state({ runs: [{ ...run, title: 'x'.repeat(81) }] }),
    state({ runs: [{ ...run, status: 'hacked' }] }),
    state({ runs: [{ ...run, url: 'https://elsewhere.example.com' }] }),
    state({ runs: [run, run, run, run] }),
    state({ secret: 'extra' }),
    { ...state({}), alert: { title: 'Surprise', body: 'Not on an update' } },
    { ...start, attributes: { url: 'https://elsewhere.example.com' } },
    { ...state({}), event: 'start' },
  ]) {
    expect(
      (await handler.fetch(pushRequest(await activityTo(activity, phone, aps)), env)).status,
    ).toBe(400);
  }

  expect(apple.sent).toHaveLength(2);
});

const registerRequest = (body: unknown) =>
  rawRequest(JSON.stringify(body), {}, APNS_RELAY_REGISTER_PATH);

const sha256 = async (text: string) =>
  new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));

it('gives a phone that proves it is Visor a credential for its token, which its pushes then carry', async () => {
  const { env } = await makeSigningEnv();
  const authority = await createTestAuthority();
  const apple = recordingApple();
  let time = Date.parse('2026-11-27T12:00:00Z');

  const handler = createRelayHandler({
    fetch: apple.fetch,
    now: () => time,
    appAttestRoot: authority.root,
  });

  const askChallenge = async () => {
    const response = await handler.fetch(
      new Request(`https://visor.chadlefort.com${APNS_RELAY_CHALLENGE_PATH}`),
      env,
    );

    expect(response.status).toBe(200);

    return ((await response.json()) as { challenge: string }).challenge;
  };

  const token = 'AB'.repeat(32);
  const environment = 'development';

  const attested = async (challenge: string, forged: { appId?: string; token?: string } = {}) => ({
    ...(await authority.attest({
      appId: forged.appId ?? 'N4VK8ABGJL.com.visor.ios',
      environment,
      clientDataHash: await sha256(`${challenge}${forged.token ?? token}${environment}`),
    })),
    challenge,
    token,
    environment,
  });

  const challenge = await askChallenge();
  const registered = await handler.fetch(registerRequest(await attested(challenge)), env);

  expect(registered.status).toBe(200);

  const { credential: issued } = (await registered.json()) as { credential: string };

  expect(issued).toBe(await credential(token, environment, time));

  const pushed = await handler.fetch(
    pushRequest({ ...(await alertTo(token)), environment, credential: issued }),
    env,
  );

  expect(pushed.status).toBe(200);
  expect(apple.sent).toHaveLength(1);

  const tampered = `${challenge.slice(0, -2)}${challenge.endsWith('AA') ? 'AB' : 'AA'}`;
  const otherRelay = createRelayHandler({ now: () => time, appAttestRoot: authority.root });

  const theirs = (await (
    await otherRelay.fetch(
      new Request(`https://visor.chadlefort.com${APNS_RELAY_CHALLENGE_PATH}`),
      { ...env, RELAY_SECRET: 'another relay with a long enough secret' },
    )
  ).json()) as { challenge: string };

  const fresh = await askChallenge();

  for (const body of [
    await attested(tampered),
    await attested(theirs.challenge),
    await attested(fresh, { appId: 'N4VK8ABGJL.com.someone.else' }),
    await attested(fresh, { token: 'cd'.repeat(32) }),
    { ...(await attested(fresh)), environment: 'production' },
    { ...(await attested(fresh)), keyId: Buffer.alloc(32).toString('base64') },
  ]) {
    expect((await handler.fetch(registerRequest(body), env)).status).toBe(401);
  }

  const late = await attested(await askChallenge());

  time += 5 * 60_000 + 1000;
  expect((await handler.fetch(registerRequest(late), env)).status).toBe(401);

  for (const body of [
    { ...(await attested(fresh)), extra: true },
    { ...(await attested(fresh)), attestation: 'not base64!' },
    { ...(await attested(fresh)), attestation: 'AAAAA' },
    { ...(await attested(fresh)), challenge: undefined },
  ]) {
    expect((await handler.fetch(registerRequest(body), env)).status).toBe(400);
  }

  expect(apple.sent).toHaveLength(1);
});

it('takes either App Attest environment for a token and binds the credential to its APNs one', async () => {
  const { env } = await makeSigningEnv();
  const authority = await createTestAuthority();

  const handler = createRelayHandler({
    now: () => Date.parse('2026-11-27T12:00:00Z'),
    appAttestRoot: authority.root,
  });

  const token = 'AB'.repeat(32);

  const register = async (appId: string) => {
    const challenge = (
      (await (
        await handler.fetch(
          new Request(`https://visor.chadlefort.com${APNS_RELAY_CHALLENGE_PATH}`),
          env,
        )
      ).json()) as { challenge: string }
    ).challenge;

    const made = await authority.attest({
      appId,
      environment: 'development',
      clientDataHash: await sha256(`${challenge}${token}production`),
    });

    return handler.fetch(
      registerRequest({ ...made, challenge, token, environment: 'production' }),
      env,
    );
  };

  const registered = await register('N4VK8ABGJL.com.visor.ios');

  expect(registered.status).toBe(200);
  expect(await registered.json()).toEqual({
    credential: await credential(token, 'production', Date.parse('2026-11-27T12:00:00Z')),
  });
  expect((await register('N4VK8ABGJL.com.someone.else')).status).toBe(401);
});

it('takes a credential only for as long as it lasts', async () => {
  const { env } = await makeSigningEnv();
  const apple = recordingApple();
  let time = NOW;
  const handler = createRelayHandler({ now: () => time, fetch: apple.fetch });
  const token = 'ab'.repeat(32);

  const push = async (credentialSent: string) =>
    (await handler.fetch(pushRequest(await alertTo(token, { credential: credentialSent })), env))
      .status;

  const issued = await credential(token, 'production', NOW);

  expect(issued).toMatch(/^[\w-]{43}$/);
  expect(await push(issued)).toBe(200);

  time = NOW + RELAY_CREDENTIAL.lifetimeS * 1000;
  expect(await push(issued)).toBe(200);

  time += 1000;
  expect(await push(issued)).toBe(401);

  time = NOW;
  expect(await push(await credential(token, 'production', NOW + 60_000))).toBe(401);

  expect(apple.sent).toHaveLength(2);
});

it('forwards a background push as the relay writes it, under the same credential and limits', async () => {
  const { env } = await makeSigningEnv();
  const apple = recordingApple();
  const handler = createRelayHandler({ now: () => NOW, fetch: apple.fetch });
  const token = 'ab'.repeat(32);

  const background = async (extra: Record<string, unknown> = {}) =>
    (
      await handler.fetch(
        pushRequest({
          type: 'background',
          token,
          environment: 'production',
          credential: await credential(token),
          ...extra,
        }),
        env,
      )
    ).status;

  expect(await background()).toBe(200);
  expect(apple.sent).toHaveLength(1);
  expect(apple.sent[0]?.url).toBe(`https://api.push.apple.com/3/device/${token}`);
  expect(apple.sent[0]?.headers.get('apns-push-type')).toBe('background');
  expect(apple.sent[0]?.headers.get('apns-priority')).toBe('5');
  expect(apple.sent[0]?.headers.get('apns-topic')).toBe('com.visor.ios');
  expect(apple.sent[0]?.body).toEqual({ aps: { 'content-available': 1 } });

  expect(await background({ credential: await credential('cd'.repeat(32)) })).toBe(401);
  expect(await background({ payload: { aps: { alert: 'Hi' } } })).toBe(400);
  expect(await background({ enc: ENC })).toBe(200);
  expect(apple.sent.at(-1)?.body).toEqual({
    aps: { 'content-available': 1 },
    [PUSH_ENVELOPE.field]: ENC,
  });
  expect(apple.sent).toHaveLength(2);
});

it('refuses anything sent in the clear', async () => {
  const { env } = await makeSigningEnv();
  const apple = recordingApple();
  const handler = createRelayHandler({ now: () => NOW, fetch: apple.fetch });
  const text = JSON.stringify(await alertTo('ab'.repeat(32)));

  const plain = new Request(`http://visor.chadlefort.com${APNS_RELAY_PUSH_PATH}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'content-length': String(text.length) },
    body: text,
  });

  expect((await handler.fetch(plain, env)).status).toBe(403);
  expect(
    (
      await handler.fetch(
        new Request(`http://visor.chadlefort.com${APNS_RELAY_CHALLENGE_PATH}`),
        env,
      )
    ).status,
  ).toBe(403);
  expect(apple.sent).toEqual([]);
});
