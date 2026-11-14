import { lstat } from 'node:fs/promises';

import { type AuthenticationMetadata, type AuthenticationSource } from '@visor/shared/auth';
import { isLoopbackHost } from '@visor/shared/network';
import { RequestError } from '@visor/shared/responses';
import { isWebOrigin } from '@visor/shared/wire';
import { APIError } from 'better-auth/api';
import { eq } from 'drizzle-orm';

import type { OwnedStore } from '@/server/database/owned-store';
import { deviceBinding, secrets, sessionContext, user } from '@/server/database/schema';
import { createSqliteFacade } from '@/server/database/sqlite-facade';

import { createAuthEngine } from './engine';
import { createLaunchClaims } from './launch/launch-claims';
import {
  type DeviceOptions,
  revokeCurrentDeviceCredential,
  verifyLocalDevice,
} from './local-device';
import { disableLocalTrust, revokePasswordSessions } from './local-sessions';
import { createOwnerPhoto } from './owner-photo';
import { readOwnerRow } from './owner-store';
import { readPasswordHash } from './passwords/password-hash';
import { validateLocalOwnerName } from './policy';
import type { OwnerPrincipal, OwnerSession } from './principal';
import { createLinkedClaims, linkedProfileFields } from './profiles/linked-profile';

type VerifiedOwnerSession = OwnerSession & { authSource: AuthenticationSource };

export const assertPasswordForBinding = (
  binding: { host: string; origin: string },
  metadata: AuthenticationMetadata,
) => {
  if (metadata.passwordConfigured) return;

  if (!isLoopbackHost(binding.host) || !isLoopbackHost(new URL(binding.origin).hostname))
    throw new RequestError(
      'invalid-request',
      'Configure an owner password before enabling network access.',
    );
};

type ProfileOptions = {
  device?: DeviceOptions;
  now?: () => number;
  onLocalRevoked?: () => void;
};

type AuthContext = {
  store: OwnedStore;
  facade: ReturnType<typeof createSqliteFacade>;
  principal: OwnerPrincipal;
  claims: ReturnType<typeof createLaunchClaims>;
  engine: ReturnType<typeof createAuthEngine>;
  options: ProfileOptions;
  verify: () => Promise<string | null>;
  verifyNow: () => Promise<string | null>;
  passwordConfigured: () => boolean;
};

const assertExactOrigin = (origin: string) => {
  if (!isWebOrigin(origin)) throw new Error('Provide an exact authentication origin.');
};

const readPrincipal = (store: OwnedStore) =>
  store.access.run(() => {
    const row = readOwnerRow(store);

    if (!row?.username || !row.name)
      throw new Error('A named owner must be configured before binding.');

    validateLocalOwnerName({ username: row.username, name: row.name });

    return { id: row.id, username: row.username, name: row.name };
  });

const readAuthSecret = async (store: OwnedStore) => {
  const secret = await store.access.run(
    () => store.db.select().from(secrets).where(eq(secrets.name, 'betterAuth')).get()?.value,
  );

  if (!secret || !/^[A-Za-z0-9_-]{64}$/.test(secret))
    throw new Error('Private authentication configuration is missing.');

  return secret;
};

const readOwnerSession = async (
  { store, engine, principal, verify, passwordConfigured }: AuthContext,
  headers: Headers,
): Promise<VerifiedOwnerSession | null> => {
  const result = await engine.session(headers);

  if (!result || result.user.id !== principal.id) return null;

  const context = store.db
    .select()
    .from(sessionContext)
    .where(eq(sessionContext.sessionId, result.session.id))
    .get();

  if (!context || !['password', 'trusted-local'].includes(context.source)) return null;

  if (
    context.source === 'trusted-local' &&
    (!context.deviceId || (await verify()) !== context.deviceId)
  )
    return null;

  if (context.source === 'password' && !passwordConfigured()) return null;

  return { owner: principal, sessionId: result.session.id, authSource: context.source };
};

const inResponseTransaction = async (
  facade: AuthContext['facade'],
  work: () => Promise<Response>,
  signal?: AbortSignal,
) => {
  try {
    return await facade.transaction(async () => {
      signal?.throwIfAborted();

      const response = await work();

      if (!response.ok) throw response;

      return response;
    });
  } catch (error) {
    if (error instanceof Response) return error;

    throw error;
  }
};

const ownerAuth = (context: AuthContext) => ({
  session: (headers: Headers, signal?: AbortSignal) =>
    context.store.access.run(() => readOwnerSession(context, headers), signal),
  signIn: (
    headers: Headers,
    body: { username: string; password: string },
    signal?: AbortSignal,
  ) => {
    signal?.throwIfAborted();

    return inResponseTransaction(
      context.facade,
      () => context.engine.signInPassword(headers, body),
      signal,
    );
  },
  signOut: (headers: Headers, signal?: AbortSignal) => {
    signal?.throwIfAborted();

    return inResponseTransaction(
      context.facade,
      async () => {
        const authenticated = await readOwnerSession(context, headers);
        const response = await context.engine.signOut(headers);

        if (authenticated) context.claims.clear();

        return response;
      },
      signal,
    );
  },
});

const localTrust = (verified: boolean, bindings: { enabled: boolean }[]) => {
  if (verified) return 'enabled';

  return bindings.length && bindings.every((binding) => !binding.enabled)
    ? 'disabled'
    : 'unavailable';
};

const authMetadata = (
  context: AuthContext,
  headers = new Headers(),
): Promise<AuthenticationMetadata> =>
  context.store.access.run(async () => {
    const authenticated = await readOwnerSession(context, headers);

    const bindings = context.store.db
      .select()
      .from(deviceBinding)
      .where(eq(deviceBinding.ownerId, context.principal.id))
      .all();

    return {
      passwordConfigured: context.passwordConfigured(),
      localTrust: localTrust(Boolean(await context.verify()), bindings),
      authSource: authenticated?.authSource ?? null,
    };
  });

const redeemPrivateClaim = async (context: AuthContext, claim: string, signal?: AbortSignal) => {
  signal?.throwIfAborted();

  if (!context.claims.contains(claim)) return new Response(null, { status: 401 });

  return inResponseTransaction(
    context.facade,
    () => context.engine.redeemTrustedDeviceClaim(claim),
    signal,
  );
};

const setOwnerPassword = (context: AuthContext, headers: Headers, password: string) =>
  context.facade.transaction(async () => {
    const authenticated = await readOwnerSession(privileged(context), headers);

    if (authenticated?.authSource !== 'trusted-local' || context.passwordConfigured())
      throw new RequestError(
        'stale',
        'A verified local owner without a configured password is required.',
      );

    await context.engine.setPassword(headers, password);
  });

const changeOwnerPassword = (
  context: AuthContext,
  headers: Headers,
  currentPassword: string,
  newPassword: string,
) =>
  context.facade.transaction(async () => {
    const authenticated = await readOwnerSession(privileged(context), headers);

    if (!authenticated || !context.passwordConfigured())
      throw new RequestError(
        'authentication-required',
        'Sign in with a configured owner password.',
      );

    try {
      await context.engine.changePassword(headers, currentPassword, newPassword);
    } catch (error) {
      if (error instanceof APIError && error.body?.code === 'INVALID_PASSWORD')
        throw new RequestError('incorrect-password', 'Current password is incorrect.', {
          cause: error,
        });

      throw new RequestError('internal-error', 'Password could not be changed.', { cause: error });
    }

    revokePasswordSessions(context.store, context.principal.id, authenticated.sessionId);
  });

const revokeLocalTrust = async (context: AuthContext, headers: Headers) => {
  const { store, principal, options } = context;
  const { device } = options;

  if (!device) throw new Error('Local device configuration is required to revoke trusted launch.');

  await context.facade.transaction(async () => {
    if (!(await readOwnerSession(privileged(context), headers)))
      throw new Error('An authenticated owner is required.');

    await revokeCurrentDeviceCredential(store, principal.id, device);

    disableLocalTrust(store, principal.id);
    context.claims.clear();
  });
  options.onLocalRevoked?.();
};

const renameOwner = (context: AuthContext, name: string) =>
  context.store.access.run(async () => {
    const { principal, store } = context;

    validateLocalOwnerName({ username: principal.username, name });
    store.db
      .update(user)
      .set({ name, updatedAt: new Date() })
      .where(eq(user.id, principal.id))
      .run();
    principal.name = name;

    return principal;
  });

const issuePrivateClaim = (context: AuthContext) =>
  context.store.access.run(async () => {
    const deviceId = await context.verifyNow();

    if (!deviceId) throw new Error('This device is not authorized for private owner launch.');

    return context.claims.issue(deviceId);
  });

/** How long one device check answers again while its proof hasn't changed. */
const VERIFIED_MS = 1000;

const credentialStamp = (path: string) =>
  lstat(path).then(
    ({ ino, mtimeMs, ctimeMs, size }) => `${ino}:${mtimeMs}:${ctimeMs}:${size}`,
    () => undefined,
  );

// Every request and streamed event asks, so a check is reused for a moment while the credential
// file and the OS identity are the same. Revoking or enrolling replaces the file, so it checks
// again at once. Privileged actions always check afresh (`verifyNow`), since a binding can also
// change in the database.
const deviceVerifier = (store: OwnedStore, ownerId: string, device?: DeviceOptions) => {
  let last: { at: number; key: string; deviceId: Promise<string | null> } | undefined;

  const verifyNow = () =>
    device ? verifyLocalDevice(store, ownerId, device) : Promise.resolve(null);

  const verify = async () => {
    if (!device) return null;

    // Missing proof fails before the identity provider is asked.
    const stamp = await credentialStamp(device.credential);

    if (!stamp) return null;

    const identity = await device.identity().catch(() => undefined);

    if (!identity) return null;

    const key = `${stamp}:${identity.uid}:${identity.device}`;

    if (last?.key === key && Date.now() - last.at < VERIFIED_MS) return last.deviceId;

    const deviceId = verifyNow();

    last = { at: Date.now(), key, deviceId };

    return deviceId;
  };

  return { verify, verifyNow };
};

// Privileged actions read the session with a fresh device check.
const privileged = (context: AuthContext): AuthContext => ({
  ...context,
  verify: context.verifyNow,
});

export const openProfileAuthentication = async (
  store: OwnedStore,
  origin: string,
  options: ProfileOptions = {},
) => {
  assertExactOrigin(origin);

  const facade = createSqliteFacade(store.connection, store.access);
  const principal = await readPrincipal(store);
  const claims = createLaunchClaims(origin, options.now);
  const linkedClaims = createLinkedClaims(options.now);
  const photo = createOwnerPhoto(store.path);
  const passwordConfigured = () => Boolean(readPasswordHash(store, principal.id));

  const { verify, verifyNow } = deviceVerifier(store, principal.id, options.device);

  const secret = await readAuthSecret(store);

  const engine = await store.access.run(async () => {
    const initialized = createAuthEngine({
      store,
      origin,
      secret,
      ownerId: principal.id,
      redeem: async (claim) => {
        const deviceId = claims.consume(claim);

        return deviceId && (await verifyNow()) === deviceId ? deviceId : null;
      },
      redeemLinked: (claim) => linkedClaims.take(claim),
    });

    await initialized.session(new Headers());

    return initialized;
  });

  const context = {
    store,
    facade,
    principal,
    claims,
    engine,
    options,
    verify,
    verifyNow,
    passwordConfigured,
  };

  return {
    ...ownerAuth(context),
    origin,
    owner: principal,
    metadata: (headers?: Headers) => authMetadata(context, headers),
    issuePrivateClaim: () => issuePrivateClaim(context),
    cancelPrivateClaim: (claim: string) => {
      claims.consume(claim);
    },
    redeemPrivateClaim: (claim: string, signal?: AbortSignal) =>
      redeemPrivateClaim(context, claim, signal),
    setPassword: (headers: Headers, password: string) =>
      setOwnerPassword(context, headers, password),
    changePassword: (headers: Headers, currentPassword: string, newPassword: string) =>
      changeOwnerPassword(context, headers, currentPassword, newPassword),
    revokeLocalTrust: (headers: Headers) => revokeLocalTrust(context, headers),
    rename: (name: string) => renameOwner(context, name),
    photo,
    issueLinkedClaim: () => linkedClaims.issue(),
    redeemLinkedClaim: (claim: string, signal?: AbortSignal) =>
      inResponseTransaction(facade, () => engine.redeemLinkedClaim(claim), signal),
    linkedFields: () =>
      linkedProfileFields({
        store,
        principal,
        rename: (name) => renameOwner(context, name),
        photo,
      }),
    close: () => claims.close(),
  };
};

export type ProfileAuthentication = Awaited<ReturnType<typeof openProfileAuthentication>>;
