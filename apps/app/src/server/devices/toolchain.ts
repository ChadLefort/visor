import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { capture } from '~/server/processes/capture';
import { homeDirectory } from '~/server/runtime/home';

/** Where simulators and emulators run from on this machine, found once per listing. */
export type DeviceToolchain = {
  /** The Xcode developer folder, even when `xcode-select` points at the Command Line Tools. */
  developerDir?: string;
  xcodeProblem?: string;
  /** The Android SDK root, with `platform-tools/adb` and `emulator/emulator` in it. */
  sdk?: string;
  androidProblem?: string;
};

type Probe = {
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  home?: string;
  exists?: (path: string) => boolean;
  applications?: () => string[];
  selected?: () => Promise<string | undefined>;
  /** Whether that Xcode still has to install its first-launch components. */
  needsFirstLaunch?: (developerDir: string) => Promise<boolean>;
};

const XCODE_DEVELOPER = 'Contents/Developer';

export const simctlPath = (developerDir: string) => join(developerDir, 'usr/bin/simctl');
export const adbPath = (sdk: string) => join(sdk, 'platform-tools/adb');
export const emulatorPath = (sdk: string) => join(sdk, 'emulator/emulator');

const selectedDeveloperDir = async () => {
  const result = await capture(['/usr/bin/xcode-select', '-p'], { timeout: 5000 }).catch(
    () => undefined,
  );

  return result?.ok ? result.stdout.trim() : undefined;
};

// After an install or update, Xcode's tools install its components before they run, and simctl
// asks macOS to install Apple's software to do it. Asking only reads the status, which is 69 then.
const xcodeNeedsFirstLaunch = async (developerDir: string) => {
  const result = await capture(
    [join(developerDir, 'usr/bin/xcodebuild'), '-checkFirstLaunchStatus'],
    {
      timeout: 10_000,
    },
  ).catch(() => undefined);

  return result?.code === 69;
};

// Xcode.app first, then other copies like Xcode-beta.app, by name.
const installedXcodes = () => {
  try {
    return readdirSync('/Applications')
      .filter((name) => /^Xcode.*\.app$/.test(name))
      .sort((a, b) => (a === 'Xcode.app' ? -1 : b === 'Xcode.app' ? 1 : a.localeCompare(b)))
      .map((name) => join('/Applications', name));
  } catch {
    // No Applications folder to look in, as on Linux.

    return [];
  }
};

const findXcode = async ({
  exists = existsSync,
  applications = installedXcodes,
  selected = selectedDeveloperDir,
}: Probe) => {
  const chosen = await selected();

  // The Command Line Tools have xcrun but no simctl, so a selected one doesn't count.
  const candidates = [
    ...(chosen ? [chosen] : []),
    ...applications().map((app) => join(app, XCODE_DEVELOPER)),
  ];

  return candidates.find((folder) => exists(simctlPath(folder)));
};

const findSdk = ({ env = process.env, home = homeDirectory(), exists = existsSync }: Probe) => {
  const explicit = env.ANDROID_HOME?.trim() || env.ANDROID_SDK_ROOT?.trim();

  const candidates = explicit
    ? [explicit]
    : [join(home, 'Library/Android/sdk'), join(home, 'Android/Sdk')];

  return candidates.find((root) => exists(adbPath(root)) && exists(emulatorPath(root)));
};

const xcodeProblem = (mac: boolean, found: string | undefined) => {
  if (found) return 'No simulators until Xcode finishes setting up: open Xcode once.';

  return mac
    ? 'No simulators: install Xcode from the App Store.'
    : 'iOS simulators need a Mac with Xcode.';
};

export const findToolchain = async (probe: Probe = {}): Promise<DeviceToolchain> => {
  const mac = (probe.platform ?? process.platform) === 'darwin';
  const found = mac ? await findXcode(probe) : undefined;
  const settingUp = found ? await (probe.needsFirstLaunch ?? xcodeNeedsFirstLaunch)(found) : false;
  const developerDir = settingUp ? undefined : found;
  const sdk = findSdk(probe);

  return {
    ...(developerDir ? { developerDir } : { xcodeProblem: xcodeProblem(mac, found) }),
    ...(sdk
      ? { sdk }
      : {
          androidProblem:
            'No Android SDK: install Android Studio, or set ANDROID_HOME to an SDK with platform-tools and the emulator.',
        }),
  };
};

/**
 * The environment simctl, adb and the hub run in: Xcode and the SDK named outright, and a PATH of
 * the system's folders and the SDK's, so nothing found on the owner's PATH stands in for them.
 */
export const toolchainEnvironment = (toolchain: DeviceToolchain, env = process.env) => ({
  HOME: env.HOME ?? homeDirectory(),
  TMPDIR: env.TMPDIR ?? '',
  LANG: env.LANG ?? 'en_US.UTF-8',
  PATH: [
    ...(toolchain.sdk
      ? [join(toolchain.sdk, 'platform-tools'), join(toolchain.sdk, 'emulator')]
      : []),
    '/usr/bin',
    '/bin',
    '/usr/sbin',
    '/sbin',
  ].join(':'),
  ...(toolchain.developerDir ? { DEVELOPER_DIR: toolchain.developerDir } : {}),
  ...(toolchain.sdk ? { ANDROID_HOME: toolchain.sdk, ANDROID_SDK_ROOT: toolchain.sdk } : {}),
  FORCE_COLOR: '0',
  NO_COLOR: '1',
});
