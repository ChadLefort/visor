import { afterEach, expect, it } from 'bun:test';
import { createHash, randomBytes } from 'node:crypto';

import { MemoryStorage } from '@earendil-works/pi-durable';
import { MOBILE_SSO_CALLBACK } from '@visor/shared/auth/oidc';

import { createApiHandler } from '~/server/api/api';
import { session } from '~/server/database/schema';
import { createMemorySecretRows } from '~/server/database/secret-rows';
import { openApplication } from '~/server/runtime/application';
import { loadConfig } from '~/server/runtime/config.fixture';
import { createMemorySettings } from '~/server/settings/settings.fixture';

import { createLocalFixture, fromThisMachine, mergeCookies } from './local.fixture';
import { createSoftwareAuthenticator } from './passkey.fixture';
import { totpCode } from './totp.fixture';

const PASSWORD = 'fixture-passkey-password';
const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

const NAVIGATION = {
  'sec-fetch-site': 'none',
  'sec-fetch-mode': 'navigate',
  'sec-fetch-dest': 'document',
};

const createPkcePair = () => {
  const verifier = randomBytes(32).toString('base64url');

  return {
    verifier,
    challenge: createHash('sha256').update(verifier, 'ascii').digest('base64url'),
  };
};

const setupApi = async (origin = 'https://visor.example.test') => {
  const f = await createLocalFixture({ origin });

  cleanups.push(f.close);

  const config = loadConfig({ PUBLIC_ORIGIN: origin });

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

  const local = await f.login();

  await f.auth.setPassword(local.headers, PASSWORD);

  return { ...f, send, ownerCookie: local.headers.get('cookie') ?? '' };
};

type Api = Awaited<ReturnType<typeof setupApi>>;

const registerPasskey = async (f: Api) => {
  const authenticator = createSoftwareAuthenticator(f.origin, new URL(f.origin).hostname);

  const options = await f.send('/api/auth/passkey/register/options', {
    cookie: f.ownerCookie,
    body: { password: PASSWORD, name: 'iPhone' },
  });

  const { challenge } = (await options.json()) as { challenge: string };

  const verified = await f.send('/api/auth/passkey/register/verify', {
    cookie: mergeCookies(f.ownerCookie, options),
    body: { name: 'iPhone', response: authenticator.register(challenge) },
  });

  const { passkey } = (await verified.json()) as { passkey: { id: string } };

  return { authenticator, id: passkey.id };
};

const startOnPhone = (f: Api, query: string) =>
  f.send(`/api/auth/passkey/mobile/start?${query}`, { method: 'GET', headers: NAVIGATION });

const callbackError = (response: Response) =>
  new URL(response.headers.get('location') ?? '').searchParams.get('error');

const assertOnPage = async (
  f: Api,
  authenticator: ReturnType<typeof createSoftwareAuthenticator>,
  codeChallenge: string,
  options: { userVerified?: boolean } = {},
) => {
  const challengeResponse = await f.send('/api/auth/passkey/authenticate/options', { body: {} });
  const { challenge } = (await challengeResponse.json()) as { challenge: string };

  return f.send('/api/auth/passkey/mobile/verify', {
    cookie: mergeCookies('', challengeResponse),
    body: { response: authenticator.authenticate(challenge, options), codeChallenge },
  });
};

const claimFrom = async (response: Response) => {
  const { url } = (await response.json()) as { url: string };
  const callback = new URL(url);

  expect(`${callback.host}${callback.pathname}`).toBe(
    `${MOBILE_SSO_CALLBACK.host}${MOBILE_SSO_CALLBACK.path}`,
  );

  return callback.searchParams.get('claim') ?? '';
};

const sessionCount = (f: Api) => f.store.db.select({ id: session.id }).from(session).all().length;

it('signs the phone in with a passkey through a single-use claim bound to its PKCE verifier', async () => {
  const f = await setupApi();
  const pkce = createPkcePair();

  expect((await (await f.send('/api/auth/methods', { method: 'GET' })).json()).passkey).toBe(false);

  const unavailable = await startOnPhone(
    f,
    `code_challenge=${pkce.challenge}&code_challenge_method=S256`,
  );

  expect(callbackError(unavailable)).toBe('passkey_unavailable');

  const { authenticator, id } = await registerPasskey(f);

  expect((await (await f.send('/api/auth/methods', { method: 'GET' })).json()).passkey).toBe(true);

  for (const query of [
    `code_challenge=${pkce.challenge}&code_challenge_method=plain`,
    'code_challenge=short&code_challenge_method=S256',
    'code_challenge_method=S256',
  ]) {
    expect(callbackError(await startOnPhone(f, query))).toBe('invalid_request');
  }

  const started = await startOnPhone(
    f,
    `code_challenge=${pkce.challenge}&code_challenge_method=S256`,
  );

  expect(started.status).toBe(302);
  expect(started.headers.get('location')).toBe(
    `${f.origin}/sign-in/phone?code_challenge=${pkce.challenge}`,
  );

  const sessionsBefore = sessionCount(f);
  const verified = await assertOnPage(f, authenticator, pkce.challenge);

  expect(verified.status).toBe(200);
  expect(verified.headers.getSetCookie()).toEqual([]);
  expect(sessionCount(f)).toBe(sessionsBefore);

  const intercepted = await claimFrom(verified);

  const stolen = await f.send('/api/auth/mobile/redeem', {
    body: { claim: intercepted, codeVerifier: createPkcePair().verifier },
  });

  expect(stolen.status).toBe(401);
  expect(
    (
      await f.send('/api/auth/mobile/redeem', {
        body: { claim: intercepted, codeVerifier: pkce.verifier },
      })
    ).status,
  ).toBe(401);

  const claim = await claimFrom(await assertOnPage(f, authenticator, pkce.challenge));

  const redeemed = await f.send('/api/auth/mobile/redeem', {
    body: { claim, codeVerifier: pkce.verifier },
  });

  expect(redeemed.status).toBe(200);
  expect(
    (await f.send('/api/auth/mobile/redeem', { body: { claim, codeVerifier: pkce.verifier } }))
      .status,
  ).toBe(401);

  const phoneCookie = mergeCookies('', redeemed);
  const phone = await f.send('/api/session', { method: 'GET', cookie: phoneCookie });

  expect(((await phone.json()) as { authenticated: boolean }).authenticated).toBe(true);
  expect((await f.auth.session(fromThisMachine({ cookie: phoneCookie })))?.authSource).toBe(
    'passkey',
  );

  await f.send(`/api/auth/passkey/${id}`, { method: 'DELETE', cookie: f.ownerCookie });

  expect(await f.auth.session(fromThisMachine({ cookie: phoneCookie }))).toBeNull();
});

it('redeems no claim minted before the owner deletes the passkey or changes the password', async () => {
  const f = await setupApi();
  const { authenticator, id } = await registerPasskey(f);

  const redeemAfter = async (revoke: () => Promise<unknown>) => {
    const pkce = createPkcePair();
    const claim = await claimFrom(await assertOnPage(f, authenticator, pkce.challenge));

    await revoke();

    const sessionsBefore = sessionCount(f);

    const redeemed = await f.send('/api/auth/mobile/redeem', {
      body: { claim, codeVerifier: pkce.verifier },
    });

    expect(redeemed.status).toBe(401);
    expect(sessionCount(f)).toBe(sessionsBefore);
  };

  await redeemAfter(async () => {
    const changed = await f.send('/api/auth/password/change', {
      cookie: f.ownerCookie,
      body: { currentPassword: PASSWORD, newPassword: 'fixture-next-passkey-password' },
    });

    expect(changed.status).toBe(200);
  });

  const linkedPassword = f.auth.linkedFields().password;
  const changedHere = (await linkedPassword.read()) as { hash: string; changed: number };

  await redeemAfter(() =>
    linkedPassword.write({ ...changedHere, changed: changedHere.changed + 1 }, changedHere),
  );
  await redeemAfter(async () => {
    const deleted = await f.send(`/api/auth/passkey/${id}`, {
      method: 'DELETE',
      cookie: f.ownerCookie,
    });

    expect(deleted.status).toBe(200);
  });
});

it('mints no claim for a refused, replayed, foreign or malformed assertion', async () => {
  const f = await setupApi();
  const { authenticator } = await registerPasskey(f);
  const pkce = createPkcePair();
  const sessionsBefore = sessionCount(f);

  const unverified = await assertOnPage(f, authenticator, pkce.challenge, { userVerified: false });

  expect(unverified.status).toBe(401);
  expect(unverified.headers.getSetCookie()).toEqual([]);
  expect(await unverified.json()).toEqual({ error: 'Passkey sign-in failed.' });
  expect(sessionCount(f)).toBe(sessionsBefore);

  expect((await assertOnPage(f, authenticator, 'not a challenge')).status).toBe(400);

  const challengeResponse = await f.send('/api/auth/passkey/authenticate/options', { body: {} });
  const { challenge } = (await challengeResponse.json()) as { challenge: string };

  const verify = (overrides: { body?: object; headers?: Record<string, string> } = {}) =>
    f.send('/api/auth/passkey/mobile/verify', {
      cookie: mergeCookies('', challengeResponse),
      body: {
        response: authenticator.authenticate(challenge),
        codeChallenge: pkce.challenge,
        ...overrides.body,
      },
      ...(overrides.headers ? { headers: overrides.headers } : {}),
    });

  const crossSite = await verify({
    headers: { origin: 'https://elsewhere.example', 'sec-fetch-site': 'cross-site' },
  });

  expect(crossSite.status).toBe(403);

  const untrusted = await verify({ body: { origin: 'https://elsewhere.example' } });

  expect(untrusted.status).toBe(400);
  expect(await untrusted.text()).not.toContain('claim');

  expect((await verify()).status).toBe(200);

  const replayed = await verify();

  expect(replayed.status).toBe(401);
  expect(await replayed.text()).not.toContain('claim');
});

it('offers the phone no passkey when they work only at a loopback address it cannot reach', async () => {
  const f = await setupApi('http://localhost:4310');

  await registerPasskey(f);

  expect(
    await (
      await f.send('/api/auth/methods?origin=http://localhost:4310', { method: 'GET' })
    ).json(),
  ).toMatchObject({ passkey: true });
  expect((await (await f.send('/api/auth/methods', { method: 'GET' })).json()).passkey).toBe(false);

  const started = await startOnPhone(
    f,
    `code_challenge=${createPkcePair().challenge}&code_challenge_method=S256`,
  );

  expect(callbackError(started)).toBe('passkey_unavailable');
});

it('skips two-factor verification on the phone as a passkey sign-in in the browser does', async () => {
  const f = await setupApi();
  const { authenticator } = await registerPasskey(f);

  const setup = await f.send('/api/auth/two-factor/setup', {
    cookie: f.ownerCookie,
    body: { password: PASSWORD },
  });

  const { totpURI } = (await setup.json()) as { totpURI: string };

  const enabled = await f.send('/api/auth/two-factor/verify-totp', {
    cookie: f.ownerCookie,
    body: { code: await totpCode(totpURI) },
  });

  expect(enabled.status).toBe(200);

  const pkce = createPkcePair();
  const claim = await claimFrom(await assertOnPage(f, authenticator, pkce.challenge));

  const redeemed = await f.send('/api/auth/mobile/redeem', {
    body: { claim, codeVerifier: pkce.verifier },
  });

  expect(redeemed.status).toBe(200);
  expect(await redeemed.json()).toMatchObject({ authenticated: true });
});

it('limits how often one address starts a phone passkey sign-in', async () => {
  const f = await setupApi();
  const query = `code_challenge=${createPkcePair().challenge}&code_challenge_method=S256`;

  for (let attempt = 0; attempt < 10; attempt += 1) {
    expect((await startOnPhone(f, query)).status).toBe(303);
  }

  expect((await startOnPhone(f, query)).status).toBe(429);
});

it('redirects passkey mobile sign-in to an explicit loopback callback and rejects invalid ones', async () => {
  const f = await setupApi();
  const pkce = createPkcePair();
  const ipv4Loopback = 'http://127.0.0.1:54321/app/sso';

  const unavailable = await startOnPhone(
    f,
    new URLSearchParams({
      code_challenge: pkce.challenge,
      code_challenge_method: 'S256',
      callback: ipv4Loopback,
    }).toString(),
  );

  expect(unavailable.status).toBe(303);
  expect(unavailable.headers.get('location')).toBe(`${ipv4Loopback}?error=passkey_unavailable`);

  const { authenticator } = await registerPasskey(f);

  for (const loopback of [ipv4Loopback, 'http://[::1]:54322/app/sso']) {
    const pair = createPkcePair();

    const started = await startOnPhone(
      f,
      new URLSearchParams({
        code_challenge: pair.challenge,
        code_challenge_method: 'S256',
        callback: loopback,
      }).toString(),
    );

    expect(started.status).toBe(302);

    const page = new URL(started.headers.get('location')!);

    expect(`${page.origin}${page.pathname}`).toBe(`${f.origin}/sign-in/phone`);
    expect(page.searchParams.get('code_challenge')).toBe(pair.challenge);
    expect(page.searchParams.get('callback')).toBe(loopback);

    const challengeResponse = await f.send('/api/auth/passkey/authenticate/options', { body: {} });
    const { challenge } = (await challengeResponse.json()) as { challenge: string };

    const verified = await f.send('/api/auth/passkey/mobile/verify', {
      cookie: mergeCookies('', challengeResponse),
      body: {
        response: authenticator.authenticate(challenge),
        codeChallenge: pair.challenge,
        callback: loopback,
      },
    });

    expect(verified.status).toBe(200);

    const { url } = (await verified.json()) as { url: string };
    const returned = new URL(url);

    expect(`${returned.origin}${returned.pathname}`).toBe(loopback);

    const claim = returned.searchParams.get('claim') ?? '';

    expect(claim.length).toBeGreaterThanOrEqual(32);

    const redeemed = await f.send('/api/auth/mobile/redeem', {
      body: { claim, codeVerifier: pair.verifier },
    });

    expect(redeemed.status).toBe(200);
  }

  for (const badCallback of [
    'https://evil.example/app/sso',
    'http://localhost:54321/app/sso',
    'http://127.0.0.1:54321/other',
  ]) {
    const startBad = await startOnPhone(
      f,
      new URLSearchParams({
        code_challenge: pkce.challenge,
        code_challenge_method: 'S256',
        callback: badCallback,
      }).toString(),
    );

    expect(startBad.status, badCallback).toBe(400);
    expect(startBad.headers.get('location'), badCallback).toBeNull();

    const challengeResponse = await f.send('/api/auth/passkey/authenticate/options', { body: {} });
    const { challenge } = (await challengeResponse.json()) as { challenge: string };

    const verifyBad = await f.send('/api/auth/passkey/mobile/verify', {
      cookie: mergeCookies('', challengeResponse),
      body: {
        response: authenticator.authenticate(challenge),
        codeChallenge: pkce.challenge,
        callback: badCallback,
      },
    });

    expect(verifyBad.status, badCallback).toBe(400);
  }

  const missingPkce = await startOnPhone(
    f,
    new URLSearchParams({ callback: ipv4Loopback }).toString(),
  );

  expect(missingPkce.status).toBe(400);
  expect(missingPkce.headers.get('location')).toBeNull();
});
