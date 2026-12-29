import { dlopen, FFIType } from 'bun:ffi';
import { resolve } from 'node:path';

import { getLogger } from '@logtape/logtape';
import { BUNDLE_ID, DESKTOP_RUNTIME } from '@visor/shared/build/desktop-runtime';
import { errorCode } from '@visor/shared/fs-errors';

import { within } from '~/server/cache/promises';
import { runningBundle } from '~/server/runtime/app-bundle';
import type { AppBundle } from '~/server/runtime/app-bundle';

const logger = getLogger(['visor', 'backend', 'environment']);

// oxlint-disable-next-line visor/comments -- macOS lets the program that made a Keychain item change it without asking
/**
 * Visor Web, a Mac app this repository no longer builds, kept the login shell's environment in this
 * Keychain item, secrets and all. Its name carries the build of the Bun that made it, and only that
 * one can change it without a dialog.
 */
const ENVIRONMENT_ITEM = {
  service: BUNDLE_ID,
  name: `login environment, Bun ${Bun.revision.slice(0, 12)}`,
};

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

type Store = { set: (value: string) => Promise<void> };

const keychain = (): Store | undefined =>
  process.platform === 'darwin' && silenceKeychain()
    ? { set: (value) => Bun.secrets.set({ ...ENVIRONMENT_ITEM, value }) }
    : undefined;

// Bun's own error codes, like ERR_SECRETS_INTERACTION_NOT_ALLOWED; anything else is left out.
const bunCode = (error: unknown) => {
  const code = errorCode(error);

  return code && /^[A-Z][A-Z0-9_]{0,63}$/.test(code) ? { code } : {};
};

// oxlint-disable-next-line visor/comments -- an installed Visor Web still reads the item
/** What Visor Web itself leaves when it forgets: no environment, and a mark it knows. */
const FORGOTTEN = '{"version":1,"forgotten":true}';

const ANSWER_MS = 2000;
const LATE = Symbol('late');

const inTime = async <T>(call: Promise<T>) => {
  const answer = await within<T | typeof LATE>(call, ANSWER_MS, LATE);

  if (answer === LATE) throw Object.assign(new Error('No answer'), { code: 'TIMED_OUT' });

  return answer;
};

const forgetCopy = async (
  store: Store | undefined,
): Promise<{ forgotten: boolean; code?: string }> => {
  if (!store) return { forgotten: false };

  try {
    await inTime(store.set(FORGOTTEN));

    return { forgotten: true };
  } catch (error) {
    return { forgotten: false, ...bunCode(error) };
  }
};

const runsAppRuntime = (bundle: AppBundle, executable: string) =>
  Boolean(
    bundle.tools &&
    resolve(bundle.tools, `../../../MacOS/${DESKTOP_RUNTIME.helpers.bun}`) === resolve(executable),
  );

export const forgetEnvironmentOnSignOut = async (
  open: () => Store | undefined = keychain,
  { bundle = runningBundle(), executable = process.execPath } = {},
) => {
  if (!runsAppRuntime(bundle, executable)) return;

  const { forgotten, code } = await forgetCopy(open());

  if (!forgotten) {
    logger.warning(
      "Visor couldn't forget its copy of the login environment in the Keychain.{code}",
      { code: code ? ` ${code}` : '' },
    );
  }
};
