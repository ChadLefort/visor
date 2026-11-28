import { afterEach, expect, it } from 'bun:test';
import { chmod, copyFile, link, mkdir, mkdtemp, rename, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { EMPTY_OIDC_STATUS } from '@visor/shared/oidc';
import { eq } from 'drizzle-orm';

import { hashKey } from '~/server/auth/key-hash';
import { openOwnedStore } from '~/server/database/owned-store';
import { account, deviceBinding, session, user } from '~/server/database/schema';

import { handleLocalLaunch, LOCAL_LAUNCH_PATH } from '../launch/local-launch-route';
import { fromThisMachine } from '../local.fixture';
import { assertSafeBinding, openProfileAuthentication } from '../service';
import { bootstrapLocalProfile } from './local-profile';

const origin = 'http://127.0.0.1:4310';
const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

const cookieHeaders = (response: Response, requestOrigin: string) =>
  fromThisMachine({
    cookie: response.headers
      .getSetCookie()
      .map((value) => value.split(';')[0])
      .join('; '),
    origin: requestOrigin,
  });

const fixture = async (options: { origin?: string } = {}) => {
  const root = await mkdtemp(join(tmpdir(), 'visor-local-owner-'));

  cleanups.push(() => rm(root, { recursive: true, force: true }));
  let identity = { uid: process.getuid?.() ?? 0, device: hashKey('fixture Mac hardware identity') };
  let now = Date.now();
  const device = { credential: join(root, 'device/key.json'), identity: async () => identity };
  const database = join(root, 'profile/local.sqlite');

  const principal = await bootstrapLocalProfile({
    database,
    device,
    owner: { username: 'fixture.owner', name: 'Fixture OS Owner' },
  });

  const store = await openOwnedStore({ database });

  cleanups.push(store.close);
  let revoked = 0;

  const auth = await openProfileAuthentication(store, options.origin ?? origin, {
    device,
    now: () => now,
    onLocalRevoked: () => {
      revoked++;
    },
  });

  cleanups.push(async () => auth.close());

  const headers = (response: Response) => cookieHeaders(response, options.origin ?? origin);

  const login = async () => {
    const privateClaim = await auth.issuePrivateClaim();
    const response = await auth.redeemPrivateClaim(privateClaim.claim);

    return { response, headers: headers(response), privateClaim };
  };

  return {
    root,
    database,
    device,
    principal,
    store,
    auth,
    headers,
    login,
    revoked: () => revoked,
    identity: (next: typeof identity) => {
      identity = next;
    },
    currentIdentity: () => identity,
    advance: (ms: number) => {
      now += ms;
    },
  };
};

it('creates a genuinely fresh named owner without an account, configured password, or session before private launch', async () => {
  const f = await fixture();

  expect(f.store.db.select().from(user).all()).toHaveLength(1);
  expect(f.store.db.select().from(account).all()).toHaveLength(0);
  expect(f.store.db.select().from(session).all()).toHaveLength(0);
  expect(await f.auth.metadata()).toEqual({
    passwordConfigured: false,
    localTrust: 'enabled',
    authSource: null,
    twoFactorEnabled: false,
    passkeyCount: 0,
    passkeysAvailable: false,
    oidc: EMPTY_OIDC_STATUS,
  });
  await expect(
    bootstrapLocalProfile({
      database: f.database,
      device: f.device,
      owner: { username: 'attacker', name: 'Another Owner' },
    }),
  ).rejects.toThrow();
  expect(() =>
    assertSafeBinding(
      { host: '0.0.0.0', origin: 'https://visor.example.invalid' },
      { passwordConfigured: false, localTrust: 'enabled', authSource: null },
    ),
  ).toThrow('password');
});

it('answers beyond this machine only at an https address', () => {
  const owner = { passwordConfigured: true, localTrust: 'enabled', authSource: null } as const;

  for (const binding of [
    { host: '0.0.0.0', origin: 'http://192.0.2.10:4310' },
    { host: '0.0.0.0', origin: 'http://127.0.0.1:4310' },
    { host: '127.0.0.1', origin: 'http://visor.example.invalid' },
  ])
    expect(() => assertSafeBinding(binding, owner)).toThrow('https');

  for (const binding of [
    { host: '127.0.0.1', origin: 'http://127.0.0.1:4310' },
    { host: '0.0.0.0', origin: 'https://visor.example.invalid' },
    { host: '127.0.0.1', origin: 'https://visor.example.invalid' },
  ])
    expect(() => assertSafeBinding(binding, owner)).not.toThrow();
});

it('consumes a private capability once and creates a real persisted owner session with strict cookies', async () => {
  const f = await fixture();
  const { response, headers, privateClaim } = await f.login();

  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ ok: true });
  expect(response.headers.getSetCookie().join(';')).toContain('HttpOnly');
  expect(response.headers.getSetCookie().join(';')).toContain('SameSite=Strict');
  expect(await f.auth.session(headers)).toMatchObject({
    owner: f.principal,
    authSource: 'trusted-local',
  });
  expect(f.store.db.select().from(session).all()).toHaveLength(1);
  expect((await f.auth.redeemPrivateClaim(privateClaim.claim)).status).toBe(401);
  expect((await f.auth.redeemPrivateClaim('forged')).status).toBe(401);
});

it('sets Secure for HTTPS, expires unspent capabilities, and gives only one concurrent redemption a session', async () => {
  const f = await fixture({ origin: 'https://localhost:4310' });
  const old = await f.auth.issuePrivateClaim();

  f.advance(30_000);
  expect((await f.auth.redeemPrivateClaim(old.claim)).status).toBe(401);

  const claim = await f.auth.issuePrivateClaim();

  const responses = await Promise.all([
    f.auth.redeemPrivateClaim(claim.claim),
    f.auth.redeemPrivateClaim(claim.claim),
  ]);

  expect(responses.map((response) => response.status).sort()).toEqual([200, 401]);
  expect(
    responses
      .find((response) => response.ok)
      ?.headers.getSetCookie()
      .join(';'),
  ).toContain('Secure');
});

it('logout invalidates pending launches and never turns cookie reload/retry into another login', async () => {
  const f = await fixture();
  const { headers, privateClaim } = await f.login();
  const pending = await f.auth.issuePrivateClaim();

  expect((await f.auth.signOut(headers)).status).toBe(200);
  expect(await f.auth.session(headers)).toBeNull();
  expect((await f.auth.redeemPrivateClaim(privateClaim.claim)).status).toBe(401);
  expect((await f.auth.redeemPrivateClaim(pending.claim)).status).toBe(401);
  expect(await f.auth.session(new Headers())).toBeNull();
});

it('binds privileged actions and every local session lookup to current OS/device proof', async () => {
  const f = await fixture();
  const { headers } = await f.login();

  expect((await f.auth.session(headers))?.authSource).toBe('trusted-local');

  const original = f.currentIdentity();

  f.identity({ ...f.currentIdentity(), device: hashKey('another Mac') });
  expect(await f.auth.session(headers)).toBeNull();
  await expect(f.auth.issuePrivateClaim()).rejects.toThrow('not authorized');
  f.identity({ ...original, uid: original.uid + 1 });
  expect((await f.auth.metadata()).localTrust).toBe('unavailable');
});

it('a binding disabled in the database stops privileged actions at once, even with a fresh check', async () => {
  const f = await fixture();
  const { headers } = await f.login();

  // Warm the reused device check.
  expect(await f.auth.session(headers)).not.toBeNull();

  f.store.db.update(deviceBinding).set({ enabled: false }).run();

  await expect(f.auth.issuePrivateClaim()).rejects.toThrow('not authorized');
});

it('does not accept copied portable SQLite or an inode-replaced restore even with the original device file', async () => {
  const f = await fixture();

  await f.store.close();

  const destination = join(f.root, 'copy/local.sqlite');

  await mkdir(join(f.root, 'copy'), { mode: 0o700 });
  await copyFile(f.database, destination);
  await chmod(destination, 0o600);

  const copy = await openOwnedStore({ database: destination });

  cleanups.push(copy.close);

  const copiedAuth = await openProfileAuthentication(copy, origin, { device: f.device });

  expect((await copiedAuth.metadata()).localTrust).toBe('unavailable');
  await expect(copiedAuth.issuePrivateClaim()).rejects.toThrow('not authorized');
  await rename(f.database, `${f.database}.original`);
  await copyFile(`${f.database}.original`, f.database);

  const restored = await openOwnedStore({ database: f.database });

  cleanups.push(restored.close);

  const restoredAuth = await openProfileAuthentication(restored, origin, { device: f.device });

  expect((await restoredAuth.metadata()).localTrust).toBe('unavailable');
});

it('rejects credential hardlinks, symlinks and permissive modes without trusting a portable source flag', async () => {
  const f = await fixture();
  const { headers } = await f.login();
  const original = `${f.device.credential}.original`;

  await link(f.device.credential, original);
  expect(await f.auth.session(headers)).toBeNull();
  await rm(original);
  await chmod(f.device.credential, 0o644);
  expect(await f.auth.session(headers)).toBeNull();
  await chmod(f.device.credential, 0o600);
  await rename(f.device.credential, original);
  await symlink(original, f.device.credential);
  expect(await f.auth.session(headers)).toBeNull();
});

it('allows password setup through the public API but never upgrades a remote password session to local privilege', async () => {
  const f = await fixture();
  const { headers } = await f.login();

  await f.auth.setPassword(headers, 'fixture-chosen-owner-password');
  expect((await f.auth.metadata()).passwordConfigured).toBe(true);
  expect(() =>
    assertSafeBinding(
      { host: '0.0.0.0', origin: 'https://visor.example.invalid' },
      { passwordConfigured: true, localTrust: 'enabled', authSource: null },
    ),
  ).not.toThrow();

  const response = await f.auth.signIn(new Headers({ origin }), {
    username: f.principal.username,
    password: 'fixture-chosen-owner-password',
  });

  expect(response.status).toBe(200);

  const passwordHeaders = f.headers(response);

  expect((await f.auth.session(passwordHeaders))?.authSource).toBe('password');
});

it('revocation destroys local sessions and outstanding claims without needing a workflow stop', async () => {
  const f = await fixture();
  const { headers } = await f.login();
  const pending = await f.auth.issuePrivateClaim();

  await f.auth.revokeLocalTrust(headers);
  expect(f.revoked()).toBe(1);
  expect(await f.auth.session(headers)).toBeNull();
  expect((await f.auth.redeemPrivateClaim(pending.claim)).status).toBe(401);
  expect((await f.auth.metadata()).localTrust).toBe('disabled');
  expect(f.store.db.select().from(session).all()).toHaveLength(0);
});

it('rolls back session creation when provenance storage fails and never reuses that launch capability', async () => {
  const f = await fixture();

  await f.store.access.run(() =>
    f.store.connection.exec(
      "CREATE TRIGGER reject_context BEFORE INSERT ON durable_session_context BEGIN SELECT RAISE(ABORT,'fixture private diagnostic'); END",
    ),
  );

  const claim = await f.auth.issuePrivateClaim();

  const response = await handleLocalLaunch(
    new Request(`${origin}${LOCAL_LAUNCH_PATH}`, {
      method: 'POST',
      headers: { host: new URL(origin).host, origin, 'content-type': 'application/json' },
      body: JSON.stringify({ claim: claim.claim }),
    }),
    f.auth,
  );

  expect(response?.status).toBe(500);
  expect(await response?.text()).not.toContain('fixture private diagnostic');
  expect(f.store.db.select().from(session).all()).toHaveLength(0);
  expect((await f.auth.redeemPrivateClaim(claim.claim)).status).toBe(401);
  await f.store.access.run(() => f.store.connection.exec('DROP TRIGGER reject_context'));

  const next = await f.login();

  expect(next.response.status).toBe(200);
});

it('rejects forged or replayed launch claims without queuing SQLite work behind an SDK owner', async () => {
  const f = await fixture();
  const claim = await f.auth.issuePrivateClaim();

  expect((await f.auth.redeemPrivateClaim(claim.claim)).status).toBe(200);

  const acquired = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();

  const running = f.store.access.run(async () => {
    acquired.resolve();
    await release.promise;
  });

  await acquired.promise;

  try {
    // The store stays held until both answer, so queued behind it they never would.
    const response = await Promise.all([
      f.auth.redeemPrivateClaim('x'.repeat(64)),
      f.auth.redeemPrivateClaim(claim.claim),
    ]);

    expect(response.map((item) => item.status)).toEqual([401, 401]);
  } finally {
    release.resolve();
    await running;
  }
});

it('uses authoritative DB expiry for local sessions', async () => {
  const f = await fixture();
  const { headers } = await f.login();
  const active = await f.auth.session(headers);

  if (!active) throw new Error('Missing fixture session.');

  await f.store.access.run(() =>
    f.store.db
      .update(session)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(session.id, active.sessionId))
      .run(),
  );
  expect(await f.auth.session(headers)).toBeNull();
});
