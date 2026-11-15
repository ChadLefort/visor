import {
  environmentChanges,
  hasChanges,
  volatileParts,
} from '../src/server/local-backend/environment-changes';
import {
  type CopyProblem,
  readEnvironmentCopy,
  type SavedEnvironment,
  saveEnvironmentCopy,
  type SecretStore,
} from '../src/server/local-backend/environment-copy';
import type { LaunchEnvironment } from '../src/server/runtime/launch-timing';

type Environment = NodeJS.ProcessEnv;

type LaunchEnvironmentOptions = {
  /** Where the copy is kept, or nothing where the launch reads the login shell every time. */
  store: SecretStore | undefined;
  /** The owner's home, and what Visor itself hands the backend, which a usable copy matches. */
  home: string;
  values: Record<string, string>;
  /** The environment as the login shell gives it, read the same way each time. */
  readShell: () => Promise<Environment>;
  /** When the backend's environment comes from the copy, and when the login shell has answered. */
  onCopy?: () => void;
  onShell?: (ms: number) => void;
};

const unchanged = (copy: SavedEnvironment | undefined, fresh: SavedEnvironment) =>
  copy !== undefined &&
  Bun.deepEquals(copy.environment, fresh.environment) &&
  Bun.deepEquals([...copy.moving], [...fresh.moving]);

/**
 * What the login shell, read behind a backend that started from the copy, changed since: read a
 * second time when something differs, so what changes on every run, like a prompt's session key,
 * isn't counted, and the copy remembers that for the next launch.
 */
const compare = async (
  copy: SavedEnvironment,
  fresh: Environment,
  readShell: () => Promise<Environment>,
) => {
  let moving = copy.moving;
  let changes = environmentChanges(copy.environment, fresh, moving);

  if (hasChanges(changes)) {
    const again = await readShell().catch(() => undefined);

    if (again) {
      moving = volatileParts(fresh, again);
      changes = environmentChanges(copy.environment, fresh, moving);
    }
  }

  return { moving, changes: hasChanges(changes) ? changes : undefined };
};

// Once the login shell has answered: what changed, and a fresh copy for the next launch.
const settle = async (
  options: LaunchEnvironmentOptions,
  read: SavedEnvironment | CopyProblem | undefined,
  shell: Promise<Environment>,
): Promise<LaunchEnvironment> => {
  const copy = read && 'environment' in read ? read : undefined;
  const from = copy ? 'last launch' : 'login shell';
  const problem = read && 'problem' in read ? read : undefined;
  const fresh = await shell.catch(() => undefined);

  // A login shell that failed leaves the copy as it was; the backend's own log says why.
  if (!fresh || !options.store) return { from, ...(problem ? { copy: problem } : {}) };

  const { moving, changes } = copy
    ? await compare(copy, fresh, options.readShell)
    : { moving: new Map(), changes: undefined };

  const next = { environment: fresh, moving };

  const saving = unchanged(copy, next)
    ? undefined
    : await saveEnvironmentCopy(options.store, options.home, next);

  const failed = problem ?? saving;

  return { from, ...(changes ? { changes } : {}), ...(failed ? { copy: failed } : {}) };
};

/**
 * The backend's environment for this launch. With a copy from the last launch the backend starts
 * with it at once and the login shell is read behind it; without one, as on a first launch or when
 * the Keychain won't answer without asking, the launch waits for the login shell as it always did.
 * Either way the fresh read becomes the copy for the next launch. `settled` says how it went, once
 * the login shell has answered and the copy is kept, and never rejects.
 */
export const launchEnvironment = (options: LaunchEnvironmentOptions) => {
  const started = performance.now();

  const shell = options.readShell().then((environment) => {
    options.onShell?.(performance.now() - started);

    return environment;
  });

  // Awaited below; a failure is the backend's to report, as before.
  void shell.catch(() => {});

  const read = options.store
    ? readEnvironmentCopy(options.store, { home: options.home, values: options.values })
    : Promise.resolve(undefined);

  const environment = read.then((copy) => {
    if (!copy || !('environment' in copy)) return shell;

    options.onCopy?.();

    return copy.environment;
  });

  const settled = read.then((copy) => settle(options, copy, shell));

  return { environment, settled };
};
