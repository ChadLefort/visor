import { cp, mkdir, mkdtemp, readdir, rename, rm } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';

import {
  bundleLayout,
  DEFAULT_APPLICATIONS,
  desktopPlatform,
  MAC_APP,
} from '@visor/shared/build/desktop-runtime';
import { errorCode } from '@visor/shared/fs-errors';
import lockfile from 'proper-lockfile';

import { optionalStat } from '../src/server/local-backend/control-files';
import { capture } from '../src/server/processes/capture';
import { smokeTestBackend } from './backend-smoke';
import { applicationsDirectory, defaultDesktopApp, SYSTEM_PATH } from './identity';
import { stagedBundle, verifyDesktopBundle } from './staged-bundle';

const LOCK_REFRESH_MS = 2000;

const acquireLock = async (lock: string, refreshMs: number) => {
  let lost: Error | undefined;

  try {
    const release = await lockfile.lock(lock, {
      lockfilePath: lock,
      realpath: false,
      retries: 0,
      stale: 10_000,
      update: refreshMs,
      // The default throws from a timer, which would kill an install halfway through; the swap
      // checks instead.
      onCompromised: (error) => {
        lost = error;
      },
    });

    return {
      release: async () => {
        if (!lost) await release();
      },
      assertHeld: () => {
        if (lost) {
          throw new Error('The install lock was lost; nothing was replaced.', { cause: lost });
        }
      },
    };
  } catch (error) {
    if (errorCode(error) === 'ELOCKED') {
      throw new Error('Another Visor install is running.', { cause: error });
    }

    throw error;
  }
};

const appIsRunning = async (app: string) => {
  if (!(await optionalStat(app))) {
    return false;
  }

  const layout = bundleLayout(desktopPlatform());
  const candidates = [join(app, layout.bun), join(app, layout.backend)];

  const existing = (
    await Promise.all(
      candidates.map(async (path) => ((await optionalStat(path)) ? path : undefined)),
    )
  ).filter((path): path is string => path !== undefined);

  if (existing.length === 0) {
    return false;
  }

  const { code, stdout } = await capture(['/usr/sbin/lsof', '-t', ...existing], {
    env: { PATH: SYSTEM_PATH },
    stderr: 'ignore',
  });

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
      lsregister(['-u', path]).catch((error: unknown) => {
        console.warn(`Could not unregister stale Visor app at ${path}:`, error);
      }),
    ),
  );
  await lsregister(['-f', installed]);
};

type InstallOptions = {
  applications?: string;
  artifact: string | (() => Promise<string>);
  isRunning?: (app: string) => Promise<boolean>;
  move?: typeof rename;
  register?: (installed: string, stale: string[]) => Promise<unknown>;
  smokeTest?: (app: string) => Promise<unknown>;
  lockRefreshMs?: number;
  log?: (message: string) => void;
};

type StagedBundle = Awaited<ReturnType<typeof stagedBundle>>;

type BundleStat = Awaited<ReturnType<typeof optionalStat>>;

type InstallState = {
  temporary: string | undefined;
  backedUp: boolean;
  installed: boolean;
};

const prepareApplications = async (directory: string) => {
  if (!isAbsolute(directory)) throw new Error('Applications directory must be absolute.');

  await mkdir(directory, { recursive: true });

  const applications = await applicationsDirectory(directory);

  return { applications, app: defaultDesktopApp(applications) };
};

const assertNotRunning = async (isRunning: (app: string) => Promise<boolean>, app: string) => {
  if (await isRunning(app)) {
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
  const current = await optionalStat(app);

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
    const directory = join(applications, name);
    const previous = join(directory, 'previous.app');

    if (!(await optionalStat(app)) && (await optionalStat(previous))) {
      await verifyDesktopBundle(previous);
      await rename(previous, app);
    }

    await rm(directory, { recursive: true, force: true });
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
  lockRefreshMs = LOCK_REFRESH_MS,
  log = () => {},
}: InstallOptions) => {
  const { applications, app } = await prepareApplications(directory);
  const lock = await acquireLock(join(applications, '.visor-install.lock'), lockRefreshMs);

  const state: InstallState = {
    temporary: undefined,
    backedUp: false,
    installed: false,
  };

  try {
    await recoverInterruptedInstall(applications, app);

    const previous = await optionalStat(app);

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
