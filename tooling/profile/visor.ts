import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { BACKEND_PORT } from '../../apps/app/src/lib/ports.server';
import type { Platform } from '../../apps/app/src/server/backups/folders';
import { BUILD_COMMIT } from '../../packages/shared/src/build-version';
import {
  BUNDLE_ID,
  DEFAULT_APPLICATIONS,
  MAC_APP,
} from '../../packages/shared/src/desktop-runtime';
import type { Stopped, VisorControl } from './files';

export type Run = (
  command: string[],
  cwd?: string,
) => Promise<{ exitCode: number; stdout: string }>;

type Options = {
  platform: Platform;
  home: string;
  /** The checkout whose `backend:stop` asks the backend to stop. */
  checkout: string;
  run: Run;
  /** Whether something answers on the backend's port. */
  listening: () => Promise<boolean>;
  tick: () => Promise<void>;
  say: (line: string) => void;
  /** The Mac app, `/Applications/Visor.app` unless a test names another. */
  app?: string;
};

const APP = join(DEFAULT_APPLICATIONS, MAC_APP);
const SERVICE = 'visor';

const waitFor = async (
  done: () => Promise<boolean>,
  seconds: number,
  tick: () => Promise<void>,
) => {
  for (let second = 0; second < seconds; second += 1) {
    if (await done()) return true;

    await tick();
  }

  return done();
};

const succeeds = async (run: Run, command: string[]) => (await run(command)).exitCode === 0;

/** The native window, which asks the backend to start again if it's left open. */
const quitApp = async ({ run, tick, say, app = APP }: Options) => {
  const open = () => succeeds(run, ['/usr/bin/pgrep', '-f', `${app}/Contents/MacOS/launcher$`]);

  if (!(await open())) return false;

  say('== asking Visor to quit');
  await run(['/usr/bin/osascript', '-e', `tell application id "${BUNDLE_ID}" to quit`]);

  if (!(await waitFor(async () => !(await open()), 30, tick)))
    throw new Error('Visor is still open. Quit it, then run this again.');

  return true;
};

const stopService = async ({ run, say }: Options) => {
  if (!(await succeeds(run, ['systemctl', '--user', 'is-active', '--quiet', SERVICE])))
    return false;

  say(`== stopping the ${SERVICE} service (it finishes running work first)`);

  if (!(await succeeds(run, ['systemctl', '--user', 'stop', SERVICE])))
    throw new Error(`systemctl --user stop ${SERVICE} failed. Stop it, then run this again.`);

  return true;
};

// Asked the way the docs say: the backend finishes running work first. Nothing is killed.
const stopBackend = async ({ run, listening, tick, say, checkout }: Options) => {
  if (!(await listening())) return false;

  say('== stopping the backend (it finishes running work first)');
  await run([process.execPath, 'run', 'backend:stop'], checkout);

  if (!(await waitFor(async () => !(await listening()), 90, tick)))
    throw new Error(
      `The backend is still running on port ${BACKEND_PORT}. Stop it, then run this again.`,
    );

  return true;
};

const plistValue = (plist: string, key: string) =>
  new RegExp(`<key>${key}</key>\\s*<string>([^<]*)</string>`).exec(plist)?.[1];

const serviceFolder = async (home: string) =>
  /^WorkingDirectory=(.+)$/m
    .exec(
      await readFile(join(home, '.config/systemd/user', `${SERVICE}.service`), 'utf8').catch(
        () => '',
      ),
    )?.[1]
    ?.trim();

const knownCommit = (commit: string | undefined) =>
  commit && commit !== 'no-commit' && BUILD_COMMIT.test(commit) ? commit : undefined;

const runningBuild = async ({ platform, home, run, app = APP }: Options) => {
  if (platform === 'darwin')
    return knownCommit(
      plistValue(
        await readFile(join(app, 'Contents/Info.plist'), 'utf8').catch(() => ''),
        'CFBundleVersion',
      ),
    );

  const folder = await serviceFolder(home);

  if (!folder) return undefined;

  const { exitCode, stdout } = await run(['git', '-C', folder, 'rev-parse', '--short=9', 'HEAD']);

  return exitCode === 0 ? knownCommit(stdout.trim()) : undefined;
};

// The Mac app starts its own backend, with the Local Network access a checkout's backend lacks.
const startAgain = async ({ platform, run, say }: Options, { app, service, backend }: Stopped) => {
  const command =
    platform === 'darwin' && (app || backend)
      ? ['/usr/bin/open', '-b', BUNDLE_ID]
      : service
        ? ['systemctl', '--user', 'start', SERVICE]
        : undefined;

  if (!command) {
    if (backend) say('   The backend was stopped; start it again the way you started it.');

    return;
  }

  say(`== starting Visor again: ${command.join(' ')}`);

  if (!(await succeeds(run, command)))
    say(`   That failed, so Visor isn't running. Run it yourself: ${command.join(' ')}`);
};

/** Stops and starts the Visor this machine runs: the Mac app, or the Linux service. */
export const visorControl = (options: Options): VisorControl => ({
  // A stop that fails partway starts again what it had stopped, so nothing is left down.
  stop: async (): Promise<Stopped> => {
    const mac = options.platform === 'darwin';
    const stopped: Stopped = { app: false, service: false, backend: false };

    try {
      stopped.app = mac && (await quitApp(options));
      stopped.service = !mac && (await stopService(options));
      stopped.backend = await stopBackend(options);
    } catch (error) {
      await startAgain(options, stopped);
      throw error;
    }

    return stopped;
  },
  start: (stopped) => startAgain(options, stopped),
  build: () => runningBuild(options),
});

export const spawnRun: Run = async (command, cwd) => {
  const child = Bun.spawn(command, { cwd, env: process.env, stdout: 'pipe', stderr: 'pipe' });
  const [stdout, exitCode] = await Promise.all([new Response(child.stdout).text(), child.exited]);

  return { exitCode, stdout };
};

export const backendListening = async () => {
  try {
    const socket = await Bun.connect({
      hostname: '127.0.0.1',
      port: BACKEND_PORT,
      socket: { data: () => {} },
    });

    socket.end();

    return true;
  } catch {
    return false;
  }
};
