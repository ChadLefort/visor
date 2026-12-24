import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { firstAnswer } from '@visor/app/desktop/backend-smoke';
import { SYSTEM_PATH } from '@visor/app/desktop/identity';
import { runCommand, verifyMacRelease } from '@visor/app/desktop/mac-release';
import { freePort } from '@visor/app/src/lib/ports.server';
import { capture } from '@visor/app/src/lib/processes/capture';
import { bundleLayout, DESKTOP_RUNTIME, MAC_APP } from '@visor/shared/build/desktop-runtime';
import { TERMINAL_PACKAGE } from '@visor/shared/build/terminal-package.node';
import { VISOR_PROFILE } from '@visor/shared/profile/profile-layout';

const NOTICES = 'licenses/THIRD-PARTY-NOTICES.md';
const START_MS = 60_000;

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

/** The DMG and its app as someone downloads them; without `notarized`, all but Apple's approval. */
export const checkDmg = async (dmg: string, notarized: boolean) => {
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

    const assessed = await verifyMacRelease({ app, dmg }, { signed: notarized, notarized });

    if (!notarized) return;

    await requireDeveloperId(app);

    if (!/^source=Notarized Developer ID/m.test(assessed.app.output)) {
      throw new Error(`macOS doesn't take ${app} for notarized: ${assessed.app.output}`);
    }
  } finally {
    await runCommand(['/usr/bin/hdiutil', 'detach', mount]);
    await rm(mount, { recursive: true, force: true });
  }
};

// oxlint-disable-next-line visor/comments -- `durable start` reads the OS account's home, whatever HOME says
// It would also want the port the owner's own Visor holds, so the backend starts here with a free one,
// as `durable start` would start it, and `visor` then finds and stops it.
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

  const backend = capture(
    [
      join(visor, TERMINAL_PACKAGE.bun),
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

  try {
    const status = await firstAnswer(`http://127.0.0.1:${port}/`, backend, Date.now() + START_MS);

    if (status === undefined || status >= 500) {
      stop.abort();
      throw new Error(`Visor for the terminal didn't start: ${(await backend).stderr.trim()}`);
    }

    await visorCli('durable', 'stop');

    const { ok, stderr } = await backend;

    if (!ok) throw new Error(`Visor for the terminal didn't stop cleanly: ${stderr.trim()}`);
  } finally {
    stop.abort();
    await backend;
  }
};

/** Runs the package as someone who unpacked it, under a home of its own. */
export const checkTerminal = async (archive: string, notarized: boolean) => {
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
      ...(notarized ? ['-R=notarized', '--check-notarization'] : []),
      bun,
    ]);
    await startAndStop(visor, scratch);
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
};
