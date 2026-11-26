import { afterEach, expect, it } from 'bun:test';
import { createHash, createSign, generateKeyPairSync, randomBytes } from 'node:crypto';

import { eq } from 'drizzle-orm';

import { session } from '@/server/database/schema';

import { createLocalFixture } from './local.fixture';
import { createAuthRoutes } from './route';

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
    authenticate: (challenge: string) => {
      signCount += 1;

      const rpIdHash = sha256(rpId);
      const flags = Buffer.from([0x05]); // UP | UV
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
    const pair = raw.split(';')[0] ?? '';
    const index = pair.indexOf('=');

    if (index > 0) cookies.set(pair.slice(0, index).trim(), pair.slice(index + 1).trim());
  }

  return [...cookies.entries()].map(([name, value]) => `${name}=${value}`).join('; ');
};

const setupPasskeyFixture = async () => {
  const f = await createLocalFixture();

  cleanups.push(f.close);

  const routes = createAuthRoutes(
    f.auth,
    async (request) => Boolean(await f.auth.session(request.headers, request.signal)),
    () => {},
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

it('registers, lists, renames, authenticates (rememberMe true & false), and deletes passkeys', async () => {
  const f = await setupPasskeyFixture();
  const local = await f.login();
  const ownerCookie = local.headers.get('cookie') ?? '';
  const authenticator = createSoftwareAuthenticator(f.origin, new URL(f.origin).hostname);

  // Unauthenticated list is rejected
  expect((await f.send('/api/auth/passkey/list', { method: 'GET' })).status).toBe(401);

  // Empty list initially
  const emptyList = await f.send('/api/auth/passkey/list', { method: 'GET', cookie: ownerCookie });

  expect(emptyList.status).toBe(200);
  expect(await emptyList.json()).toEqual({ passkeys: [] });

  // Registration options include Visor RP info and challenge cookie
  const regOptionsRes = await f.send('/api/auth/passkey/register/options', {
    cookie: ownerCookie,
    body: { name: 'MacBook Touch ID' },
  });

  expect(regOptionsRes.status).toBe(200);

  const regOptions = (await regOptionsRes.json()) as {
    challenge: string;
    rp: { id: string; name: string };
  };

  expect(regOptions.rp).toEqual({ id: '127.0.0.1', name: 'Visor' });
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

  const { challenge: challenge1 } = (await authOpts1.json()) as { challenge: string };

  const authVerify1 = await f.send('/api/auth/passkey/authenticate/verify', {
    cookie: combineCookies('', authOpts1),
    body: { response: authenticator.authenticate(challenge1) },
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

  const longSession = await f.auth.session(new Headers({ cookie: longCookie!.split(';')[0]! }));

  expect(longSession?.authSource).toBe('passkey');

  // Authenticate with rememberMe: false -> 24h session with no Max-Age
  const authOpts2 = await f.send('/api/auth/passkey/authenticate/options', { body: {} });
  const { challenge: challenge2 } = (await authOpts2.json()) as { challenge: string };

  const authVerify2 = await f.send('/api/auth/passkey/authenticate/verify', {
    cookie: combineCookies('', authOpts2),
    body: { response: authenticator.authenticate(challenge2), rememberMe: false },
  });

  expect(authVerify2.status).toBe(200);

  const shortCookie = authVerify2.headers
    .getSetCookie()
    .find((value) => value.includes('session_token='));

  expect(shortCookie).toBeDefined();
  expect(shortCookie).not.toMatch(/max-age=/i);
  expect(shortCookie).not.toMatch(/expires=/i);

  const shortSession = await f.auth.session(new Headers({ cookie: shortCookie!.split(';')[0]! }));

  expect(shortSession?.authSource).toBe('passkey');

  const storedShort = f.store.db
    .select({ createdAt: session.createdAt, expiresAt: session.expiresAt })
    .from(session)
    .where(eq(session.id, shortSession!.sessionId))
    .get();

  const shortLifetimeMs = storedShort!.expiresAt.getTime() - storedShort!.createdAt.getTime();

  expect(shortLifetimeMs).toBeGreaterThanOrEqual(86_400_000 - 2000);
  expect(shortLifetimeMs).toBeLessThanOrEqual(86_400_000 + 2000);

  // Delete passkey and verify 404 on repeat
  const delRes = await f.send(`/api/auth/passkey/${created.id}`, {
    method: 'DELETE',
    cookie: ownerCookie,
  });

  expect(delRes.status).toBe(200);
  expect(await delRes.json()).toEqual({ deleted: true });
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
