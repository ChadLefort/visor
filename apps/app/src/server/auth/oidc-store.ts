import { getLogger } from '@logtape/logtape';
import { EMPTY_OIDC_STATUS, oidcPreset, OidcPresetIdSchema } from '@visor/shared/oidc';
import type { OidcConfigInput, OidcPublicMethod, OidcStatus } from '@visor/shared/oidc';
import { and, eq } from 'drizzle-orm';
import * as z from 'zod/mini';

import type { OwnedStore } from '~/server/database/owned-store';
import { account, secrets } from '~/server/database/schema';

import { revokeSessionsBySource } from './local-sessions';

export const OIDC_SECRET_KEY = 'auth.oidc';
export const OIDC_PROVIDER_ID = 'oidc';

const logger = getLogger(['visor', 'auth', 'oidc-store']);

const StoredOidcSchema = z.object({
  preset: OidcPresetIdSchema,
  displayName: z.string(),
  issuerUrl: z.string(),
  clientId: z.string(),
  clientSecret: z.optional(z.string()),
  scopes: z.array(z.string()),
  enabled: z.boolean(),
  boundEmail: z.optional(z.nullable(z.string())),
});

export type StoredOidcConfig = z.infer<typeof StoredOidcSchema>;

const normalizeIssuer = (url: string) => url.trim().replace(/\/+$/, '');

export const readStoredOidc = (store: Pick<OwnedStore, 'db'>): StoredOidcConfig | null => {
  const row = store.db
    .select({ value: secrets.value })
    .from(secrets)
    .where(eq(secrets.name, OIDC_SECRET_KEY))
    .get();

  if (!row) return null;

  try {
    const parsed = StoredOidcSchema.safeParse(JSON.parse(row.value));

    if (!parsed.success) {
      logger.warn('Stored OIDC configuration failed schema validation.');

      return null;
    }

    return parsed.data;
  } catch (error) {
    logger.warn('Stored OIDC configuration contains invalid JSON.', { error });

    return null;
  }
};

export const writeStoredOidc = (store: Pick<OwnedStore, 'db'>, config: StoredOidcConfig) => {
  const value = JSON.stringify(config);

  store.db
    .insert(secrets)
    .values({ name: OIDC_SECRET_KEY, value })
    .onConflictDoUpdate({ target: secrets.name, set: { value } })
    .run();
};

const readLinkedAccount = (store: Pick<OwnedStore, 'db'>, ownerId: string) =>
  store.db
    .select({ id: account.id, accountId: account.accountId, createdAt: account.createdAt })
    .from(account)
    .where(and(eq(account.userId, ownerId), eq(account.providerId, OIDC_PROVIDER_ID)))
    .get();

const deleteLinkedAccount = (store: Pick<OwnedStore, 'db'>, ownerId: string) => {
  store.db
    .delete(account)
    .where(and(eq(account.userId, ownerId), eq(account.providerId, OIDC_PROVIDER_ID)))
    .run();
};

const readOidcStatus = (store: OwnedStore, ownerId: string): OidcStatus => {
  const config = readStoredOidc(store);

  if (!config) return EMPTY_OIDC_STATUS;

  const linkedAccount = readLinkedAccount(store, ownerId);
  const linked = Boolean(linkedAccount);

  return {
    configured: true,
    enabled: config.enabled && linked,
    linked,
    preset: config.preset,
    displayName: config.displayName,
    issuerUrl: config.issuerUrl,
    clientId: config.clientId,
    hasClientSecret: Boolean(config.clientSecret),
    scopes: config.scopes,
    boundEmail: linked ? (config.boundEmail ?? null) : null,
    boundSubject: linkedAccount?.accountId ?? null,
    boundAt: linkedAccount ? linkedAccount.createdAt.getTime() : null,
  };
};

const saveOidcConfig = (store: OwnedStore, ownerId: string, input: OidcConfigInput): OidcStatus => {
  const existing = readStoredOidc(store);
  const preset = oidcPreset(input.preset);
  const issuerUrl = input.issuerUrl.trim();
  const clientId = input.clientId.trim();

  const identityChanged =
    existing !== null &&
    (normalizeIssuer(existing.issuerUrl) !== normalizeIssuer(issuerUrl) ||
      existing.clientId !== clientId ||
      oidcPreset(existing.preset).protocol !== preset.protocol);

  if (identityChanged) {
    deleteLinkedAccount(store, ownerId);
    revokeSessionsBySource(store, ownerId, 'oidc');
  }

  const linked = !identityChanged && Boolean(readLinkedAccount(store, ownerId));

  const clientSecret = input.clearClientSecret
    ? undefined
    : input.clientSecret && input.clientSecret.length > 0
      ? input.clientSecret
      : existing?.clientSecret;

  const scopes = input.scopes && input.scopes.length > 0 ? input.scopes : [...preset.defaultScopes];

  const enabled = identityChanged
    ? false
    : linked && (input.enabled !== undefined ? input.enabled : (existing?.enabled ?? false));

  writeStoredOidc(store, {
    preset: input.preset,
    displayName: input.displayName.trim(),
    issuerUrl,
    clientId,
    ...(clientSecret ? { clientSecret } : {}),
    scopes,
    enabled,
    boundEmail: identityChanged ? null : (existing?.boundEmail ?? null),
  });

  if (!enabled) revokeSessionsBySource(store, ownerId, 'oidc');

  return readOidcStatus(store, ownerId);
};

const toPublicOidcMethod = (current: OidcStatus): OidcPublicMethod | null => {
  if (!current.configured || !current.enabled || !current.linked) return null;

  const preset = oidcPreset(current.preset);

  return {
    preset: current.preset,
    displayName: current.displayName,
    color: preset.color,
    ink: preset.ink,
  };
};

const recordOidcLinked = (store: OwnedStore, boundEmail?: string | null) => {
  const existing = readStoredOidc(store);

  if (!existing) return false;

  writeStoredOidc(store, {
    ...existing,
    enabled: true,
    boundEmail: boundEmail ?? existing.boundEmail ?? null,
  });

  return true;
};

const unlinkOidcAccount = (store: OwnedStore, ownerId: string) => {
  deleteLinkedAccount(store, ownerId);
  revokeSessionsBySource(store, ownerId, 'oidc');

  const existing = readStoredOidc(store);

  if (existing) writeStoredOidc(store, { ...existing, enabled: false, boundEmail: null });
};

const removeOidcConfig = (store: OwnedStore, ownerId: string) => {
  deleteLinkedAccount(store, ownerId);
  revokeSessionsBySource(store, ownerId, 'oidc');
  store.db.delete(secrets).where(eq(secrets.name, OIDC_SECRET_KEY)).run();
};

export const createOidcStore = (store: OwnedStore, ownerId: string) => {
  let revision = 0;
  const status = () => readOidcStatus(store, ownerId);

  return {
    revision: () => revision,
    read: () => readStoredOidc(store),
    status,
    publicMethod: () => toPublicOidcMethod(status()),
    isLinked: () => Boolean(readLinkedAccount(store, ownerId)),
    deleteLinkedAccount: () => deleteLinkedAccount(store, ownerId),
    save: (input: OidcConfigInput) => {
      const next = saveOidcConfig(store, ownerId, input);

      revision += 1;

      return next;
    },
    recordLinked: (boundEmail?: string | null) => {
      if (recordOidcLinked(store, boundEmail)) revision += 1;

      return status();
    },
    unlink: () => {
      unlinkOidcAccount(store, ownerId);
      revision += 1;

      return status();
    },
    remove: () => {
      removeOidcConfig(store, ownerId);
      revision += 1;

      return EMPTY_OIDC_STATUS;
    },
  };
};

export type OidcStore = ReturnType<typeof createOidcStore>;
