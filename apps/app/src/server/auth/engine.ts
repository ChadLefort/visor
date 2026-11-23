import { AsyncLocalStorage } from 'node:async_hooks';

import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@visor/shared/auth';
import { betterAuth, type BetterAuthOptions } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { APIError, createAuthEndpoint } from 'better-auth/api';
import { setSessionCookie } from 'better-auth/cookies';
import { username } from 'better-auth/plugins';

import type { OwnedStore } from '@/server/database/owned-store';
import * as schema from '@/server/database/schema';
import { sessionContext } from '@/server/database/schema';

import { readPasswordHash } from './passwords/password-hash';
import { type LocalOwnerName, SESSION_LIFETIME_SECONDS } from './policy';

type Authentication =
  { kind: 'password' } | { kind: 'trusted-device'; deviceId: string } | { kind: 'linked-claim' };

type EngineInput = {
  store: OwnedStore;
  origin: string;
  secret: string;
  ownerId?: string;
  bootstrap?: LocalOwnerName & { email?: string };
  redeem?: (claim: string) => Promise<string | null>;
  redeemLinked?: (claim: string) => boolean;
};

/** What Visor's own cookie names start with, after any `__Secure-` prefix and before a dot. */
export const AUTH_COOKIE_PREFIX = 'visor';

const bootstrapEndpoint = (input: EngineInput) =>
  createAuthEndpoint('/durable-local-bootstrap', { method: 'POST' }, async (ctx) => {
    if (!input.bootstrap || input.store.db.select().from(schema.user).limit(1).get())
      throw new APIError('FORBIDDEN');

    const owner = await ctx.context.internalAdapter.createUser(
      {
        name: input.bootstrap.name,
        username: input.bootstrap.username,
        displayUsername: input.bootstrap.username,
        email: input.bootstrap.email ?? `${input.bootstrap.username}@local.visor.invalid`,
        emailVerified: false,
      },
      { method: 'visor-local-owner' },
    );

    if (!owner) throw new APIError('INTERNAL_SERVER_ERROR');

    return ctx.json({ id: owner.id });
  });

// Turns a one-time claim header into an owner session. The claim says how the session is recorded:
// a trusted device's launch, or a sign-in a linked instance vouched for.
const claimedSessionEndpoint = (
  input: EngineInput,
  authentication: AsyncLocalStorage<Authentication>,
  path: string,
  header: string,
  redeem: (claim: string) => Promise<Authentication | undefined>,
) =>
  createAuthEndpoint(path, { method: 'POST' }, async (ctx) => {
    const claimed = await redeem(ctx.headers?.get(header) ?? '');

    if (!claimed || !input.ownerId) throw new APIError('UNAUTHORIZED');

    const owner = await ctx.context.internalAdapter.findUserById(input.ownerId);

    if (!owner) throw new APIError('UNAUTHORIZED');

    const session = await authentication.run(claimed, () =>
      ctx.context.internalAdapter.createSession(owner.id),
    );

    if (!session) throw new APIError('UNAUTHORIZED');

    await setSessionCookie(ctx, { session, user: owner });

    return ctx.json({ ok: true });
  });

const claimEndpoint = (input: EngineInput, authentication: AsyncLocalStorage<Authentication>) =>
  claimedSessionEndpoint(
    input,
    authentication,
    '/durable-local-session',
    'x-durable-private-claim',
    async (claim) => {
      const deviceId = await input.redeem?.(claim);

      return deviceId ? { kind: 'trusted-device', deviceId } : undefined;
    },
  );

const linkedEndpoint = (input: EngineInput, authentication: AsyncLocalStorage<Authentication>) =>
  claimedSessionEndpoint(
    input,
    authentication,
    '/durable-linked-session',
    'x-durable-linked-claim',
    async (claim) => (input.redeemLinked?.(claim) ? { kind: 'linked-claim' } : undefined),
  );

const databaseHooks = (
  input: EngineInput,
  authentication: AsyncLocalStorage<Authentication>,
): BetterAuthOptions['databaseHooks'] => ({
  user: {
    create: {
      before: async () => {
        if (!input.bootstrap || input.store.db.select().from(schema.user).limit(1).get())
          throw new APIError('FORBIDDEN');
      },
    },
  },
  session: {
    create: {
      before: async (session) => {
        const provenance = authentication.getStore();
        const { ownerId } = input;

        if (!ownerId || session.userId !== ownerId || !provenance)
          throw new APIError('UNAUTHORIZED');

        if (provenance.kind !== 'trusted-device' && !readPasswordHash(input.store, ownerId))
          throw new APIError('UNAUTHORIZED');
      },
      after: async (session) => {
        const provenance = authentication.getStore();

        if (!provenance) throw new APIError('UNAUTHORIZED');

        input.store.db
          .insert(sessionContext)
          .values({
            sessionId: session.id,
            source: provenance.kind === 'trusted-device' ? 'trusted-local' : 'password',
            deviceId: provenance.kind === 'trusted-device' ? provenance.deviceId : null,
          })
          .run();
      },
    },
  },
});

export const createAuthEngine = (input: EngineInput) => {
  const authentication = new AsyncLocalStorage<Authentication>();

  const localOwner = {
    id: 'visor-local-owner',
    endpoints: {
      localOwnerBootstrap: bootstrapEndpoint(input),
      localOwnerClaim: claimEndpoint(input, authentication),
      linkedOwnerClaim: linkedEndpoint(input, authentication),
    },
  };

  const engine = betterAuth({
    appName: 'Visor',
    baseURL: input.origin,
    basePath: '/api/auth',
    secret: input.secret,
    database: drizzleAdapter(input.store.db, { provider: 'sqlite', schema }),
    logger: { disabled: true },
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      autoSignIn: false,
      minPasswordLength: PASSWORD_MIN_LENGTH,
      maxPasswordLength: PASSWORD_MAX_LENGTH,
    },
    session: {
      expiresIn: SESSION_LIFETIME_SECONDS,
      cookieCache: { enabled: false },
      disableSessionRefresh: true,
    },
    trustedOrigins: [input.origin],
    // The HTTP boundary limits attempts using the transport address, never forwarded headers.
    rateLimit: { enabled: false },
    advanced: {
      ipAddress: { disableIpTracking: true },
      useSecureCookies: input.origin.startsWith('https:'),
      cookiePrefix: AUTH_COOKIE_PREFIX,
      defaultCookieAttributes: { httpOnly: true, sameSite: 'strict', path: '/' },
    },
    plugins: [username({ immutableUsername: true }), localOwner],
    databaseHooks: databaseHooks(input, authentication),
  });

  return {
    bootstrap: () => engine.api.localOwnerBootstrap({}),
    session: (headers: Headers) =>
      engine.api.getSession({
        headers,
        query: { disableCookieCache: true, disableRefresh: true },
      }),
    signInPassword: (headers: Headers, body: { username: string; password: string }) =>
      authentication.run({ kind: 'password' }, () =>
        engine.api.signInUsername({ headers, body, asResponse: true }),
      ),
    signOut: (headers: Headers) => engine.api.signOut({ headers, asResponse: true }),
    redeemTrustedDeviceClaim: (claim: string) =>
      engine.api.localOwnerClaim({
        headers: new Headers({ 'x-durable-private-claim': claim }),
        asResponse: true,
      }),
    redeemLinkedClaim: (claim: string) =>
      engine.api.linkedOwnerClaim({
        headers: new Headers({ 'x-durable-linked-claim': claim }),
        asResponse: true,
      }),
    setPassword: (headers: Headers, password: string) =>
      engine.api.setPassword({
        headers,
        body: { newPassword: password },
      }),
    changePassword: (headers: Headers, currentPassword: string, newPassword: string) =>
      engine.api.changePassword({
        headers,
        body: { currentPassword, newPassword, revokeOtherSessions: false },
      }),
  };
};
