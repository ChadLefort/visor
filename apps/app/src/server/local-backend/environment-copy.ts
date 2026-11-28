import { dlopen, FFIType } from 'bun:ffi';
import { resolve } from 'node:path';

import { getLogger } from '@logtape/logtape';
import { BUNDLE_ID } from '@visor/shared/desktop-runtime';
import * as z from 'zod';

import { runningBundle } from '~/server/runtime/app-bundle';

import type { VolatileParts } from './environment-changes';

const logger = getLogger(['visor', 'backend', 'environment']);

/** Where the copy is kept: one item, which `set` replaces. */
export type SecretStore = {
  get: () => Promise<string | null>;
  set: (value: string) => Promise<void>;
};

/**
 * The Keychain item. Bun's `Bun.secrets` adds it with macOS's default access: the program that
 * made it, Visor's bundled Bun as its code signature names it, reads it without a dialog. Visor
 * ships the Bun that built it byte for byte, so that signature is also the owner's own Bun of the
 * same build (and, for a release Bun signs, any Bun its makers signed), and whatever runs under it.
 * Where the owner's profile asks before handing over a secret, like `op read` behind Touch ID, the
 * copy holds the answer, which that Bun reads without asking; Settings, Background turns the copy
 * off for an owner who relies on that prompt. A sandboxed agent can't reach the Keychain at all. The name carries Bun's build, so a new Bun gets
 * an item of its own rather than a dialog.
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
      }
    : undefined;

/** The backend's environment as it was at the last launch, and which of its parts move between runs. */
export type SavedEnvironment = { environment: NodeJS.ProcessEnv; moving: VolatileParts };

const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const Name = z.string().regex(NAME);
// The shell parser splits on NUL, so a value with one never came from it.
const Value = z.string().refine((value) => !value.includes('\0'));

// Pairs rather than an object, so a name like __proto__ stays a name.
const SavedSchema = z.strictObject({
  version: z.literal(1),
  home: z.string(),
  environment: z.array(z.tuple([Name, Value])).max(4096),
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
 * What forgetting leaves: no environment, only a mark that a launch reading the shell at the time
 * finds, so it doesn't put back a copy the owner just signed out of or stopped.
 */
export const FORGOTTEN = '{"version":1,"forgotten":true}';

const ANSWER_MS = 2000;

// A Keychain call that hasn't answered by then counts as one that refused, so a stalled securityd
// can hold up neither a launch nor a stop.
const inTime = async <T>(call: Promise<T>, timeoutMs = ANSWER_MS) => {
  let timer: ReturnType<typeof setTimeout> | undefined;

  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(Object.assign(new Error('No answer'), { code: 'TIMED_OUT' })),
      timeoutMs,
    );
  });

  try {
    return await Promise.race([call, late]);
  } finally {
    clearTimeout(timer);
  }
};

/** The item as it is now, as text, which a save later checks is still there. */
export type CopyRead = { text: string | null | undefined; result?: SavedEnvironment | CopyProblem };

/**
 * The copy from the last launch when it's for this account and this install: the same home, and
 * the same values for what Visor itself hands the backend, like where the app's tools are.
 */
export const readEnvironmentCopy = async (
  store: SecretStore,
  expected: { home: string; values: Record<string, string> },
  timeoutMs = ANSWER_MS,
): Promise<CopyRead> => {
  let text: string | null;

  try {
    text = await inTime(store.get(), timeoutMs);
  } catch (error) {
    return { text: undefined, result: { problem: 'unreadable', ...errorCode(error) } };
  }

  if (text === null || text === FORGOTTEN) return { text };

  const parsed = text.length > LIMIT ? undefined : parseSaved(text);

  if (!parsed?.success || parsed.data.home !== expected.home)
    return { text, result: { problem: 'invalid' } };

  const environment = toEnvironment(parsed.data.environment);

  const current =
    environment?.HOME === expected.home &&
    Boolean(environment.PATH) &&
    Object.entries(expected.values).every(([name, value]) => environment[name] === value);

  return {
    text,
    result:
      environment && current
        ? { environment, moving: new Map(parsed.data.moving) }
        : { problem: 'invalid' },
  };
};

/**
 * Keeps `saved` for the next launch in place of `previous`, the item as the launch read it. When
 * it's changed since, as signing out or stopping the backend changes it, nothing is saved.
 */
export const saveEnvironmentCopy = async (
  store: SecretStore,
  home: string,
  { environment, moving }: SavedEnvironment,
  previous: string | null,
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
    if ((await inTime(store.get())) !== previous) return undefined;

    await store.set(text);

    return undefined;
  } catch (error) {
    return { problem: 'not saved', ...errorCode(error) };
  }
};

/**
 * Forgets the copy, as signing out and stopping or restarting the backend do, leaving only the
 * mark. A failure only leaves the copy there, for Keychain Access to remove.
 */
export const forgetEnvironmentCopy = async (
  store: SecretStore | undefined,
): Promise<{ forgotten: boolean; code?: string }> => {
  if (!store) return { forgotten: false };

  try {
    await inTime(store.set(FORGOTTEN));

    return { forgotten: true };
  } catch (error) {
    return { forgotten: false, ...errorCode(error) };
  }
};

// Visor.app's own Bun, beside its tools: `Contents/MacOS/bun` for `Contents/Resources/app/bin`.
const bundledBun = (tools: string) => resolve(tools, '../../../MacOS/bun');

/**
 * Whether this is the Mac app's own backend, which runs the Bun that made the item and so can
 * forget it. Anything else, like a backend from a checkout or a test an agent runs with the app's
 * environment, leaves the Keychain alone.
 */
export const runsAppBun = (bundle = runningBundle(), executable = process.execPath) =>
  Boolean(bundle.tools && resolve(executable) === bundledBun(bundle.tools));

/** Forgets the copy from the backend, as signing out and turning the copy off do. */
export const forgetFromBackend = async (
  forget: () => Promise<{ forgotten: boolean; code?: string }> = () =>
    forgetEnvironmentCopy(keychain()),
  here = runsAppBun(),
) => {
  if (!here) return;

  const { forgotten, code } = await forget();

  if (!forgotten)
    logger.warning(
      "Visor couldn't forget its copy of the login environment in the Keychain.{code}",
      {
        code: code ? ` ${code}` : '',
      },
    );
};

/** Signing out forgets the copy too. */
export const forgetEnvironmentOnSignOut = () => {
  void forgetFromBackend();
};
