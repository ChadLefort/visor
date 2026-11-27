import { afterEach, expect, it } from 'bun:test';

import { eq } from 'drizzle-orm';

import { session, twoFactor } from '@/server/database/schema';

import { createLocalFixture, mergeCookies } from './local.fixture';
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

  expect((await f.auth.metadata(new Headers({ cookie: localCookie }))).twoFactorEnabled).toBe(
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

  const afterSetupSession = await f.auth.session(new Headers({ cookie: localCookie }));

  expect(afterSetupSession?.authSource).toBe('trusted-local');
  expect((await f.auth.metadata(new Headers({ cookie: localCookie }))).twoFactorEnabled).toBe(true);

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
    body: { code: await totpCode(setupBody.totpURI), trustDevice: true },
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
  const browserSession = await f.auth.session(new Headers({ cookie: browserCookie }));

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

  const trustedSignIn = await f.send('/api/auth/sign-in/username', {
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
    body: { code: setupBody.backupCodes[0]! },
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
    body: { code: setupBody.backupCodes[0]! },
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
    body: { code: setupBody.backupCodes[1]! },
  });

  expect(oldUnusedBackup.status).toBe(401);

  const disabled = await f.send('/api/auth/two-factor/disable', {
    cookie: localCookie,
    body: { password },
  });

  expect(disabled.status).toBe(200);
  expect(await disabled.json()).toEqual({ disabled: true });
  localCookie = mergeCookies(localCookie, disabled);
  expect((await f.auth.session(new Headers({ cookie: localCookie })))?.authSource).toBe(
    'trusted-local',
  );
  expect((await f.auth.metadata(new Headers({ cookie: localCookie }))).twoFactorEnabled).toBe(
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
  const linkedBefore = await f.auth.redeemLinkedClaim(claimBefore);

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
  const linkedWith2fa = await f.auth.redeemLinkedClaim(claimWith2fa);

  expect(linkedWith2fa.status).toBe(401);
  expect(linkedWith2fa.headers.getSetCookie().some((c) => c.includes('session_token='))).toBe(
    false,
  );
});
