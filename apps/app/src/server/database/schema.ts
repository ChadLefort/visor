import { MCP_TIERS } from '@visor/shared/tools/tool-catalog';
import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

export const user = sqliteTable('durable_auth_user', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: integer('email_verified', { mode: 'boolean' }).notNull(),
  image: text('image'),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
  username: text('username').unique(),
  displayUsername: text('display_username'),
  twoFactorEnabled: integer('two_factor_enabled', { mode: 'boolean' }).default(false),
});

export const twoFactor = sqliteTable(
  'durable_auth_two_factor',
  {
    id: text('id').primaryKey(),
    secret: text('secret').notNull(),
    backupCodes: text('backup_codes').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    verified: integer('verified', { mode: 'boolean' }).notNull().default(true),
    failedVerificationCount: integer('failed_verification_count').notNull().default(0),
    lockedUntil: integer('locked_until', { mode: 'timestamp_ms' }),
  },
  (table) => [
    index('durable_two_factor_secret').on(table.secret),
    index('durable_two_factor_user').on(table.userId),
  ],
);

export const passkey = sqliteTable(
  'durable_auth_passkey',
  {
    id: text('id').primaryKey(),
    name: text('name'),
    publicKey: text('public_key').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    credentialID: text('credential_id').notNull().unique(),
    counter: integer('counter').notNull(),
    deviceType: text('device_type').notNull(),
    backedUp: integer('backed_up', { mode: 'boolean' }).notNull(),
    transports: text('transports'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }),
    aaguid: text('aaguid'),
  },
  (table) => [index('durable_passkey_user').on(table.userId)],
);

export const session = sqliteTable(
  'durable_auth_session',
  {
    id: text('id').primaryKey(),
    expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
    token: text('token').notNull().unique(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
  },
  (table) => [
    index('durable_session_user').on(table.userId),
    uniqueIndex('durable_session_id_user').on(table.id, table.userId),
  ],
);

export const account = sqliteTable(
  'durable_auth_account',
  {
    id: text('id').primaryKey(),
    accountId: text('account_id').notNull(),
    providerId: text('provider_id').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: integer('access_token_expires_at', { mode: 'timestamp_ms' }),
    refreshTokenExpiresAt: integer('refresh_token_expires_at', { mode: 'timestamp_ms' }),
    scope: text('scope'),
    password: text('password'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [index('durable_account_user').on(table.userId)],
);

export const verification = sqliteTable(
  'durable_auth_verification',
  {
    id: text('id').primaryKey(),
    identifier: text('identifier').notNull(),
    value: text('value').notNull(),
    expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [index('durable_verification_identifier').on(table.identifier)],
);

export const owner = sqliteTable(
  'durable_owner',
  {
    singleton: integer('singleton').primaryKey(),
    userId: text('user_id')
      .notNull()
      .unique()
      .references(() => user.id),
  },
  () => [check('durable_owner_singleton', sql`singleton = 1`)],
);

export const settings = sqliteTable(
  'durable_settings',
  {
    singleton: integer('singleton').primaryKey(),
    revision: integer('revision').notNull(),
    value: text('value').notNull(),
  },
  () => [check('durable_settings_singleton', sql`singleton = 1`)],
);

export const secrets = sqliteTable('durable_secret', {
  name: text('name').primaryKey(),
  value: text('value').notNull(),
});

/** The models the owner starred in a picker, as `provider/modelId`. */
export const favorites = sqliteTable('durable_model_favorite', {
  reference: text('reference').primaryKey(),
});

/**
 * Which models the pickers offer, as JSON: each narrowed provider with the model ids it offers. No
 * row means the owner hasn't chosen; a provider not named offers every model, new ones too.
 */
export const chosenModels = sqliteTable(
  'durable_model_visibility',
  {
    singleton: integer('singleton').primaryKey(),
    chosen: text('chosen').notNull(),
  },
  () => [check('durable_model_visibility_singleton', sql`singleton = 1`)],
);

/** Whose picture a commit's author email has on GitHub, found once and kept for a while. Only the email's hash is stored, never the email. */
export const gitAvatars = sqliteTable('durable_git_avatar', {
  emailHash: text('email_hash').primaryKey(),
  key: text('key'),
  checkedAt: integer('checked_at', { mode: 'timestamp_ms' }).notNull(),
});

export const deviceBinding = sqliteTable(
  'durable_local_device',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id')
      .notNull()
      .references(() => user.id),
    identity: text('identity').notNull(),
    keyHash: text('key_hash').notNull(),
    enabled: integer('enabled', { mode: 'boolean' }).notNull(),
  },
  () => [check('durable_local_device_enabled', sql`enabled IN (0, 1)`)],
);

export const sessionContext = sqliteTable(
  'durable_session_context',
  {
    sessionId: text('session_id')
      .primaryKey()
      .references(() => session.id, { onDelete: 'cascade' }),
    source: text('source', { enum: ['password', 'passkey', 'oidc', 'trusted-local'] }).notNull(),
    deviceId: text('device_id').references(() => deviceBinding.id),
    // Empty for a sign-in from before this was kept.
    loopback: integer('loopback', { mode: 'boolean' }),
  },
  () => [
    check(
      'durable_session_context_source',
      sql`source IN ('password', 'passkey', 'oidc', 'trusted-local')`,
    ),
    check(
      'durable_session_context_device',
      sql`(source = 'trusted-local' AND device_id IS NOT NULL) OR (source <> 'trusted-local' AND device_id IS NULL)`,
    ),
  ],
);

/**
 * The MCP clients the owner let in. Only the SHA-256 of a client's token is kept, and its chat is
 * made the first time it calls.
 */
export const mcpClients = sqliteTable(
  'durable_mcp_client',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull().unique(),
    tokenHash: text('token_hash').notNull().unique(),
    tier: text('tier', { enum: MCP_TIERS }).notNull(),
    conversationId: integer('conversation_id'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    lastUsedAt: integer('last_used_at', { mode: 'timestamp_ms' }),
  },
  () => [check('durable_mcp_client_tier', sql`tier IN ('read', 'act', 'automation')`)],
);

export const keptUsage = sqliteTable(
  'durable_kept_usage',
  {
    chatKey: text('chat_key').notNull(),
    day: text('day').notNull(),
    provider: text('provider').notNull(),
    model: text('model').notNull(),
    title: text('title').notNull(),
    project: text('project'),
    cost: real('cost').notNull(),
    input: integer('input').notNull(),
    output: integer('output').notNull(),
    cacheRead: integer('cache_read').notNull(),
    cacheWrite: integer('cache_write').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.chatKey, table.day, table.provider, table.model] }),
    index('durable_kept_usage_day').on(table.day),
  ],
);
