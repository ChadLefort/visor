import { AsyncLocalStorage } from 'node:async_hooks';

import type { PasskeySummary } from '@visor/shared/auth';
import { APIError } from 'better-auth/api';
import { betterAuth } from 'better-auth/minimal';
import { and, desc, eq } from 'drizzle-orm';

import type { OwnedStore } from '@/server/database/owned-store';
import { passkey as passkeyTable, sessionContext } from '@/server/database/schema';

import { shortenSessionResponse } from './cookie-utils';
import { baseAuthOptions } from './engine-options';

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

const deletePasskey = (store: OwnedStore, ownerId: string, id: string): boolean =>
  store.db
    .delete(passkeyTable)
    .where(and(eq(passkeyTable.id, id), eq(passkeyTable.userId, ownerId)))
    .returning({ id: passkeyTable.id })
    .all().length > 0;

const buildPasskeyAuth = async (
  input: PasskeyEngineInput,
  context: AsyncLocalStorage<PasskeyAuthContext>,
) => {
  // Dynamically loaded on first passkey request so startup RSS and cold boot stay untouched.
  const { passkey } = await import('@better-auth/passkey');
  const rpID = new URL(input.origin).hostname;

  return betterAuth({
    ...baseAuthOptions(input, { freshAge: 0 }),
    plugins: [
      passkey({
        rpID,
        rpName: 'Visor',
        origin: input.origin,
        advanced: { webAuthnChallengeCookie: 'passkey_challenge' },
      }),
    ],
    databaseHooks: {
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
            if (!context.getStore() || session.userId !== input.ownerId)
              throw new APIError('UNAUTHORIZED');
          },
          after: async (session) => {
            const store = context.getStore();

            if (!store) throw new APIError('UNAUTHORIZED');

            store.createdSessionId = session.id;
            input.store.db
              .insert(sessionContext)
              .values({ sessionId: session.id, source: 'passkey', deviceId: null })
              .run();
          },
        },
      },
    },
  });
};

export const createPasskeyEngine = (input: PasskeyEngineInput) => {
  const context = new AsyncLocalStorage<PasskeyAuthContext>();
  let enginePromise: ReturnType<typeof buildPasskeyAuth> | undefined;

  const getEngine = () => (enginePromise ??= buildPasskeyAuth(input, context));

  return {
    list: () => listPasskeys(input.store, input.ownerId),
    rename: (id: string, name: string) => renamePasskey(input.store, input.ownerId, id, name),
    remove: (id: string) => deletePasskey(input.store, input.ownerId, id),
    registerOptions: async (headers: Headers, name?: string) =>
      (await getEngine()).api.generatePasskeyRegistrationOptions({
        headers,
        query: name ? { name } : undefined,
        asResponse: true,
      }),
    verifyRegistration: async (headers: Headers, body: { response: unknown; name?: string }) => {
      const response = await (
        await getEngine()
      ).api.verifyPasskeyRegistration({
        headers,
        body: { response: body.response, ...(body.name ? { name: body.name } : {}) },
        asResponse: true,
      });

      if (!response.ok) return { response };

      const created = (await response.json()) as Parameters<typeof toPasskeySummary>[0];

      return { response, passkey: toPasskeySummary(created) };
    },
    authenticateOptions: async (headers: Headers) =>
      (await getEngine()).api.generatePasskeyAuthenticationOptions({ headers, asResponse: true }),
    verifyAuthentication: async (
      headers: Headers,
      body: { response: Record<string, unknown>; rememberMe?: boolean },
    ) => {
      const engine = await getEngine();
      const rememberMe = body.rememberMe ?? true;
      const state: PasskeyAuthContext = { rememberMe };

      type AuthVerifyBody = NonNullable<
        Parameters<typeof engine.api.verifyPasskeyAuthentication>[0]
      >['body'];

      const response = await context.run(state, () =>
        engine.api.verifyPasskeyAuthentication({
          headers,
          body: { response: body.response as unknown as AuthVerifyBody['response'] },
          asResponse: true,
        }),
      );

      if (!response.ok || rememberMe || !state.createdSessionId) return response;

      return shortenSessionResponse(input.store, state.createdSessionId, response);
    },
  };
};

export type PasskeyEngine = ReturnType<typeof createPasskeyEngine>;
