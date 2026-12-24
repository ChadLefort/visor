import { constants as fsConstants } from 'node:fs';
import { access } from 'node:fs/promises';
import { constants as osConstants, homedir, tmpdir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';

import {
  bundleLayout,
  DEFAULT_APPLICATIONS,
  DESKTOP_RUNTIME,
  LINUX_APP_DIRECTORY,
  LINUX_PACKAGE,
  MAC_APP,
  NATIVE_MAC_APP,
} from '@visor/shared/build/desktop-runtime';
import { TERMINAL_PACKAGE, unpackedDownload } from '@visor/shared/build/terminal-package.node';
import { execa } from 'execa';

type Places = { applications?: string; from?: string };

const onLinux = ({ applications }: Places) =>
  process.platform === 'linux' && applications === undefined;

const candidates = (places: Places) => {
  const { applications, from = import.meta.dir } = places;
  const unpacked = applications === undefined ? unpackedDownload(from) : undefined;

  if (unpacked) {
    return [
      {
        executable: join(unpacked, TERMINAL_PACKAGE.bun),
        backend: join(unpacked, TERMINAL_PACKAGE.backendCli),
      },
    ];
  }

  const linux = onLinux(places);
  const layout = bundleLayout(linux ? 'linux-x64' : 'macos-arm64');

  const apps = linux
    ? [LINUX_APP_DIRECTORY]
    : [MAC_APP, NATIVE_MAC_APP].map((app) => join(applications ?? DEFAULT_APPLICATIONS, app));

  return apps.map((app) => ({
    executable: join(app, layout.bun),
    backend: join(app, layout.app, DESKTOP_RUNTIME.cli),
  }));
};

const missing = (places: Places) =>
  onLinux(places)
    ? `Visor is unavailable. Install ${LINUX_PACKAGE} in ${LINUX_APP_DIRECTORY}, or run bun run profile from a checkout.`
    : `Visor is unavailable. Install ${NATIVE_MAC_APP} in ${places.applications ?? DEFAULT_APPLICATIONS} (macOS) with its bundled backend CLI.`;

const bundledBackend = async (places: Places) => {
  for (const { executable, backend } of candidates(places)) {
    try {
      await access(executable, fsConstants.X_OK);
      await access(backend, fsConstants.R_OK);
    } catch {
      continue;
    }

    return { executable, args: ['--no-env-file', backend] };
  }

  return { missing: missing(places) };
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

// oxlint-disable-next-line visor/comments -- Bun's own config lookup
// Bun reads the bunfig.toml of the directory it starts in, which here would be a project's own.
const backendProcess = (executable: string) => ({
  cwd: dirname(executable),
  extendEnv: false,
  env: {
    HOME: homedir(),
    TMPDIR: tmpdir(),
    PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
    ...agentDirectoryEnvironment(),
  },
});

export const runDurableCli = async (args: string[], places: Places = {}) => {
  const bundled = await bundledBackend(places);

  if ('missing' in bundled) {
    process.stderr.write(`${bundled.missing}\n`);

    return 1;
  }

  let options: ReturnType<typeof backendProcess>;

  try {
    options = backendProcess(bundled.executable);
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);

    return 1;
  }

  const result = await execa(bundled.executable, [...bundled.args, ...args], {
    ...options,
    stdio: 'inherit',
    reject: false,
  });

  if (result.exitCode !== undefined) return result.exitCode;

  if (result.signal) return 128 + osConstants.signals[result.signal];

  process.stderr.write(`Unable to run the Visor backend CLI: ${result.message}\n`);

  return 1;
};

// oxlint-disable-next-line visor/comments -- how long the backend CLI itself waits
// A first start creates the profile and waits up to 15 seconds for the backend to answer.
const START_TIMEOUT_MS = 30_000;

export const startDurable = async (places: Places = {}) => {
  const bundled = await bundledBackend(places);

  if ('missing' in bundled) return false;

  await execa(bundled.executable, [...bundled.args, 'start'], {
    ...backendProcess(bundled.executable),
    stdin: 'ignore',
    timeout: START_TIMEOUT_MS,
  });

  return true;
};

// The backend answers its control socket in a few seconds or not at all.
const READ_TIMEOUT_MS = 10_000;

export const readDurableCli = async (args: string[], places: Places = {}) => {
  const bundled = await bundledBackend(places);

  if ('missing' in bundled) throw new Error(bundled.missing);

  const { stdout } = await execa(bundled.executable, [...bundled.args, ...args], {
    ...backendProcess(bundled.executable),
    stdin: 'ignore',
    timeout: READ_TIMEOUT_MS,
  });

  return stdout;
};
