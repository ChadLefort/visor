import { cp, lstat, mkdir, mkdtemp, readdir, rename, rm } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';

import {
  bundleLayout,
  DEFAULT_APPLICATIONS,
  desktopPlatform,
  MAC_APP,
} from '@visor/shared/desktop-runtime';
import { isMissing } from '@visor/shared/fs-errors';
import lockfile from 'proper-lockfile';

import { capture } from '../src/server/processes/capture';
import { smokeTestBackend } from './backend-smoke';
import { applicationsFolder, defaultDesktopApp, SYSTEM_PATH } from './identity';
import { stagedBundle, verifyDesktopBundle } from './staged-bundle';

const statIfPresent = async (path: string) => {
  try {
    return await lstat(path);
  } catch (error) {
    if (isMissing(error)) {
      return undefined;
    }

    throw error;
  }
};

const acquireLock = async (lock: string) => {
  let lost: Error | undefined;

  try {
    const release = await lockfile.lock(lock, {
      lockfilePath: lock,
      realpath: false,
      retries: 0,
      stale: 10_000,
      update: 2000,
      // The default throws from a timer, which would kill an install halfway through; the swap
      // checks instead.
      onCompromised: (error) => {
        lost = error;
      },
    });

    return {
      // A lost lock is already let go.
      release: async () => {
        if (!lost) await release();
      },
      assertHeld: () => {
        if (lost)
          throw new Error('The install lock was lost; nothing was replaced.', { cause: lost });
      },
    };
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ELOCKED') {
      throw new Error('Another Visor install is running.', { cause: error });
    }

    throw error;
  }
};

const appIsRunning = async (app: string) => {
  if (!(await statIfPresent(app))) {
    return false;
  }

  const { code, stdout } = await capture(
    ['/usr/sbin/lsof', '-t', join(app, bundleLayout(desktopPlatform()).bun)],
    { env: { PATH: SYSTEM_PATH }, stderr: 'ignore' },
  );

  if (code !== 0 && code !== 1) {
    throw new Error('Could not verify whether Visor is running.');
  }

  return stdout.trim().length > 0;
};

const LSREGISTER =
  '/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister';

const lsregister = async (args: string[]) => {
  const code = await Bun.spawn([LSREGISTER, ...args], {
    stdin: 'ignore',
    stdout: 'ignore',
    stderr: 'inherit',
  }).exited;

  if (code !== 0) throw new Error(`Launch Services registration failed (${code}).`);
};

// Notification permission follows the bundle identifier to its registered path, so the staged
// and backup copies give up their registrations and only the installed app keeps one.
const registerWithLaunchServices = async (installed: string, stale: string[]) => {
  await Promise.all(
    stale.map((path) =>
      lsregister(['-u', path]).catch((error) => {
        console.warn(`Could not unregister stale Visor app at ${path}:`, error);
      }),
    ),
  );
  await lsregister(['-f', installed]);
};

type InstallOptions = {
  applications?: string;
  /** The staged build, or what builds it once the install knows it can go ahead. */
  artifact: string | (() => Promise<string>);
  isRunning?: (app: string) => Promise<boolean>;
  move?: typeof rename;
  register?: (installed: string, stale: string[]) => Promise<unknown>;
  /** Runs the candidate's backend once and throws unless it serves a page. */
  smokeTest?: (app: string) => Promise<unknown>;
  log?: (message: string) => void;
};

type StagedBundle = Awaited<ReturnType<typeof stagedBundle>>;

type BundleStat = Awaited<ReturnType<typeof statIfPresent>>;

type InstallState = {
  temporary: string | undefined;
  backedUp: boolean;
  installed: boolean;
};

const prepareApplications = async (directory: string) => {
  if (!isAbsolute(directory)) throw new Error('Applications directory must be absolute.');

  await mkdir(directory, { recursive: true });

  const applications = await applicationsFolder(directory);

  return { applications, app: defaultDesktopApp(applications) };
};

const assertNotRunning = async (isRunning: (app: string) => Promise<boolean>, app: string) => {
  if (await isRunning(app)) {
    // Quitting the app leaves its backend running on purpose, and the backend runs from the app.
    throw new Error(
      'Quit Visor and stop its backend (bun run backend:stop) before installing; nothing was stopped.',
    );
  }
};

const assertCandidateIntact = async (staged: StagedBundle, candidate: string) => {
  if (!Bun.deepEquals(await verifyDesktopBundle(candidate), staged.files)) {
    throw new Error('Installed copy differs from the staged bundle.');
  }
};

const copyCandidate = async (staged: StagedBundle, candidate: string) => {
  await cp(staged.app, candidate, {
    recursive: true,
    dereference: false,
    errorOnExist: true,
    force: false,
  });
  await assertCandidateIntact(staged, candidate);
};

const assertDestinationUnchanged = async (app: string, previous: BundleStat) => {
  const current = await statIfPresent(app);

  if (current?.ino !== previous?.ino || current?.dev !== previous?.dev) {
    throw new Error('Application destination changed during installation.');
  }
};

const replaceApplication = async (
  paths: { app: string; candidate: string; backup: string; previous: BundleStat },
  move: typeof rename,
  state: InstallState,
) => {
  const { app, candidate, backup, previous } = paths;

  if (previous) {
    await verifyDesktopBundle(app);
    await move(app, backup);
    state.backedUp = true;
  }

  try {
    await move(candidate, app);
    state.installed = true;
  } catch (error) {
    if (state.backedUp) {
      try {
        await move(backup, app);
        state.backedUp = false;
      } catch (rollbackError) {
        throw new AggregateError(
          [error, rollbackError],
          `Installation and rollback failed. Previous bundle retained at ${backup}`,
          { cause: rollbackError },
        );
      }
    }

    throw error;
  }
};

const recoverInterruptedInstall = async (applications: string, app: string) => {
  const leftovers = (await readdir(applications)).filter((name) =>
    name.startsWith('.visor-install-'),
  );

  for (const name of leftovers) {
    const folder = join(applications, name);
    const previous = join(folder, 'previous.app');

    if (!(await statIfPresent(app)) && (await statIfPresent(previous))) {
      await verifyDesktopBundle(previous);
      await rename(previous, app);
    }

    await rm(folder, { recursive: true, force: true });
  }
};

const cleanUpInstall = async (state: InstallState, releaseLock: () => Promise<void>) => {
  try {
    if (state.temporary && (!state.backedUp || state.installed)) {
      await rm(state.temporary, { recursive: true, force: true });
    }
  } finally {
    await releaseLock();
  }
};

export const installDesktop = async ({
  applications: directory = DEFAULT_APPLICATIONS,
  artifact,
  isRunning = appIsRunning,
  move = rename,
  register = registerWithLaunchServices,
  smokeTest = smokeTestBackend,
  log = () => {},
}: InstallOptions) => {
  const { applications, app } = await prepareApplications(directory);
  const lock = await acquireLock(join(applications, '.visor-install.lock'));

  const state: InstallState = {
    temporary: undefined,
    backedUp: false,
    installed: false,
  };

  try {
    await recoverInterruptedInstall(applications, app);

    const previous = await statIfPresent(app);

    if (previous) {
      await verifyDesktopBundle(app);
    }

    await assertNotRunning(isRunning, app);

    const staged = await stagedBundle(typeof artifact === 'string' ? artifact : await artifact());

    log(`Installing to ${app}`);

    const temporary = await mkdtemp(join(applications, '.visor-install-'));

    state.temporary = temporary;

    const candidate = join(temporary, MAC_APP);
    const backup = join(temporary, 'previous.app');

    await copyCandidate(staged, candidate);
    log('Checking that the new Visor serves its first page');
    // The exact bytes about to be installed, run once; the old app stays on any failure.
    await smokeTest(candidate);
    await assertCandidateIntact(staged, candidate);
    await assertNotRunning(isRunning, app);
    await assertDestinationUnchanged(app, previous);
    lock.assertHeld();
    await replaceApplication({ app, candidate, backup, previous }, move, state);
    await register(app, [staged.app, ...(state.backedUp ? [backup] : [])]);

    return { app };
  } finally {
    await cleanUpInstall(state, lock.release);
  }
};

if (import.meta.main) {
  if (process.platform !== 'darwin' || process.arch !== 'arm64') {
    throw new Error('Desktop installation currently supports macOS arm64 only.');
  }

  const [artifact, ...extra] = process.argv.slice(2);

  if (!artifact || !isAbsolute(artifact) || extra.length) {
    throw new Error('Usage: bun desktop/install.ts /absolute/staged-artifact');
  }

  console.log(
    JSON.stringify(
      await installDesktop({
        artifact,
        log: (message) => console.error(message),
      }),
    ),
  );
}
