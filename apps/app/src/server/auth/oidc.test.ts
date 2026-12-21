import { afterEach, expect, it } from 'bun:test';
import { createHash, createSign, generateKeyPairSync, randomBytes } from 'node:crypto';
import type { KeyObject } from 'node:crypto';

import { MemoryStorage } from '@earendil-works/pi-durable';
import { EMPTY_OIDC_STATUS } from '@visor/shared/auth/oidc';
import { eq } from 'drizzle-orm';

import { createApiHandler } from '~/server/api/api';
import { createAuthRoutes } from '~/server/auth/route';
import { account, session, user } from '~/server/database/schema';
import { createMemorySecretRows } from '~/server/database/secret-rows';
import { openApplication } from '~/server/runtime/application';
import { loadConfig } from '~/server/runtime/config.fixture';
import { createMemorySettings } from '~/server/settings/settings.fixture';
import { createAuthority, issueOwnLeaf } from '~/server/sharing/authority';
import { startLanSharing } from '~/server/sharing/sharing';

import { createLocalFixture, fromThisMachine, mergeCookies } from './local.fixture';
import { createOidcStore, OIDC_PROVIDER_ID, writeStoredOidc } from './oidc-store';
import { SHORT_SESSION_LIFETIME_SECONDS } from './policy';
import { totpCode } from './totp.fixture';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

const ISSUER = 'https://idp.example.invalid';
const CLIENT_ID = 'visor-test-client';
const CLIENT_SECRET = 'super-secret-client-secret';
const MOBILE_CALLBACK = 'https://visor.chadlefort.com/app/sso';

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

const createMockIdp = async ({ issuer = ISSUER }: { issuer?: string } = {}) => {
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
        issuer,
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
          iss: issuer,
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

const setupOidcApi = async (options?: { origin?: string }) => {
  const f = await createLocalFixture(options);

  cleanups.push(f.close);

  const config = loadConfig({ PUBLIC_ORIGIN: f.origin });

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

const expectShortSessionLifetime = (row: { createdAt: Date; expiresAt: Date } | undefined) => {
  const lifetimeMs = row!.expiresAt.getTime() - row!.createdAt.getTime();
  const targetMs = SHORT_SESSION_LIFETIME_SECONDS * 1000;

  expect(lifetimeMs).toBeGreaterThanOrEqual(targetMs - 2000);
  expect(lifetimeMs).toBeLessThanOrEqual(targetMs + 2000);
};

it('links a single owner OIDC identity through createApiHandler, enforces strict sub binding, PKCE mobile redeem, and rememberMe across 2FA rotation', async () => {
  const idp = await createMockIdp();
  const f = await setupOidcApi();
  const password = 'fixture-oidc-2fa-password';
  const local = await f.login();
  const ownerCookie = local.headers.get('cookie') ?? '';

  await f.auth.setPassword(local.headers, password);

  const invalidRes = await f.send('/api/auth/oidc', {
    method: 'PUT',
    cookie: ownerCookie,
    body: {
      password,
      preset: 'authentik',
      displayName: '',
      issuerUrl: 'not-a-url',
      clientId: '',
    },
  });

  expect(invalidRes.status).toBe(400);

  const invalidBody = (await invalidRes.json()) as { error: string };

  expect(invalidBody.error).toContain('Display name');
  expect(invalidBody.error).toContain('issuer URL');
  expect(invalidBody.error).toContain('Client ID');

  const savedRes = await f.send('/api/auth/oidc', {
    method: 'PUT',
    cookie: ownerCookie,
    body: {
      password,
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
  expect(createOidcStore(f.store, f.owner.id).read()?.clientSecret).toBe(CLIENT_SECRET);

  expect((await (await f.send('/api/auth/methods', { method: 'GET' })).json()).oidc).toBeNull();
  expect((await f.send('/api/auth/oidc/start', { body: {} })).status).toBe(400);

  const linkStart = await f.send('/api/auth/oidc/link/start', {
    cookie: ownerCookie,
    body: { password },
  });

  expect(linkStart.status).toBe(200);

  const stateCookie = linkStart.headers.getSetCookie().find((c) => c.includes('state='));

  expect(stateCookie).toContain('SameSite=Lax');

  const { url: linkUrl } = (await linkStart.json()) as { url: string };
  const parsedLinkUrl = new URL(linkUrl);

  expect(parsedLinkUrl.searchParams.get('redirect_uri')).toBe(`${f.origin}/api/auth/oidc/callback`);
  expect(parsedLinkUrl.searchParams.get('code_challenge_method')).toBe('S256');

  const linkCode = idp.issueCode(parsedLinkUrl);
  const linkState = parsedLinkUrl.searchParams.get('state')!;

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
  const oidcSession = await f.auth.session(fromThisMachine({ cookie: shortJar }));

  expect(oidcSession?.authSource).toBe('oidc');

  const storedShort = f.store.db
    .select({ createdAt: session.createdAt, expiresAt: session.expiresAt })
    .from(session)
    .where(eq(session.id, oidcSession!.sessionId))
    .get();

  expectShortSessionLifetime(storedShort);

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

  const rotatedEnableSession = await f.auth.session(fromThisMachine({ cookie: shortJar }));

  const rotatedEnableRow = f.store.db
    .select({ createdAt: session.createdAt, expiresAt: session.expiresAt })
    .from(session)
    .where(eq(session.id, rotatedEnableSession!.sessionId))
    .get();

  expectShortSessionLifetime(rotatedEnableRow);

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

  const rotatedDisableSession = await f.auth.session(fromThisMachine({ cookie: shortJar }));

  const rotatedDisableRow = f.store.db
    .select({ createdAt: session.createdAt, expiresAt: session.expiresAt })
    .from(session)
    .where(eq(session.id, rotatedDisableSession!.sessionId))
    .get();

  expectShortSessionLifetime(rotatedDisableRow);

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

  const missingPkce = await f.send('/api/auth/oidc/mobile/start', {
    method: 'GET',
    headers: { 'sec-fetch-site': 'none' },
  });

  expect(missingPkce.status).toBe(303);
  expect(missingPkce.headers.get('location')).toBe(`${MOBILE_CALLBACK}?error=invalid_request`);

  const wrongMethod = await f.send(
    `/api/auth/oidc/mobile/start?code_challenge=${'a'.repeat(43)}&code_challenge_method=plain`,
    { method: 'GET', headers: { 'sec-fetch-site': 'none' } },
  );

  expect(wrongMethod.status).toBe(303);
  expect(wrongMethod.headers.get('location')).toBe(`${MOBILE_CALLBACK}?error=invalid_request`);

  idp.setIdentity({ sub: 'sub-owner-1', email: 'owner@idp.example', name: 'IdP Owner' });

  const pkce = createPkcePair();
  const sessionsBeforeMobile = f.store.db.select().from(session).all().length;

  const mobileClaim = async () => {
    const opened = await f.send(
      `/api/auth/oidc/mobile/start?code_challenge=${encodeURIComponent(pkce.challenge)}&code_challenge_method=S256`,
      {
        method: 'GET',
        headers: { 'sec-fetch-site': 'none' },
      },
    );

    const moved = new URL(opened.headers.get('location')!);

    expect(moved.origin).toBe(f.origin);

    const mobileStart = await f.send(`${moved.pathname}${moved.search}`, {
      method: 'GET',
      headers: { 'sec-fetch-site': 'none' },
    });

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

    expect(`${deepLink.origin}${deepLink.pathname}`).toBe(MOBILE_CALLBACK);

    return deepLink.searchParams.get('claim')!;
  };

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
    (await f.auth.session(fromThisMachine({ cookie: mobileSessionCookie!.split(';')[0] })))
      ?.authSource,
  ).toBe('oidc');

  expect(
    (await f.send('/api/auth/mobile/redeem', { body: { claim, codeVerifier: pkce.verifier } }))
      .status,
  ).toBe(401);

  const changed = await f.send('/api/auth/oidc', {
    method: 'PUT',
    cookie: ownerCookie,
    body: {
      password,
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
    await f.auth.session(fromThisMachine({ cookie: mobileSessionCookie!.split(';')[0] })),
  ).toBeNull();

  const deleted = await f.send('/api/auth/oidc', { method: 'DELETE', cookie: ownerCookie });

  expect(deleted.status).toBe(200);
  expect(await deleted.json()).toEqual(EMPTY_OIDC_STATUS);
});

it('keeps the database free while the IdP token request is in flight', async () => {
  const idp = await createMockIdp();
  const f = await setupOidcApi();
  const password = 'fixture-oidc-idle-password';
  const local = await f.login();
  const ownerCookie = local.headers.get('cookie') ?? '';

  await f.auth.setPassword(local.headers, password);
  await f.send('/api/auth/oidc', {
    method: 'PUT',
    cookie: ownerCookie,
    body: {
      password,
      preset: 'authentik',
      displayName: 'Home Authentik',
      issuerUrl: ISSUER,
      clientId: CLIENT_ID,
      clientSecret: CLIENT_SECRET,
      enabled: true,
    },
  });

  const linkStart = await f.send('/api/auth/oidc/link/start', {
    cookie: ownerCookie,
    body: { password },
  });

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

  expect(await f.store.access.run(() => f.store.db.select().from(user).all().length)).toBe(1);

  releaseToken.resolve();

  expect((await callback).headers.get('location')).toContain('oidc=linked');
});

type OidcFixture = Awaited<ReturnType<typeof setupOidcApi>>;

type MockIdp = Awaited<ReturnType<typeof createMockIdp>>;

const PASSWORD = 'fixture-oidc-owner-password';

const saveProvider = (f: OidcFixture, cookie: string, issuerUrl = ISSUER) =>
  f.send('/api/auth/oidc', {
    method: 'PUT',
    cookie,
    body: {
      password: PASSWORD,
      preset: 'authentik',
      displayName: 'Home Authentik',
      issuerUrl,
      clientId: CLIENT_ID,
      clientSecret: CLIENT_SECRET,
      enabled: true,
    },
  });

const finishAtProvider = (
  f: OidcFixture,
  idp: MockIdp,
  started: Response,
  url: string,
  jar = '',
) => {
  const authorize = new URL(url);

  return f.send(
    `/api/auth/oidc/callback?code=${encodeURIComponent(idp.issueCode(authorize))}&state=${encodeURIComponent(authorize.searchParams.get('state')!)}`,
    {
      method: 'GET',
      cookie: mergeCookies(jar, started),
      headers: { 'sec-fetch-site': 'cross-site' },
    },
  );
};

const openLoopbackStart = async (
  f: OidcFixture,
  challenge: string,
  callback: string,
  extra: Record<string, string> = {},
) => {
  const opened = await f.send(
    `/api/auth/oidc/mobile/start?${new URLSearchParams({
      code_challenge: challenge,
      code_challenge_method: 'S256',
      callback,
      ...extra,
    })}`,
    { method: 'GET', headers: { 'sec-fetch-site': 'none' } },
  );

  expect(opened.status).toBe(302);

  return new URL(opened.headers.get('location')!);
};

const approveLoopback = (
  f: OidcFixture,
  codeChallenge: string,
  callback: string,
  headers: Record<string, string> = {},
) => f.send('/api/auth/oidc/mobile/approve', { body: { codeChallenge, callback }, headers });

const startLink = (f: OidcFixture, cookie: string) =>
  f.send('/api/auth/oidc/link/start', { cookie, body: { password: PASSWORD } });

const linkOwner = async (f: OidcFixture, idp: MockIdp) => {
  const local = await f.login();
  const cookie = local.headers.get('cookie') ?? '';

  await f.auth.setPassword(local.headers, PASSWORD);
  await saveProvider(f, cookie);

  const started = await startLink(f, cookie);
  const { url } = (await started.json()) as { url: string };

  return { cookie, linked: await finishAtProvider(f, idp, started, url, cookie) };
};

const sessionCount = (f: OidcFixture) =>
  f.store.db.select({ id: session.id }).from(session).all().length;

const linkedAccount = (f: OidcFixture) =>
  f.store.db.select().from(account).where(eq(account.providerId, OIDC_PROVIDER_ID)).get();

it('saves and links a provider only for an owner who types the current password', async () => {
  await createMockIdp();

  const f = await setupOidcApi();
  const local = await f.login();
  const cookie = local.headers.get('cookie') ?? '';

  expect((await saveProvider(f, cookie)).status).toBe(409);

  await f.auth.setPassword(local.headers, PASSWORD);

  const provider = {
    preset: 'authentik',
    displayName: 'Planted',
    issuerUrl: ISSUER,
    clientId: CLIENT_ID,
  };

  const save = (body: object) => f.send('/api/auth/oidc', { method: 'PUT', cookie, body });

  expect((await save(provider)).status).toBe(400);
  expect((await save({ ...provider, password: 'not-the-password' })).status).toBe(401);
  expect((await f.auth.metadata(local.headers)).oidc?.configured).toBe(false);
  expect((await saveProvider(f, cookie)).status).toBe(200);

  const link = (body: object) => f.send('/api/auth/oidc/link/start', { cookie, body });

  expect((await link({})).status).toBe(400);
  expect((await link({ password: 'not-the-password' })).status).toBe(401);
  expect((await link({ password: PASSWORD })).status).toBe(200);
});

it('takes an identity provider over https only, unless it runs on this machine', async () => {
  await createMockIdp();

  const f = await setupOidcApi();
  const local = await f.login();
  const cookie = local.headers.get('cookie') ?? '';

  await f.auth.setPassword(local.headers, PASSWORD);

  expect((await saveProvider(f, cookie, 'http://idp.example.invalid')).status).toBe(400);
  expect((await saveProvider(f, cookie, 'http://localhost:9000/realms/main')).status).toBe(200);

  writeStoredOidc(f.store, {
    preset: 'custom',
    displayName: 'Old',
    issuerUrl: 'http://idp.example.invalid',
    clientId: CLIENT_ID,
    scopes: ['openid'],
    enabled: false,
  });

  expect((await startLink(f, cookie)).status).toBe(502);
});

it('refuses a discovery document that speaks for another issuer', async () => {
  const idp = await createMockIdp({ issuer: 'https://attacker.example.invalid' });
  const f = await setupOidcApi();
  const { linked } = await linkOwner(f, idp);

  expect(linked.headers.get('location')).toBe(`${f.origin}/settings/account?oidc=error`);
  expect(linkedAccount(f)).toBeUndefined();
});

it("keeps none of the provider's tokens after linking or signing in", async () => {
  const idp = await createMockIdp();
  const f = await setupOidcApi();
  const { linked } = await linkOwner(f, idp);

  expect(linked.headers.get('location')).toContain('oidc=linked');
  expect(linkedAccount(f)).toMatchObject({ accessToken: null, refreshToken: null, idToken: null });

  const started = await f.send('/api/auth/oidc/start', { body: {} });

  const signedIn = await finishAtProvider(
    f,
    idp,
    started,
    ((await started.json()) as { url: string }).url,
  );

  expect(signedIn.headers.getSetCookie().some((c) => c.includes('session_token='))).toBe(true);
  expect(linkedAccount(f)).toMatchObject({ accessToken: null, refreshToken: null, idToken: null });
});

it('limits how many sign-in flows one address can start', async () => {
  const idp = await createMockIdp();
  const f = await setupOidcApi();

  await linkOwner(f, idp);

  const web = () => f.send('/api/auth/oidc/start', { body: {} });

  for (let i = 0; i < 10; i++) expect((await web()).status).toBe(200);

  expect((await web()).status).toBe(429);

  const phone = await f.send(
    `/api/auth/oidc/mobile/start?code_challenge=${createPkcePair().challenge}&code_challenge_method=S256&at=1`,
    { method: 'GET', headers: { 'sec-fetch-site': 'none' } },
  );

  expect(phone.status).toBe(429);
});

it('offers single sign-on only where the provider sends the browser back', async () => {
  const idp = await createMockIdp();
  const f = await setupOidcApi();

  await linkOwner(f, idp);

  const reached = 'https://visor.example.test';

  const routes = createAuthRoutes({
    auth: f.auth,
    authenticated: async () => false,
    closeStreams: () => {},
    signedOut: () => {},
    publicOrigins: async () => [reached],
  });

  const offered = async (query: string) =>
    (
      (await (
        await routes.app.fetch(new Request(`${f.origin}/api/auth/methods${query}`), {
          address: '127.0.0.1',
        })
      ).json()) as { oidc: object | null }
    ).oidc;

  expect(await offered(`?origin=${encodeURIComponent(reached)}`)).not.toBeNull();
  expect(await offered(`?origin=${encodeURIComponent(f.origin)}`)).toBeNull();
  expect(await offered('')).not.toBeNull();

  const { challenge } = createPkcePair();

  const opened = await routes.crossSiteApp.fetch(
    new Request(
      `${f.origin}/api/auth/oidc/mobile/start?code_challenge=${challenge}&code_challenge_method=S256`,
    ),
    { address: '192.168.1.20' },
  );

  expect(opened.headers.getSetCookie()).toEqual([]);

  const moved = new URL(opened.headers.get('location')!);

  expect(moved.origin).toBe(reached);

  const begun = await routes.crossSiteApp.fetch(
    new Request(`${f.origin}${moved.pathname}${moved.search}`),
    { address: '192.168.1.20' },
  );

  expect(new URL(begun.headers.get('location')!).origin).toBe(ISSUER);
  expect(begun.headers.getSetCookie().some((c) => c.includes('state='))).toBe(true);
});

it('redeems no phone claim minted before the owner unlinks, disables, rebinds or removes the provider, or changes the password', async () => {
  const idp = await createMockIdp();
  const f = await setupOidcApi();
  const { cookie } = await linkOwner(f, idp);

  const relink = async () => {
    const started = await startLink(f, cookie);
    const { url } = (await started.json()) as { url: string };

    await finishAtProvider(f, idp, started, url, cookie);
  };

  const redeemAfter = async (revoke: () => Promise<Response>) => {
    const pkce = createPkcePair();

    const opened = await f.send(
      `/api/auth/oidc/mobile/start?code_challenge=${pkce.challenge}&code_challenge_method=S256`,
      { method: 'GET', headers: { 'sec-fetch-site': 'none' } },
    );

    const moved = new URL(opened.headers.get('location')!);

    const begun = await f.send(`${moved.pathname}${moved.search}`, {
      method: 'GET',
      headers: { 'sec-fetch-site': 'none' },
    });

    const finished = await finishAtProvider(f, idp, begun, begun.headers.get('location')!);
    const claim = new URL(finished.headers.get('location')!).searchParams.get('claim')!;

    expect(claim).toBeTruthy();
    expect((await revoke()).status).toBe(200);

    const sessionsBefore = sessionCount(f);

    expect(
      (await f.send('/api/auth/mobile/redeem', { body: { claim, codeVerifier: pkce.verifier } }))
        .status,
    ).toBe(401);
    expect(sessionCount(f)).toBe(sessionsBefore);
  };

  await redeemAfter(() => f.send('/api/auth/oidc/unlink', { cookie, body: {} }));
  await relink();
  await redeemAfter(() =>
    f.send('/api/auth/oidc', {
      method: 'PUT',
      cookie,
      body: {
        password: PASSWORD,
        preset: 'authentik',
        displayName: 'Home Authentik',
        issuerUrl: ISSUER,
        clientId: CLIENT_ID,
        enabled: false,
      },
    }),
  );
  await saveProvider(f, cookie);
  await redeemAfter(() =>
    f.send('/api/auth/oidc', {
      method: 'PUT',
      cookie,
      body: {
        password: PASSWORD,
        preset: 'authentik',
        displayName: 'Home Authentik',
        issuerUrl: ISSUER,
        clientId: 'visor-other-client',
        enabled: true,
      },
    }),
  );
  await saveProvider(f, cookie);
  await relink();
  await redeemAfter(() => f.send('/api/auth/oidc', { method: 'DELETE', cookie }));
  await saveProvider(f, cookie);
  await relink();
  await redeemAfter(() =>
    f.send('/api/auth/password/change', {
      cookie,
      body: { currentPassword: PASSWORD, newPassword: 'fixture-next-oidc-password' },
    }),
  );
});

const startLinkFlows = async (f: OidcFixture, count: number) => {
  const local = await f.login();
  const cookie = local.headers.get('cookie') ?? '';

  await f.auth.setPassword(local.headers, PASSWORD);
  await saveProvider(f, cookie);

  const flows = [];

  for (let i = 0; i < count; i++) {
    const started = await startLink(f, cookie);

    flows.push({ started, url: ((await started.json()) as { url: string }).url });
  }

  return { local, cookie, flows };
};

const signInWithSso = async (f: OidcFixture, idp: MockIdp) => {
  const started = await f.send('/api/auth/oidc/start', { body: {} });
  const url = ((await started.json()) as { url: string }).url;

  return mergeCookies('', await finishAtProvider(f, idp, started, url));
};

const linkedSubjects = (f: OidcFixture) =>
  f.store.db
    .select({ accountId: account.accountId })
    .from(account)
    .where(eq(account.providerId, OIDC_PROVIDER_ID))
    .all()
    .map(({ accountId }) => accountId);

it('refuses to link another identity while one is linked and keeps the old binding and its sessions', async () => {
  const idp = await createMockIdp();
  const f = await setupOidcApi();
  const { local, cookie, flows } = await startLinkFlows(f, 2);
  const [first, stale] = flows;

  expect(
    (await finishAtProvider(f, idp, first.started, first.url, cookie)).headers.get('location'),
  ).toContain('oidc=linked');

  const ssoJar = await signInWithSso(f, idp);
  const refused = await startLink(f, cookie);

  expect(refused.status).toBe(409);
  expect(await refused.json()).toEqual({
    error: 'Unlink your SSO account before linking another.',
  });

  idp.setIdentity({ sub: 'sub-other-2', email: 'other@idp.example', name: 'Other' });

  expect(
    (await finishAtProvider(f, idp, stale.started, stale.url, cookie)).headers.get('location'),
  ).toBe(`${f.origin}/settings/account?oidc=error`);
  expect(linkedSubjects(f)).toEqual(['sub-owner-1']);
  expect((await f.auth.metadata(local.headers)).oidc).toMatchObject({
    enabled: true,
    linked: true,
    boundSubject: 'sub-owner-1',
  });
  expect((await f.auth.session(fromThisMachine({ cookie: ssoJar })))?.authSource).toBe('oidc');
});

it('keeps single sign-on off when a stale link flow finishes with the identity already linked', async () => {
  const idp = await createMockIdp();
  const f = await setupOidcApi();
  const { local, cookie, flows } = await startLinkFlows(f, 2);
  const [first, stale] = flows;

  await finishAtProvider(f, idp, first.started, first.url, cookie);
  await f.send('/api/auth/oidc', {
    method: 'PUT',
    cookie,
    body: {
      password: PASSWORD,
      preset: 'authentik',
      displayName: 'Home Authentik',
      issuerUrl: ISSUER,
      clientId: CLIENT_ID,
      enabled: false,
    },
  });

  expect(
    (await finishAtProvider(f, idp, stale.started, stale.url, cookie)).headers.get('location'),
  ).toBe(`${f.origin}/settings/account?oidc=error`);
  expect(linkedSubjects(f)).toEqual(['sub-owner-1']);
  expect((await f.auth.metadata(local.headers)).oidc).toMatchObject({
    enabled: false,
    linked: true,
  });
});

it('links a new identity after unlinking the old one, whose sessions end', async () => {
  const idp = await createMockIdp();
  const f = await setupOidcApi();
  const { cookie } = await linkOwner(f, idp);
  const ssoJar = await signInWithSso(f, idp);

  expect((await f.send('/api/auth/oidc/unlink', { cookie, body: {} })).status).toBe(200);
  expect(await f.auth.session(fromThisMachine({ cookie: ssoJar }))).toBeNull();

  idp.setIdentity({ sub: 'sub-owner-2', email: 'owner2@idp.example', name: 'IdP Owner' });

  const started = await startLink(f, cookie);

  expect(started.status).toBe(200);

  const { url } = (await started.json()) as { url: string };

  expect((await finishAtProvider(f, idp, started, url, cookie)).headers.get('location')).toContain(
    'oidc=linked',
  );
  expect(linkedSubjects(f)).toEqual(['sub-owner-2']);
  expect(await signInWithSso(f, idp)).toContain('session_token=');
});

it('signs in neither browser nor phone when single sign-on is disabled mid-flow', async () => {
  const idp = await createMockIdp();
  const f = await setupOidcApi();
  const { cookie } = await linkOwner(f, idp);
  const browser = await f.send('/api/auth/oidc/start', { body: {} });
  const browserUrl = ((await browser.json()) as { url: string }).url;

  const opened = await f.send(
    `/api/auth/oidc/mobile/start?code_challenge=${createPkcePair().challenge}&code_challenge_method=S256&at=1`,
    { method: 'GET', headers: { 'sec-fetch-site': 'none' } },
  );

  await f.send('/api/auth/oidc', {
    method: 'PUT',
    cookie,
    body: {
      password: PASSWORD,
      preset: 'authentik',
      displayName: 'Home Authentik',
      issuerUrl: ISSUER,
      clientId: CLIENT_ID,
      enabled: false,
    },
  });

  const sessionsBefore = sessionCount(f);
  const refused = await finishAtProvider(f, idp, browser, browserUrl);

  expect(refused.headers.get('location')).toBe(`${f.origin}/?oidc=error`);
  expect(refused.headers.getSetCookie().some((c) => c.includes('session_token='))).toBe(false);

  const phone = await finishAtProvider(f, idp, opened, opened.headers.get('location')!);

  expect(new URL(phone.headers.get('location')!).searchParams.get('claim')).toBeNull();
  expect(sessionCount(f)).toBe(sessionsBefore);
});

it('redirects OIDC mobile sign-in to an explicit loopback callback for IPv4 and IPv6', async () => {
  const idp = await createMockIdp();
  const f = await setupOidcApi({ origin: 'https://visor.example.test' });
  const { cookie } = await linkOwner(f, idp);

  for (const loopback of ['http://127.0.0.1:54321/app/sso', 'http://[::1]:54322/app/sso']) {
    const pkce = createPkcePair();
    const sessionsBefore = sessionCount(f);

    const page = await openLoopbackStart(f, pkce.challenge, loopback);

    expect(`${page.origin}${page.pathname}`).toBe(`${f.origin}/sign-in/phone`);
    expect(page.searchParams.get('callback')).toBe(loopback);
    expect(page.searchParams.get('method')).toBe('oidc');

    const approved = await approveLoopback(f, pkce.challenge, loopback);

    expect(approved.status).toBe(200);

    const { url } = (await approved.json()) as { url: string };
    const finished = await finishAtProvider(f, idp, approved, url);

    expect(finished.status).toBe(303);
    expect(finished.headers.get('cache-control')).toBe('no-store');
    expect(finished.headers.get('referrer-policy')).toBe('no-referrer');
    expect(finished.headers.getSetCookie().some((c) => c.includes('session_token='))).toBe(false);
    expect(sessionCount(f)).toBe(sessionsBefore);

    const returned = new URL(finished.headers.get('location')!);

    expect(`${returned.origin}${returned.pathname}`).toBe(loopback);

    const claim = returned.searchParams.get('claim') ?? '';

    expect(claim.length).toBeGreaterThanOrEqual(32);

    const redeemed = await f.send('/api/auth/mobile/redeem', {
      body: { claim, codeVerifier: pkce.verifier },
    });

    expect(redeemed.status).toBe(200);
    expect(
      (await f.send('/api/auth/mobile/redeem', { body: { claim, codeVerifier: pkce.verifier } }))
        .status,
    ).toBe(401);
  }

  const pkce = createPkcePair();
  const loopback = 'http://127.0.0.1:54323/app/sso';

  idp.setIdentity({ sub: 'sub-other-9', email: 'other@idp.example', name: 'Wrong Account' });

  const begun = await approveLoopback(f, pkce.challenge, loopback);

  const denied = await finishAtProvider(
    f,
    idp,
    begun,
    ((await begun.json()) as { url: string }).url,
  );

  expect(denied.status).toBe(303);

  const deniedUrl = new URL(denied.headers.get('location')!);

  expect(`${deniedUrl.origin}${deniedUrl.pathname}`).toBe(loopback);
  expect(deniedUrl.searchParams.get('claim')).toBeNull();
  expect(deniedUrl.searchParams.get('error')).toBeTruthy();

  await f.send('/api/auth/oidc', {
    method: 'PUT',
    cookie,
    body: {
      password: PASSWORD,
      preset: 'authentik',
      displayName: 'Home Authentik',
      issuerUrl: ISSUER,
      clientId: CLIENT_ID,
      enabled: false,
    },
  });

  const unavailable = await f.send(
    `/api/auth/oidc/mobile/start?${new URLSearchParams({
      code_challenge: pkce.challenge,
      code_challenge_method: 'S256',
      callback: loopback,
    })}`,
    { method: 'GET', headers: { 'sec-fetch-site': 'none' } },
  );

  expect(unavailable.status).toBe(303);
  expect(unavailable.headers.get('location')).toBe(`${loopback}?error=oidc_unavailable`);
});

it('sends a loopback sign-in to the owner for approval, and only that approval starts it', async () => {
  const idp = await createMockIdp();
  const f = await setupOidcApi({ origin: 'https://visor.example.test' });

  await linkOwner(f, idp);

  const pkce = createPkcePair();
  const loopback = 'http://127.0.0.1:54324/app/sso';

  const extras: Record<string, string>[] = [{}, { at: '1' }];

  for (const extra of extras) {
    const page = await openLoopbackStart(f, pkce.challenge, loopback, extra);

    expect(`${page.origin}${page.pathname}`).toBe(`${f.origin}/sign-in/phone`);
  }

  const foreign: Record<string, string>[] = [
    { 'sec-fetch-site': 'cross-site' },
    { 'sec-fetch-site': 'same-site' },
    { origin: 'http://127.0.0.1:54324' },
  ];

  for (const headers of foreign) {
    expect((await approveLoopback(f, pkce.challenge, loopback, headers)).status).toBe(403);
  }

  expect((await approveLoopback(f, pkce.challenge, 'https://evil.example/app/sso')).status).toBe(
    400,
  );
  expect((await approveLoopback(f, 'short', loopback)).status).toBe(400);

  // oxlint-disable-next-line visor/comments -- Better Auth checks the state cookie at the callback
  // The provider sends its answer to the owner's browser, which never got the approving client's
  // state cookie, so a program that approved for itself gets nothing.
  const elsewhere = (await (await approveLoopback(f, pkce.challenge, loopback)).json()) as {
    url: string;
  };

  const unbound = await finishAtProvider(f, idp, new Response(), elsewhere.url);

  expect(new URL(unbound.headers.get('location')!).searchParams.get('claim')).toBeNull();

  const approved = await approveLoopback(f, pkce.challenge, loopback);
  const { url } = (await approved.json()) as { url: string };
  const tampered = new URL(url);

  tampered.searchParams.set('state', 'not-the-state');
  expect(
    new URL(
      (await finishAtProvider(f, idp, approved, tampered.toString())).headers.get('location')!,
    ).searchParams.get('claim'),
  ).toBeNull();

  const claim =
    new URL(
      (await finishAtProvider(f, idp, approved, url)).headers.get('location')!,
    ).searchParams.get('claim') ?? '';

  expect(claim).not.toBe('');
  expect(
    (
      await f.send('/api/auth/mobile/redeem', {
        body: { claim, codeVerifier: createPkcePair().verifier },
      })
    ).status,
  ).toBe(401);
});

it('rejects non-loopback OIDC callbacks and loopback callbacks without PKCE without redirecting', async () => {
  const idp = await createMockIdp();
  const f = await setupOidcApi();

  await linkOwner(f, idp);

  const pkce = createPkcePair();

  for (const badCallback of [
    'https://evil.example/app/sso',
    'http://localhost:54321/app/sso',
    'https://127.0.0.1:54321/app/sso',
    'http://127.0.0.1/app/sso',
    'http://127.0.0.1:80/app/sso',
    'http://127.0.0.1:54321/other',
    'http://127.0.0.1:54321/app/sso?claim=injected',
    'javascript:alert(1)',
    '',
  ]) {
    const response = await f.send(
      `/api/auth/oidc/mobile/start?${new URLSearchParams({
        code_challenge: pkce.challenge,
        code_challenge_method: 'S256',
        callback: badCallback,
      })}`,
      { method: 'GET', headers: { 'sec-fetch-site': 'none' } },
    );

    expect(response.status, badCallback).toBe(400);
    expect(response.headers.get('location'), badCallback).toBeNull();
  }

  const missingPkce = await f.send(
    `/api/auth/oidc/mobile/start?${new URLSearchParams({
      callback: 'http://127.0.0.1:54321/app/sso',
    })}`,
    { method: 'GET', headers: { 'sec-fetch-site': 'none' } },
  );

  expect(missingPkce.status).toBe(400);
  expect(missingPkce.headers.get('location')).toBeNull();

  const duplicateCallback = await f.send(
    `/api/auth/oidc/mobile/start?code_challenge=${pkce.challenge}&code_challenge_method=S256&callback=${encodeURIComponent('http://127.0.0.1:54321/app/sso')}&callback=${encodeURIComponent('http://127.0.0.1:54322/app/sso')}`,
    { method: 'GET', headers: { 'sec-fetch-site': 'none' } },
  );

  expect(duplicateCallback.status).toBe(400);
  expect(duplicateCallback.headers.get('location')).toBeNull();
});

it('refuses loopback-callback OIDC start and approval when the public origin is loopback', async () => {
  const idp = await createMockIdp();
  const loopback = 'http://127.0.0.1:54325/app/sso';

  for (const origin of ['http://127.0.0.1:4310', 'http://localhost:4310', 'http://[::1]:4310']) {
    const f = await setupOidcApi({ origin });

    await linkOwner(f, idp);

    const pkce = createPkcePair();

    const started = await f.send(
      `/api/auth/oidc/mobile/start?${new URLSearchParams({
        code_challenge: pkce.challenge,
        code_challenge_method: 'S256',
        callback: loopback,
      })}`,
      { method: 'GET', headers: { 'sec-fetch-site': 'none' } },
    );

    expect(started.status, origin).toBe(400);
    expect(started.headers.get('location'), origin).toBeNull();
    expect(await started.json()).toEqual({
      error: expect.stringMatching(/LAN or HTTPS/i),
    });

    const approved = await approveLoopback(f, pkce.challenge, loopback);

    expect(approved.status, origin).toBe(400);
    expect(approved.headers.getSetCookie(), origin).toEqual([]);
    expect(await approved.json()).toEqual({
      error: expect.stringMatching(/LAN or HTTPS/i),
    });
  }
});

const startSharingProxy = async (
  privateOrigin: string,
  root: string,
  fetchBackend: (request: Request) => Promise<Response>,
) => {
  const leaf = issueOwnLeaf(createAuthority('Visor Test'), { hostname: 'visor.local' });
  let handle: ((request: Request) => Promise<Response>) | undefined;
  const encoder = new TextEncoder();

  const sharing = await startLanSharing(
    {
      root,
      privateOrigin,
      hostname: 'visor.local',
      address: '192.168.1.20',
      tls: { cert: leaf.certificate, key: leaf.privateKey },
      passwordConfigured: true,
      assertOwner: async () => {},
    },
    {
      interfaces: () => ({
        en0: [
          {
            address: '192.168.1.20',
            netmask: '255.255.255.0',
            family: 'IPv4',
            mac: '00:00:00:00:00:00',
            internal: false,
            cidr: '192.168.1.20/24',
          },
        ],
      }),
      stopStale: () => {},
      listen: (options) => {
        handle = (request) =>
          options.fetch(request, { requestIP: () => ({ address: '192.168.1.21' }) });

        return { stop: () => {} };
      },
      spawn: () => {
        let resolveExit: (code: number) => void = () => {};

        return {
          stdout: new ReadableStream({
            start(controller) {
              controller.enqueue(
                encoder.encode(
                  'Got a reply for record visor.local: Name now registered and active\n' +
                    'Got a reply for service Visor._https._tcp.local.: Name now registered and active\n',
                ),
              );
            },
          }),
          stderr: new ReadableStream({}),
          exited: new Promise<number>((resolve) => {
            resolveExit = resolve;
          }),
          kill: () => resolveExit(0),
        };
      },
      fetch: fetchBackend,
    },
  );

  cleanups.push(() => sharing.close());

  return {
    origin: sharing.url,
    send: (path: string, init: RequestInit = {}) =>
      handle!(
        new Request(`${sharing.url}${path}`, {
          ...init,
          headers: {
            host: new URL(sharing.url).host,
            ...Object.fromEntries(new Headers(init.headers)),
          },
        }),
      ),
  };
};

it('requires __Secure- state cookies on the HTTPS sharing origin while leaving local HTTP sign-in unaffected', async () => {
  const idp = await createMockIdp();
  const f = await createLocalFixture();

  cleanups.push(f.close);

  const sharingOrigin = 'https://visor.local:4310';

  const routes = createAuthRoutes({
    auth: f.auth,
    authenticated: async (request) => Boolean(await f.auth.session(request.headers)),
    closeStreams: () => {},
    signedOut: () => {},
    publicOrigins: async () => [sharingOrigin],
  });

  const dispatch = async (request: Request) => {
    const path = new URL(request.url).pathname;

    const target =
      path === '/api/auth/oidc/callback' || path === '/api/auth/oidc/mobile/start'
        ? routes.crossSiteApp
        : routes.app;

    return target.fetch(request, { address: '127.0.0.1' });
  };

  const sharing = await startSharingProxy(f.origin, f.root, dispatch);
  const local = await f.login();

  await f.auth.setPassword(local.headers, PASSWORD);

  // Local loopback HTTP sign-in stays on plain visor.* cookies.
  const localSignIn = await dispatch(
    new Request(`${f.origin}/api/auth/sign-in`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: f.origin },
      body: JSON.stringify({ username: f.owner.username, password: PASSWORD }),
    }),
  );

  expect(localSignIn.status).toBe(200);

  const localSetCookies = localSignIn.headers.getSetCookie();

  expect(localSetCookies.some((c) => c.startsWith('visor.session_token='))).toBe(true);
  expect(localSetCookies.some((c) => c.startsWith('__Secure-'))).toBe(false);

  const localSession = await dispatch(
    new Request(`${f.origin}/api/session`, {
      headers: { cookie: mergeCookies('', localSignIn) },
    }),
  );

  expect(((await localSession.json()) as { authenticated: boolean }).authenticated).toBe(true);

  // Sign in and link OIDC over the HTTPS sharing origin.
  const sharedSignIn = await sharing.send('/api/auth/sign-in', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: sharing.origin },
    body: JSON.stringify({ username: f.owner.username, password: PASSWORD }),
  });

  expect(sharedSignIn.status).toBe(200);
  expect(
    sharedSignIn.headers
      .getSetCookie()
      .some((c) => c.startsWith('__Secure-visor.session_token=') && /;\s*Secure(?:;|$)/i.test(c)),
  ).toBe(true);

  const sharedOwnerCookie = mergeCookies('', sharedSignIn);

  expect(
    (
      await sharing.send('/api/auth/oidc', {
        method: 'PUT',
        headers: {
          'content-type': 'application/json',
          origin: sharing.origin,
          cookie: sharedOwnerCookie,
        },
        body: JSON.stringify({
          password: PASSWORD,
          preset: 'authentik',
          displayName: 'Home Authentik',
          issuerUrl: ISSUER,
          clientId: CLIENT_ID,
          clientSecret: CLIENT_SECRET,
          enabled: true,
        }),
      })
    ).status,
  ).toBe(200);

  const linkStart = await sharing.send('/api/auth/oidc/link/start', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: sharing.origin,
      cookie: sharedOwnerCookie,
    },
    body: JSON.stringify({ password: PASSWORD }),
  });

  expect(linkStart.status).toBe(200);

  const linkUrl = new URL(((await linkStart.json()) as { url: string }).url);
  const linkCode = idp.issueCode(linkUrl);

  const linked = await sharing.send(
    `/api/auth/oidc/callback?code=${encodeURIComponent(linkCode)}&state=${encodeURIComponent(linkUrl.searchParams.get('state')!)}`,
    {
      method: 'GET',
      headers: {
        cookie: mergeCookies(sharedOwnerCookie, linkStart),
        'sec-fetch-site': 'cross-site',
        'sec-fetch-mode': 'navigate',
        'sec-fetch-dest': 'document',
      },
    },
  );

  expect(linked.headers.get('location')).toBe(`${sharing.origin}/settings/account?oidc=linked`);

  // Approve a loopback Mac SSO flow over the HTTPS sharing origin.
  const pkce = createPkcePair();
  const loopback = 'http://127.0.0.1:54326/app/sso';

  const approved = await sharing.send('/api/auth/oidc/mobile/approve', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: sharing.origin },
    body: JSON.stringify({ codeChallenge: pkce.challenge, callback: loopback }),
  });

  expect(approved.status).toBe(200);

  const approveCookies = approved.headers.getSetCookie();

  expect(
    approveCookies.some(
      (c) => c.startsWith('__Secure-visor.state=') && /;\s*Secure(?:;|$)/i.test(c),
    ),
  ).toBe(true);
  expect(approveCookies.some((c) => c.startsWith('visor.state='))).toBe(false);

  const authUrl = new URL(((await approved.json()) as { url: string }).url);
  const stateParam = authUrl.searchParams.get('state')!;
  const secureStateJar = mergeCookies('', approved);
  const unprefixedStateJar = secureStateJar.replaceAll('__Secure-', '');

  // An unprefixed state cookie (as if planted over plain HTTP) is rejected on the sharing origin.
  const rejectedCode = idp.issueCode(authUrl);

  const rejected = await sharing.send(
    `/api/auth/oidc/callback?code=${encodeURIComponent(rejectedCode)}&state=${encodeURIComponent(stateParam)}`,
    {
      method: 'GET',
      headers: {
        cookie: unprefixedStateJar,
        'sec-fetch-site': 'cross-site',
        'sec-fetch-mode': 'navigate',
        'sec-fetch-dest': 'document',
      },
    },
  );

  expect(new URL(rejected.headers.get('location')!).searchParams.get('claim')).toBeNull();

  // The real __Secure- state cookie completes the approved flow and yields a single-use claim.
  const validCode = idp.issueCode(authUrl);

  const finished = await sharing.send(
    `/api/auth/oidc/callback?code=${encodeURIComponent(validCode)}&state=${encodeURIComponent(stateParam)}`,
    {
      method: 'GET',
      headers: {
        cookie: secureStateJar,
        'sec-fetch-site': 'cross-site',
        'sec-fetch-mode': 'navigate',
        'sec-fetch-dest': 'document',
      },
    },
  );

  expect(finished.status).toBe(303);

  const returned = new URL(finished.headers.get('location')!);

  expect(`${returned.origin}${returned.pathname}`).toBe(loopback);

  const claim = returned.searchParams.get('claim') ?? '';

  expect(claim.length).toBeGreaterThanOrEqual(32);

  const redeemed = await sharing.send('/api/auth/mobile/redeem', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: sharing.origin },
    body: JSON.stringify({ claim, codeVerifier: pkce.verifier }),
  });

  expect(redeemed.status).toBe(200);
  expect(
    redeemed.headers
      .getSetCookie()
      .some((c) => c.startsWith('__Secure-visor.session_token=') && /;\s*Secure(?:;|$)/i.test(c)),
  ).toBe(true);

  const replay = await sharing.send('/api/auth/mobile/redeem', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: sharing.origin },
    body: JSON.stringify({ claim, codeVerifier: pkce.verifier }),
  });

  expect(replay.status).toBe(401);
});
