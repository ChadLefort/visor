import {
  environmentChanges,
  hasChanges,
  volatileParts,
} from '../src/server/local-backend/environment-changes';
import {
  type CopyRead,
  forgetEnvironmentCopy,
  readEnvironmentCopy,
  type SavedEnvironment,
  saveEnvironmentCopy,
  type SecretStore,
} from '../src/server/local-backend/environment-copy';
import { shellProblem } from '../src/server/local-backend/owner-environment';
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
  /** When there's no copy to start from, so the backend waits for the login shell. */
  onNoCopy?: () => void;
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
  { text, result }: CopyRead,
  shell: Promise<Environment>,
): Promise<LaunchEnvironment> => {
  const copy = result && 'environment' in result ? result : undefined;
  const from = copy ? 'last launch' : 'login shell';
  const problem = result && 'problem' in result ? result : undefined;
  let fresh: Environment;

  try {
    fresh = await shell;
  } catch (error) {
    // The copy stays as it was, and is used again until a read of the login shell succeeds.
    return { from, shell: shellProblem(error), ...(problem ? { copy: problem } : {}) };
  }

  if (!options.store) return { from };

  const { moving, changes } = copy
    ? await compare(copy, fresh, options.readShell)
    : { moving: new Map(), changes: undefined };

  const next = { environment: fresh, moving };

  // A Keychain that couldn't be read can't say whether the copy changed since, so it isn't saved.
  const saving =
    text === undefined || unchanged(copy, next)
      ? undefined
      : await saveEnvironmentCopy(options.store, options.home, next, text);

  const failed = problem ?? saving;

  return { from, ...(changes ? { changes } : {}), ...(failed ? { copy: failed } : {}) };
};

/**
 * The backend's environment for this launch. With a copy from the last launch the backend starts
 * with it at once and the login shell is read behind it; without one, as on a first launch or when
 * the Keychain won't answer without asking, the launch waits for the login shell as it always did.
 * Either way the fresh read becomes the copy for the next launch. A login shell that can't be read
 * leaves the copy in use, and says so each launch until a read succeeds. `settled` says how it
 * went, once the login shell has answered and the copy is kept, and never rejects.
 */
export const launchEnvironment = (options: LaunchEnvironmentOptions) => {
  const started = performance.now();

  const shell = options.readShell().then((environment) => {
    options.onShell?.(performance.now() - started);

    return environment;
  });

  // Awaited below; without a copy the backend's first process reads the shell again itself.
  void shell.catch(() => {});

  const read: Promise<CopyRead> = options.store
    ? readEnvironmentCopy(options.store, { home: options.home, values: options.values })
    : Promise.resolve({ text: undefined });

  const environment = read.then(({ result }) => {
    if (!result || !('environment' in result)) {
      options.onNoCopy?.();

      return shell;
    }

    options.onCopy?.();

    return result.environment;
  });

  const settled = read.then((copy) => settle(options, copy, shell));

  return { environment, settled };
};

/**
 * The launcher's one store, decided when first needed: none for a demo's throwaway profile or when
 * the owner turned the copy off, so then the launcher never opens the Keychain, whether it launches
 * or stops its backend.
 */
export const launcherStore = (
  skip: () => Promise<boolean>,
  open: () => SecretStore | undefined,
) => {
  let store: Promise<SecretStore | undefined> | undefined;

  const get = () =>
    (store ??= (async () => ((await skip()) ? undefined : open()))().catch(() => undefined));

  return {
    get,
    /** Forgets the copy, or nothing without a store. */
    forget: async () => {
      const opened = await get();

      return opened ? forgetEnvironmentCopy(opened) : undefined;
    },
  };
};

type Forget = () => Promise<{ forgotten: boolean; code?: string } | undefined>;

/**
 * Stopping or restarting the backend forgets the copy, so the next backend reads the login shell
 * first: what the owner changed in their profile applies once it's stopped or restarted. When this
 * launch couldn't read the shell, the copy is the only environment that works, so it stays.
 */
export const forgetOnStop = <Application extends { stopBackend: () => Promise<void> }>(
  application: Application,
  forget: Forget,
  launched: () => Promise<LaunchEnvironment | undefined>,
  warn: (message: string) => void = console.error,
): Application => ({
  ...application,
  stopBackend: async () => {
    await application.stopBackend();

    if ((await launched())?.shell) return;

    const result = await forget();

    // The launcher has no log of its own; a copy left behind is used by the next launch.
    if (result && !result.forgotten)
      warn(
        `Visor couldn't forget its copy of the login environment in the Keychain${result.code ? ` (${result.code})` : ''}.`,
      );
  },
});
