import { constants as fsConstants } from 'node:fs';
import { access } from 'node:fs/promises';
import { constants as osConstants, homedir, tmpdir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';

import {
  bundleLayout,
  DEFAULT_APPLICATIONS,
  DESKTOP_RUNTIME,
  MAC_APP,
} from '@visor/shared/build/desktop-runtime';
import { execa } from 'execa';

const LINUX_APP_DIRECTORY = '/opt/visor-desktop';

const bundledBackend = async (applications: string | undefined, platform = process.platform) => {
  const linuxDefault = platform === 'linux' && applications === undefined;
  const layout = bundleLayout(linuxDefault ? 'linux-x64' : 'macos-arm64');

  const app = linuxDefault
    ? LINUX_APP_DIRECTORY
    : join(applications ?? DEFAULT_APPLICATIONS, layout.bundle);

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

const agentDirectoryEnvironment = () => {
  const configured = process.env.PI_CODING_AGENT_DIR;

  if (!configured) return {};

  if (/\p{Cc}/u.test(configured)) {
    throw new Error('PI_CODING_AGENT_DIR contains control characters.');
  }

  return {
    PI_CODING_AGENT_DIR:
      configured.startsWith('~') || isAbsolute(configured) ? configured : resolve(configured),
  };
};

const backendEnvironment = () => ({
  extendEnv: false,
  env: {
    HOME: homedir(),
    TMPDIR: tmpdir(),
    PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
    ...agentDirectoryEnvironment(),
  },
});

export const runDurableCli = async (args: string[], applications?: string) => {
  const bundled = await bundledBackend(applications);

  if (!bundled) {
    const linuxDefault = process.platform === 'linux' && applications === undefined;

    process.stderr.write(
      linuxDefault
        ? `Visor is unavailable. Install visor-desktop in ${LINUX_APP_DIRECTORY}, or run bun run profile from a checkout.\n`
        : `Visor is unavailable. Install ${MAC_APP} in ${applications ?? DEFAULT_APPLICATIONS} (macOS) with its bundled backend CLI.\n`,
    );

    return 1;
  }

  let environment: ReturnType<typeof backendEnvironment>;

  try {
    environment = backendEnvironment();
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);

    return 1;
  }

  const result = await execa(bundled.executable, [...bundled.args, ...args], {
    ...environment,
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

export const readDurableCli = async (args: string[], applications?: string) => {
  const bundled = await bundledBackend(applications);

  if (!bundled) throw new Error(`${MAC_APP} is not installed.`);

  const { stdout } = await execa(bundled.executable, [...bundled.args, ...args], {
    ...backendEnvironment(),
    stdin: 'ignore',
    timeout: READ_TIMEOUT_MS,
  });

  return stdout;
};
