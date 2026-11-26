import { afterEach, expect, it } from 'bun:test';
import {
  createHash,
  createSign,
  generateKeyPairSync,
  type KeyObject,
  randomBytes,
} from 'node:crypto';

import { MemoryStorage } from '@earendil-works/pi-durable';
import { EMPTY_OIDC_STATUS } from '@visor/shared/oidc';
import { eq } from 'drizzle-orm';

import { createApiHandler } from '@/server/api';
import { account, secrets, session, user } from '@/server/database/schema';
import { createMemorySecretRows } from '@/server/database/secret-rows';
import { openApplication } from '@/server/runtime/application';
import { loadConfig } from '@/server/runtime/config.fixture';
import { createMemorySettings } from '@/server/settings/settings.fixture';

import { createLocalFixture } from './local.fixture';
import { OIDC_PROVIDER_ID, OIDC_SECRET_KEY } from './oidc-store';
import { totpCode } from './totp.fixture';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

const ISSUER = 'https://idp.example.invalid';
const CLIENT_ID = 'visor-test-client';
const CLIENT_SECRET = 'super-secret-client-secret';

const createPkcePair = () => {
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier, 'ascii').digest('base64url');

  return { verifier, challenge };
};

const signRs256Jwt = (claims: Record<string, unknown>, privateKey: KeyObject) => {
  const header = Buffer.from(
    JSON.stringify({ alg: 'RS256', kid: 'test-key-1', typ: 'JWT' }),
  ).toString('base64url');

  const payload = Buffer.from(JSON.stringify(claims)).toString('base64url');
  const signingInput = `${header}.${payload}`;

  const signature = createSign('RSA-SHA256')
    .update(signingInput)
    .sign(privateKey)
    .toString('base64url');

  return `${signingInput}.${signature}`;
};

const createMockIdp = async () => {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });

  const publicJwk = {
    ...publicKey.export({ format: 'jwk' }),
    kid: 'test-key-1',
    alg: 'RS256',
    use: 'sig',
  };

  const originalFetch = globalThis.fetch;

  let nextIdentity = { sub: 'sub-owner-1', email: 'owner@idp.example', name: 'IdP Owner' };
  let tokenHook: (() => Promise<void>) | undefined;

  const pendingCodes = new Map<
    string,
    { nonce?: string; sub: string; email: string; name: string }
  >();

  const issueCode = (authorizeUrl: URL) => {
    const code = `code-${Math.random().toString(36).slice(2)}`;
    const nonce = authorizeUrl.searchParams.get('nonce') ?? undefined;

    pendingCodes.set(code, { nonce, ...nextIdentity });

    return code;
  };

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

    if (!url.startsWith(ISSUER)) return originalFetch(input, init);

    const parsed = new URL(url);

    if (parsed.pathname === '/.well-known/openid-configuration') {
      return Response.json({
        issuer: ISSUER,
        authorization_endpoint: `${ISSUER}/authorize`,
        token_endpoint: `${ISSUER}/token`,
        userinfo_endpoint: `${ISSUER}/userinfo`,
        jwks_uri: `${ISSUER}/jwks`,
        id_token_signing_alg_values_supported: ['RS256'],
      });
    }

    if (parsed.pathname === '/jwks') return Response.json({ keys: [publicJwk] });

    if (parsed.pathname === '/token') {
      if (tokenHook) await tokenHook();

      const bodyText = typeof init?.body === 'string' ? init.body : '';
      const params = new URLSearchParams(bodyText);
      const code = params.get('code') ?? '';
      const record = pendingCodes.get(code);

      if (!record) return new Response('invalid_grant', { status: 400 });

      pendingCodes.delete(code);

      const nowSec = Math.floor(Date.now() / 1000);

      const idToken = signRs256Jwt(
        {
          iss: ISSUER,
          aud: CLIENT_ID,
          iat: nowSec,
          exp: nowSec + 300,
          sub: record.sub,
          email: record.email,
          email_verified: true,
          name: record.name,
          ...(record.nonce ? { nonce: record.nonce } : {}),
        },
        privateKey,
      );

      return Response.json({
        access_token: `access-${record.sub}`,
        token_type: 'Bearer',
        expires_in: 3600,
        id_token: idToken,
      });
    }

    if (parsed.pathname === '/userinfo') {
      return Response.json({
        sub: nextIdentity.sub,
        email: nextIdentity.email,
        email_verified: true,
        name: nextIdentity.name,
      });
    }

    return new Response('Not found', { status: 404 });
  }) as typeof fetch;

  cleanups.push(async () => {
    globalThis.fetch = originalFetch;
  });

  return {
    setIdentity: (identity: typeof nextIdentity) => {
      nextIdentity = identity;
    },
    setTokenHook: (hook: typeof tokenHook) => {
      tokenHook = hook;
    },
    issueCode,
  };
};

const setupOidcApi = async () => {
  const f = await createLocalFixture();

  cleanups.push(f.close);

  const config = loadConfig({});

  const app = await openApplication({
    config,
    settings: createMemorySettings(config),
    secrets: createMemorySecretRows(),
    storage: new MemoryStorage(),
  });

  const api = createApiHandler(app, config, f.auth);

  cleanups.push(async () => {
    await api.close();
    await app.close();
  });

  const host = new URL(f.origin).host;

  const send = (
    path: string,
    options: {
      method?: string;
      body?: object;
      cookie?: string;
      headers?: Record<string, string>;
    } = {},
  ) =>
    api.fetch(
      new Request(`${f.origin}${path}`, {
        method: options.method ?? 'POST',
        headers: {
          host,
          ...(options.method === 'GET' ? {} : { origin: f.origin }),
          ...(options.cookie ? { cookie: options.cookie } : {}),
          ...(options.body ? { 'content-type': 'application/json' } : {}),
          ...options.headers,
        },
        ...(options.body ? { body: JSON.stringify(options.body) } : {}),
      }),
      '127.0.0.1',
    );

  return { ...f, send };
};

const mergeCookies = (current: string, response: Response) => {
  const jar = new Map<string, string>();

  for (const part of current.split(';')) {
    const trimmed = part.trim();
    const index = trimmed.indexOf('=');

    if (index > 0) jar.set(trimmed.slice(0, index), trimmed.slice(index + 1));
  }

  for (const raw of response.headers.getSetCookie()) {
    const [pair = '', ...attrs] = raw.split(';');
    const index = pair.indexOf('=');

    if (index <= 0) continue;

    const name = pair.slice(0, index).trim();
    const value = pair.slice(index + 1).trim();

    if (attrs.some((attr) => /^max-age=0$/i.test(attr.trim())) || value === '') jar.delete(name);
    else jar.set(name, value);
  }

  return [...jar.entries()].map(([name, value]) => `${name}=${value}`).join('; ');
};

it('links a single owner OIDC identity through createApiHandler, enforces strict sub binding, PKCE mobile redeem, and rememberMe across 2FA rotation', async () => {
  const idp = await createMockIdp();
  const f = await setupOidcApi();
  const password = 'fixture-oidc-2fa-password';
  const local = await f.login();
  const ownerCookie = local.headers.get('cookie') ?? '';

  await f.auth.setPassword(local.headers, password);

  // Save OIDC config in durable_secret['auth.oidc']
  const savedRes = await f.send('/api/auth/oidc', {
    method: 'PUT',
    cookie: ownerCookie,
    body: {
      preset: 'authentik',
      displayName: 'Home Authentik',
      issuerUrl: ISSUER,
      clientId: CLIENT_ID,
      clientSecret: CLIENT_SECRET,
      enabled: true,
    },
  });

  expect(savedRes.status).toBe(200);

  const savedStatus = await savedRes.json();

  expect(savedStatus).toEqual({
    configured: true,
    enabled: false,
    linked: false,
    preset: 'authentik',
    displayName: 'Home Authentik',
    issuerUrl: ISSUER,
    clientId: CLIENT_ID,
    hasClientSecret: true,
    scopes: ['openid', 'profile', 'email'],
    boundEmail: null,
    boundSubject: null,
    boundAt: null,
  });
  expect(JSON.stringify(savedStatus)).not.toContain(CLIENT_SECRET);
  expect(
    f.store.db.select().from(secrets).where(eq(secrets.name, OIDC_SECRET_KEY)).get()?.value,
  ).toContain(CLIENT_SECRET);

  // Unlinked OIDC is hidden from public methods and cannot start sign-in
  expect((await (await f.send('/api/auth/methods', { method: 'GET' })).json()).oidc).toBeNull();
  expect((await f.send('/api/auth/oidc/start', { body: {} })).status).toBe(400);

  // Link owner account
  const linkStart = await f.send('/api/auth/oidc/link/start', { cookie: ownerCookie, body: {} });

  expect(linkStart.status).toBe(200);

  const stateCookie = linkStart.headers.getSetCookie().find((c) => c.includes('state='));

  expect(stateCookie).toContain('SameSite=Lax');

  const { url: linkUrl } = (await linkStart.json()) as { url: string };
  const parsedLinkUrl = new URL(linkUrl);

  expect(parsedLinkUrl.searchParams.get('redirect_uri')).toBe(`${f.origin}/api/auth/oidc/callback`);
  expect(parsedLinkUrl.searchParams.get('code_challenge_method')).toBe('S256');

  const linkCode = idp.issueCode(parsedLinkUrl);
  const linkState = parsedLinkUrl.searchParams.get('state')!;

  // Cross-site IdP redirect arrives with sec-fetch-site: cross-site through real createApiHandler
  const linkCallback = await f.send(
    `/api/auth/oidc/callback?code=${encodeURIComponent(linkCode)}&state=${encodeURIComponent(linkState)}`,
    {
      method: 'GET',
      cookie: mergeCookies(ownerCookie, linkStart),
      headers: { 'sec-fetch-site': 'cross-site' },
    },
  );

  expect(linkCallback.status).toBe(302);
  expect(linkCallback.headers.get('location')).toBe(`${f.origin}/settings/account?oidc=linked`);

  // Verify status & public methods after link
  const metaAfterLink = await f.auth.metadata(local.headers);

  expect(metaAfterLink.oidc).toMatchObject({
    configured: true,
    enabled: true,
    linked: true,
    boundEmail: 'owner@idp.example',
    boundSubject: 'sub-owner-1',
  });
  expect(metaAfterLink.oidc?.boundAt).toEqual(expect.any(Number));
  expect((await (await f.send('/api/auth/methods', { method: 'GET' })).json()).oidc).toEqual({
    preset: 'authentik',
    displayName: 'Home Authentik',
    color: '#fd4b2d',
    ink: '#ffffff',
  });

  // Sign in via OIDC with rememberMe: false and safe returnPath
  const startShort = await f.send('/api/auth/oidc/start', {
    body: { rememberMe: false, returnPath: '/todos' },
  });

  expect(startShort.status).toBe(200);

  const { url: signInUrl } = (await startShort.json()) as { url: string };
  const parsedSignIn = new URL(signInUrl);
  const signInCode = idp.issueCode(parsedSignIn);

  const signInCallback = await f.send(
    `/api/auth/oidc/callback?code=${encodeURIComponent(signInCode)}&state=${encodeURIComponent(parsedSignIn.searchParams.get('state')!)}`,
    {
      method: 'GET',
      cookie: mergeCookies('', startShort),
      headers: { 'sec-fetch-site': 'cross-site' },
    },
  );

  expect(signInCallback.status).toBe(302);
  expect(signInCallback.headers.get('location')).toBe(`${f.origin}/todos`);

  const shortSetCookies = signInCallback.headers.getSetCookie();
  const oidcSessionCookies = shortSetCookies.filter((c) => c.includes('session_token='));

  expect(oidcSessionCookies).toHaveLength(1);
  expect(oidcSessionCookies[0]).toContain('SameSite=Strict');
  expect(oidcSessionCookies[0]).not.toMatch(/max-age=/i);
  expect(oidcSessionCookies[0]).not.toMatch(/expires=/i);
  expect(shortSetCookies.some((c) => c.includes('dont_remember='))).toBe(true);

  let shortJar = mergeCookies('', signInCallback);
  const oidcSession = await f.auth.session(new Headers({ cookie: shortJar }));

  expect(oidcSession?.authSource).toBe('oidc');

  const storedShort = f.store.db
    .select({ createdAt: session.createdAt, expiresAt: session.expiresAt })
    .from(session)
    .where(eq(session.id, oidcSession!.sessionId))
    .get();

  expect(storedShort!.expiresAt.getTime() - storedShort!.createdAt.getTime()).toBeLessThanOrEqual(
    86_400_000 + 2000,
  );

  // Enabling then disabling 2FA from the short OIDC session preserves 24h lifetime & session-only cookie
  const setup2fa = await f.send('/api/auth/two-factor/setup', {
    cookie: shortJar,
    body: { password },
  });

  const { totpURI } = (await setup2fa.json()) as { totpURI: string };

  const enable2fa = await f.send('/api/auth/two-factor/verify-totp', {
    cookie: shortJar,
    body: { code: await totpCode(totpURI) },
  });

  expect(enable2fa.status).toBe(200);

  const rotatedEnableCookie = enable2fa.headers
    .getSetCookie()
    .find((c) => c.includes('session_token='));

  expect(rotatedEnableCookie).toBeDefined();
  expect(rotatedEnableCookie).not.toMatch(/max-age=/i);
  expect(rotatedEnableCookie).not.toMatch(/expires=/i);
  shortJar = mergeCookies(shortJar, enable2fa);

  const rotatedEnableSession = await f.auth.session(new Headers({ cookie: shortJar }));

  const rotatedEnableRow = f.store.db
    .select({ createdAt: session.createdAt, expiresAt: session.expiresAt })
    .from(session)
    .where(eq(session.id, rotatedEnableSession!.sessionId))
    .get();

  expect(
    rotatedEnableRow!.expiresAt.getTime() - rotatedEnableRow!.createdAt.getTime(),
  ).toBeLessThanOrEqual(86_400_000 + 2000);

  const disable2fa = await f.send('/api/auth/two-factor/disable', {
    cookie: shortJar,
    body: { password },
  });

  expect(disable2fa.status).toBe(200);

  const rotatedDisableCookie = disable2fa.headers
    .getSetCookie()
    .find((c) => c.includes('session_token='));

  expect(rotatedDisableCookie).toBeDefined();
  expect(rotatedDisableCookie).not.toMatch(/max-age=/i);
  expect(rotatedDisableCookie).not.toMatch(/expires=/i);
  shortJar = mergeCookies(shortJar, disable2fa);

  const rotatedDisableSession = await f.auth.session(new Headers({ cookie: shortJar }));

  const rotatedDisableRow = f.store.db
    .select({ createdAt: session.createdAt, expiresAt: session.expiresAt })
    .from(session)
    .where(eq(session.id, rotatedDisableSession!.sessionId))
    .get();

  expect(
    rotatedDisableRow!.expiresAt.getTime() - rotatedDisableRow!.createdAt.getTime(),
  ).toBeLessThanOrEqual(86_400_000 + 2000);

  // Different IdP sub with attacker email OR with owner's email (IdP email and local DB email) must be rejected
  const ownerDbEmail = f.store.db
    .select({ email: user.email })
    .from(user)
    .where(eq(user.id, f.owner.id))
    .get()!.email;

  for (const attacker of [
    { sub: 'sub-attacker-2', email: 'attacker@idp.example', name: 'Attacker' },
    { sub: 'sub-attacker-same-idp-email', email: 'owner@idp.example', name: 'Spoofed IdP Email' },
    { sub: 'sub-attacker-same-local-email', email: ownerDbEmail, name: 'Spoofed Local Email' },
  ]) {
    idp.setIdentity(attacker);

    const attackerStart = await f.send('/api/auth/oidc/start', { body: {} });
    const attackerAuthUrl = new URL(((await attackerStart.json()) as { url: string }).url);
    const attackerCode = idp.issueCode(attackerAuthUrl);

    const attackerCallback = await f.send(
      `/api/auth/oidc/callback?code=${encodeURIComponent(attackerCode)}&state=${encodeURIComponent(attackerAuthUrl.searchParams.get('state')!)}`,
      {
        method: 'GET',
        cookie: mergeCookies('', attackerStart),
        headers: { 'sec-fetch-site': 'cross-site' },
      },
    );

    expect(attackerCallback.status).toBe(302);
    expect(attackerCallback.headers.get('location')).toContain('error=');
    expect(attackerCallback.headers.getSetCookie().some((c) => c.includes('session_token='))).toBe(
      false,
    );
    expect(f.store.db.select().from(user).all()).toHaveLength(1);
    expect(
      f.store.db.select().from(account).where(eq(account.providerId, OIDC_PROVIDER_ID)).get()
        ?.accountId,
    ).toBe('sub-owner-1');
  }

  // Mobile OIDC requires PKCE S256 challenge on start and matching verifier on redeem
  const missingPkce = await f.send('/api/auth/oidc/mobile/start', {
    method: 'GET',
    headers: { 'sec-fetch-site': 'none' },
  });

  expect(missingPkce.status).toBe(303);
  expect(missingPkce.headers.get('location')).toBe('visor://auth?error=invalid_request');

  const wrongMethod = await f.send(
    `/api/auth/oidc/mobile/start?code_challenge=${'a'.repeat(43)}&code_challenge_method=plain`,
    { method: 'GET', headers: { 'sec-fetch-site': 'none' } },
  );

  expect(wrongMethod.status).toBe(303);
  expect(wrongMethod.headers.get('location')).toBe('visor://auth?error=invalid_request');

  idp.setIdentity({ sub: 'sub-owner-1', email: 'owner@idp.example', name: 'IdP Owner' });

  const pkce = createPkcePair();
  const sessionsBeforeMobile = f.store.db.select().from(session).all().length;

  const mobileClaim = async () => {
    const mobileStart = await f.send(
      `/api/auth/oidc/mobile/start?code_challenge=${encodeURIComponent(pkce.challenge)}&code_challenge_method=S256`,
      {
        method: 'GET',
        headers: { 'sec-fetch-site': 'none' },
      },
    );

    expect(mobileStart.status).toBe(302);

    const mobileAuthUrl = new URL(mobileStart.headers.get('location')!);
    const mobileCode = idp.issueCode(mobileAuthUrl);

    const mobileCallback = await f.send(
      `/api/auth/oidc/callback?code=${encodeURIComponent(mobileCode)}&state=${encodeURIComponent(mobileAuthUrl.searchParams.get('state')!)}`,
      {
        method: 'GET',
        cookie: mergeCookies('', mobileStart),
        headers: { 'sec-fetch-site': 'cross-site' },
      },
    );

    expect(mobileCallback.status).toBe(303);
    expect(mobileCallback.headers.getSetCookie().some((c) => c.includes('session_token='))).toBe(
      false,
    );
    expect(f.store.db.select().from(session).all()).toHaveLength(sessionsBeforeMobile);

    const deepLink = new URL(mobileCallback.headers.get('location')!);

    expect(deepLink.protocol).toBe('visor:');

    return deepLink.searchParams.get('claim')!;
  };

  // A wrong verifier is refused and spends the claim, so an interceptor can't keep guessing.
  const intercepted = await mobileClaim();

  expect(
    (
      await f.send('/api/auth/mobile/redeem', {
        body: { claim: intercepted, codeVerifier: createPkcePair().verifier },
      })
    ).status,
  ).toBe(401);
  expect(
    (
      await f.send('/api/auth/mobile/redeem', {
        body: { claim: intercepted, codeVerifier: pkce.verifier },
      })
    ).status,
  ).toBe(401);

  const claim = await mobileClaim();

  expect(claim.length).toBeGreaterThanOrEqual(32);
  expect((await f.send('/api/auth/mobile/redeem', { body: { claim } })).status).toBe(400);

  const redeemed = await f.send('/api/auth/mobile/redeem', {
    body: { claim, codeVerifier: pkce.verifier },
  });

  expect(redeemed.status).toBe(200);
  expect(await redeemed.json()).toEqual({
    authenticated: true,
    requiresAuth: true,
    owner: f.owner,
  });

  const mobileSessionCookie = redeemed.headers
    .getSetCookie()
    .find((c) => c.includes('session_token='));

  expect(mobileSessionCookie).toContain('Max-Age=2592000');
  expect(
    (await f.auth.session(new Headers({ cookie: mobileSessionCookie!.split(';')[0]! })))
      ?.authSource,
  ).toBe('oidc');

  // Claim cannot be replayed
  expect(
    (await f.send('/api/auth/mobile/redeem', { body: { claim, codeVerifier: pkce.verifier } }))
      .status,
  ).toBe(401);

  // Changing clientId auto-deletes linked OIDC account, revokes oidc sessions, and forces enabled=false
  const changed = await f.send('/api/auth/oidc', {
    method: 'PUT',
    cookie: ownerCookie,
    body: {
      preset: 'authentik',
      displayName: 'Home Authentik',
      issuerUrl: ISSUER,
      clientId: 'different-client-id',
      enabled: true,
    },
  });

  expect(changed.status).toBe(200);
  expect(await changed.json()).toMatchObject({
    configured: true,
    enabled: false,
    linked: false,
    boundEmail: null,
    boundSubject: null,
  });
  expect(
    f.store.db.select().from(account).where(eq(account.providerId, OIDC_PROVIDER_ID)).all(),
  ).toHaveLength(0);
  expect(
    await f.auth.session(new Headers({ cookie: mobileSessionCookie!.split(';')[0]! })),
  ).toBeNull();

  // Delete OIDC config returns EMPTY_OIDC_STATUS
  const deleted = await f.send('/api/auth/oidc', { method: 'DELETE', cookie: ownerCookie });

  expect(deleted.status).toBe(200);
  expect(await deleted.json()).toEqual(EMPTY_OIDC_STATUS);
});

it('keeps the database free while the IdP token request is in flight', async () => {
  const idp = await createMockIdp();
  const f = await setupOidcApi();
  const local = await f.login();
  const ownerCookie = local.headers.get('cookie') ?? '';

  await f.send('/api/auth/oidc', {
    method: 'PUT',
    cookie: ownerCookie,
    body: {
      preset: 'authentik',
      displayName: 'Home Authentik',
      issuerUrl: ISSUER,
      clientId: CLIENT_ID,
      clientSecret: CLIENT_SECRET,
      enabled: true,
    },
  });

  const linkStart = await f.send('/api/auth/oidc/link/start', { cookie: ownerCookie, body: {} });
  const linkUrl = new URL(((await linkStart.json()) as { url: string }).url);
  const linkCode = idp.issueCode(linkUrl);

  const tokenEntered = Promise.withResolvers<void>();
  const releaseToken = Promise.withResolvers<void>();

  idp.setTokenHook(async () => {
    tokenEntered.resolve();
    await releaseToken.promise;
  });

  const callback = f.send(
    `/api/auth/oidc/callback?code=${encodeURIComponent(linkCode)}&state=${encodeURIComponent(linkUrl.searchParams.get('state')!)}`,
    {
      method: 'GET',
      cookie: mergeCookies(ownerCookie, linkStart),
      headers: { 'sec-fetch-site': 'cross-site' },
    },
  );

  await tokenEntered.promise;

  // Other database work is admitted while the token exchange waits on the IdP.
  expect(await f.store.access.run(() => f.store.db.select().from(user).all().length)).toBe(1);

  releaseToken.resolve();

  expect((await callback).headers.get('location')).toContain('oidc=linked');
});
