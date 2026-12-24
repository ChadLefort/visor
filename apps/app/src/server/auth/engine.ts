import { AsyncLocalStorage } from 'node:async_hooks';

import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  TRUST_DEVICE_DAYS,
} from '@visor/shared/auth/auth';
import type { AuthenticationSource } from '@visor/shared/auth/auth';
import { APIError, createAuthEndpoint } from 'better-auth/api';
import { setSessionCookie } from 'better-auth/cookies';
import { betterAuth } from 'better-auth/minimal';
import type { BetterAuthOptions } from 'better-auth/minimal';
import { twoFactor } from 'better-auth/plugins/two-factor';
import { username } from 'better-auth/plugins/username';
import { eq } from 'drizzle-orm';
import * as z from 'zod/mini';

import type { OwnedStore } from '~/server/database/owned-store';
import * as schema from '~/server/database/schema';
import { sessionContext } from '~/server/database/schema';

import { baseAuthOptions } from './engine-options';
import type { MobileClaim } from './mobile-sign-in';
import { readPasswordHash } from './passwords/password-hash';
import { SHORT_SESSION_LIFETIME_SECONDS } from './policy';
import type { LocalOwnerName } from './policy';
import { cameOverNetwork, claimHeaders } from './request-policy';

export type Authentication =
  | { kind: 'password' }
  | { kind: 'passkey' }
  | { kind: 'oidc' }
  | { kind: 'trusted-device'; deviceId: string }
  | { kind: 'linked-claim' };

type EngineInput = {
  store: OwnedStore;
  origin: string;
  secret: string;
  ownerId?: string;
  bootstrap?: LocalOwnerName & { email?: string };
  redeem?: (claim: string) => Promise<string | null>;
  redeemLinked?: (claim: string) => boolean;
  redeemMobile?: (claim: string, codeVerifier: string) => MobileClaim['source'] | null;
};

const SESSION_SOURCES = {
  password: 'password',
  passkey: 'passkey',
  oidc: 'oidc',
  'trusted-device': 'trusted-local',
  'linked-claim': 'password',
} as const satisfies Record<Authentication['kind'], AuthenticationSource>;

const bootstrapEndpoint = (input: EngineInput) =>
  createAuthEndpoint('/durable-local-bootstrap', { method: 'POST' }, async (ctx) => {
    if (!input.bootstrap || input.store.db.select().from(schema.user).limit(1).get()) {
      throw new APIError('FORBIDDEN');
    }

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

const claimedSessionEndpoint = (
  input: EngineInput,
  authentication: AsyncLocalStorage<Authentication>,
  path: string,
  redeem: (headers: Headers | undefined) => Promise<Authentication | undefined>,
) =>
  createAuthEndpoint(path, { method: 'POST' }, async (ctx) => {
    const claimed = await redeem(ctx.headers);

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

const localOwnerPlugin = (
  input: EngineInput,
  authentication: AsyncLocalStorage<Authentication>,
) => ({
  id: 'visor-local-owner',
  endpoints: {
    localOwnerBootstrap: bootstrapEndpoint(input),
    localOwnerClaim: claimedSessionEndpoint(
      input,
      authentication,
      '/durable-local-session',
      async (headers) => {
        const deviceId = await input.redeem?.(headers?.get('x-durable-private-claim') ?? '');

        return deviceId ? { kind: 'trusted-device', deviceId } : undefined;
      },
    ),
    linkedOwnerClaim: claimedSessionEndpoint(
      input,
      authentication,
      '/durable-linked-session',
      async (headers) =>
        input.redeemLinked?.(headers?.get('x-durable-linked-claim') ?? '')
          ? { kind: 'linked-claim' }
          : undefined,
    ),
    mobileOwnerClaim: claimedSessionEndpoint(
      input,
      authentication,
      '/durable-mobile-session',
      async (headers) => {
        const claim = headers?.get('x-durable-mobile-claim') ?? '';
        const verifier = headers?.get('x-durable-mobile-verifier') ?? '';

        const source = input.redeemMobile?.(claim, verifier);

        return source ? { kind: source } : undefined;
      },
    ),
  },
});

const assertSessionAllowed = (
  input: EngineInput,
  userId: string,
  provenance: Authentication | undefined,
) => {
  const { ownerId } = input;

  if (!ownerId || userId !== ownerId || !provenance) throw new APIError('UNAUTHORIZED');

  if (
    (provenance.kind === 'password' || provenance.kind === 'linked-claim') &&
    !readPasswordHash(input.store, ownerId)
  ) {
    throw new APIError('UNAUTHORIZED');
  }

  if (provenance.kind !== 'linked-claim') return;

  const ownerRow = input.store.db
    .select({ twoFactorEnabled: schema.user.twoFactorEnabled })
    .from(schema.user)
    .where(eq(schema.user.id, ownerId))
    .get();

  if (ownerRow?.twoFactorEnabled) throw new APIError('UNAUTHORIZED');
};

type SessionBeforeHook = NonNullable<
  NonNullable<NonNullable<BetterAuthOptions['databaseHooks']>['session']>['create']
>['before'];

const RememberedSchema = z.object({ rememberMe: z.literal(true) });

const beforeSessionCreate =
  (input: EngineInput, authentication: AsyncLocalStorage<Authentication>): SessionBeforeHook =>
  async (session, ctx) => {
    assertSessionAllowed(input, session.userId, authentication.getStore());

    const remembered = RememberedSchema.safeParse(ctx?.body).success;

    // Better Auth's 2FA enable/disable rotation calls createSession(id, false), which resets
    // DB expiry to 30d even when the signed dont_remember cookie is present; cap it to 24h.
    if (
      ctx &&
      !remembered &&
      (await ctx.getSignedCookie(
        ctx.context.authCookies.dontRememberToken.name,
        ctx.context.secret,
      ))
    ) {
      const shortExpiry = new Date(Date.now() + SHORT_SESSION_LIFETIME_SECONDS * 1000);

      if (session.expiresAt > shortExpiry) {
        return { data: { ...session, expiresAt: shortExpiry } };
      }
    }
  };

const databaseHooks = (
  input: EngineInput,
  authentication: AsyncLocalStorage<Authentication>,
): BetterAuthOptions['databaseHooks'] => ({
  user: {
    create: {
      before: async () => {
        if (!input.bootstrap || input.store.db.select().from(schema.user).limit(1).get()) {
          throw new APIError('FORBIDDEN');
        }
      },
    },
  },
  session: {
    create: {
      before: beforeSessionCreate(input, authentication),
      after: async (session, ctx) => {
        const provenance = authentication.getStore();

        if (!provenance) throw new APIError('UNAUTHORIZED');

        input.store.db
          .insert(sessionContext)
          .values({
            sessionId: session.id,
            source: SESSION_SOURCES[provenance.kind],
            deviceId: provenance.kind === 'trusted-device' ? provenance.deviceId : null,
            loopback: !cameOverNetwork(ctx?.headers ?? new Headers()),
          })
          .run();
      },
    },
  },
});

const buildPrimaryAuth = (input: EngineInput, authentication: AsyncLocalStorage<Authentication>) =>
  betterAuth({
    ...baseAuthOptions(input),
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      autoSignIn: false,
      minPasswordLength: PASSWORD_MIN_LENGTH,
      maxPasswordLength: PASSWORD_MAX_LENGTH,
    },
    plugins: [
      username({ immutableUsername: true }),
      twoFactor({ issuer: 'Visor', trustDeviceMaxAge: TRUST_DEVICE_DAYS * 86_400 }),
      localOwnerPlugin(input, authentication),
    ],
    databaseHooks: databaseHooks(input, authentication),
  });

const twoFactorEngineApi = (
  engine: ReturnType<typeof buildPrimaryAuth>,
  authentication: AsyncLocalStorage<Authentication>,
) => ({
  enableTwoFactor: (headers: Headers, password: string, provenance: Authentication) =>
    authentication.run(provenance, () =>
      engine.api.enableTwoFactor({
        headers,
        body: { password, issuer: 'Visor' },
        asResponse: true,
      }),
    ),
  verifyTOTP: (
    headers: Headers,
    body: { code: string; trustDevice?: boolean },
    provenance: Authentication,
  ) =>
    authentication.run(provenance, () =>
      engine.api.verifyTOTP({ headers, body, asResponse: true }),
    ),
  verifyBackupCode: (
    headers: Headers,
    body: { code: string; trustDevice?: boolean },
    provenance: Authentication,
  ) =>
    authentication.run(provenance, () =>
      engine.api.verifyBackupCode({ headers, body, asResponse: true }),
    ),
  disableTwoFactor: (headers: Headers, password: string, provenance: Authentication) =>
    authentication.run(provenance, () =>
      engine.api.disableTwoFactor({ headers, body: { password }, asResponse: true }),
    ),
  generateBackupCodes: (headers: Headers, password: string) =>
    engine.api.generateBackupCodes({ headers, body: { password }, asResponse: true }),
});

export const createAuthEngine = (input: EngineInput) => {
  const authentication = new AsyncLocalStorage<Authentication>();
  const engine = buildPrimaryAuth(input, authentication);

  return {
    ...twoFactorEngineApi(engine, authentication),
    bootstrap: () => engine.api.localOwnerBootstrap({}),
    session: (headers: Headers) =>
      engine.api.getSession({
        headers,
        query: { disableCookieCache: true, disableRefresh: true },
      }),
    signInPassword: (
      headers: Headers,
      body: { username: string; password: string; rememberMe?: boolean },
    ) =>
      authentication.run({ kind: 'password' }, () =>
        engine.api.signInUsername({
          headers,
          body: {
            username: body.username,
            password: body.password,
            rememberMe: body.rememberMe ?? true,
          },
          asResponse: true,
        }),
      ),
    signOut: (headers: Headers) => engine.api.signOut({ headers, asResponse: true }),
    redeemTrustedDeviceClaim: (claim: string) =>
      engine.api.localOwnerClaim({
        headers: new Headers({ 'x-durable-private-claim': claim }),
        asResponse: true,
      }),
    redeemLinkedClaim: (headers: Headers, claim: string) =>
      engine.api.linkedOwnerClaim({
        headers: claimHeaders(headers, { 'x-durable-linked-claim': claim }),
        asResponse: true,
      }),
    redeemMobileClaim: (headers: Headers, claim: string, codeVerifier: string) =>
      engine.api.mobileOwnerClaim({
        headers: claimHeaders(headers, {
          'x-durable-mobile-claim': claim,
          'x-durable-mobile-verifier': codeVerifier,
        }),
        asResponse: true,
      }),
    setPassword: (headers: Headers, password: string) =>
      engine.api.setPassword({ headers, body: { newPassword: password } }),
    changePassword: (headers: Headers, currentPassword: string, newPassword: string) =>
      engine.api.changePassword({
        headers,
        body: { currentPassword, newPassword, revokeOtherSessions: false },
      }),
  };
};
