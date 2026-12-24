import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

import { withoutNotaryCredentials } from '@visor/app/desktop/notary-credentials';
import { z } from 'zod';

import { ROOT } from '../repo';

export const IOS = 'apps/ios';

export const MACOS = 'apps/macos';

export const APPLE = 'packages/apple';

export const VISORKIT = `${APPLE}/VisorKit`;

// The terminal's package links libghostty-vt, which `bun run ios:ghostty` builds and git ignores.
export const GHOSTTY_PACKAGE = `${APPLE}/GhosttyVT`;

export const WHISPER_PACKAGE = `${APPLE}/WhisperCore`;

export const SWIFT_DIRECTORIES = [
  `${IOS}/Visor`,
  `${IOS}/VisorWidgets`,
  `${IOS}/VisorShare`,
  `${IOS}/VisorNotifications`,
  `${IOS}/VisorUITests`,
  `${IOS}/VisorSnapshotTests`,
  `${IOS}/VisorTests`,
  `${IOS}/Shared`,
  `${MACOS}/VisorMac`,
  `${APPLE}/VisorLook`,
  `${APPLE}/VisorUI`,
  VISORKIT,
  GHOSTTY_PACKAGE,
  WHISPER_PACKAGE,
];

// xcode-select often points at the Command Line Tools, which have no swift-format or iOS SDKs.
const XCODE = '/Applications/Xcode.app/Contents/Developer';

export const xcodeEnv = () => ({
  ...withoutNotaryCredentials(process.env),
  ...(!process.env.DEVELOPER_DIR && existsSync(XCODE) ? { DEVELOPER_DIR: XCODE } : {}),
});

/** The phone the simulator runs share, so their timings and images match from run to run. */
const SIMULATOR_DEVICE = 'com.apple.CoreSimulator.SimDeviceType.iPhone-17';

const SIMULATOR_RUNTIME_VERSION = '27.2';

// iOS 27.2's first release. Another 27.2 build ships for newer phones, so the build decides.
const SIMULATOR_RUNTIME_BUILD = '24B8117';

// oxlint-disable-next-line visor/comments
// Kept between runs, outside the checkout so the demo's dev server never sees it, so a run after a
// small change builds only what changed. Not in the temp folder, where macOS deletes what nothing
// has read for three days: half a package cache builds nothing.
export const keptDerivedData = (name: string) =>
  join(homedir(), 'Library/Caches/dev.visor.xcode', name);

// oxlint-disable-next-line visor/comments -- ad-hoc signing ('-') needs no development team
// Signed to run locally, so the Mac app's build needs no team.
export const MAC_SIGNING = ['CODE_SIGN_IDENTITY=-', 'DEVELOPMENT_TEAM='];

export const simctl = (args: string[]) => {
  const ran = Bun.spawnSync(['xcrun', 'simctl', ...args], {
    env: xcodeEnv(),
    stdout: 'pipe',
    stderr: 'pipe',
  });

  if (ran.exitCode !== 0) {
    throw new Error(`simctl ${args[0]} failed: ${ran.stderr.toString().trim()}`);
  }

  return ran.stdout.toString().trim();
};

// oxlint-disable-next-line visor/comments
// A new simulator keeps setting itself up after `boot` returns, which would slow the first launches.
export const bootFully = (device: string) => simctl(['bootstatus', device, '-b']);

const Runtimes = z.object({
  runtimes: z.array(
    z.object({
      identifier: z.string(),
      version: z.string(),
      buildversion: z.string(),
      isAvailable: z.boolean(),
    }),
  ),
});

export const requirePinnedRuntime = (what: string) => {
  const runtime = Runtimes.parse(JSON.parse(simctl(['list', 'runtimes', '--json']))).runtimes.find(
    (each) => each.isAvailable && each.buildversion === SIMULATOR_RUNTIME_BUILD,
  );

  if (!runtime) {
    throw new Error(
      `${what} on iOS ${SIMULATOR_RUNTIME_VERSION} (${SIMULATOR_RUNTIME_BUILD}), which this Mac doesn't have. Add it in Xcode's Components settings.`,
    );
  }

  return runtime;
};

const projectOf = (scheme: string) =>
  scheme === 'VisorMac' ? `${MACOS}/VisorMac.xcodeproj` : `${IOS}/Visor.xcodeproj`;

export const xcodebuildArgs = (action: string, scheme: string, args: readonly string[] = []) => [
  action,
  '-project',
  projectOf(scheme),
  '-scheme',
  scheme,
  '-onlyUsePackageVersionsFromResolvedFile',
  ...args,
];

const SIGNAL_EXITS = { SIGHUP: 129, SIGINT: 130, SIGTERM: 143 } as const;

export const exitOnSignal = (cleanUp: () => void) => {
  for (const [signal, code] of Object.entries(SIGNAL_EXITS)) {
    process.once(signal, () => {
      cleanUp();
      process.exit(code);
    });
  }
};

// oxlint-disable-next-line visor/comments -- a signal skips finally
// Ctrl-C, a timeout's SIGTERM or a closed terminal's SIGHUP ends Bun without running finally, which
// would leave the simulators behind, about 6 GB each once booted.
export const withSimulators = async <Result>(
  names: readonly string[],
  runtime: string,
  use: (devices: string[]) => Promise<Result>,
  stop?: () => unknown,
) => {
  const devices: string[] = [];
  let deleted = false;

  const deleteAll = () => {
    if (deleted || !devices.length) return;

    deleted = true;
    simctl(['delete', ...devices]);
  };

  const traps = Object.entries(SIGNAL_EXITS).map(([signal, code]) => {
    const trap = () => {
      const stopping = stop?.();

      try {
        deleteAll();
      } finally {
        void Promise.resolve(stopping).finally(() => process.exit(code));
      }
    };

    process.once(signal, trap);

    return () => process.off(signal, trap);
  });

  try {
    for (const name of names) devices.push(simctl(['create', name, SIMULATOR_DEVICE, runtime]));

    return await use(devices);
  } finally {
    for (const untrap of traps) untrap();

    deleteAll();
  }
};

export const swiftFiles = async (directories: readonly string[] = SWIFT_DIRECTORIES) => {
  const files: string[] = [];

  for (const directory of directories) {
    for await (const file of new Bun.Glob('**/*.swift').scan({ cwd: `${ROOT}/${directory}` })) {
      if (!file.startsWith('.build/')) files.push(`${directory}/${file}`);
    }
  }

  return files.sort();
};

const APP_FOLDERS = [IOS, MACOS, APPLE].map((folder) => `${ROOT}/${folder}/`);

/**
 * The warnings a verbose build's log has for the app's own Swift. Warnings are errors in its targets
 * and packages, but the compiler still lets a few concurrency ones through as warnings.
 */
export const appWarnings = (log: string) => [
  ...new Set(
    log
      .split('\n')
      // The compiler colours its words even into a pipe.
      .map((line) => Bun.stripANSI(line))
      .filter(
        (line) =>
          APP_FOLDERS.some((folder) => line.startsWith(folder)) && line.includes(': warning: '),
      ),
  ),
];
