import { constants as fsConstants } from 'node:fs';
import { access } from 'node:fs/promises';
import { constants as osConstants, homedir, tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  bundleLayout,
  DEFAULT_APPLICATIONS,
  DESKTOP_RUNTIME,
  MAC_APP,
} from '@visor/shared/desktop-runtime';
import { execa } from 'execa';

// The backend CLI bundled in the installed Visor.app, and the Bun that runs it; undefined without them.
const bundledBackend = async (applications: string) => {
  const layout = bundleLayout('macos-arm64');
  const app = join(applications, layout.bundle);
  const executable = join(app, layout.bun);
  const backend = join(app, layout.app, DESKTOP_RUNTIME.cli);

  try {
    await access(executable, fsConstants.X_OK);
    await access(backend, fsConstants.R_OK);
  } catch {
    return undefined;
  }

  return { executable, args: ['--no-env-file', backend] };
};

// The backend gets only a minimal environment.
const backendEnvironment = () => ({
  extendEnv: false,
  env: { HOME: homedir(), TMPDIR: tmpdir(), PATH: '/usr/bin:/bin:/usr/sbin:/sbin' },
});

/**
 * `visor durable <args>` runs the backend CLI bundled in the installed Visor.app with the same arguments,
 * so the backend owns their validation and help.
 */
export const runDurableCli = async (args: string[], applications = DEFAULT_APPLICATIONS) => {
  const bundled = await bundledBackend(applications);

  if (!bundled) {
    process.stderr.write(
      `Visor is unavailable. Install ${MAC_APP} in ${applications} (macOS) with its bundled backend CLI.\n`,
    );

    return 1;
  }

  const result = await execa(bundled.executable, [...bundled.args, ...args], {
    ...backendEnvironment(),
    stdio: 'inherit',
    reject: false,
  });

  if (result.exitCode !== undefined) return result.exitCode;

  if (result.signal) return 128 + osConstants.signals[result.signal];

  process.stderr.write(`Unable to run the Visor backend CLI: ${result.message}\n`);

  return 1;
};

// The backend answers its control socket in a few seconds or not at all.
const READ_TIMEOUT_MS = 10_000;

/** Runs the bundled backend CLI quietly and resolves with what it printed; throws when it fails. */
export const readDurableCli = async (args: string[], applications = DEFAULT_APPLICATIONS) => {
  const bundled = await bundledBackend(applications);

  if (!bundled) throw new Error(`${MAC_APP} is not installed.`);

  const { stdout } = await execa(bundled.executable, [...bundled.args, ...args], {
    ...backendEnvironment(),
    stdin: 'ignore',
    timeout: READ_TIMEOUT_MS,
  });

  return stdout;
};
