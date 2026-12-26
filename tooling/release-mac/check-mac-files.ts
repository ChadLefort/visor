import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { firstAnswer, stopOnSignals } from '@visor/app/desktop/backend-smoke';
import { SYSTEM_PATH } from '@visor/app/desktop/identity';
import { runCommand, verifyMacRelease } from '@visor/app/desktop/mac-release';
import { freePort } from '@visor/app/src/lib/ports.server';
import { capture } from '@visor/app/src/lib/processes/capture';
import { bundleLayout, DESKTOP_RUNTIME, MAC_APP } from '@visor/shared/build/desktop-runtime';
import { TERMINAL_PACKAGE } from '@visor/shared/build/terminal-package.node';
import { VISOR_PROFILE } from '@visor/shared/profile/profile-layout';

const NOTICES = 'licenses/THIRD-PARTY-NOTICES.md';
const START_MS = 60_000;
const STOP_MS = 1000;

const requireNotices = async (path: string) => {
  if (!(await Bun.file(path).exists()) || !Bun.file(path).size) {
    throw new Error(`The third-party notices aren't at ${path}.`);
  }
};

const requireDeveloperId = async (app: string) => {
  const { stderr } = await capture(['/usr/bin/codesign', '-dv', '--verbose=2', app]);

  if (!/^Authority=Developer ID Application/m.test(stderr)) {
    throw new Error(`${app} isn't signed with a Developer ID.`);
  }
};

export const checkDmg = async (dmg: string) => {
  const mount = await realpath(await mkdtemp(join(tmpdir(), 'visor-dmg-')));
  const app = join(mount, MAC_APP);

  await runCommand([
    '/usr/bin/hdiutil',
    'attach',
    '-nobrowse',
    '-readonly',
    '-mountpoint',
    mount,
    dmg,
  ]);

  try {
    await requireNotices(join(app, bundleLayout('macos-arm64').app, NOTICES));

    const assessed = await verifyMacRelease({ app, dmg }, { signed: true, notarized: true });

    await requireDeveloperId(app);

    if (!/^source=Notarized Developer ID/m.test(assessed.app.output)) {
      throw new Error(`macOS doesn't take ${app} for notarized: ${assessed.app.output}`);
    }
  } finally {
    await runCommand(['/usr/bin/hdiutil', 'detach', mount]);
    await rm(mount, { recursive: true, force: true });
  }
};

const LOGIN_SHELLS = ['/bin/zsh', '/bin/bash', '/bin/sh'];

const READ_SHELL = `
const [module, shell] = process.argv.slice(1);
const { loadOwnerEnvironment } = await import(module);
const { FROM_PROFILE } = await loadOwnerEnvironment({ shell, resolveHome: async () => process.env.HOME });
process.exit(FROM_PROFILE === 'yes' ? 0 : 1);
`;

const readLoginShells = async (visor: string, home: string, env: NodeJS.ProcessEnv) => {
  const module = join(visor, TERMINAL_PACKAGE.app, 'src/server/local-backend/owner-environment.ts');

  for (const profile of ['.zprofile', '.bash_profile', '.profile']) {
    await Bun.write(join(home, profile), 'export FROM_PROFILE=yes\n');
  }

  for (const shell of LOGIN_SHELLS) {
    const { ok, stderr } = await capture(
      [join(visor, TERMINAL_PACKAGE.background), '--no-env-file', '-e', READ_SHELL, module, shell],
      { cwd: home, env },
    );

    if (!ok) throw new Error(`Visor for the terminal can't read ${shell}: ${stderr.trim()}`);
  }
};

type Backend = ReturnType<typeof capture>;

// oxlint-disable-next-line visor/comments -- the packed `visor` exits 0 when it finds no backend to stop
// The page answers a moment before the backend takes commands, so one stop can miss it.
const stopBackend = async (stop: () => Promise<void>, backend: Backend) => {
  const deadline = Date.now() + START_MS;

  while (Date.now() < deadline) {
    await stop();

    const ended = await Promise.race([backend, Bun.sleep(STOP_MS)]);

    if (ended) return ended;
  }

  throw new Error("Visor for the terminal didn't stop.");
};

// oxlint-disable-next-line visor/comments -- `durable start` reads the OS account's home, whatever HOME says
// It would also want the port the owner's own Visor holds, so the backend starts here with a free one
// and without the login shell, and `visor` then finds and stops it.
const startAndStop = async (visor: string, scratch: string) => {
  const home = join(scratch, 'home');
  const app = join(visor, TERMINAL_PACKAGE.app);
  const port = freePort();
  const stop = new AbortController();
  const env = { HOME: home, TMPDIR: scratch, PATH: SYSTEM_PATH };
  const cli = join(visor, TERMINAL_PACKAGE.visor);

  const visorCli = async (...args: string[]) => {
    const { ok, stdout, stderr } = await capture([cli, ...args], { cwd: scratch, env });

    if (!ok) throw new Error(`visor ${args.join(' ')} failed: ${stderr.trim() || stdout.trim()}`);

    console.log(stdout.trim());
  };

  await mkdir(home, { mode: 0o700 });
  await visorCli('--version');
  await readLoginShells(visor, home, env);

  const backend = capture(
    [
      join(visor, TERMINAL_PACKAGE.background),
      '--no-env-file',
      join(app, 'src/server/local-backend/daemon.ts'),
      DESKTOP_RUNTIME.ownerEnvironmentReady,
      '--root',
      join(home, VISOR_PROFILE),
      '--resources',
      join(app, 'dist'),
      '--port',
      String(port),
    ],
    { cwd: scratch, env, signal: stop.signal },
  );

  const end = async () => {
    stop.abort();
    await backend;
  };

  const releaseSignals = stopOnSignals(end);

  try {
    const status = await firstAnswer(`http://127.0.0.1:${port}/`, backend, Date.now() + START_MS);

    if (status === undefined || status >= 500) {
      stop.abort();
      throw new Error(`Visor for the terminal didn't start: ${(await backend).stderr.trim()}`);
    }

    const { ok, stderr } = await stopBackend(() => visorCli('durable', 'stop'), backend);

    if (!ok) throw new Error(`Visor for the terminal didn't stop cleanly: ${stderr.trim()}`);
  } finally {
    releaseSignals();
    await end();
  }
};

export const checkTerminal = async (archive: string) => {
  // oxlint-disable-next-line visor/comments -- macOS limits a socket's path to 104 characters
  // The profile's control socket needs a short path.
  const scratch = await realpath(await mkdtemp('/tmp/visor-release-'));
  const visor = join(scratch, TERMINAL_PACKAGE.directory);
  const bun = join(visor, TERMINAL_PACKAGE.bun);

  try {
    await runCommand(['/usr/bin/tar', '-xzf', archive, '-C', scratch]);
    await requireNotices(join(visor, NOTICES));
    await runCommand([
      '/usr/bin/codesign',
      '--verify',
      '--strict',
      '-R=notarized',
      '--check-notarization',
      bun,
    ]);
    await startAndStop(visor, scratch);
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
};
