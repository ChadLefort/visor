import { dlopen, FFIType } from 'bun:ffi';
import { resolve } from 'node:path';

import { BUNDLE_ID } from '@visor/shared/desktop-runtime';
import * as z from 'zod';

import { runningBundle } from '@/server/runtime/app-bundle';

import type { VolatileParts } from './environment-changes';

/** Where the copy is kept: one item, which `set` replaces and `delete` removes. */
export type SecretStore = {
  get: () => Promise<string | null>;
  set: (value: string) => Promise<void>;
  delete: () => Promise<boolean>;
};

/**
 * The Keychain item. macOS lets only the program that made it read it without asking, here the Bun
 * inside Visor.app, so a new Bun gets an item of its own rather than a dialog.
 */
export const ENVIRONMENT_ITEM = {
  service: BUNDLE_ID,
  name: `login environment, Bun ${Bun.revision.slice(0, 12)}`,
};

// The owner's environment runs to a few kilobytes; a copy far past that isn't kept.
const LIMIT = 65_536;

let quiet: boolean | undefined;

// Turns off this process's Keychain dialogs, so an item macOS would ask about fails instead, as
// does a locked keychain. Every Keychain call in the process answers without a dialog after it.
const silenceKeychain = () => {
  if (quiet !== undefined) return quiet;

  try {
    const security = dlopen('/System/Library/Frameworks/Security.framework/Security', {
      SecKeychainSetUserInteractionAllowed: { args: [FFIType.bool], returns: FFIType.i32 },
    });

    try {
      quiet = security.symbols.SecKeychainSetUserInteractionAllowed(false) === 0;
    } finally {
      security.close();
    }
  } catch {
    // Without the switch a read could ask, so the Keychain isn't used at all.
    quiet = false;
  }

  return quiet;
};

/**
 * The Mac's login keychain, without dialogs, or nothing where it can't be used that way. Linux's
 * secret service can ask to unlock its keyring, so Linux reads the login shell each launch.
 */
export const keychain = (platform = process.platform): SecretStore | undefined =>
  platform === 'darwin' && silenceKeychain()
    ? {
        get: () => Bun.secrets.get(ENVIRONMENT_ITEM),
        set: (value) => Bun.secrets.set({ ...ENVIRONMENT_ITEM, value }),
        delete: () => Bun.secrets.delete(ENVIRONMENT_ITEM),
      }
    : undefined;

/** The backend's environment as it was at the last launch, and which of its parts move between runs. */
export type SavedEnvironment = { environment: NodeJS.ProcessEnv; moving: VolatileParts };

const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const Name = z.string().regex(NAME);

// Pairs rather than an object, so a name like __proto__ stays a name.
const SavedSchema = z.strictObject({
  version: z.literal(1),
  home: z.string(),
  environment: z.array(z.tuple([Name, z.string()])).max(4096),
  moving: z
    .array(z.tuple([Name, z.array(z.int().min(0).max(4096)).max(4096).nullable()]))
    .max(4096),
});

const toEnvironment = (pairs: [string, string][]) => {
  const environment: NodeJS.ProcessEnv = {};

  for (const [name, value] of pairs) {
    if (Object.hasOwn(environment, name)) return undefined;

    Object.defineProperty(environment, name, {
      value,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }

  return environment;
};

/** Why the copy wasn't used or kept: a short code, never a value. */
export type CopyProblem = {
  problem: 'unreadable' | 'invalid' | 'not saved' | 'too large';
  code?: string;
};

// Bun's own error codes, like ERR_SECRETS_INTERACTION_NOT_ALLOWED; anything else is left out.
const errorCode = (error: unknown) => {
  const code = error instanceof Error && 'code' in error ? error.code : undefined;

  return typeof code === 'string' && /^[A-Z][A-Z0-9_]{0,63}$/.test(code) ? { code } : {};
};

const parseSaved = (text: string) => {
  try {
    return SavedSchema.safeParse(JSON.parse(text));
  } catch {
    return undefined;
  }
};

/**
 * The copy from the last launch when it's for this account and this install: the same home, and
 * the same values for what Visor itself hands the backend, like where the app's tools are.
 */
export const readEnvironmentCopy = async (
  store: SecretStore,
  expected: { home: string; values: Record<string, string> },
): Promise<SavedEnvironment | CopyProblem | undefined> => {
  let text: string | null;

  try {
    text = await store.get();
  } catch (error) {
    return { problem: 'unreadable', ...errorCode(error) };
  }

  if (text === null) return undefined;

  const parsed = text.length > LIMIT ? undefined : parseSaved(text);

  if (!parsed?.success || parsed.data.home !== expected.home) return { problem: 'invalid' };

  const environment = toEnvironment(parsed.data.environment);

  const current =
    environment?.HOME === expected.home &&
    Boolean(environment.PATH) &&
    Object.entries(expected.values).every(([name, value]) => environment[name] === value);

  return environment && current
    ? { environment, moving: new Map(parsed.data.moving) }
    : { problem: 'invalid' };
};

/** Keeps `saved` for the next launch, replacing the copy there was. */
export const saveEnvironmentCopy = async (
  store: SecretStore,
  home: string,
  { environment, moving }: SavedEnvironment,
): Promise<CopyProblem | undefined> => {
  const text = JSON.stringify({
    version: 1,
    home,
    environment: Object.entries(environment).filter(
      (entry): entry is [string, string] => entry[1] !== undefined,
    ),
    moving: [...moving],
  });

  if (text.length > LIMIT) return { problem: 'too large' };

  try {
    await store.set(text);

    return undefined;
  } catch (error) {
    return { problem: 'not saved', ...errorCode(error) };
  }
};

/** Removes the copy, as signing out and restarting the backend do; a failure only leaves it there. */
export const forgetEnvironmentCopy = async (store = keychain()) => {
  try {
    return (await store?.delete()) ?? false;
  } catch {
    // Kept in a keychain this build can't change, it stays until removed in Keychain Access.
    return false;
  }
};

// Visor.app's own Bun, beside its tools: `Contents/MacOS/bun` for `Contents/Resources/app/bin`.
const bundledBun = (tools: string) => resolve(tools, '../../../MacOS/bun');

/**
 * Signing out removes the copy too, in the Mac app's own backend, which runs the Bun that made the
 * item. Anything else, like a backend from a checkout or a test an agent runs with the app's
 * environment, leaves the Keychain alone.
 */
export const forgetEnvironmentOnSignOut = (
  bundle = runningBundle(),
  executable = process.execPath,
  forget: () => Promise<boolean> = forgetEnvironmentCopy,
) => {
  if (bundle.tools && resolve(executable) === bundledBun(bundle.tools)) void forget();
};
