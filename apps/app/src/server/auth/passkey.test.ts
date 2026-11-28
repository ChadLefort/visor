import { afterEach, expect, it } from 'bun:test';
import { createHash, createSign, generateKeyPairSync, randomBytes } from 'node:crypto';

import { isPasskeyOriginSupported } from '@visor/shared/auth';
import { eq } from 'drizzle-orm';

import { passkey, session } from '@/server/database/schema';

import { createLocalFixture, fromThisMachine, mergeCookies } from './local.fixture';
import { SHORT_SESSION_LIFETIME_SECONDS } from './policy';
import { createAuthRoutes } from './route';
import { totpCode } from './totp.fixture';

const PASSWORD = 'fixture-passkey-password';
const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

const b64url = (bytes: Uint8Array | Buffer | string) => Buffer.from(bytes).toString('base64url');

const sha256 = (data: Buffer | string) => createHash('sha256').update(data).digest();

const cborHead = (major: number, length: number) => {
  const prefix = major << 5;

  if (length < 24) return Buffer.from([prefix | length]);

  if (length < 256) return Buffer.from([prefix | 24, length]);

  const out = Buffer.alloc(3);

  out[0] = prefix | 25;
  out.writeUInt16BE(length, 1);

  return out;
};

type CborValue = number | string | Uint8Array | Map<number | string, CborValue>;

const encodeCbor = (value: CborValue): Buffer => {
  if (typeof value === 'number') return value >= 0 ? cborHead(0, value) : cborHead(1, -1 - value);

  if (typeof value === 'string') {
    const bytes = Buffer.from(value, 'utf8');

    return Buffer.concat([cborHead(3, bytes.length), bytes]);
  }

  if (value instanceof Uint8Array) return Buffer.concat([cborHead(2, value.length), value]);

  const entries: Buffer[] = [cborHead(5, value.size)];

  for (const [k, v] of value.entries()) entries.push(encodeCbor(k), encodeCbor(v));

  return Buffer.concat(entries);
};

/** Minimal RFC-compliant ES256 WebAuthn software authenticator for testing real verification. */
const createSoftwareAuthenticator = (origin: string, rpId: string) => {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const jwk = publicKey.export({ format: 'jwk' });
  const x = Buffer.from(jwk.x!, 'base64url');
  const y = Buffer.from(jwk.y!, 'base64url');
  const credentialId = randomBytes(32);
  const credentialIdB64 = b64url(credentialId);
  let signCount = 0;

  const coseKey = new Map<number | string, CborValue>([
    [1, 2], // kty: EC2
    [3, -7], // alg: ES256
    [-1, 1], // crv: P-256
    [-2, new Uint8Array(x)],
    [-3, new Uint8Array(y)],
  ]);

  const cosePublicKey = encodeCbor(coseKey);

  return {
    register: (challenge: string) => {
      const rpIdHash = sha256(rpId);
      const flags = Buffer.from([0x45]); // UP | UV | AT
      const counter = Buffer.alloc(4);
      const aaguid = Buffer.alloc(16);
      const credIdLen = Buffer.alloc(2);

      credIdLen.writeUInt16BE(credentialId.length, 0);

      const authData = Buffer.concat([
        rpIdHash,
        flags,
        counter,
        aaguid,
        credIdLen,
        credentialId,
        cosePublicKey,
      ]);

      const attestationObject = encodeCbor(
        new Map<number | string, CborValue>([
          ['fmt', 'none'],
          ['attStmt', new Map()],
          ['authData', new Uint8Array(authData)],
        ]),
      );

      const clientDataJSON = JSON.stringify({
        type: 'webauthn.create',
        challenge,
        origin,
        crossOrigin: false,
      });

      return {
        id: credentialIdB64,
        rawId: credentialIdB64,
        type: 'public-key',
        response: {
          clientDataJSON: b64url(clientDataJSON),
          attestationObject: b64url(attestationObject),
          transports: ['internal'],
        },
        clientExtensionResults: {},
      };
    },
    authenticate: (challenge: string, { userVerified = true }: { userVerified?: boolean } = {}) => {
      signCount += 1;

      const rpIdHash = sha256(rpId);
      const flags = Buffer.from([userVerified ? 0x05 : 0x01]); // UP|UV vs UP only
      const counter = Buffer.alloc(4);

      counter.writeUInt32BE(signCount, 0);

      const authenticatorData = Buffer.concat([rpIdHash, flags, counter]);

      const clientDataJSON = JSON.stringify({
        type: 'webauthn.get',
        challenge,
        origin,
        crossOrigin: false,
      });

      const clientDataHash = sha256(clientDataJSON);
      const signer = createSign('SHA256');

      signer.update(Buffer.concat([authenticatorData, clientDataHash]));

      const signature = signer.sign(privateKey);

      return {
        id: credentialIdB64,
        rawId: credentialIdB64,
        type: 'public-key',
        response: {
          authenticatorData: b64url(authenticatorData),
          clientDataJSON: b64url(clientDataJSON),
          signature: b64url(signature),
        },
        clientExtensionResults: {},
      };
    },
  };
};

const expectShortSessionLifetime = (row: { createdAt: Date; expiresAt: Date } | undefined) => {
  const lifetimeMs = row!.expiresAt.getTime() - row!.createdAt.getTime();
  const targetMs = SHORT_SESSION_LIFETIME_SECONDS * 1000;

  expect(lifetimeMs).toBeGreaterThanOrEqual(targetMs - 2000);
  expect(lifetimeMs).toBeLessThanOrEqual(targetMs + 2000);
};

const setupPasskeyFixture = async (
  origin = 'http://localhost:4310',
  publicOrigins?: () => Promise<string[]>,
) => {
  const f = await createLocalFixture({ origin });

  cleanups.push(f.close);

  const routes = createAuthRoutes(
    f.auth,
    async (request) => Boolean(await f.auth.session(request.headers, request.signal)),
    () => {},
    undefined,
    publicOrigins,
  );

  const send = (path: string, options: { method?: string; body?: object; cookie?: string } = {}) =>
    routes.app.fetch(
      new Request(`${f.origin}${path}`, {
        method: options.method ?? 'POST',
        headers: fromThisMachine({
          origin: f.origin,
          ...(options.cookie ? { cookie: options.cookie } : {}),
          ...(options.body ? { 'content-type': 'application/json' } : {}),
        }),
        ...(options.body ? { body: JSON.stringify(options.body) } : {}),
      }),
      { address: '127.0.0.1' },
    );

  return { ...f, send };
};

it('registers, lists, renames, authenticates (rememberMe true & false), and revokes passkey sessions on delete', async () => {
  const f = await setupPasskeyFixture();
  const local = await f.login();

  await f.auth.setPassword(local.headers, PASSWORD);

  const ownerCookie = local.headers.get('cookie') ?? '';
  const authenticator = createSoftwareAuthenticator(f.origin, new URL(f.origin).hostname);

  expect((await f.auth.metadata(local.headers)).passkeysAvailable).toBe(true);

  expect((await f.send('/api/auth/passkey/list', { method: 'GET' })).status).toBe(401);

  const emptyList = await f.send('/api/auth/passkey/list', { method: 'GET', cookie: ownerCookie });

  expect(emptyList.status).toBe(200);
  expect(await emptyList.json()).toEqual({ passkeys: [] });

  const regOptionsRes = await f.send('/api/auth/passkey/register/options', {
    cookie: ownerCookie,
    body: { password: PASSWORD, name: 'MacBook Touch ID' },
  });

  expect(regOptionsRes.status).toBe(200);

  const regOptions = (await regOptionsRes.json()) as {
    challenge: string;
    rp: { id: string; name: string };
    authenticatorSelection?: { userVerification?: string };
  };

  expect(regOptions.rp).toEqual({ id: 'localhost', name: 'Visor' });
  expect(regOptions.authenticatorSelection?.userVerification).toBe('required');
  expect(regOptionsRes.headers.getSetCookie().some((c) => c.includes('passkey_challenge='))).toBe(
    true,
  );

  const regVerifyRes = await f.send('/api/auth/passkey/register/verify', {
    cookie: mergeCookies(ownerCookie, regOptionsRes),
    body: {
      name: 'MacBook Touch ID',
      response: authenticator.register(regOptions.challenge),
    },
  });

  expect(regVerifyRes.status).toBe(200);

  const { passkey: created } = (await regVerifyRes.json()) as {
    passkey: {
      id: string;
      name: string | null;
      deviceType: string;
      backedUp: boolean;
      createdAt: number | null;
    };
  };

  expect(created.name).toBe('MacBook Touch ID');
  expect(created.createdAt).toEqual(expect.any(Number));

  expect(
    await (await f.send(`/api/auth/methods?origin=${f.origin}`, { method: 'GET' })).json(),
  ).toEqual({
    password: true,
    passkey: true,
    oidc: null,
  });
  expect((await f.auth.metadata(local.headers)).passkeyCount).toBe(1);

  const renamedRes = await f.send(`/api/auth/passkey/${created.id}`, {
    method: 'PATCH',
    cookie: ownerCookie,
    body: { name: 'Work MacBook' },
  });

  expect(renamedRes.status).toBe(200);
  expect((await renamedRes.json()) as { passkey: { name: string } }).toMatchObject({
    passkey: { id: created.id, name: 'Work MacBook' },
  });

  const authOpts1 = await f.send('/api/auth/passkey/authenticate/options', { body: {} });

  expect(authOpts1.status).toBe(200);

  const authOpts1Body = (await authOpts1.json()) as {
    challenge: string;
    userVerification?: string;
  };

  expect(authOpts1Body.userVerification).toBe('required');

  const authVerify1 = await f.send('/api/auth/passkey/authenticate/verify', {
    cookie: mergeCookies('', authOpts1),
    body: { response: authenticator.authenticate(authOpts1Body.challenge) },
  });

  expect(authVerify1.status).toBe(200);
  expect(await authVerify1.json()).toEqual({
    authenticated: true,
    requiresAuth: true,
    owner: f.owner,
  });

  const longCookie = authVerify1.headers
    .getSetCookie()
    .find((value) => value.includes('session_token='));

  expect(longCookie).toContain('Max-Age=2592000');

  const longHeaders = fromThisMachine({ cookie: longCookie!.split(';')[0]! });
  const longSession = await f.auth.session(longHeaders);

  expect(longSession?.authSource).toBe('passkey');

  const authOpts2 = await f.send('/api/auth/passkey/authenticate/options', { body: {} });
  const { challenge: challenge2 } = (await authOpts2.json()) as { challenge: string };

  const authVerify2 = await f.send('/api/auth/passkey/authenticate/verify', {
    cookie: mergeCookies('', authOpts2),
    body: { response: authenticator.authenticate(challenge2), rememberMe: false },
  });

  expect(authVerify2.status).toBe(200);

  const shortSetCookies = authVerify2.headers.getSetCookie();
  const shortSessionCookies = shortSetCookies.filter((value) => value.includes('session_token='));

  expect(shortSessionCookies).toHaveLength(1);
  expect(shortSessionCookies[0]).not.toMatch(/max-age=/i);
  expect(shortSessionCookies[0]).not.toMatch(/expires=/i);
  expect(shortSetCookies.some((value) => value.includes('dont_remember='))).toBe(true);

  const shortHeaders = fromThisMachine({ cookie: shortSessionCookies[0]!.split(';')[0]! });
  const shortSession = await f.auth.session(shortHeaders);

  expect(shortSession?.authSource).toBe('passkey');

  const storedShort = f.store.db
    .select({ createdAt: session.createdAt, expiresAt: session.expiresAt })
    .from(session)
    .where(eq(session.id, shortSession!.sessionId))
    .get();

  expectShortSessionLifetime(storedShort);

  const authOptsUv = await f.send('/api/auth/passkey/authenticate/options', { body: {} });
  const { challenge: challengeUv } = (await authOptsUv.json()) as { challenge: string };

  const uvRejected = await f.send('/api/auth/passkey/authenticate/verify', {
    cookie: mergeCookies('', authOptsUv),
    body: { response: authenticator.authenticate(challengeUv, { userVerified: false }) },
  });

  expect(uvRejected.status).toBeGreaterThanOrEqual(400);
  expect(uvRejected.headers.getSetCookie().some((value) => value.includes('session_token='))).toBe(
    false,
  );

  const delRes = await f.send(`/api/auth/passkey/${created.id}`, {
    method: 'DELETE',
    cookie: ownerCookie,
  });

  expect(delRes.status).toBe(200);
  expect(await delRes.json()).toEqual({ deleted: true });
  expect(await f.auth.session(longHeaders)).toBeNull();
  expect(await f.auth.session(shortHeaders)).toBeNull();
  expect((await f.auth.session(local.headers))?.authSource).toBe('trusted-local');
  expect(
    (await f.send(`/api/auth/passkey/${created.id}`, { method: 'DELETE', cookie: ownerCookie }))
      .status,
  ).toBe(404);
  expect((await f.auth.metadata(local.headers)).passkeyCount).toBe(0);
  expect(
    await (await f.send(`/api/auth/methods?origin=${f.origin}`, { method: 'GET' })).json(),
  ).toEqual({
    password: true,
    passkey: false,
    oidc: null,
  });
});

it('preserves rememberMe=false 24h session and session-only cookie across 2FA enable and disable rotations', async () => {
  const f = await setupPasskeyFixture();
  const password = PASSWORD;
  const local = await f.login();

  const ownerCookie = local.headers.get('cookie') ?? '';
  const authenticator = createSoftwareAuthenticator(f.origin, new URL(f.origin).hostname);

  await f.auth.setPassword(local.headers, password);

  const regOpts = await f.send('/api/auth/passkey/register/options', {
    cookie: ownerCookie,
    body: { password: PASSWORD, name: 'Touch ID' },
  });

  const { challenge: regChallenge } = (await regOpts.json()) as { challenge: string };

  expect(
    (
      await f.send('/api/auth/passkey/register/verify', {
        cookie: mergeCookies(ownerCookie, regOpts),
        body: { name: 'Touch ID', response: authenticator.register(regChallenge) },
      })
    ).status,
  ).toBe(200);

  const authOpts = await f.send('/api/auth/passkey/authenticate/options', { body: {} });
  const { challenge } = (await authOpts.json()) as { challenge: string };

  const loginRes = await f.send('/api/auth/passkey/authenticate/verify', {
    cookie: mergeCookies('', authOpts),
    body: { response: authenticator.authenticate(challenge), rememberMe: false },
  });

  expect(loginRes.status).toBe(200);

  let jar = mergeCookies('', loginRes);

  const setupRes = await f.send('/api/auth/two-factor/setup', { cookie: jar, body: { password } });
  const { totpURI } = (await setupRes.json()) as { totpURI: string };

  const enableRes = await f.send('/api/auth/two-factor/verify-totp', {
    cookie: jar,
    body: { code: await totpCode(totpURI) },
  });

  expect(enableRes.status).toBe(200);

  const enabledCookie = enableRes.headers
    .getSetCookie()
    .find((value) => value.includes('session_token='));

  expect(enabledCookie).toBeDefined();
  expect(enabledCookie).not.toMatch(/max-age=/i);
  expect(enabledCookie).not.toMatch(/expires=/i);

  jar = mergeCookies(jar, enableRes);

  const enabledSession = await f.auth.session(fromThisMachine({ cookie: jar }));

  const enabledRow = f.store.db
    .select({ createdAt: session.createdAt, expiresAt: session.expiresAt })
    .from(session)
    .where(eq(session.id, enabledSession!.sessionId))
    .get();

  expectShortSessionLifetime(enabledRow);

  const disableRes = await f.send('/api/auth/two-factor/disable', {
    cookie: jar,
    body: { password },
  });

  expect(disableRes.status).toBe(200);

  const disabledCookie = disableRes.headers
    .getSetCookie()
    .find((value) => value.includes('session_token='));

  expect(disabledCookie).toBeDefined();
  expect(disabledCookie).not.toMatch(/max-age=/i);
  expect(disabledCookie).not.toMatch(/expires=/i);

  jar = mergeCookies(jar, disableRes);

  const disabledSession = await f.auth.session(fromThisMachine({ cookie: jar }));

  const disabledRow = f.store.db
    .select({ createdAt: session.createdAt, expiresAt: session.expiresAt })
    .from(session)
    .where(eq(session.id, disabledSession!.sessionId))
    .get();

  expectShortSessionLifetime(disabledRow);
});

it('reports passkeys unavailable and refuses registration/auth on IP literal origins', async () => {
  expect(isPasskeyOriginSupported('http://127.0.0.1:4310')).toBe(false);
  expect(isPasskeyOriginSupported('http://[::1]:4310')).toBe(false);
  expect(isPasskeyOriginSupported('https://10.0.0.5:4310')).toBe(false);
  expect(isPasskeyOriginSupported('http://localhost:4310')).toBe(true);
  expect(isPasskeyOriginSupported('https://visor.example.com')).toBe(true);

  const f = await setupPasskeyFixture('http://127.0.0.1:4310');
  const local = await f.login();

  await f.auth.setPassword(local.headers, PASSWORD);

  const ownerCookie = local.headers.get('cookie') ?? '';

  f.store.db
    .insert(passkey)
    .values({
      id: 'pk-ip-test',
      name: 'Existing Passkey',
      publicKey: 'cHVibGlj',
      userId: f.owner.id,
      credentialID: 'cred-ip-test',
      counter: 0,
      deviceType: 'multiDevice',
      backedUp: true,
      createdAt: new Date(),
    })
    .run();

  expect((await f.auth.metadata(local.headers)).passkeysAvailable).toBe(false);
  expect(
    await (await f.send(`/api/auth/methods?origin=${f.origin}`, { method: 'GET' })).json(),
  ).toEqual({
    password: true,
    passkey: false,
    oidc: null,
  });

  const regRes = await f.send('/api/auth/passkey/register/options', {
    cookie: ownerCookie,
    body: { password: PASSWORD, name: 'Touch ID' },
  });

  expect(regRes.status).toBe(400);
  expect(await regRes.json()).toMatchObject({
    error: expect.stringContaining('localhost'),
  });

  const authRes = await f.send('/api/auth/passkey/authenticate/options', { body: {} });

  expect(authRes.status).toBe(400);
  expect(await authRes.json()).toMatchObject({
    error: expect.stringContaining('IP address'),
  });
});

it('supports passkeys over a configured reverse-proxy origin while refusing untrusted origins', async () => {
  const proxyOrigin = 'https://visor-host.example.com';
  const f = await setupPasskeyFixture('http://127.0.0.1:4310', async () => [proxyOrigin]);
  const local = await f.login();

  await f.auth.setPassword(local.headers, PASSWORD);

  const ownerCookie = local.headers.get('cookie') ?? '';
  const authenticator = createSoftwareAuthenticator(proxyOrigin, 'visor-host.example.com');

  const metaRes = await f.send('/api/auth/metadata', { method: 'GET', cookie: ownerCookie });

  expect(metaRes.status).toBe(200);
  expect(await metaRes.json()).toMatchObject({
    passkeysAvailable: true,
    passkeyOrigins: [proxyOrigin],
  });

  const spoofedRes = await f.send('/api/auth/passkey/register/options', {
    cookie: ownerCookie,
    body: { password: PASSWORD, name: 'Spoofed', origin: 'https://evil.example.com' },
  });

  expect(spoofedRes.status).toBe(400);
  expect(await spoofedRes.json()).toMatchObject({
    error: expect.stringContaining('Settings -> Instances'),
  });

  const regOptRes = await f.send('/api/auth/passkey/register/options', {
    cookie: ownerCookie,
    body: { password: PASSWORD, name: 'iPhone Face ID', origin: proxyOrigin },
  });

  expect(regOptRes.status).toBe(200);

  const regOptions = (await regOptRes.json()) as { challenge: string; rp: { id: string } };

  expect(regOptions.rp.id).toBe('visor-host.example.com');

  const regCookie = mergeCookies(ownerCookie, regOptRes);

  const regVerifyRes = await f.send('/api/auth/passkey/register/verify', {
    cookie: regCookie,
    body: {
      name: 'iPhone Face ID',
      origin: proxyOrigin,
      response: authenticator.register(regOptions.challenge),
    },
  });

  expect(regVerifyRes.status).toBe(200);

  const shown = async (origin: string) =>
    (
      (await (
        await f.send(`/api/auth/methods?origin=${encodeURIComponent(origin)}`, { method: 'GET' })
      ).json()) as { passkey: boolean }
    ).passkey;

  expect(await shown(proxyOrigin)).toBe(true);
  expect(await shown(f.origin)).toBe(false);
  expect(await shown('https://evil.example.com')).toBe(false);

  const authOptRes = await f.send('/api/auth/passkey/authenticate/options', {
    body: { origin: proxyOrigin },
  });

  expect(authOptRes.status).toBe(200);

  const authOptions = (await authOptRes.json()) as { challenge: string; rpId: string };

  expect(authOptions.rpId).toBe('visor-host.example.com');

  const authVerifyRes = await f.send('/api/auth/passkey/authenticate/verify', {
    cookie: mergeCookies('', authOptRes),
    body: {
      origin: proxyOrigin,
      response: authenticator.authenticate(authOptions.challenge),
    },
  });

  expect(authVerifyRes.status).toBe(200);
});

it('adds a passkey only for an owner who types the current password', async () => {
  const f = await setupPasskeyFixture();
  const local = await f.login();
  const cookie = local.headers.get('cookie') ?? '';

  const start = (body: object) =>
    f.send('/api/auth/passkey/register/options', { cookie, body: { name: 'Planted', ...body } });

  const unset = await start({ password: PASSWORD });

  expect(unset.status).toBe(409);

  await f.auth.setPassword(local.headers, PASSWORD);

  expect((await start({})).status).toBe(400);

  const wrong = await start({ password: 'not-the-password' });

  expect(wrong.status).toBe(401);
  expect(wrong.headers.getSetCookie()).toEqual([]);
  expect((await start({ password: PASSWORD })).status).toBe(200);

  for (let i = 0; i < 10; i++) await start({ password: 'not-the-password' });

  expect((await start({ password: PASSWORD })).status).toBe(429);
});

it('limits how many sign-in challenges one address can ask for', async () => {
  const f = await setupPasskeyFixture();
  const ask = () => f.send('/api/auth/passkey/authenticate/options', { body: {} });

  for (let i = 0; i < 10; i++) expect((await ask()).status).toBe(200);

  expect((await ask()).status).toBe(429);
});
