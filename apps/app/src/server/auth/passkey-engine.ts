import { AsyncLocalStorage } from 'node:async_hooks';

import { isPasskeyOriginSupported } from '@visor/shared/auth/auth';
import type { PasskeySummary } from '@visor/shared/auth/auth';
import { parseRequest, RequestError } from '@visor/shared/responses';
import { APIError } from 'better-auth/api';
import { betterAuth } from 'better-auth/minimal';
import type { BetterAuthOptions } from 'better-auth/minimal';
import { and, desc, eq } from 'drizzle-orm';
import * as z from 'zod/mini';

import type { OwnedStore } from '~/server/database/owned-store';
import {
  passkey as passkeyTable,
  session as sessionTable,
  sessionContext,
} from '~/server/database/schema';

import { applyRememberMeHook } from './cookie-utils';
import { baseAuthOptions } from './engine-options';
import { revokeSessionsBySource } from './local-sessions';
import { SHORT_SESSION_LIFETIME_SECONDS } from './policy';
import { cameOverNetwork } from './request-policy';

export const PASSKEY_ORIGIN_UNSUPPORTED =
  'Passkeys require localhost or a domain name, not an IP address.';

const CreatedPasskeySchema = z.object({
  id: z.string(),
  name: z.nullish(z.string()),
  deviceType: z.string(),
  backedUp: z.boolean(),
  createdAt: z.nullish(z.union([z.string(), z.number()])),
});

const AssertionSchema = z.looseObject({
  id: z.string(),
  rawId: z.string(),
  response: z.looseObject({
    clientDataJSON: z.string(),
    authenticatorData: z.string(),
    signature: z.string(),
    userHandle: z.optional(z.string()),
  }),
  authenticatorAttachment: z.optional(z.enum(['cross-platform', 'platform'])),
  clientExtensionResults: z.looseObject({}),
  type: z.literal('public-key'),
});

type PasskeyAuthContext = {
  rememberMe: boolean;
  createdSessionId?: string;
};

type PasskeyEngineInput = {
  store: OwnedStore;
  origin: string;
  secret: string;
  ownerId: string;
};

const toPasskeySummary = (row: {
  id: string;
  name?: string | null;
  deviceType: string;
  backedUp: boolean;
  createdAt?: Date | string | number | null;
}): PasskeySummary => {
  const timestamp =
    row.createdAt instanceof Date
      ? row.createdAt.getTime()
      : typeof row.createdAt === 'number'
        ? row.createdAt
        : typeof row.createdAt === 'string'
          ? Date.parse(row.createdAt)
          : null;

  return {
    id: row.id,
    name: row.name ?? null,
    deviceType: row.deviceType,
    backedUp: Boolean(row.backedUp),
    createdAt: timestamp !== null && Number.isFinite(timestamp) ? timestamp : null,
  };
};

const listPasskeys = (store: OwnedStore, ownerId: string): PasskeySummary[] =>
  store.db
    .select()
    .from(passkeyTable)
    .where(eq(passkeyTable.userId, ownerId))
    .orderBy(desc(passkeyTable.createdAt))
    .all()
    .map(toPasskeySummary);

const renamePasskey = (
  store: OwnedStore,
  ownerId: string,
  id: string,
  name: string,
): PasskeySummary | null => {
  const updated = store.db
    .update(passkeyTable)
    .set({ name })
    .where(and(eq(passkeyTable.id, id), eq(passkeyTable.userId, ownerId)))
    .returning()
    .get();

  return updated ? toPasskeySummary(updated) : null;
};

const deletePasskey = (
  store: OwnedStore,
  ownerId: string,
  id: string,
  currentSessionId?: string,
): boolean => {
  const deleted =
    store.db
      .delete(passkeyTable)
      .where(and(eq(passkeyTable.id, id), eq(passkeyTable.userId, ownerId)))
      .returning({ id: passkeyTable.id })
      .all().length > 0;

  if (deleted) revokeSessionsBySource(store, ownerId, 'passkey', currentSessionId);

  return deleted;
};

const passkeyDatabaseHooks = (
  input: PasskeyEngineInput,
  context: AsyncLocalStorage<PasskeyAuthContext>,
): BetterAuthOptions['databaseHooks'] => ({
  user: {
    create: {
      before: async () => {
        throw new APIError('FORBIDDEN');
      },
    },
  },
  session: {
    create: {
      before: async (session) => {
        const state = context.getStore();

        if (!state || session.userId !== input.ownerId) throw new APIError('UNAUTHORIZED');

        if (!state.rememberMe) {
          return {
            data: {
              ...session,
              expiresAt: new Date(Date.now() + SHORT_SESSION_LIFETIME_SECONDS * 1000),
            },
          };
        }
      },
      after: async (session, ctx) => {
        const state = context.getStore();

        if (!state) throw new APIError('UNAUTHORIZED');

        state.createdSessionId = session.id;
        input.store.db
          .insert(sessionContext)
          .values({
            sessionId: session.id,
            source: 'passkey',
            deviceId: null,
            loopback: !cameOverNetwork(ctx?.headers ?? new Headers()),
          })
          .run();
      },
    },
  },
});

const buildPasskeyAuth = async (
  input: PasskeyEngineInput,
  webAuthnOrigin: string,
  context: AsyncLocalStorage<PasskeyAuthContext>,
) => {
  if (!isPasskeyOriginSupported(webAuthnOrigin)) {
    throw new RequestError('invalid-request', PASSKEY_ORIGIN_UNSUPPORTED);
  }

  // Dynamically loaded on first passkey request so startup RSS and cold boot stay untouched.
  const { passkey } = await import('@better-auth/passkey');
  const rpID = new URL(webAuthnOrigin).hostname;

  return betterAuth({
    ...baseAuthOptions(input, { freshAge: 0 }),
    trustedOrigins: [...new Set([input.origin, webAuthnOrigin])],
    plugins: [
      passkey({
        rpID,
        rpName: 'Visor',
        origin: webAuthnOrigin,
        authenticatorSelection: { userVerification: 'required' },
        advanced: { webAuthnChallengeCookie: 'passkey_challenge' },
      }),
    ],
    hooks: {
      after: applyRememberMeHook(() => context.getStore()?.rememberMe),
    },
    databaseHooks: passkeyDatabaseHooks(input, context),
  });
};

type BuiltPasskeyEngine = Awaited<ReturnType<typeof buildPasskeyAuth>>;

const verifyPasskeyRegistration = async (
  engine: BuiltPasskeyEngine,
  headers: Headers,
  body: { response: unknown; name?: string },
) => {
  const response = await engine.api.verifyPasskeyRegistration({
    headers,
    body: { response: body.response, ...(body.name ? { name: body.name } : {}) },
    asResponse: true,
  });

  if (!response.ok) return { response };

  const created = CreatedPasskeySchema.safeParse(await response.json());

  return { response, passkey: created.success ? toPasskeySummary(created.data) : undefined };
};

const verifyPasskeyAuthentication = (
  engine: BuiltPasskeyEngine,
  context: AsyncLocalStorage<PasskeyAuthContext>,
  headers: Headers,
  assertion: Record<string, unknown>,
  state: PasskeyAuthContext,
) => {
  const response = parseRequest(AssertionSchema, assertion, 'Provide a valid passkey assertion.');

  return context.run(state, () =>
    engine.api.verifyPasskeyAuthentication({
      headers,
      body: { response },
      asResponse: true,
    }),
  );
};

const verifyPasskeyForPhone = async (
  input: PasskeyEngineInput,
  engine: BuiltPasskeyEngine,
  context: AsyncLocalStorage<PasskeyAuthContext>,
  headers: Headers,
  assertion: Record<string, unknown>,
) => {
  const state: PasskeyAuthContext = { rememberMe: true };
  const response = await verifyPasskeyAuthentication(engine, context, headers, assertion, state);
  const { createdSessionId } = state;

  if (createdSessionId) {
    input.store.db.delete(sessionTable).where(eq(sessionTable.id, createdSessionId)).run();
  }

  return { response, signedIn: response.ok && Boolean(createdSessionId) };
};

export const createPasskeyEngine = (input: PasskeyEngineInput) => {
  const context = new AsyncLocalStorage<PasskeyAuthContext>();
  const engines = new Map<string, ReturnType<typeof buildPasskeyAuth>>();

  const getEngine = (webAuthnOrigin = input.origin) => {
    const existing = engines.get(webAuthnOrigin);

    if (existing) return existing;

    const created = buildPasskeyAuth(input, webAuthnOrigin, context).catch((error: unknown) => {
      if (engines.get(webAuthnOrigin) === created) engines.delete(webAuthnOrigin);

      throw error;
    });

    engines.set(webAuthnOrigin, created);

    return created;
  };

  return {
    list: () => listPasskeys(input.store, input.ownerId),
    rename: (id: string, name: string) => renamePasskey(input.store, input.ownerId, id, name),
    remove: (id: string, currentSessionId?: string) =>
      deletePasskey(input.store, input.ownerId, id, currentSessionId),
    registerOptions: async (headers: Headers, name?: string, origin?: string) =>
      (await getEngine(origin)).api.generatePasskeyRegistrationOptions({
        headers,
        query: name ? { name } : undefined,
        asResponse: true,
      }),
    verifyRegistration: async (
      headers: Headers,
      body: { response: unknown; name?: string; origin?: string },
    ) => verifyPasskeyRegistration(await getEngine(body.origin), headers, body),
    authenticateOptions: async (headers: Headers, origin?: string) =>
      (await getEngine(origin)).api.generatePasskeyAuthenticationOptions({
        headers,
        asResponse: true,
      }),
    verifyAuthentication: async (
      headers: Headers,
      body: { response: Record<string, unknown>; rememberMe?: boolean; origin?: string },
    ) =>
      verifyPasskeyAuthentication(await getEngine(body.origin), context, headers, body.response, {
        rememberMe: body.rememberMe ?? true,
      }),
    verifyForPhone: async (
      headers: Headers,
      body: { response: Record<string, unknown>; origin?: string },
    ) =>
      verifyPasskeyForPhone(input, await getEngine(body.origin), context, headers, body.response),
  };
};

export type PasskeyEngine = ReturnType<typeof createPasskeyEngine>;
