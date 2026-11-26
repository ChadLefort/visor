import { afterEach, expect, it, mock } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { PROFILE_DATABASE } from '@visor/shared/desktop-runtime';
import { eq } from 'drizzle-orm';

import { openOwnedStore } from '@/server/database/owned-store';
import {
  account,
  passkey,
  session,
  sessionContext,
  twoFactor,
  user,
  verification,
} from '@/server/database/schema';
import { runBackendCli } from '@/server/local-backend/cli';

import { hashKey } from './key-hash';
import { OIDC_PROVIDER_ID, writeStoredOidc } from './oidc-store';
import { bootstrapLocalProfile } from './profiles/local-profile';
import { runAuthRecoveryCli } from './recovery-cli';
import { openProfileAuthentication } from './service';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

const createSeededProfile = async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-auth-recovery-'));
  const uid = process.getuid?.() ?? 0;

  const device = {
    credential: join(root, 'keys/device.json'),
    identity: async () => ({ uid, device: hashKey('fixture-recovery-device') }),
  };

  const database = join(root, PROFILE_DATABASE);

  const owner = await bootstrapLocalProfile({
    database,
    device,
    owner: { username: 'recovery.owner', name: 'Recovery Owner' },
  });

  const store = await openOwnedStore({ database });
  const origin = 'http://127.0.0.1:4310';
  const auth = await openProfileAuthentication(store, origin, { device });

  // Create a trusted-local session and set password
  const claim = await auth.issuePrivateClaim();
  const localRes = await auth.redeemPrivateClaim(claim.claim);
  const localCookie = localRes.headers.getSetCookie()[0]!.split(';')[0]!;

  await auth.setPassword(new Headers({ cookie: localCookie }), 'initial-recovery-password');

  // Seed a password session, a passkey + passkey session, an OIDC link + session, and locked 2FA
  const pwRes = await auth.signIn(new Headers({ origin }), {
    username: owner.username,
    password: 'initial-recovery-password',
  });

  const pwCookie = pwRes.headers.getSetCookie()[0]!.split(';')[0]!;
  const now = new Date();
  const expires = new Date(Date.now() + 86_400_000);

  const addSession = (source: 'passkey' | 'oidc') => {
    const id = randomUUID();

    store.db
      .insert(session)
      .values({
        id,
        token: randomUUID(),
        userId: owner.id,
        createdAt: now,
        updatedAt: now,
        expiresAt: expires,
      })
      .run();
    store.db.insert(sessionContext).values({ sessionId: id, source, deviceId: null }).run();

    return id;
  };

  const passkeySessionId = addSession('passkey');
  const oidcSessionId = addSession('oidc');

  store.db
    .insert(passkey)
    .values({
      id: 'pk-1',
      name: 'MacBook Touch ID',
      publicKey: 'cHVibGljLWtleQ==',
      userId: owner.id,
      credentialID: 'cred-1',
      counter: 1,
      deviceType: 'multiDevice',
      backedUp: true,
      createdAt: now,
    })
    .run();

  store.db
    .insert(twoFactor)
    .values({
      id: 'tf-1',
      secret: 'encrypted-totp-secret-never-log',
      backupCodes: 'encrypted-backup-codes-never-log',
      userId: owner.id,
      verified: true,
      failedVerificationCount: 10,
      lockedUntil: new Date(Date.now() + 600_000),
    })
    .run();
  store.db.update(user).set({ twoFactorEnabled: true }).where(eq(user.id, owner.id)).run();

  store.db
    .insert(verification)
    .values([
      {
        id: 'v-1',
        identifier: '2fa-pending-challenge',
        value: owner.id,
        expiresAt: expires,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'v-2',
        identifier: 'trust-device-abc',
        value: owner.id,
        expiresAt: expires,
        createdAt: now,
        updatedAt: now,
      },
    ])
    .run();

  store.db
    .insert(account)
    .values({
      id: 'acct-oidc-1',
      accountId: 'sub-owner-123',
      providerId: OIDC_PROVIDER_ID,
      userId: owner.id,
      createdAt: now,
      updatedAt: now,
    })
    .run();

  writeStoredOidc(store, {
    preset: 'authentik',
    displayName: 'Authentik',
    issuerUrl: 'https://auth.example.invalid/application/o/visor/',
    clientId: 'visor-client-id',
    clientSecret: 'super-secret-oidc-value-never-log',
    scopes: ['openid', 'profile', 'email'],
    enabled: true,
    boundEmail: 'owner@example.invalid',
  });

  cleanups.push(async () => {
    auth.close();
    await store.close();
    await rm(root, { recursive: true, force: true });
  });

  return {
    root,
    database,
    owner,
    device,
    origin,
    localCookie,
    pwCookie,
    passkeySessionId,
    oidcSessionId,
    closeBackend: async () => {
      auth.close();
      await store.close();
    },
  };
};

it('refuses offline recovery while the backend holds the database lock', async () => {
  const f = await createSeededProfile();

  await expect(runAuthRecoveryCli(['status', '--root', f.root])).rejects.toThrow(
    'Stop the backend first with visor durable stop',
  );
});

it('prints read-only status without secrets and routes through backend CLI without connecting', async () => {
  const f = await createSeededProfile();

  await f.closeBackend();

  const lines: string[] = [];
  const connect = mock(async () => undefined);

  await runBackendCli(['auth', 'status', '--root', f.root], {
    connect,
    log: (message) => lines.push(message),
  });

  expect(connect).not.toHaveBeenCalled();

  const output = lines.join('\n');

  expect(output).toContain('Recovery Owner (recovery.owner)');
  expect(output).toContain('configured');
  expect(output).toContain('enabled');
  expect(output).toContain('Passkeys:   1');
  expect(output).toContain('Authentik (authentik)');
  expect(output).not.toContain('super-secret-oidc-value-never-log');
  expect(output).not.toContain('encrypted-totp-secret-never-log');
  expect(output).not.toContain('encrypted-backup-codes-never-log');
});

it('supports unlock, clear-passkeys, disable-oidc [--unlink], reset-2fa, and reset-password', async () => {
  const f = await createSeededProfile();

  await f.closeBackend();

  const logs: string[] = [];
  const deps = { log: (message: string) => logs.push(message) };

  // unlock clears failedVerificationCount & lockedUntil while keeping 2FA enabled
  await runAuthRecoveryCli(['unlock', '--root', f.root], deps);

  let store = await openOwnedStore({ database: f.database });
  const unlocked = store.db.select().from(twoFactor).get();

  expect(unlocked?.failedVerificationCount).toBe(0);
  expect(unlocked?.lockedUntil).toBeNull();
  await store.close();

  // clear-passkeys removes passkeys and passkey sessions only
  await runAuthRecoveryCli(['clear-passkeys', '--root', f.root], deps);
  store = await openOwnedStore({ database: f.database });
  expect(store.db.select().from(passkey).all()).toHaveLength(0);
  expect(
    store.db.select().from(session).where(eq(session.id, f.passkeySessionId)).get(),
  ).toBeUndefined();
  expect(
    store.db.select().from(session).where(eq(session.id, f.oidcSessionId)).get(),
  ).toBeDefined();
  await store.close();

  // disable-oidc keeps link; disable-oidc --unlink removes account row too
  await runAuthRecoveryCli(['disable-oidc', '--root', f.root], deps);
  store = await openOwnedStore({ database: f.database });
  expect(
    store.db.select().from(session).where(eq(session.id, f.oidcSessionId)).get(),
  ).toBeUndefined();
  expect(
    store.db.select().from(account).where(eq(account.providerId, OIDC_PROVIDER_ID)).all(),
  ).toHaveLength(1);
  await store.close();

  await runAuthRecoveryCli(['disable-oidc', '--unlink', '--root', f.root], deps);
  store = await openOwnedStore({ database: f.database });
  expect(
    store.db.select().from(account).where(eq(account.providerId, OIDC_PROVIDER_ID)).all(),
  ).toHaveLength(0);
  await store.close();

  // reset-2fa clears 2FA, verification rows, and non-local sessions while keeping trusted-local
  await runAuthRecoveryCli(['reset-2fa', '--root', f.root], deps);
  store = await openOwnedStore({ database: f.database });
  expect(store.db.select().from(twoFactor).all()).toHaveLength(0);
  expect(store.db.select().from(user).get()?.twoFactorEnabled).toBe(false);
  expect(store.db.select().from(verification).all()).toHaveLength(0);

  const remainingSources = store.db
    .select({ source: sessionContext.source })
    .from(sessionContext)
    .all()
    .map((row) => row.source);

  expect(remainingSources).toEqual(['trusted-local']);
  await store.close();

  // reset-password validates password length before touching the store
  await expect(
    runAuthRecoveryCli(['reset-password', '--root', f.root], {
      ...deps,
      promptPassword: async () => 'short',
    }),
  ).rejects.toThrow('Password must be 12 to 128 characters.');

  // reset-password updates password via prompt
  await runAuthRecoveryCli(['reset-password', '--root', f.root], {
    ...deps,
    promptPassword: async () => 'brand-new-recovery-password',
  });

  store = await openOwnedStore({ database: f.database });

  const auth = await openProfileAuthentication(store, f.origin, { device: f.device });

  const login = await auth.signIn(new Headers({ origin: f.origin }), {
    username: f.owner.username,
    password: 'brand-new-recovery-password',
  });

  expect(login.status).toBe(200);
  auth.close();
  await store.close();
});

it('requires confirmation or --yes for recover and clears 2FA, passkeys, and OIDC together', async () => {
  const f = await createSeededProfile();

  await f.closeBackend();

  await expect(
    runAuthRecoveryCli(['recover', '--root', f.root], { isTty: () => false }),
  ).rejects.toThrow('--yes');

  const cancelledLogs: string[] = [];

  await runAuthRecoveryCli(['recover', '--root', f.root], {
    confirm: async () => false,
    log: (m) => cancelledLogs.push(m),
  });
  expect(cancelledLogs.join('\n')).toContain('cancelled');

  await runAuthRecoveryCli(['recover', '--yes', '--root', f.root], { log: () => {} });

  const store = await openOwnedStore({ database: f.database });

  expect(store.db.select().from(twoFactor).all()).toHaveLength(0);
  expect(store.db.select().from(user).get()?.twoFactorEnabled).toBe(false);
  expect(store.db.select().from(passkey).all()).toHaveLength(0);
  expect(store.db.select().from(verification).all()).toHaveLength(0);

  const remainingSources = store.db
    .select({ source: sessionContext.source })
    .from(sessionContext)
    .all()
    .map((row) => row.source);

  expect(remainingSources).toEqual(['trusted-local']);
  await store.close();
});
