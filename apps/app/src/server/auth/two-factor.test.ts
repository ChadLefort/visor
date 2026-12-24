import { afterEach, expect, it } from 'bun:test';

import { hashPassword } from 'better-auth/crypto';
import { eq } from 'drizzle-orm';

import { session, twoFactor } from '~/server/database/schema';

import { createLocalFixture, fromThisMachine, mergeCookies } from './local.fixture';
import { storePasswordHash } from './passwords/password-hash';
import { SHORT_SESSION_LIFETIME_SECONDS } from './policy';
import { createAuthRoutes } from './route';
import { totpCode } from './totp.fixture';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

const setupFixture = async () => {
  const f = await createLocalFixture();

  cleanups.push(f.close);

  const routes = createAuthRoutes({
    auth: f.auth,
    authenticated: async (request) =>
      Boolean(await f.auth.session(request.headers, request.signal)),
    closeStreams: () => {},
    signedOut: () => {},
    publicOrigins: async () => [],
  });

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

  return { ...f, send, clearAttempts: routes.clearAttempts };
};

it('requires an owner password before enabling 2FA and exposes unauthenticated auth methods', async () => {
  const f = await setupFixture();
  const local = await f.login();
  const localCookie = local.headers.get('cookie') ?? '';

  const methodsBefore = await f.send('/api/auth/methods', { method: 'GET' });

  expect(methodsBefore.status).toBe(200);
  expect(await methodsBefore.json()).toEqual({ password: false, passkey: false, oidc: null });

  const setupNoPassword = await f.send('/api/auth/two-factor/setup', {
    cookie: localCookie,
    body: { password: 'fixture-owner-password' },
  });

  expect(setupNoPassword.status).toBe(409);

  await f.auth.setPassword(local.headers, 'fixture-owner-password');

  const methodsAfter = await f.send('/api/auth/methods', { method: 'GET' });

  expect(await methodsAfter.json()).toEqual({ password: true, passkey: false, oidc: null });
});

it('completes 2FA setup preserving trusted-local provenance, enforces TOTP + trustDevice + backup codes, and rotates session on disable', async () => {
  const f = await setupFixture();
  const password = 'fixture-two-factor-password';
  const local = await f.login();
  let localCookie = local.headers.get('cookie') ?? '';

  await f.auth.setPassword(local.headers, password);

  const badPassword = await f.send('/api/auth/two-factor/setup', {
    cookie: localCookie,
    body: { password: 'wrong-password' },
  });

  expect(badPassword.status).toBe(401);

  const setup = await f.send('/api/auth/two-factor/setup', {
    cookie: localCookie,
    body: { password },
  });

  expect(setup.status).toBe(200);

  const setupBody = (await setup.json()) as {
    totpURI: string;
    qrSvg: string;
    backupCodes: string[];
  };

  expect(setupBody.totpURI).toContain('otpauth://totp/Visor:');
  expect(setupBody.qrSvg).toContain('<svg');
  expect(setupBody.backupCodes).toHaveLength(10);

  expect((await f.auth.metadata(fromThisMachine({ cookie: localCookie }))).twoFactorEnabled).toBe(
    false,
  );

  const verified = await f.send('/api/auth/two-factor/verify-totp', {
    cookie: localCookie,
    body: { code: await totpCode(setupBody.totpURI) },
  });

  expect(verified.status).toBe(200);
  expect(await verified.json()).toEqual({
    authenticated: true,
    requiresAuth: true,
    owner: f.owner,
  });

  localCookie = mergeCookies(localCookie, verified);

  const afterSetupSession = await f.auth.session(fromThisMachine({ cookie: localCookie }));

  expect(afterSetupSession?.authSource).toBe('trusted-local');
  expect((await f.auth.metadata(fromThisMachine({ cookie: localCookie }))).twoFactorEnabled).toBe(
    true,
  );

  const signInChallenge = await f.send('/api/auth/sign-in', {
    body: { username: f.owner.username, password, rememberMe: false },
  });

  expect(signInChallenge.status).toBe(200);
  expect(await signInChallenge.json()).toEqual({
    twoFactorRedirect: true,
    twoFactorMethods: ['totp', 'backup-code'],
  });

  const challengeCookies = signInChallenge.headers.getSetCookie();

  expect(challengeCookies.some((c) => c.includes('two_factor='))).toBe(true);
  expect(challengeCookies.some((c) => c.includes('dont_remember='))).toBe(true);

  const pendingCookie = mergeCookies('', signInChallenge);

  const wrongTotp = await f.send('/api/auth/two-factor/verify-totp', {
    cookie: pendingCookie,
    body: { code: '000000' },
  });

  expect(wrongTotp.status).toBe(401);

  const tfAfterFail = f.store.db
    .select({ failedVerificationCount: twoFactor.failedVerificationCount })
    .from(twoFactor)
    .where(eq(twoFactor.userId, f.owner.id))
    .get();

  expect(tfAfterFail?.failedVerificationCount).toBe(1);

  const completedLogin = await f.send('/api/auth/two-factor/verify-totp', {
    cookie: pendingCookie,
    body: { code: await totpCode(setupBody.totpURI, 1), trustDevice: true },
  });

  expect(completedLogin.status).toBe(200);
  expect(await completedLogin.json()).toEqual({
    authenticated: true,
    requiresAuth: true,
    owner: f.owner,
  });

  const loginCookies = completedLogin.headers.getSetCookie();
  const loginSessionCookie = loginCookies.find((c) => c.includes('session_token='));
  const trustCookie = loginCookies.find((c) => c.includes('trust_device='));

  expect(loginSessionCookie).toBeDefined();
  expect(loginSessionCookie).not.toMatch(/max-age=/i);
  expect(trustCookie).toBeDefined();

  const browserCookie = mergeCookies('', completedLogin);
  const browserSession = await f.auth.session(fromThisMachine({ cookie: browserCookie }));

  expect(browserSession?.authSource).toBe('password');

  const storedShort = f.store.db
    .select({ createdAt: session.createdAt, expiresAt: session.expiresAt })
    .from(session)
    .where(eq(session.id, browserSession!.sessionId))
    .get();

  const shortLifetimeMs = storedShort!.expiresAt.getTime() - storedShort!.createdAt.getTime();
  const targetShortMs = SHORT_SESSION_LIFETIME_SECONDS * 1000;

  expect(shortLifetimeMs).toBeGreaterThanOrEqual(targetShortMs - 2000);
  expect(shortLifetimeMs).toBeLessThanOrEqual(targetShortMs + 2000);

  const trustedSignIn = await f.send('/api/auth/sign-in', {
    cookie: trustCookie!.split(';')[0],
    body: { username: f.owner.username, password },
  });

  expect(trustedSignIn.status).toBe(200);
  expect(await trustedSignIn.json()).toEqual({
    authenticated: true,
    requiresAuth: true,
    owner: f.owner,
  });

  const rotatedTrust = trustedSignIn.headers
    .getSetCookie()
    .find((c) => c.includes('trust_device='));

  expect(rotatedTrust).toBeDefined();
  expect(rotatedTrust?.split(';')[0]).not.toBe(trustCookie?.split(';')[0]);

  const challenge2 = await f.send('/api/auth/sign-in', {
    body: { username: f.owner.username, password },
  });

  const backupVerify = await f.send('/api/auth/two-factor/verify-backup-code', {
    cookie: mergeCookies('', challenge2),
    body: { code: setupBody.backupCodes[0] },
  });

  expect(backupVerify.status).toBe(200);
  expect(await backupVerify.json()).toEqual({
    authenticated: true,
    requiresAuth: true,
    owner: f.owner,
  });

  const challenge3 = await f.send('/api/auth/sign-in', {
    body: { username: f.owner.username, password },
  });

  const reusedBackup = await f.send('/api/auth/two-factor/verify-backup-code', {
    cookie: mergeCookies('', challenge3),
    body: { code: setupBody.backupCodes[0] },
  });

  expect(reusedBackup.status).toBe(401);

  const regenerated = await f.send('/api/auth/two-factor/backup-codes', {
    cookie: localCookie,
    body: { password },
  });

  expect(regenerated.status).toBe(200);

  const regenBody = (await regenerated.json()) as { backupCodes: string[] };

  expect(regenBody.backupCodes).toHaveLength(10);
  expect(regenBody.backupCodes[0]).not.toBe(setupBody.backupCodes[1]);

  const challengeAfterRegen = await f.send('/api/auth/sign-in', {
    body: { username: f.owner.username, password },
  });

  const oldUnusedBackup = await f.send('/api/auth/two-factor/verify-backup-code', {
    cookie: mergeCookies('', challengeAfterRegen),
    body: { code: setupBody.backupCodes[1] },
  });

  expect(oldUnusedBackup.status).toBe(401);

  const disabled = await f.send('/api/auth/two-factor/disable', {
    cookie: localCookie,
    body: { password },
  });

  expect(disabled.status).toBe(200);
  expect(await disabled.json()).toEqual({ disabled: true });
  localCookie = mergeCookies(localCookie, disabled);
  expect((await f.auth.session(fromThisMachine({ cookie: localCookie })))?.authSource).toBe(
    'trusted-local',
  );
  expect((await f.auth.metadata(fromThisMachine({ cookie: localCookie }))).twoFactorEnabled).toBe(
    false,
  );
});

it('allows linked sign-in when 2FA is off and refuses it with 401 when 2FA is enabled', async () => {
  const f = await setupFixture();
  const password = 'fixture-linked-2fa-password';
  const local = await f.login();
  const localCookie = local.headers.get('cookie') ?? '';

  await f.auth.setPassword(local.headers, password);

  const claimBefore = f.auth.issueLinkedClaim();
  const linkedBefore = await f.auth.redeemLinkedClaim(new Headers(), claimBefore);

  expect(linkedBefore.status).toBe(200);
  expect(linkedBefore.headers.getSetCookie().some((c) => c.includes('session_token='))).toBe(true);

  const setup = await f.send('/api/auth/two-factor/setup', {
    cookie: localCookie,
    body: { password },
  });

  const { totpURI } = (await setup.json()) as { totpURI: string };

  const verified = await f.send('/api/auth/two-factor/verify-totp', {
    cookie: localCookie,
    body: { code: await totpCode(totpURI) },
  });

  expect(verified.status).toBe(200);

  const claimWith2fa = f.auth.issueLinkedClaim();
  const linkedWith2fa = await f.auth.redeemLinkedClaim(new Headers(), claimWith2fa);

  expect(linkedWith2fa.status).toBe(401);
  expect(linkedWith2fa.headers.getSetCookie().some((c) => c.includes('session_token='))).toBe(
    false,
  );
});

const enableTwoFactor = async (f: Awaited<ReturnType<typeof setupFixture>>, password: string) => {
  const local = await f.login();
  let localCookie = local.headers.get('cookie') ?? '';

  await f.auth.setPassword(local.headers, password);

  const setup = await f.send('/api/auth/two-factor/setup', {
    cookie: localCookie,
    body: { password },
  });

  const { totpURI } = (await setup.json()) as { totpURI: string };

  const verified = await f.send('/api/auth/two-factor/verify-totp', {
    cookie: localCookie,
    body: { code: await totpCode(totpURI) },
  });

  localCookie = mergeCookies(localCookie, verified);

  return { totpURI, localCookie };
};

const signInWithTotp = async (
  f: Awaited<ReturnType<typeof setupFixture>>,
  password: string,
  code: string,
  cookie = '',
) => {
  const challenge = await f.send('/api/auth/sign-in', {
    ...(cookie ? { cookie } : {}),
    body: { username: f.owner.username, password },
  });

  return f.send('/api/auth/two-factor/verify-totp', {
    cookie: mergeCookies(cookie, challenge),
    body: { code, trustDevice: true },
  });
};

const trustCookieOf = (response: Response) =>
  response.headers
    .getSetCookie()
    .find((cookie) => cookie.includes('trust_device='))
    ?.split(';')[0] ?? '';

const trustedSignIn = async (
  f: Awaited<ReturnType<typeof setupFixture>>,
  password: string,
  trustCookie: string,
) => {
  const response = await f.send('/api/auth/sign-in', {
    cookie: trustCookie,
    body: { username: f.owner.username, password },
  });

  const body = (await response.json()) as { twoFactorRedirect?: boolean };

  return { asked: body.twoFactorRedirect === true, trustCookie: trustCookieOf(response) };
};

it('refuses an authenticator code that already signed someone in', async () => {
  const f = await setupFixture();
  const password = 'fixture-replay-password';
  const { totpURI } = await enableTwoFactor(f, password);
  const code = await totpCode(totpURI, 1);

  expect((await signInWithTotp(f, password, code)).status).toBe(200);

  const replayed = await signInWithTotp(f, password, code);

  expect(replayed.status).toBe(401);
  expect(replayed.headers.getSetCookie().some((c) => c.includes('session_token='))).toBe(false);
});

it('stops trusting browsers when the password changes online or offline', async () => {
  const f = await setupFixture();
  const password = 'fixture-trust-password';
  const next = 'fixture-trust-next-password';
  const { totpURI, localCookie } = await enableTwoFactor(f, password);
  const first = trustCookieOf(await signInWithTotp(f, password, await totpCode(totpURI, 1)));
  const trusted = await trustedSignIn(f, password, first);

  expect(trusted.asked).toBe(false);

  await f.auth.changePassword(fromThisMachine({ cookie: localCookie }), password, next);

  expect((await trustedSignIn(f, next, trusted.trustCookie)).asked).toBe(true);

  const again = trustCookieOf(await signInWithTotp(f, next, await totpCode(totpURI, -1)));

  storePasswordHash(f.store, f.owner.id, await hashPassword(password), {
    at: Date.now(),
    signOut: true,
  });

  expect((await trustedSignIn(f, password, again)).asked).toBe(true);
});

it('stops trusting browsers when two-factor authentication is turned off', async () => {
  const f = await setupFixture();
  const password = 'fixture-trust-disable-password';
  const first = await enableTwoFactor(f, password);

  const trusted = trustCookieOf(
    await signInWithTotp(f, password, await totpCode(first.totpURI, 1)),
  );

  const disabled = await f.send('/api/auth/two-factor/disable', {
    cookie: first.localCookie,
    body: { password },
  });

  expect(disabled.status).toBe(200);

  const localCookie = mergeCookies(first.localCookie, disabled);

  const setup = await f.send('/api/auth/two-factor/setup', {
    cookie: localCookie,
    body: { password },
  });

  const { totpURI } = (await setup.json()) as { totpURI: string };

  await f.send('/api/auth/two-factor/verify-totp', {
    cookie: localCookie,
    body: { code: await totpCode(totpURI) },
  });

  expect((await trustedSignIn(f, password, trusted)).asked).toBe(true);
});

it('signs other browsers out when two-factor authentication is turned on, never the one turning it on', async () => {
  const f = await setupFixture();
  const password = 'fixture-enable-password';
  const local = await f.login();

  await f.auth.setPassword(local.headers, password);

  const signIn = async () =>
    mergeCookies(
      '',
      await f.send('/api/auth/sign-in', { body: { username: f.owner.username, password } }),
    );

  const enablingCookie = await signIn();
  const otherCookie = await signIn();

  expect(await f.auth.session(fromThisMachine({ cookie: otherCookie }))).not.toBeNull();

  const setup = await f.send('/api/auth/two-factor/setup', {
    cookie: enablingCookie,
    body: { password },
  });

  const { totpURI } = (await setup.json()) as { totpURI: string };

  const verified = await f.send('/api/auth/two-factor/verify-totp', {
    cookie: enablingCookie,
    body: { code: await totpCode(totpURI) },
  });

  expect(await f.auth.session(fromThisMachine({ cookie: otherCookie }))).toBeNull();
  expect(
    (await f.auth.session(fromThisMachine({ cookie: mergeCookies(enablingCookie, verified) })))
      ?.authSource,
  ).toBe('password');
  expect((await f.auth.session(local.headers))?.authSource).toBe('trusted-local');
});

it('limits password guesses and code guesses on the two-factor routes', async () => {
  const f = await setupFixture();
  const password = 'fixture-limit-password';
  const { localCookie } = await enableTwoFactor(f, password);

  for (const path of ['setup', 'disable', 'backup-codes']) {
    f.clearAttempts();

    const guess = () =>
      f.send(`/api/auth/two-factor/${path}`, {
        cookie: localCookie,
        body: { password: 'wrong-password' },
      });

    for (let i = 0; i < 10; i++) expect((await guess()).status).not.toBe(429);

    expect((await guess()).status).toBe(429);
  }

  for (const path of ['verify-totp', 'verify-backup-code']) {
    f.clearAttempts();

    const guess = () => f.send(`/api/auth/two-factor/${path}`, { body: { code: '000000' } });

    for (let i = 0; i < 10; i++) expect((await guess()).status).not.toBe(429);

    expect((await guess()).status).toBe(429);
  }
});
