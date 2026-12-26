import { spawn } from 'node:child_process';
import { constants } from 'node:fs';
import { mkdir, open, realpath, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join } from 'node:path';

import { getLogger } from '@logtape/logtape';
import { bunExecutable } from '@visor/shared/build/bun-executable.node';
import {
  daemonArguments,
  DESKTOP_RUNTIME,
  PROFILE_DATABASE,
} from '@visor/shared/build/desktop-runtime';
import { errorCode, isMissing } from '@visor/shared/fs-errors';

import { capture } from '~/lib/processes/capture';
import { profileHeld } from '~/server/database/profile-lock';
import { profileDirectories } from '~/server/database/profile-paths';
import { privateStat } from '~/server/files/private-files';
import { installDirectories } from '~/server/processes/search-path';
import { appBundle, bundleEnvironment, runningBundle } from '~/server/runtime/app-bundle';
import type { AppBundle } from '~/server/runtime/app-bundle';
import { builtFrom, isNewerBuild } from '~/server/runtime/build-version';

import { readyFlagSpawnedAt } from '../runtime/ready-flag';
import { connectBackend, daemonFile } from './control';
import type { BackendClient } from './control';
import { loadOwnerEnvironment, resolveOwnerAccount } from './owner-environment';
import type { OwnerAccount } from './owner-environment';
import { BackendStartupRefusalError, clearStartupError, readStartupError } from './startup-error';

const logger = getLogger(['visor', 'backend', 'launch']);

export type BackendLaunchOptions = { root: string; resourcesPath: string; daemonPath: string };

type DaemonSpawn = (options: BackendLaunchOptions & { log: number }) => void | Promise<void>;

type LaunchDependencies = {
  running?: BackendClient;
  spawn: DaemonSpawn;
  connect?: typeof connectBackend;
  held?: (root: string) => Promise<boolean>;
  onSpawned?: () => void;
};

type DaemonStart = {
  account?: () => Promise<OwnerAccount>;
  environment?: Promise<NodeJS.ProcessEnv | undefined>;
  // oxlint-disable-next-line visor/comments -- macOS judges a process by the one responsible for it
  /**
   * The Mac app's main executable, which keeps the backend as its child so macOS judges the backend
   * as the app, with its Local Network and other permissions, after the window that started it quits.
   */
  keeper?: string;
};

// oxlint-disable-next-line visor/comments -- WSL and Ubuntu each set the clock when Windows' own is wrong
// The wall clock can jump a minute at any moment, so what waits this long uses performance.now().
const BACKEND_WAIT_MS = 15_000;

const LOCALE = /^[A-Za-z0-9_.@-]{1,64}$/;

// The account's name and login shell, and the language it runs in, so the owner's shell profile,
// like a prompt that draws Unicode or reads $USER, starts in the backend as it does in a login.
const accountEnvironment = (env: NodeJS.ProcessEnv, account: OwnerAccount) => ({
  USER: account.username,
  LOGNAME: account.username,
  ...(account.shell ? { SHELL: account.shell } : {}),
  ...Object.fromEntries(
    ['LANG', 'LC_ALL', 'LC_CTYPE'].flatMap((name) => {
      const value = env[name];

      return value && LOCALE.test(value) ? [[name, value]] : [];
    }),
  ),
});

// oxlint-disable-next-line visor/comments
/**
 * `bundle.tools` names the app's bundled CLIs. Visor resolves visor directly there; the
 * directory also goes last on PATH, so agent shells fall back to it only when nothing earlier
 * provides the command. `bundle.skills` is only for setup to
 * install from; Visor reads skills from the owner's directory.
 */
export const backendEnvironment = (
  account: OwnerAccount,
  executable = process.execPath,
  env: NodeJS.ProcessEnv = process.env,
  bundle: AppBundle = {},
) => {
  const { home } = account;

  if (!isAbsolute(home) || /\p{Cc}/u.test(home)) {
    throw new Error('Backend startup requires an absolute home directory.');
  }

  if (!isAbsolute(executable) || /\p{Cc}/u.test(executable)) {
    throw new Error('Backend startup requires an absolute runtime executable.');
  }

  return {
    HOME: home,
    PATH: [
      dirname(executable),
      ...installDirectories(home),
      join(home, '.bun/bin'),
      '/usr/bin',
      '/bin',
      '/usr/sbin',
      '/sbin',
      ...(bundle.tools ? [bundle.tools] : []),
    ].join(':'),
    TMPDIR: tmpdir(),
    ...bundleEnvironment(bundle),
    ...accountEnvironment(env, account),
  };
};

/**
 * The owner's environment as the backend's first process would read it through the login shell,
 * so the launcher can read it while its window opens and start the backend with it. It stays in
 * memory and goes only to the backend's process.
 */
export const readBackendEnvironment = async (
  options: Pick<BackendLaunchOptions, 'resourcesPath'>,
  account: () => Promise<OwnerAccount> = resolveOwnerAccount,
) => {
  const owner = await account();

  return loadOwnerEnvironment({
    environment: backendEnvironment(
      owner,
      process.execPath,
      process.env,
      appBundle(options.resourcesPath),
    ),
    resolveHome: async () => owner.home,
  });
};

const rereadBackendEnvironment = async () => {
  const owner = await resolveOwnerAccount();

  return loadOwnerEnvironment({
    environment: backendEnvironment(owner, bunExecutable(), process.env, runningBundle()),
    resolveHome: async () => owner.home,
  });
};

/**
 * Reads the login shell again and sets what changed on this process, so what it starts next sees a
 * token or PATH the owner added since it launched, as a restart would, without one. Only the count
 * leaves; values stay in this process. A variable the shell no longer sets stays until a restart.
 */
export const refreshBackendEnvironment = async (
  read: () => Promise<NodeJS.ProcessEnv> = rereadBackendEnvironment,
  env: NodeJS.ProcessEnv = process.env,
) => {
  let changed = 0;

  for (const [name, value] of Object.entries(await read())) {
    if (value === undefined || env[name] === value) continue;

    env[name] = value;
    changed += 1;
  }

  return changed;
};

// The environment the launcher read for it, or none when it couldn't: then the backend's first
// process reads it, and says in the backend's log if the login shell fails.
const ownerEnvironment = async (environment: DaemonStart['environment']) => {
  try {
    return await environment;
  } catch {
    return undefined;
  }
};

const bundleExecutable = async (directory: string) => {
  const plist = join(directory, '..', 'Info.plist');

  if (!(await Bun.file(plist).exists())) return undefined;

  const result = await capture([
    '/usr/bin/plutil',
    '-extract',
    'CFBundleExecutable',
    'raw',
    '-o',
    '-',
    plist,
  ]).catch(() => undefined);

  return result?.ok ? result.stdout.trim() : undefined;
};

// oxlint-disable-next-line visor/comments -- macOS judges a process's permissions by the one responsible for it
// Only the bundle's own CFBundleExecutable has the app's identity. Kept by any other program in the
// bundle, the backend is detached from the app and macOS drops its LAN connections.
export const bundledKeeper = async (
  executable = process.execPath,
  platform: string = process.platform,
): Promise<Pick<DaemonStart, 'keeper'>> => {
  if (platform !== 'darwin') return {};

  const directory = dirname(executable);
  const name = await bundleExecutable(directory);

  if (!name) return {};

  const keeper = join(directory, name);

  return (await Bun.file(keeper).exists()) ? { keeper } : {};
};

export const spawnDaemon =
  ({ account = resolveOwnerAccount, environment: read, keeper }: DaemonStart = {}): DaemonSpawn =>
  async (options) => {
    try {
      const owner = await ownerEnvironment(read);

      const env =
        owner ??
        backendEnvironment(
          await account(),
          process.execPath,
          process.env,
          appBundle(options.resourcesPath),
        );

      const bunArgs = daemonArguments(options.daemonPath);

      const daemonArgs = [
        ...(owner ? [readyFlagSpawnedAt(DESKTOP_RUNTIME.ownerEnvironmentReady)] : []),
        '--root',
        options.root,
        '--resources',
        options.resourcesPath,
      ];

      const [program, ...prefix] = keeper
        ? [keeper, '--backend', ...(bunArgs ?? [])]
        : bunArgs
          ? [process.execPath, ...bunArgs]
          : [options.daemonPath];

      await new Promise<void>((resolve, reject) => {
        const child = spawn(program, [...prefix, ...daemonArgs], {
          cwd: options.resourcesPath,
          env,
          detached: true,
          stdio: ['ignore', options.log, options.log],
        });

        child.once('error', reject);
        child.once('spawn', () => {
          child.unref();
          resolve();
        });
      });
    } catch (error) {
      logger.error('The backend process could not start: {error}', { error });
      throw new Error(
        'Backend process could not start. Check the runtime executable and resource directory.',
        { cause: error },
      );
    }
  };

const launchWithPrivateLog = async (
  options: BackendLaunchOptions,
  root: string,
  uid: number,
  spawnBackend: DaemonSpawn,
) => {
  const log = await open(
    profileDirectories(root).backendLog,
    constants.O_WRONLY | constants.O_CREAT | constants.O_APPEND | constants.O_NOFOLLOW,
    0o600,
  );

  try {
    const stat = await log.stat();

    if (!stat.isFile() || stat.uid !== uid || (stat.mode & 0o077) !== 0 || stat.nlink !== 1) {
      throw new Error('Backend log is not a private owned file.');
    }

    await spawnBackend({ ...options, root, log: log.fd });
  } finally {
    await log.close();
  }
};

// The window opens once the backend answers, so a slow poll is time the owner waits; asking is a
// file read and, once the record is there, one local socket request.
const POLL_MS = 25;

const UNAVAILABLE =
  'Backend did not become available. Check the private backend log and port configuration.';

const HELD_UNANSWERED =
  'Another Visor backend holds this profile but does not answer. Quit it, then open Visor again.';

const waitForBackend = async (
  connect: typeof connectBackend,
  identity: { root: string },
  launchedAt: number,
  timedOut = UNAVAILABLE,
) => {
  const deadline = performance.now() + BACKEND_WAIT_MS;

  do {
    const client = await connect(identity);

    if (client) {
      return client;
    }

    const refusal = await readStartupError(identity.root, launchedAt);

    if (refusal) {
      await clearStartupError(identity.root).catch(() => {});
      throw new BackendStartupRefusalError(refusal);
    }

    await Bun.sleep(POLL_MS);
  } while (performance.now() < deadline);

  throw new Error(timedOut);
};

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);

    return true;
  } catch (error) {
    return errorCode(error) === 'EPERM';
  }
};

const removed = async (path: string) => {
  try {
    await stat(path);

    return false;
  } catch (error) {
    return isMissing(error);
  }
};

// oxlint-disable-next-line visor/comments -- a DMG or Homebrew replaces the files of a backend that is still running
// A reinstall replaces the app under a backend left running in the background, which then serves a
// page whose assets are gone. A backend from this same install path but an older file gives way, and
// so does one whose files are gone, as an upgrade that installs beside the old version leaves it. A
// newer one stays, and so does one run from anywhere else, like a checkout's `backend:start`.
const outdated = async (
  { daemon, build }: BackendClient,
  { daemonPath, resourcesPath }: BackendLaunchOptions,
) => {
  const current = await daemonFile(daemonPath);

  if (!daemon || !current) return false;

  if (daemon.path === current.path) return daemon.file !== current.file;

  return (await removed(daemon.path)) && !isNewerBuild(build, await builtFrom(resourcesPath));
};

const retire = async (backend: BackendClient) => {
  try {
    await backend.shutdown();
  } catch {
    // It only refuses when it's already stopping or broken, so it can't serve this window either.
    throw new Error('The previous backend could not stop. Quit Visor and open it again.');
  }

  const deadline = performance.now() + BACKEND_WAIT_MS;

  while (alive(backend.pid)) {
    if (performance.now() > deadline) {
      throw new Error('The previous backend did not stop. Check the private backend log.');
    }

    await Bun.sleep(100);
  }
};

export const ensureBackend = async (
  options: BackendLaunchOptions,
  dependencies: LaunchDependencies,
): Promise<BackendClient> => {
  for (const path of [options.root, options.resourcesPath, options.daemonPath]) {
    if (!isAbsolute(path) || /\p{Cc}/u.test(path)) {
      throw new Error('Backend startup requires explicit absolute paths.');
    }
  }

  const uid = process.getuid?.();

  if (uid === undefined) {
    throw new Error('Backend startup requires an OS filesystem owner.');
  }

  await mkdir(options.root, { recursive: true, mode: 0o700 });
  await privateStat(options.root, 'directory', uid);

  const root = await realpath(options.root);
  const identity = { root };
  const connect = dependencies.connect ?? connectBackend;
  const existing = dependencies.running ?? (await connect(identity));

  if (existing) {
    if (!(await outdated(existing, options))) return existing;

    await retire(existing);
  }

  const launchedAt = Date.now();

  const held =
    dependencies.held ?? ((profile: string) => profileHeld(join(profile, PROFILE_DATABASE)));

  // oxlint-disable-next-line visor/comments -- a backend takes the profile's lock before its control socket answers
  // A backend that holds the profile but doesn't answer yet is still starting, or is one this
  // launcher can't speak to: another would only fail on its lock, so this waits for the first.
  if (await held(root)) return waitForBackend(connect, identity, launchedAt, HELD_UNANSWERED);

  await clearStartupError(root).catch(() => {});
  await launchWithPrivateLog(options, root, uid, dependencies.spawn);
  dependencies.onSpawned?.();

  return waitForBackend(connect, identity, launchedAt);
};
