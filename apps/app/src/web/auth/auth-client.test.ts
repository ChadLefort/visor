import { afterEach, expect, it, mock, spyOn } from 'bun:test';

import { createAuthFixture } from '~/server/auth/auth.fixture';
import { mergeCookies } from '~/server/auth/local.fixture';
import { createAuthRoutes } from '~/server/auth/route';

import {
  deleteOidcConfig,
  getAuthenticationMetadata,
  getAuthMethods,
  isTwoFactorChallenge,
  listPasskeys,
  regenerateBackupCodes,
  saveOidcConfig,
  signIn,
  signOut,
  startPasskeyRegistration,
  startTwoFactorSetup,
  verifyTwoFactorTotp,
} from './auth-client';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  mock.restore();

  for (const close of cleanups.splice(0).reverse()) await close();
});

const mountAuthClient = async (origin = 'http://localhost:4310') => {
  const fixture = await createAuthFixture(origin);

  cleanups.push(fixture.close);

  const routes = createAuthRoutes({
    auth: fixture.auth,
    authenticated: async (request) =>
      Boolean(await fixture.auth.session(request.headers, request.signal)),
    closeStreams: () => {},
    signedOut: () => {},
    publicOrigins: async () => [],
  });

  let cookieJar = '';

  spyOn(globalThis, 'fetch').mockImplementation((async (
    input: RequestInfo | URL,
    init?: RequestInit,
  ) => {
    const rawUrl =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;

    const url = rawUrl.startsWith('http') ? rawUrl : `${origin}${rawUrl}`;
    const headers = new Headers(init?.headers);

    if (cookieJar) headers.set('cookie', cookieJar);

    const request = new Request(url, { ...init, headers });
    const response = await routes.app.fetch(request, { address: '127.0.0.1' });

    cookieJar = mergeCookies(cookieJar, response);

    return response;
  }) as unknown as typeof fetch);

  return fixture;
};

it('signs in, reads metadata, rejects wrong credentials, and signs out against the real auth routes', async () => {
  const f = await mountAuthClient();

  expect(await getAuthMethods()).toEqual({ password: true, passkey: false, oidc: null });
  await expect(getAuthenticationMetadata()).rejects.toMatchObject({ status: 401 });

  await expect(signIn(f.credentials.username, 'wrong-fixture-password')).rejects.toThrow(
    'Invalid username or password',
  );

  const session = await signIn(f.credentials.username, f.credentials.password, true);

  expect(isTwoFactorChallenge(session)).toBe(false);
  expect(session).toMatchObject({
    authenticated: true,
    owner: { id: f.owner.id, username: f.credentials.username },
  });

  const metadata = await getAuthenticationMetadata();

  expect(metadata).toMatchObject({
    passwordConfigured: true,
    authSource: 'password',
    twoFactorEnabled: false,
    passkeyCount: 0,
    passkeysAvailable: true,
  });

  await signOut();
  await expect(getAuthenticationMetadata()).rejects.toMatchObject({ status: 401 });
});

it('exercises two-factor setup, passkey options, and OIDC config round-trips through real routes', async () => {
  const f = await mountAuthClient();

  await signIn(f.credentials.username, f.credentials.password, true);

  const setup = await startTwoFactorSetup(f.credentials.password);

  expect(setup.totpURI).toStartWith('otpauth://totp/');
  expect(setup.qrSvg).toContain('<svg');
  expect(setup.backupCodes.length).toBeGreaterThan(0);

  await expect(verifyTwoFactorTotp('000000', true)).rejects.toThrow();
  await expect(regenerateBackupCodes(f.credentials.password)).rejects.toThrow(
    'Two-factor authentication is not enabled.',
  );

  expect(await listPasskeys()).toEqual({ passkeys: [] });

  await expect(startPasskeyRegistration('not-the-password', 'Work Mac')).rejects.toMatchObject({
    code: 'incorrect-password',
  });

  const options = await startPasskeyRegistration(f.credentials.password, 'Work Mac');

  expect(options).toMatchObject({
    challenge: expect.any(String),
    rp: expect.objectContaining({ id: 'localhost' }),
  });

  await expect(
    saveOidcConfig(
      {
        preset: 'microsoft',
        displayName: 'Microsoft',
        issuerUrl: 'https://login.microsoftonline.com/common/v2.0',
        clientId: 'ms-client',
      },
      f.credentials.password,
    ),
  ).rejects.toThrow(/tenant GUID/i);

  const savedOidc = await saveOidcConfig(
    {
      preset: 'google',
      displayName: 'Google',
      issuerUrl: 'https://accounts.google.com',
      clientId: 'google-client-id',
    },
    f.credentials.password,
  );

  expect(savedOidc).toMatchObject({
    configured: true,
    enabled: false,
    linked: false,
    preset: 'google',
    issuerUrl: 'https://accounts.google.com',
  });

  const clearedOidc = await deleteOidcConfig();

  expect(clearedOidc.configured).toBe(false);
});

it('identifies two-factor challenges and rejects malformed responses that violate the wire schema', async () => {
  const challenge = {
    twoFactorRedirect: true as const,
    twoFactorMethods: ['totp' as const, 'backup-code' as const],
  };

  expect(isTwoFactorChallenge(challenge)).toBe(true);
  expect(isTwoFactorChallenge({ authenticated: true, requiresAuth: true, owner: null })).toBe(
    false,
  );

  spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json({ unexpected: true }));

  await expect(getAuthMethods()).rejects.toThrow();
});
