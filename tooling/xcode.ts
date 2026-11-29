// What the iPhone app's tooling shares: where its Swift lives, and Xcode's own toolchain.
import { existsSync } from 'node:fs';

import { z } from 'zod';

import { ROOT } from './repo';

export const IOS = 'apps/ios';

// The terminal's package links libghostty-vt, which `bun run ios:ghostty` builds and git ignores.
export const GHOSTTY_PACKAGE = `${IOS}/GhosttyVT`;

export const WHISPER_PACKAGE = `${IOS}/WhisperCore`;

export const IOS_SWIFT_FOLDERS = [
  `${IOS}/Visor`,
  `${IOS}/VisorWidgets`,
  `${IOS}/VisorShare`,
  `${IOS}/VisorNotifications`,
  `${IOS}/VisorUITests`,
  `${IOS}/VisorSnapshotTests`,
  `${IOS}/Shared`,
  `${IOS}/VisorKit`,
  GHOSTTY_PACKAGE,
  WHISPER_PACKAGE,
];

// xcode-select often points at the Command Line Tools, which have no swift-format or iOS SDKs.
const XCODE = '/Applications/Xcode.app/Contents/Developer';

/** This process's environment, with DEVELOPER_DIR at Xcode unless the caller chose one. */
export const xcodeEnv = () => ({
  ...process.env,
  ...(!process.env.DEVELOPER_DIR && existsSync(XCODE) ? { DEVELOPER_DIR: XCODE } : {}),
});

/** The phone the simulator runs share, so their timings and images match from run to run. */
export const SIMULATOR_DEVICE = 'com.apple.CoreSimulator.SimDeviceType.iPhone-17';

// iOS 27.2's first release. Another 27.2 build ships for newer phones, so the build decides.
export const SIMULATOR_RUNTIME_BUILD = '24B8117';

export const simctl = (args: string[]) => {
  const ran = Bun.spawnSync(['xcrun', 'simctl', ...args], {
    env: xcodeEnv(),
    stdout: 'pipe',
    stderr: 'pipe',
  });

  if (ran.exitCode !== 0)
    throw new Error(`simctl ${args[0]} failed: ${ran.stderr.toString().trim()}`);

  return ran.stdout.toString().trim();
};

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

export const pinnedRuntime = () =>
  Runtimes.parse(JSON.parse(simctl(['list', 'runtimes', '--json']))).runtimes.find(
    (runtime) => runtime.isAvailable && runtime.buildversion === SIMULATOR_RUNTIME_BUILD,
  );

export const swiftFiles = async (folders: readonly string[] = IOS_SWIFT_FOLDERS) => {
  const files: string[] = [];

  for (const folder of folders)
    for await (const file of new Bun.Glob('**/*.swift').scan({ cwd: `${ROOT}/${folder}` }))
      if (!file.startsWith('.build/')) files.push(`${folder}/${file}`);

  return files.sort();
};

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
      .filter((line) => line.startsWith(`${ROOT}/${IOS}/`) && line.includes(': warning: ')),
  ),
];
