import { afterEach, expect, it, mock, spyOn } from 'bun:test';

import { createAuthFixture } from '@/server/auth/auth.fixture';
import { createAuthRoutes } from '@/server/auth/route';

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

  const routes = createAuthRoutes(
    fixture.auth,
    async () => true,
    () => {},
  );

  const cookies = new Map<string, string>();

  const cookieHeader = () =>
    [...cookies.entries()].map(([name, value]) => `${name}=${value}`).join('; ');

  const storeCookies = (response: Response) => {
    for (const raw of response.headers.getSetCookie()) {
      const [pair] = raw.split(';');

      if (!pair) continue;

      const separator = pair.indexOf('=');

      if (separator <= 0) continue;

      const name = pair.slice(0, separator).trim();
      const value = pair.slice(separator + 1).trim();

      if (!value || /max-age=0/i.test(raw)) cookies.delete(name);
      else cookies.set(name, value);
    }
  };

  spyOn(globalThis, 'fetch').mockImplementation((async (
    input: RequestInfo | URL,
    init?: RequestInit,
  ) => {
    const rawUrl =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;

    const url = rawUrl.startsWith('http') ? rawUrl : `${origin}${rawUrl}`;
    const headers = new Headers(init?.headers);
    const cookie = cookieHeader();

    if (cookie) headers.set('cookie', cookie);

    const request = new Request(url, { ...init, headers });
    const response = await routes.app.fetch(request, { address: '127.0.0.1' });

    storeCookies(response);

    return response;
  }) as unknown as typeof fetch);

  return fixture;
};

it('signs in, reads metadata, rejects wrong credentials, and signs out against the real auth routes', async () => {
  const f = await mountAuthClient();

  expect(await getAuthMethods()).toEqual({ password: true, passkey: false, oidc: null });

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
  expect((await getAuthenticationMetadata()).authSource).toBeNull();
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

  const options = await startPasskeyRegistration('Work Mac');

  expect(options).toMatchObject({
    challenge: expect.any(String),
    rp: expect.objectContaining({ id: 'localhost' }),
  });

  await expect(
    saveOidcConfig({
      preset: 'microsoft',
      displayName: 'Microsoft',
      issuerUrl: 'https://login.microsoftonline.com/common/v2.0',
      clientId: 'ms-client',
    }),
  ).rejects.toThrow(/tenant GUID/i);

  const savedOidc = await saveOidcConfig({
    preset: 'google',
    displayName: 'Google',
    issuerUrl: 'https://accounts.google.com',
    clientId: 'google-client-id',
  });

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
