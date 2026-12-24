import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { knownCommit } from '@visor/shared/build/build-version';
import { DEFAULT_APPLICATIONS, MAC_APP } from '@visor/shared/build/desktop-runtime';
import { BACKEND_PORT } from '@visor/shared/network';
import type { Platform } from '@visor/shared/profile/profile-files.node';
import { parse } from 'plist';
import * as z from 'zod/mini';

import { SYSTEMD_SERVICE, systemdCheckout } from '../setup-service';
import type { Stopped, VisorControl } from './files';

export type Run = (
  command: string[],
  cwd?: string,
) => Promise<{ exitCode: number; stdout: string }>;

type Options = {
  platform: Platform;
  home: string;
  checkout: string;
  run: Run;
  listening: () => Promise<boolean>;
  tick: () => Promise<void>;
  say: (line: string) => void;
  app?: string;
};

const APP = join(DEFAULT_APPLICATIONS, MAC_APP);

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

const quitApp = async ({ run, tick, say, app = APP }: Options) => {
  const open = () =>
    succeeds(run, ['/usr/bin/pgrep', '-f', `${app}/Contents/MacOS/(launcher|VisorMac)$`]);

  if (!(await open())) return false;

  say('== asking Visor to quit');
  await run(['/usr/bin/osascript', '-e', `tell application "${app}" to quit`]);

  if (!(await waitFor(async () => !(await open()), 30, tick))) {
    throw new Error('Visor is still open. Quit it, then run this again.');
  }

  return true;
};

const stopService = async ({ run, say }: Options) => {
  if (!(await succeeds(run, ['systemctl', '--user', 'is-active', '--quiet', SYSTEMD_SERVICE]))) {
    return false;
  }

  say(`== stopping the ${SYSTEMD_SERVICE} service (it finishes running work first)`);

  if (!(await succeeds(run, ['systemctl', '--user', 'stop', SYSTEMD_SERVICE]))) {
    throw new Error(
      `systemctl --user stop ${SYSTEMD_SERVICE} failed. Stop it, then run this again.`,
    );
  }

  return true;
};

const stopBackend = async ({ run, listening, tick, say, checkout }: Options) => {
  if (!(await listening())) return false;

  say('== stopping the backend (it finishes running work first)');
  await run([process.execPath, 'run', 'backend:stop'], checkout);

  if (!(await waitFor(async () => !(await listening()), 90, tick))) {
    throw new Error(
      `The backend is still running on port ${BACKEND_PORT}. Stop it, then run this again.`,
    );
  }

  return true;
};

const BundleVersion = z.object({ CFBundleVersion: z.string() });

const bundleVersion = async (app: string) => {
  try {
    return BundleVersion.parse(parse(await readFile(join(app, 'Contents/Info.plist'), 'utf8')))
      .CFBundleVersion;
  } catch {
    return undefined;
  }
};

const runningBuild = async ({ platform, home, run, app = APP }: Options) => {
  if (platform === 'darwin') {
    return knownCommit(await bundleVersion(app));
  }

  const directory = await systemdCheckout(home);

  if (!directory) return undefined;

  const { exitCode, stdout } = await run([
    'git',
    '-C',
    directory,
    'rev-parse',
    '--short=9',
    'HEAD',
  ]);

  return exitCode === 0 ? knownCommit(stdout.trim()) : undefined;
};

// The Mac app starts its own backend, with the Local Network access a checkout's backend lacks.
const startAgain = async ({ platform, run, say, app = APP }: Options, stopped: Stopped) => {
  const command =
    platform === 'darwin' && (stopped.app || stopped.backend)
      ? ['/usr/bin/open', app]
      : stopped.service
        ? ['systemctl', '--user', 'start', SYSTEMD_SERVICE]
        : undefined;

  if (!command) {
    if (stopped.backend) say('   The backend was stopped; start it again the way you started it.');

    return;
  }

  say(`== starting Visor again: ${command.join(' ')}`);

  if (!(await succeeds(run, command))) {
    say(`   That failed, so Visor isn't running. Run it yourself: ${command.join(' ')}`);
  }
};

export const visorControl = (options: Options): VisorControl => ({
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
