import { lstat } from 'node:fs/promises';

import { AuthenticationSourceSchema, isPasskeyOriginSupported } from '@visor/shared/auth/auth';
import type {
  AuthenticationMetadata,
  AuthenticationSource,
  AuthMethods,
} from '@visor/shared/auth/auth';
import type { OidcConfigInput } from '@visor/shared/auth/oidc';
import { isLoopbackHost } from '@visor/shared/network';
import { RequestError } from '@visor/shared/responses';
import { isWebOrigin } from '@visor/shared/wire';
import { APIError } from 'better-auth/api';
import { verifyPassword } from 'better-auth/crypto';
import { eq } from 'drizzle-orm';

import type { OwnedStore } from '~/server/database/owned-store';
import {
  deviceBinding,
  passkey,
  secrets,
  session,
  sessionContext,
  user,
} from '~/server/database/schema';
import { createSqliteFacade } from '~/server/database/sqlite-facade';

import { createClaimStore, verifyPkceS256 } from './claim-store';
import { createAuthEngine } from './engine';
import type { Authentication } from './engine';
import { createLaunchClaims } from './launch/launch-claims';
import { revokeCurrentDeviceCredential, verifyLocalDevice } from './local-device';
import type { DeviceOptions } from './local-device';
import { disableLocalTrust, forgetTrustedBrowsers, revokeNonLocalSessions } from './local-sessions';
import type { MobileClaim } from './mobile-sign-in';
import { createOidcEngine } from './oidc-engine';
import type { OidcEngine } from './oidc-engine';
import { createOidcStore } from './oidc-store';
import type { OidcStore } from './oidc-store';
import { createOwnerPhoto } from './owner-photo';
import { readOwnerRow } from './owner-store';
import { createPasskeyEngine } from './passkey-engine';
import type { PasskeyEngine } from './passkey-engine';
import { passwordChanged, readPasswordHash } from './passwords/password-hash';
import { validateLocalOwnerName } from './policy';
import type { OwnerPrincipal, OwnerSession } from './principal';
import { linkedProfileFields } from './profiles/linked-profile';
import { cameOverNetwork } from './request-policy';
import { codeWasUsed, rememberUsedCode } from './used-codes';

type VerifiedOwnerSession = OwnerSession & {
  authSource: AuthenticationSource;
};

type LoadedOwnerSession = VerifiedOwnerSession & {
  deviceId: string | null;
};

export const assertSafeBinding = (
  binding: { host: string; origin: string },
  metadata: AuthenticationMetadata,
) => {
  const { protocol, hostname } = new URL(binding.origin);

  if (isLoopbackHost(binding.host) && isLoopbackHost(hostname)) return;

  if (protocol !== 'https:') {
    throw new RequestError(
      'invalid-request',
      'Network access needs an https address. Put Visor behind an HTTPS reverse proxy, or share it on this network from Settings.',
    );
  }

  if (!metadata.passwordConfigured) {
    throw new RequestError(
      'invalid-request',
      'Configure an owner password before enabling network access.',
    );
  }
};

type ProfileOptions = {
  device?: DeviceOptions;
};

type AuthContext = {
  store: OwnedStore;
  facade: ReturnType<typeof createSqliteFacade>;
  principal: OwnerPrincipal;
  origin: string;
  claims: ReturnType<typeof createLaunchClaims>;
  linkedClaims: ReturnType<typeof createClaimStore<void>>;
  mobileClaims: ReturnType<typeof createClaimStore<MobileClaim>>;
  engine: ReturnType<typeof createAuthEngine>;
  passkeyEngine: PasskeyEngine;
  oidcStore: OidcStore;
  oidcEngine: OidcEngine;
  options: ProfileOptions;
  verify: () => Promise<string | null>;
  verifyNow: () => Promise<string | null>;
  passwordConfigured: () => boolean;
  passwordListeners: Set<() => void>;
};

const VALID_AUTH_SOURCES = new Set<AuthenticationSource>(AuthenticationSourceSchema.options);

const assertExactOrigin = (origin: string) => {
  if (!isWebOrigin(origin)) throw new Error('Provide an exact authentication origin.');
};

const readPrincipal = (store: OwnedStore) =>
  store.access.run(() => {
    const row = readOwnerRow(store);

    if (!row?.username || !row.name) {
      throw new Error('A named owner must be configured before binding.');
    }

    validateLocalOwnerName({ username: row.username, name: row.name });

    return { id: row.id, username: row.username, name: row.name };
  });

const readAuthSecret = async (store: OwnedStore) => {
  const secret = await store.access.run(
    () => store.db.select().from(secrets).where(eq(secrets.name, 'betterAuth')).get()?.value,
  );

  if (!secret || !/^[A-Za-z0-9_-]{64}$/.test(secret)) {
    throw new Error('Private authentication configuration is missing.');
  }

  return secret;
};

const readOwnerSession = async (
  { store, engine, principal, verify, passwordConfigured }: AuthContext,
  headers: Headers,
): Promise<LoadedOwnerSession | null> => {
  const result = await engine.session(headers);

  if (!result || result.user.id !== principal.id) return null;

  const context = store.db
    .select()
    .from(sessionContext)
    .where(eq(sessionContext.sessionId, result.session.id))
    .get();

  if (!context || !VALID_AUTH_SOURCES.has(context.source)) return null;

  // A sign-in made on this machine never answers another one. Browsers send a cookie of 127.0.0.1
  // to every port there, so any dev server the owner opens can read it.
  if ((context.loopback || context.source === 'trusted-local') && cameOverNetwork(headers)) {
    return null;
  }

  if (
    context.source === 'trusted-local' &&
    (!context.deviceId || (await verify()) !== context.deviceId)
  ) {
    return null;
  }

  if (context.source === 'password' && !passwordConfigured()) return null;

  return {
    owner: principal,
    sessionId: result.session.id,
    authSource: context.source,
    deviceId: context.deviceId,
  };
};

const callerProvenance = (session: LoadedOwnerSession | null): Authentication => {
  if (!session) return { kind: 'password' };

  if (session.authSource !== 'trusted-local') return { kind: session.authSource };

  return session.deviceId
    ? { kind: 'trusted-device', deviceId: session.deviceId }
    : { kind: 'password' };
};

class ResponseRollbackError extends Error {
  constructor(readonly response: Response) {
    super('response rollback');
  }
}

const inResponseTransaction = async (
  facade: AuthContext['facade'],
  work: () => Promise<Response>,
  signal?: AbortSignal,
) => {
  try {
    return await facade.transaction(async () => {
      signal?.throwIfAborted();

      const response = await work();

      if (!response.ok) throw new ResponseRollbackError(response);

      return response;
    });
  } catch (error) {
    if (error instanceof ResponseRollbackError) return error.response;

    throw error;
  }
};

const ownerAuth = (context: AuthContext) => ({
  session: (headers: Headers, signal?: AbortSignal): Promise<VerifiedOwnerSession | null> =>
    context.store.access.run(async () => {
      const loaded = await readOwnerSession(context, headers);

      return loaded
        ? { owner: loaded.owner, sessionId: loaded.sessionId, authSource: loaded.authSource }
        : null;
    }, signal),
  signIn: (
    headers: Headers,
    body: { username: string; password: string; rememberMe?: boolean },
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

const twoFactorEnabled = ({ store, principal }: AuthContext) =>
  Boolean(
    store.db
      .select({ twoFactorEnabled: user.twoFactorEnabled })
      .from(user)
      .where(eq(user.id, principal.id))
      .get()?.twoFactorEnabled,
  );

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

    const passkeyCount = context.store.db
      .select({ id: passkey.id })
      .from(passkey)
      .where(eq(passkey.userId, context.principal.id))
      .all().length;

    return {
      passwordConfigured: context.passwordConfigured(),
      localTrust: localTrust(Boolean(await context.verify()), bindings),
      authSource: authenticated?.authSource ?? null,
      twoFactorEnabled: twoFactorEnabled(context),
      passkeyCount,
      passkeysAvailable: isPasskeyOriginSupported(context.origin),
      oidc: context.oidcStore.status(),
    };
  });

const authMethods = (
  context: AuthContext,
  shown: { passkey: boolean; oidc: boolean },
): Promise<AuthMethods> =>
  context.store.access.run(() => {
    const hasPasskey = Boolean(
      context.store.db
        .select({ id: passkey.id })
        .from(passkey)
        .where(eq(passkey.userId, context.principal.id))
        .limit(1)
        .get(),
    );

    return {
      password: context.passwordConfigured(),
      passkey: shown.passkey && hasPasskey,
      oidc: shown.oidc ? context.oidcStore.publicMethod() : null,
    };
  });

const ownerSessionIds = ({ store, principal }: AuthContext) =>
  store.db
    .select({ id: session.id })
    .from(session)
    .where(eq(session.userId, principal.id))
    .all()
    .map(({ id }) => id);

const codeAlreadyUsed = () => Response.json({ code: 'CODE_ALREADY_USED' }, { status: 401 });

// Enabling 2FA revokes prior non-local sessions that signed in without a second factor.
const verifyTotpOnce = async (
  context: AuthContext,
  headers: Headers,
  body: { code: string; trustDevice?: boolean },
  authenticated: LoadedOwnerSession | null,
) => {
  const { store, principal } = context;

  if (codeWasUsed(store, principal.id, body.code)) return codeAlreadyUsed();

  const before = authenticated && !twoFactorEnabled(context) ? ownerSessionIds(context) : null;
  const response = await context.engine.verifyTOTP(headers, body, callerProvenance(authenticated));

  if (!response.ok) return response;

  rememberUsedCode(store, principal.id, body.code);

  if (before && twoFactorEnabled(context)) {
    revokeNonLocalSessions(
      store,
      principal.id,
      ownerSessionIds(context).find((id) => !before.includes(id)),
    );
  }

  return response;
};

const twoFactorAuth = (context: AuthContext) => {
  const runPrivileged = (
    headers: Headers,
    signal: AbortSignal | undefined,
    action: (provenance: Authentication) => Promise<Response>,
  ) =>
    context.store.access.run(async () => {
      const authenticated = await readOwnerSession(privileged(context), headers);

      if (!authenticated) return new Response(null, { status: 401 });

      return action(callerProvenance(authenticated));
    }, signal);

  const runVerify = (
    headers: Headers,
    signal: AbortSignal | undefined,
    action: (provenance: Authentication) => Promise<Response>,
  ) =>
    context.store.access.run(async () => {
      const authenticated = await readOwnerSession(context, headers);

      return action(callerProvenance(authenticated));
    }, signal);

  return {
    setupTwoFactor: (headers: Headers, password: string, signal?: AbortSignal) =>
      runPrivileged(headers, signal, (provenance) =>
        context.engine.enableTwoFactor(headers, password, provenance),
      ),
    verifyTotp: (
      headers: Headers,
      body: { code: string; trustDevice?: boolean },
      signal?: AbortSignal,
    ) =>
      context.store.access.run(
        async () =>
          verifyTotpOnce(context, headers, body, await readOwnerSession(context, headers)),
        signal,
      ),
    verifyBackupCode: (
      headers: Headers,
      body: { code: string; trustDevice?: boolean },
      signal?: AbortSignal,
    ) =>
      runVerify(headers, signal, (provenance) =>
        context.engine.verifyBackupCode(headers, body, provenance),
      ),
    disableTwoFactor: (headers: Headers, password: string, signal?: AbortSignal) =>
      runPrivileged(headers, signal, async (provenance) => {
        const response = await context.engine.disableTwoFactor(headers, password, provenance);

        if (response.ok) forgetTrustedBrowsers(context.store, context.principal.id);

        return response;
      }),
    regenerateBackupCodes: (headers: Headers, password: string, signal?: AbortSignal) =>
      runPrivileged(headers, signal, () => context.engine.generateBackupCodes(headers, password)),
  };
};

const dropMobileClaims = (context: AuthContext, source: MobileClaim['source']) =>
  context.mobileClaims.drop((claim) => claim.source === source);

const endPasswordAccess = (context: AuthContext) => {
  context.linkedClaims.drop();
  context.mobileClaims.drop();

  for (const listener of context.passwordListeners) listener();
};

const passkeyAuth = (context: AuthContext) => ({
  list: (signal?: AbortSignal) =>
    context.store.access.run(() => context.passkeyEngine.list(), signal),
  rename: (id: string, name: string, signal?: AbortSignal) =>
    context.store.access.run(() => context.passkeyEngine.rename(id, name), signal),
  remove: (id: string, headers?: Headers, signal?: AbortSignal) =>
    context.store.access.run(async () => {
      const current = headers ? await readOwnerSession(context, headers) : null;
      const removed = context.passkeyEngine.remove(id, current?.sessionId);

      if (removed) dropMobileClaims(context, 'passkey');

      return removed;
    }, signal),
  registerOptions: (headers: Headers, name?: string, signal?: AbortSignal, origin?: string) =>
    context.store.access.run(
      () => context.passkeyEngine.registerOptions(headers, name, origin),
      signal,
    ),
  verifyRegistration: (
    headers: Headers,
    body: { response: unknown; name?: string; origin?: string },
    signal?: AbortSignal,
  ) =>
    context.store.access.run(() => context.passkeyEngine.verifyRegistration(headers, body), signal),
  authenticateOptions: (headers: Headers, signal?: AbortSignal, origin?: string) =>
    context.store.access.run(
      () => context.passkeyEngine.authenticateOptions(headers, origin),
      signal,
    ),
  verifyAuthentication: (
    headers: Headers,
    body: { response: Record<string, unknown>; rememberMe?: boolean; origin?: string },
    signal?: AbortSignal,
  ) =>
    context.store.access.run(
      () => context.passkeyEngine.verifyAuthentication(headers, body),
      signal,
    ),
  verifyForPhone: (
    headers: Headers,
    body: { response: Record<string, unknown>; origin?: string; codeChallenge: string },
    signal?: AbortSignal,
  ) =>
    context.store.access.run(async () => {
      const { response, signedIn } = await context.passkeyEngine.verifyForPhone(headers, body);

      return {
        response,
        claim: signedIn
          ? context.mobileClaims.issue({ codeChallenge: body.codeChallenge, source: 'passkey' })
          : null,
      };
    }, signal),
});

const oidcAuth = (context: AuthContext) => ({
  status: (signal?: AbortSignal) =>
    context.store.access.run(() => context.oidcStore.status(), signal),
  save: (input: OidcConfigInput, signal?: AbortSignal) =>
    context.store.access.run(() => {
      const saved = context.oidcStore.save(input);

      if (!saved.enabled) dropMobileClaims(context, 'oidc');

      return saved;
    }, signal),
  unlink: (signal?: AbortSignal) =>
    context.store.access.run(() => {
      dropMobileClaims(context, 'oidc');

      return context.oidcStore.unlink();
    }, signal),
  remove: (signal?: AbortSignal) =>
    context.store.access.run(() => {
      dropMobileClaims(context, 'oidc');

      return context.oidcStore.remove();
    }, signal),
  // Not under store.access: the OIDC engine admits each of its queries itself, so the IdP requests
  // Better Auth makes in between never hold the database.
  startLink: context.oidcEngine.startLink,
  startSignIn: context.oidcEngine.startSignIn,
  handleCallback: context.oidcEngine.handleCallback,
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

    if (authenticated?.authSource !== 'trusted-local' || context.passwordConfigured()) {
      throw new RequestError(
        'stale',
        'A verified local owner without a configured password is required.',
      );
    }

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

    if (!authenticated || !context.passwordConfigured()) {
      throw new RequestError(
        'authentication-required',
        'Sign in with a configured owner password.',
      );
    }

    try {
      await context.engine.changePassword(headers, currentPassword, newPassword);
    } catch (error) {
      if (error instanceof APIError && error.body?.code === 'INVALID_PASSWORD') {
        throw new RequestError('incorrect-password', 'Current password is incorrect.', {
          cause: error,
        });
      }

      throw new RequestError('internal-error', 'Password could not be changed.', { cause: error });
    }

    passwordChanged(context.store, context.principal.id, authenticated.sessionId);
    endPasswordAccess(context);
  });

const checkOwnerPassword = (context: AuthContext, password: string, signal?: AbortSignal) =>
  context.store.access.run(async () => {
    const hash = readPasswordHash(context.store, context.principal.id);

    if (!hash) return 'unset';

    return (await verifyPassword({ hash, password })) ? 'confirmed' : 'incorrect';
  }, signal);

const revokeLocalTrust = async (context: AuthContext, headers: Headers) => {
  const { store, principal, options } = context;
  const { device } = options;

  if (!device) throw new Error('Local device configuration is required to revoke trusted launch.');

  await context.facade.transaction(async () => {
    if (!(await readOwnerSession(privileged(context), headers))) {
      throw new Error('An authenticated owner is required.');
    }

    await revokeCurrentDeviceCredential(store, principal.id, device);

    disableLocalTrust(store, principal.id);
    context.claims.clear();
  });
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

const privileged = (context: AuthContext): AuthContext => ({
  ...context,
  verify: context.verifyNow,
});

const createProfileWatch = () => {
  const listeners = new Set<() => void>();

  return {
    watch: (changed: () => void) => {
      listeners.add(changed);

      return () => {
        listeners.delete(changed);
      };
    },
    telling: async <T>(work: Promise<T>) => {
      const result = await work;

      for (const changed of listeners) changed();

      return result;
    },
  };
};

const linkedAuth = (context: AuthContext, photo: ReturnType<typeof createOwnerPhoto>) => {
  const { watch, telling } = createProfileWatch();

  return {
    watchLinkedFields: watch,
    setPassword: (headers: Headers, password: string) =>
      telling(setOwnerPassword(context, headers, password)),
    changePassword: (headers: Headers, currentPassword: string, newPassword: string) =>
      telling(changeOwnerPassword(context, headers, currentPassword, newPassword)),
    rename: (name: string) => telling(renameOwner(context, name)),
    photo: {
      ...photo,
      write: (bytes: Uint8Array) => telling(photo.write(bytes)),
      remove: () => telling(photo.remove()),
    },
    linkedFields: () =>
      linkedProfileFields({
        store: context.store,
        principal: context.principal,
        rename: (name) => renameOwner(context, name),
        photo,
        onSignedOut: () => endPasswordAccess(context),
      }),
  };
};

const buildProfileAuth = (context: AuthContext, photo: ReturnType<typeof createOwnerPhoto>) => ({
  ...ownerAuth(context),
  ...linkedAuth(context, photo),
  ...twoFactorAuth(context),
  passkey: passkeyAuth(context),
  oidc: oidcAuth(context),
  origin: context.origin,
  owner: context.principal,
  metadata: (headers?: Headers) => authMetadata(context, headers),
  methods: (shown: { passkey: boolean; oidc: boolean }) => authMethods(context, shown),
  issuePrivateClaim: () => issuePrivateClaim(context),
  cancelPrivateClaim: (claim: string) => {
    context.claims.consume(claim);
  },
  redeemPrivateClaim: (claim: string, signal?: AbortSignal) =>
    redeemPrivateClaim(context, claim, signal),
  checkPassword: (password: string, signal?: AbortSignal) =>
    checkOwnerPassword(context, password, signal),
  revokeLocalTrust: (headers: Headers) => revokeLocalTrust(context, headers),
  issueLinkedClaim: () => context.linkedClaims.issue(),
  redeemLinkedClaim: (headers: Headers, claim: string, signal?: AbortSignal) =>
    inResponseTransaction(
      context.facade,
      () => context.engine.redeemLinkedClaim(headers, claim),
      signal,
    ),
  redeemMobileClaim: (
    headers: Headers,
    claim: string,
    codeVerifier: string,
    signal?: AbortSignal,
  ) =>
    inResponseTransaction(
      context.facade,
      () => context.engine.redeemMobileClaim(headers, claim, codeVerifier),
      signal,
    ),
  /** Told when a password changed here or on a linked instance ends the access it gave. */
  onPasswordChanged: (listener: () => void) => {
    context.passwordListeners.add(listener);

    return () => context.passwordListeners.delete(listener);
  },
  close: () => {
    context.claims.close();
    context.linkedClaims.close();
    context.mobileClaims.close();
  },
});

export const openProfileAuthentication = async (
  store: OwnedStore,
  origin: string,
  options: ProfileOptions = {},
) => {
  assertExactOrigin(origin);

  const facade = createSqliteFacade(store.connection, store.access);
  const principal = await readPrincipal(store);
  const claims = createLaunchClaims(origin);
  const linkedClaims = createClaimStore({ ttlMs: 60_000 });
  const mobileClaims = createClaimStore<MobileClaim>({ ttlMs: 30_000 });
  const photo = createOwnerPhoto(store.path);
  const passwordConfigured = () => Boolean(readPasswordHash(store, principal.id));
  const { verify, verifyNow } = deviceVerifier(store, principal.id, options.device);
  const secret = await readAuthSecret(store);
  const oidcStore = createOidcStore(store, principal.id);
  const passkeyEngine = createPasskeyEngine({ store, origin, secret, ownerId: principal.id });

  const oidcEngine = createOidcEngine({
    store,
    origin,
    secret,
    ownerId: principal.id,
    oidcStore,
    issueMobileClaim: (codeChallenge) => mobileClaims.issue({ codeChallenge, source: 'oidc' }),
  });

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
      redeemLinked: (claim) => linkedClaims.take(claim) !== null,
      redeemMobile: (claim, codeVerifier) =>
        mobileClaims.take(claim, ({ codeChallenge }) => verifyPkceS256(codeVerifier, codeChallenge))
          ?.payload.source ?? null,
    });

    await initialized.session(new Headers());

    return initialized;
  });

  const context: AuthContext = {
    store,
    facade,
    principal,
    origin,
    claims,
    linkedClaims,
    mobileClaims,
    engine,
    passkeyEngine,
    oidcStore,
    oidcEngine,
    options,
    verify,
    verifyNow,
    passwordConfigured,
    passwordListeners: new Set(),
  };

  return buildProfileAuth(context, photo);
};

export type ProfileAuthentication = Awaited<ReturnType<typeof openProfileAuthentication>>;
