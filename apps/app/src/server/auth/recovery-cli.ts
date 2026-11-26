import { isAbsolute, join } from 'node:path';
import { createInterface } from 'node:readline/promises';

import { PASSWORD_LENGTH, PasswordSchema } from '@visor/shared/auth';
import { DESKTOP_RUNTIME, PROFILE_DATABASE } from '@visor/shared/desktop-runtime';
import { and, eq, like, or } from 'drizzle-orm';

import { strictArguments } from '@/server/cli/arguments';
import { openOwnedStore, type OwnedStore, profileHeld } from '@/server/database/owned-store';
import { sharedProfilePaths } from '@/server/database/profile-paths';
import {
  account,
  passkey,
  session,
  sessionContext,
  twoFactor,
  user,
  verification,
} from '@/server/database/schema';
import { reportCommandFailure } from '@/server/logging/logging';

import { revokePasswordSessions, revokeSessionsBySource } from './local-sessions';
import { OIDC_PROVIDER_ID, readStoredOidc, writeStoredOidc } from './oidc-store';
import { readOwnerRow } from './owner-store';
import { readPasswordHash } from './passwords/password-hash';
import { passwordPrompt } from './passwords/password-prompt';
import { resetOwnerPassword } from './passwords/password-reset';

export const authRecoveryHelp = `Visor offline authentication recovery

Usage: visor auth <command> [options]

Commands:
  status                    Show owner authentication status (no secrets printed).
  reset-password            Set a new owner password interactively on a local TTY.
  reset-2fa                 Disable 2FA, clear 2FA verification rows, revoke non-local sessions.
  clear-passkeys            Delete all passkeys and revoke passkey sessions.
  disable-oidc [--unlink]   Disable OIDC SSO (and optionally unlink the bound account).
  unlock                    Clear 2FA lockout counters without disabling 2FA.
  recover [--yes]           Disable 2FA, clear passkeys, disable OIDC, and clear lockouts.

Options:
  --root PATH               Absolute private profile directory (default: ~/.config/visor).
  --unlink                  For disable-oidc: also remove the bound OIDC account link.
  --yes                     For recover: skip interactive confirmation prompt.
  --help                    Show this help text.

Stop the backend first with: visor durable stop
`;

const AUTH_COMMANDS = [
  'status',
  'reset-password',
  'reset-2fa',
  'clear-passkeys',
  'disable-oidc',
  'unlock',
  'recover',
] as const;

type AuthCommand = (typeof AUTH_COMMANDS)[number];

export class AuthRecoveryCliError extends Error {}

export type RecoveryCliDependencies = {
  log?: (message: string) => void;
  promptPassword?: (label: string) => Promise<string>;
  confirm?: (question: string) => Promise<boolean>;
  isTty?: () => boolean;
};

const isAuthCommand = (value: string | undefined): value is AuthCommand =>
  AUTH_COMMANDS.some((command) => command === value);

const INVALID_OPTION =
  'Unsupported or invalid auth recovery option. Use --help for accepted arguments.';

const UNKNOWN_OPTION = 'Unsupported auth recovery option. Use --help for accepted arguments.';
const ROOT_OPTIONS = { root: { type: 'string' } } as const;
const DISABLE_OIDC_OPTIONS = { ...ROOT_OPTIONS, unlink: { type: 'boolean' } } as const;
const RECOVER_OPTIONS = { ...ROOT_OPTIONS, yes: { type: 'boolean' } } as const;

const resolveRoot = (root: string | undefined) => {
  if (root !== undefined && !isAbsolute(root))
    throw new AuthRecoveryCliError('Profile --root path must be absolute.');

  return root ?? sharedProfilePaths().root;
};

const parseAuthArgs = (args: string[]) => {
  if (!args.length || (args.length === 1 && args[0] === '--help')) return { help: true } as const;

  const [subcommand, ...rest] = args;

  if (!isAuthCommand(subcommand)) {
    throw new AuthRecoveryCliError(
      `Unknown auth command "${subcommand ?? ''}". Use --help for accepted commands.`,
    );
  }

  if (subcommand === 'disable-oidc') {
    const { values } = strictArguments({
      args: rest,
      options: DISABLE_OIDC_OPTIONS,
      invalid: INVALID_OPTION,
      unknown: UNKNOWN_OPTION,
    });

    return {
      help: false,
      command: subcommand,
      root: resolveRoot(values.root),
      unlink: values.unlink === true,
      yes: false,
    } as const;
  }

  if (subcommand === 'recover') {
    const { values } = strictArguments({
      args: rest,
      options: RECOVER_OPTIONS,
      invalid: INVALID_OPTION,
      unknown: UNKNOWN_OPTION,
    });

    return {
      help: false,
      command: subcommand,
      root: resolveRoot(values.root),
      unlink: false,
      yes: values.yes === true,
    } as const;
  }

  const { values } = strictArguments({
    args: rest,
    options: ROOT_OPTIONS,
    invalid: INVALID_OPTION,
    unknown: UNKNOWN_OPTION,
  });

  return {
    help: false,
    command: subcommand,
    root: resolveRoot(values.root),
    unlink: false,
    yes: false,
  } as const;
};

const isLockError = (error: unknown) =>
  error instanceof Error &&
  ('code' in error ? error.code === 'ELOCKED' : error.message.includes('Lock file is already'));

const openOfflineStore = async (database: string): Promise<OwnedStore> => {
  if (await profileHeld(database).catch(() => false))
    throw new AuthRecoveryCliError('Stop the backend first with visor durable stop.');

  try {
    return await openOwnedStore({ database });
  } catch (error) {
    if (isLockError(error))
      throw new AuthRecoveryCliError('Stop the backend first with visor durable stop.');

    throw error;
  }
};

const requireOwner = (store: OwnedStore) => {
  const owner = readOwnerRow(store);

  if (!owner) throw new AuthRecoveryCliError('No owner is configured in this profile.');

  return owner;
};

const formatStatus = (store: OwnedStore, ownerId: string) => {
  const owner = requireOwner(store);

  const ownerFlags = store.db
    .select({ twoFactorEnabled: user.twoFactorEnabled })
    .from(user)
    .where(eq(user.id, ownerId))
    .get();

  const hasPassword = Boolean(readPasswordHash(store, ownerId));

  const twoFactorRow = store.db
    .select({
      verified: twoFactor.verified,
      failedVerificationCount: twoFactor.failedVerificationCount,
      lockedUntil: twoFactor.lockedUntil,
    })
    .from(twoFactor)
    .where(eq(twoFactor.userId, ownerId))
    .get();

  const passkeys = store.db
    .select({ id: passkey.id })
    .from(passkey)
    .where(eq(passkey.userId, ownerId))
    .all();

  const oidcConfig = readStoredOidc(store);

  const oidcAccount = store.db
    .select({ accountId: account.accountId })
    .from(account)
    .where(and(eq(account.userId, ownerId), eq(account.providerId, OIDC_PROVIDER_ID)))
    .get();

  const sessions = store.db
    .select({ source: sessionContext.source })
    .from(sessionContext)
    .innerJoin(session, eq(session.id, sessionContext.sessionId))
    .where(eq(session.userId, ownerId))
    .all();

  const locked =
    twoFactorRow?.lockedUntil && twoFactorRow.lockedUntil.getTime() > Date.now()
      ? `locked until ${twoFactorRow.lockedUntil.toISOString()}`
      : 'not locked';

  const oidcLine = oidcConfig
    ? `${oidcConfig.displayName} (${oidcConfig.preset}) · enabled: ${oidcConfig.enabled && Boolean(oidcAccount) ? 'yes' : 'no'} · linked: ${oidcAccount ? 'yes' : 'no'} · issuer: ${oidcConfig.issuerUrl} · clientId: ${oidcConfig.clientId}`
    : 'not configured';

  return [
    `Owner:      ${owner.name} (${owner.username ?? 'unnamed'})`,
    `Password:   ${hasPassword ? 'configured' : 'not configured'}`,
    `2FA:        ${ownerFlags?.twoFactorEnabled ? 'enabled' : 'disabled'} (${locked}, failed attempts: ${twoFactorRow?.failedVerificationCount ?? 0})`,
    `Passkeys:   ${passkeys.length}`,
    `OIDC SSO:   ${oidcLine}`,
    `Sessions:   ${sessions.length}`,
  ].join('\n');
};

const clearTwoFactor = (store: OwnedStore, ownerId: string) => {
  store.db.delete(twoFactor).where(eq(twoFactor.userId, ownerId)).run();
  store.db
    .update(user)
    .set({ twoFactorEnabled: false, updatedAt: new Date() })
    .where(eq(user.id, ownerId))
    .run();
  store.db
    .delete(verification)
    .where(
      or(like(verification.identifier, '2fa-%'), like(verification.identifier, 'trust-device-%')),
    )
    .run();
  revokePasswordSessions(store, ownerId);
};

const clearPasskeys = (store: OwnedStore, ownerId: string) => {
  store.db.delete(passkey).where(eq(passkey.userId, ownerId)).run();
  revokeSessionsBySource(store, ownerId, 'passkey');
};

const disableOidc = (store: OwnedStore, ownerId: string, unlink: boolean) => {
  const existing = readStoredOidc(store);

  if (existing) {
    writeStoredOidc(store, {
      ...existing,
      enabled: false,
      ...(unlink ? { boundEmail: null } : {}),
    });
  }

  if (unlink) {
    store.db
      .delete(account)
      .where(and(eq(account.userId, ownerId), eq(account.providerId, OIDC_PROVIDER_ID)))
      .run();
  }

  revokeSessionsBySource(store, ownerId, 'oidc');
};

const unlockTwoFactor = (store: OwnedStore, ownerId: string) => {
  store.db
    .update(twoFactor)
    .set({ failedVerificationCount: 0, lockedUntil: null })
    .where(eq(twoFactor.userId, ownerId))
    .run();
};

const confirmInteractive = async (question: string) => {
  const rl = createInterface({ input: process.stdin, output: process.stdout });

  try {
    const answer = (await rl.question(question)).trim().toLowerCase();

    return answer === 'y' || answer === 'yes';
  } finally {
    rl.close();
  }
};

const runResetPassword = async (database: string, dependencies: RecoveryCliDependencies) => {
  if (await profileHeld(database).catch(() => false))
    throw new AuthRecoveryCliError('Stop the backend first with visor durable stop.');

  const isTty = dependencies.isTty ?? (() => Boolean(process.stdin.isTTY && process.stdout.isTTY));

  if (!dependencies.promptPassword && !isTty())
    throw new AuthRecoveryCliError('A local TTY is required to reset the owner password.');

  const prompt = dependencies.promptPassword ?? passwordPrompt;
  const password = await prompt('New password (12–128 characters; not echoed): ');
  const confirmation = await prompt('Confirm password: ');

  if (password !== confirmation) throw new AuthRecoveryCliError('Passwords do not match.');

  if (!PasswordSchema.safeParse(password).success) {
    throw new AuthRecoveryCliError(`Password must be ${PASSWORD_LENGTH}.`);
  }

  try {
    await resetOwnerPassword(database, password);
  } catch (error) {
    if (isLockError(error))
      throw new AuthRecoveryCliError('Stop the backend first with visor durable stop.');

    throw error;
  }

  (dependencies.log ?? console.log)(
    'Owner password reset. Non-local sessions have been signed out.',
  );
};

const runRecover = async (
  store: OwnedStore,
  ownerId: string,
  yes: boolean,
  dependencies: RecoveryCliDependencies,
) => {
  const log = dependencies.log ?? console.log;

  if (!yes) {
    const isTty =
      dependencies.isTty ?? (() => Boolean(process.stdin.isTTY && process.stdout.isTTY));

    if (!dependencies.confirm && !isTty())
      throw new AuthRecoveryCliError('Pass --yes to run recover without an interactive TTY.');

    const confirmed = await (dependencies.confirm ?? confirmInteractive)(
      'Disable 2FA, clear passkeys, disable OIDC, and clear lockouts? [y/N]: ',
    );

    if (!confirmed) {
      log('Recovery cancelled.');

      return;
    }
  }

  store.db.transaction(() => {
    clearTwoFactor(store, ownerId);
    clearPasskeys(store, ownerId);
    disableOidc(store, ownerId, false);
  });
  log('Recovery complete: 2FA disabled, passkeys cleared, OIDC disabled, and lockouts cleared.');
};

export const runAuthRecoveryCli = async (
  args: string[],
  dependencies: RecoveryCliDependencies = {},
) => {
  const log = dependencies.log ?? console.log;
  const parsed = parseAuthArgs(args);

  if (parsed.help) {
    log(authRecoveryHelp);

    return;
  }

  const database = join(parsed.root, PROFILE_DATABASE);

  if (parsed.command === 'reset-password') {
    await runResetPassword(database, dependencies);

    return;
  }

  const store = await openOfflineStore(database);

  try {
    const owner = requireOwner(store);

    if (parsed.command === 'status') {
      log(formatStatus(store, owner.id));
    } else if (parsed.command === 'reset-2fa') {
      store.db.transaction(() => clearTwoFactor(store, owner.id));
      log('Two-factor authentication disabled and non-local sessions revoked.');
    } else if (parsed.command === 'clear-passkeys') {
      store.db.transaction(() => clearPasskeys(store, owner.id));
      log('All passkeys cleared and passkey sessions revoked.');
    } else if (parsed.command === 'disable-oidc') {
      store.db.transaction(() => disableOidc(store, owner.id, parsed.unlink));
      log(
        parsed.unlink
          ? 'OIDC disabled, bound account unlinked, and OIDC sessions revoked.'
          : 'OIDC disabled and OIDC sessions revoked.',
      );
    } else if (parsed.command === 'unlock') {
      unlockTwoFactor(store, owner.id);
      log('Two-factor lockout cleared.');
    } else if (parsed.command === 'recover') {
      await runRecover(store, owner.id, parsed.yes, dependencies);
    }
  } finally {
    await store.close();
  }
};

export const authRecoveryMain = async (args: string[]) => {
  try {
    await runAuthRecoveryCli(args);
  } catch (error) {
    if (error instanceof AuthRecoveryCliError) {
      console.error(error.message);
      process.exitCode = 1;

      return;
    }

    await reportCommandFailure(
      'auth-recovery',
      `Auth recovery command failed. Check ${DESKTOP_RUNTIME.cli} options and stop the backend first with visor durable stop.`,
      error,
    );
  }
};

if (import.meta.main) await authRecoveryMain(process.argv.slice(2));
