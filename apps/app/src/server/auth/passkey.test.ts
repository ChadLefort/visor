import { afterEach, expect, it } from 'bun:test';
import { createHash, createSign, generateKeyPairSync, randomBytes } from 'node:crypto';

import { isPasskeyOriginSupported } from '@visor/shared/auth';
import { eq } from 'drizzle-orm';

import { passkey, session } from '@/server/database/schema';

import { createLocalFixture } from './local.fixture';
import { createAuthRoutes } from './route';
import { totpCode } from './totp.fixture';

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

const combineCookies = (base: string, response: Response) => {
  const cookies = new Map<string, string>();

  for (const part of base.split(';')) {
    const trimmed = part.trim();
    const index = trimmed.indexOf('=');

    if (index > 0) cookies.set(trimmed.slice(0, index), trimmed.slice(index + 1));
  }

  for (const raw of response.headers.getSetCookie()) {
    const [pair = '', ...attrs] = raw.split(';');
    const index = pair.indexOf('=');

    if (index <= 0) continue;

    const name = pair.slice(0, index).trim();
    const value = pair.slice(index + 1).trim();

    if (attrs.some((attr) => /^max-age=0$/i.test(attr.trim())) || value === '')
      cookies.delete(name);
    else cookies.set(name, value);
  }

  return [...cookies.entries()].map(([name, value]) => `${name}=${value}`).join('; ');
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
        headers: {
          origin: f.origin,
          ...(options.cookie ? { cookie: options.cookie } : {}),
          ...(options.body ? { 'content-type': 'application/json' } : {}),
        },
        ...(options.body ? { body: JSON.stringify(options.body) } : {}),
      }),
      { address: '127.0.0.1' },
    );

  return { ...f, send };
};

it('registers, lists, renames, authenticates (rememberMe true & false), and revokes passkey sessions on delete', async () => {
  const f = await setupPasskeyFixture();
  const local = await f.login();
  const ownerCookie = local.headers.get('cookie') ?? '';
  const authenticator = createSoftwareAuthenticator(f.origin, new URL(f.origin).hostname);

  expect((await f.auth.metadata(local.headers)).passkeysAvailable).toBe(true);

  // Unauthenticated list is rejected
  expect((await f.send('/api/auth/passkey/list', { method: 'GET' })).status).toBe(401);

  // Empty list initially
  const emptyList = await f.send('/api/auth/passkey/list', { method: 'GET', cookie: ownerCookie });

  expect(emptyList.status).toBe(200);
  expect(await emptyList.json()).toEqual({ passkeys: [] });

  // Registration options include Visor RP info, userVerification: required, and challenge cookie
  const regOptionsRes = await f.send('/api/auth/passkey/register/options', {
    cookie: ownerCookie,
    body: { name: 'MacBook Touch ID' },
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

  // Verify registration
  const regVerifyRes = await f.send('/api/auth/passkey/register/verify', {
    cookie: combineCookies(ownerCookie, regOptionsRes),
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

  // Public methods and metadata reflect the registered passkey
  expect(await (await f.send('/api/auth/methods', { method: 'GET' })).json()).toEqual({
    password: false,
    passkey: true,
    oidc: null,
  });
  expect((await f.auth.metadata(local.headers)).passkeyCount).toBe(1);

  // Rename passkey
  const renamedRes = await f.send(`/api/auth/passkey/${created.id}`, {
    method: 'PATCH',
    cookie: ownerCookie,
    body: { name: 'Work MacBook' },
  });

  expect(renamedRes.status).toBe(200);
  expect((await renamedRes.json()) as { passkey: { name: string } }).toMatchObject({
    passkey: { id: created.id, name: 'Work MacBook' },
  });

  // Authenticate with rememberMe: true (default) -> 30d session with Max-Age
  const authOpts1 = await f.send('/api/auth/passkey/authenticate/options', { body: {} });

  expect(authOpts1.status).toBe(200);

  const authOpts1Body = (await authOpts1.json()) as {
    challenge: string;
    userVerification?: string;
  };

  expect(authOpts1Body.userVerification).toBe('required');

  const authVerify1 = await f.send('/api/auth/passkey/authenticate/verify', {
    cookie: combineCookies('', authOpts1),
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

  const longHeaders = new Headers({ cookie: longCookie!.split(';')[0]! });
  const longSession = await f.auth.session(longHeaders);

  expect(longSession?.authSource).toBe('passkey');

  // Authenticate with rememberMe: false -> 24h session with no Max-Age and signed dont_remember cookie
  const authOpts2 = await f.send('/api/auth/passkey/authenticate/options', { body: {} });
  const { challenge: challenge2 } = (await authOpts2.json()) as { challenge: string };

  const authVerify2 = await f.send('/api/auth/passkey/authenticate/verify', {
    cookie: combineCookies('', authOpts2),
    body: { response: authenticator.authenticate(challenge2), rememberMe: false },
  });

  expect(authVerify2.status).toBe(200);

  const shortSetCookies = authVerify2.headers.getSetCookie();
  const shortSessionCookies = shortSetCookies.filter((value) => value.includes('session_token='));

  expect(shortSessionCookies).toHaveLength(1);
  expect(shortSessionCookies[0]).not.toMatch(/max-age=/i);
  expect(shortSessionCookies[0]).not.toMatch(/expires=/i);
  expect(shortSetCookies.some((value) => value.includes('dont_remember='))).toBe(true);

  const shortHeaders = new Headers({ cookie: shortSessionCookies[0]!.split(';')[0]! });
  const shortSession = await f.auth.session(shortHeaders);

  expect(shortSession?.authSource).toBe('passkey');

  const storedShort = f.store.db
    .select({ createdAt: session.createdAt, expiresAt: session.expiresAt })
    .from(session)
    .where(eq(session.id, shortSession!.sessionId))
    .get();

  const shortLifetimeMs = storedShort!.expiresAt.getTime() - storedShort!.createdAt.getTime();

  expect(shortLifetimeMs).toBeGreaterThanOrEqual(86_400_000 - 2000);
  expect(shortLifetimeMs).toBeLessThanOrEqual(86_400_000 + 2000);

  // Presence-only (UV=0) assertion is rejected because userVerification is required
  const authOptsUv = await f.send('/api/auth/passkey/authenticate/options', { body: {} });
  const { challenge: challengeUv } = (await authOptsUv.json()) as { challenge: string };

  const uvRejected = await f.send('/api/auth/passkey/authenticate/verify', {
    cookie: combineCookies('', authOptsUv),
    body: { response: authenticator.authenticate(challengeUv, { userVerified: false }) },
  });

  expect(uvRejected.status).toBeGreaterThanOrEqual(400);
  expect(uvRejected.headers.getSetCookie().some((value) => value.includes('session_token='))).toBe(
    false,
  );

  // Delete passkey revokes existing passkey sessions while preserving the current non-passkey session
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
  expect(await (await f.send('/api/auth/methods', { method: 'GET' })).json()).toEqual({
    password: false,
    passkey: false,
    oidc: null,
  });
});

it('preserves rememberMe=false 24h session and session-only cookie across 2FA enable and disable rotations', async () => {
  const f = await setupPasskeyFixture();
  const password = 'fixture-passkey-2fa-password';
  const local = await f.login();
  const ownerCookie = local.headers.get('cookie') ?? '';
  const authenticator = createSoftwareAuthenticator(f.origin, new URL(f.origin).hostname);

  await f.auth.setPassword(local.headers, password);

  const regOpts = await f.send('/api/auth/passkey/register/options', {
    cookie: ownerCookie,
    body: { name: 'Touch ID' },
  });

  const { challenge: regChallenge } = (await regOpts.json()) as { challenge: string };

  expect(
    (
      await f.send('/api/auth/passkey/register/verify', {
        cookie: combineCookies(ownerCookie, regOpts),
        body: { name: 'Touch ID', response: authenticator.register(regChallenge) },
      })
    ).status,
  ).toBe(200);

  const authOpts = await f.send('/api/auth/passkey/authenticate/options', { body: {} });
  const { challenge } = (await authOpts.json()) as { challenge: string };

  const loginRes = await f.send('/api/auth/passkey/authenticate/verify', {
    cookie: combineCookies('', authOpts),
    body: { response: authenticator.authenticate(challenge), rememberMe: false },
  });

  expect(loginRes.status).toBe(200);

  let jar = combineCookies('', loginRes);

  // Enable 2FA from the short passkey session -> rotated session must stay 24h & session-only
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

  jar = combineCookies(jar, enableRes);

  const enabledSession = await f.auth.session(new Headers({ cookie: jar }));

  const enabledRow = f.store.db
    .select({ createdAt: session.createdAt, expiresAt: session.expiresAt })
    .from(session)
    .where(eq(session.id, enabledSession!.sessionId))
    .get();

  expect(enabledRow!.expiresAt.getTime() - enabledRow!.createdAt.getTime()).toBeLessThanOrEqual(
    86_400_000 + 2000,
  );

  // Disable 2FA -> rotated session must STILL stay 24h & session-only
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

  jar = combineCookies(jar, disableRes);

  const disabledSession = await f.auth.session(new Headers({ cookie: jar }));

  const disabledRow = f.store.db
    .select({ createdAt: session.createdAt, expiresAt: session.expiresAt })
    .from(session)
    .where(eq(session.id, disabledSession!.sessionId))
    .get();

  expect(disabledRow!.expiresAt.getTime() - disabledRow!.createdAt.getTime()).toBeLessThanOrEqual(
    86_400_000 + 2000,
  );
});

it('reports passkeys unavailable and refuses registration/auth on IP literal origins', async () => {
  expect(isPasskeyOriginSupported('http://127.0.0.1:4310')).toBe(false);
  expect(isPasskeyOriginSupported('http://[::1]:4310')).toBe(false);
  expect(isPasskeyOriginSupported('https://10.0.0.5:4310')).toBe(false);
  expect(isPasskeyOriginSupported('http://localhost:4310')).toBe(true);
  expect(isPasskeyOriginSupported('https://visor.example.com')).toBe(true);

  const f = await setupPasskeyFixture('http://127.0.0.1:4310');
  const local = await f.login();
  const ownerCookie = local.headers.get('cookie') ?? '';

  // Seed a passkey row directly to confirm /api/auth/methods still reports passkey: false on IP hosts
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
  expect(await (await f.send('/api/auth/methods', { method: 'GET' })).json()).toEqual({
    password: false,
    passkey: false,
    oidc: null,
  });

  const regRes = await f.send('/api/auth/passkey/register/options', {
    cookie: ownerCookie,
    body: { name: 'Touch ID' },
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
  const proxyOrigin = 'https://visor-cake.example.com';
  const f = await setupPasskeyFixture('http://127.0.0.1:4310', async () => [proxyOrigin]);
  const local = await f.login();
  const ownerCookie = local.headers.get('cookie') ?? '';
  const authenticator = createSoftwareAuthenticator(proxyOrigin, 'visor-cake.example.com');

  const metaRes = await f.send('/api/auth/metadata', { method: 'GET', cookie: ownerCookie });

  expect(metaRes.status).toBe(200);
  expect(await metaRes.json()).toMatchObject({
    passkeysAvailable: true,
    passkeyOrigins: [proxyOrigin],
  });

  // Spoofed origins outside the server's trusted list are rejected.
  const spoofedRes = await f.send('/api/auth/passkey/register/options', {
    cookie: ownerCookie,
    body: { name: 'Spoofed', origin: 'https://evil.example.com' },
  });

  expect(spoofedRes.status).toBe(400);
  expect(await spoofedRes.json()).toMatchObject({
    error: expect.stringContaining('Settings -> Instances'),
  });

  // Registration and sign-in succeed using the configured reverse-proxy origin and RP ID.
  const regOptRes = await f.send('/api/auth/passkey/register/options', {
    cookie: ownerCookie,
    body: { name: 'iPhone Face ID', origin: proxyOrigin },
  });

  expect(regOptRes.status).toBe(200);

  const regOptions = (await regOptRes.json()) as { challenge: string; rp: { id: string } };

  expect(regOptions.rp.id).toBe('visor-cake.example.com');

  const regCookie = combineCookies(ownerCookie, regOptRes);

  const regVerifyRes = await f.send('/api/auth/passkey/register/verify', {
    cookie: regCookie,
    body: {
      name: 'iPhone Face ID',
      origin: proxyOrigin,
      response: authenticator.register(regOptions.challenge),
    },
  });

  expect(regVerifyRes.status).toBe(200);
  expect(await (await f.send('/api/auth/methods', { method: 'GET' })).json()).toMatchObject({
    passkey: true,
  });

  const authOptRes = await f.send('/api/auth/passkey/authenticate/options', {
    body: { origin: proxyOrigin },
  });

  expect(authOptRes.status).toBe(200);

  const authOptions = (await authOptRes.json()) as { challenge: string; rpId: string };

  expect(authOptions.rpId).toBe('visor-cake.example.com');

  const authVerifyRes = await f.send('/api/auth/passkey/authenticate/verify', {
    cookie: combineCookies('', authOptRes),
    body: {
      origin: proxyOrigin,
      response: authenticator.authenticate(authOptions.challenge),
    },
  });

  expect(authVerifyRes.status).toBe(200);
});
