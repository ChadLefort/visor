import { cp, lstat, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';

import { extractBackendPayload, installBackendPayload } from '@visor/app/desktop/backend-payload';
import { stageDesktop } from '@visor/app/desktop/build-artifact';
import { readInfoPlist, writeInfoPlist } from '@visor/app/desktop/info-plist';
import {
  notarizeAndStaple,
  packageMacRelease,
  verifyMacRelease,
} from '@visor/app/desktop/mac-release';
import { sha256 } from '@visor/app/desktop/runtime-integrity';
import { RELEASE } from '@visor/app/desktop/stage-layout';
import { APP_NAME, BUNDLE_ID, desktopPlatform, MAC_APP } from '@visor/shared/build/desktop-runtime';
import * as z from 'zod/mini';

import { ROOT } from '../repo';
import { xcodebuild } from './bench-build';
import { installCefIntoApp } from './ios-cef';
import { linkGhostty } from './ios-ghostty';
import { keptDerivedData, MAC_SIGNING } from './xcode';

const BACKEND_ENTITLEMENTS = join(ROOT, 'apps/app/desktop/entitlements.plist');
const HOST_ENTITLEMENTS = join(ROOT, 'apps/ios/VisorMac/VisorMac.entitlements');
const DEFAULT_OUTPUT = join(ROOT, 'apps/app', RELEASE);

const USAGE = `Usage:
  bun run mac:release [options]
  bun run mac:release notarize <path.dmg|path.app> [--notary-profile <profile>]

Build options:
  --identity <name>        Codesign identity (default: VISOR_SIGN_IDENTITY)
  --ad-hoc                 Allow ad-hoc signing when no identity is provided
  --bundle-id <id>         Release bundle identifier (default: ${BUNDLE_ID})
  --output <dir>           Output directory for DMG and .sha256 (default: apps/app/${RELEASE})
  --derived-data <dir>     Xcode DerivedData path (default: temp dir)
  --payload <dir>          Reuse an existing backend payload directory
  --notarize               Submit to Apple notarytool and staple (off by default)
  --no-notarize            Skip notarization (default)
  --dry-run                Local dry run (implies --no-notarize)
  --notary-profile <name>  Keychain profile name for xcrun notarytool (default: APPLE_NOTARY_PROFILE)
  -h, --help               Show this help`;

export type BuildCommand = {
  kind: 'build';
  identity?: string;
  adHoc: boolean;
  bundleId: string;
  output: string;
  derivedData: string;
  payload?: string;
  notarize: boolean;
  dryRun: boolean;
  notaryProfile?: string;
};

export type NotarizeCommand = {
  kind: 'notarize';
  target: string;
  notaryProfile?: string;
};

export type HelpCommand = {
  kind: 'help';
};

export type ReleaseCommand = BuildCommand | NotarizeCommand | HelpCommand;

const takeValue = (args: readonly string[], index: number, flag: string) => {
  const value = args[index + 1];

  if (!value || value.startsWith('-')) {
    throw new Error(`${flag} requires a value.`);
  }

  return value;
};

const parseNotarizeArgs = (args: readonly string[], env: NodeJS.ProcessEnv): NotarizeCommand => {
  let target: string | undefined;
  let notaryProfile = env.APPLE_NOTARY_PROFILE;

  for (let index = 1; index < args.length; index++) {
    const arg = args[index] ?? '';

    if (arg === '--notary-profile') {
      notaryProfile = takeValue(args, index, arg);
      index++;
    } else if (arg.startsWith('-')) {
      throw new Error(`Unknown notarize option: ${arg}`);
    } else if (!target) {
      target = resolve(arg);
    } else {
      throw new Error(`Unexpected argument: ${arg}`);
    }
  }

  if (!target) {
    throw new Error(
      'Usage: bun run mac:release notarize <path.dmg|path.app> [--notary-profile <profile>]',
    );
  }

  return { kind: 'notarize', target, notaryProfile };
};

const parseBuildArgs = (args: readonly string[], env: NodeJS.ProcessEnv): BuildCommand => {
  let identity = env.VISOR_SIGN_IDENTITY;
  let adHoc = false;
  let bundleId = BUNDLE_ID;
  let output = DEFAULT_OUTPUT;
  let derivedData = keptDerivedData('visor-mac-release');
  let payload: string | undefined;
  let notarize: boolean | undefined;
  let dryRun = false;
  let notaryProfile = env.APPLE_NOTARY_PROFILE;

  for (let index = 0; index < args.length; index++) {
    const arg = args[index] ?? '';

    if (arg === '--identity') {
      identity = takeValue(args, index, arg);
      index++;
    } else if (arg === '--ad-hoc') {
      adHoc = true;
    } else if (arg === '--bundle-id') {
      bundleId = takeValue(args, index, arg);
      index++;
    } else if (arg === '--output') {
      output = resolve(takeValue(args, index, arg));
      index++;
    } else if (arg === '--derived-data') {
      derivedData = resolve(takeValue(args, index, arg));
      index++;
    } else if (arg === '--payload') {
      payload = resolve(takeValue(args, index, arg));
      index++;
    } else if (arg === '--notarize') {
      if (notarize === false || dryRun) {
        throw new Error('--notarize cannot be combined with --no-notarize or --dry-run.');
      }

      notarize = true;
    } else if (arg === '--no-notarize' || arg === '--dry-run') {
      if (notarize === true) {
        throw new Error(`--notarize cannot be combined with ${arg}.`);
      }

      if (arg === '--dry-run') dryRun = true;

      notarize = false;
    } else if (arg === '--notary-profile') {
      notaryProfile = takeValue(args, index, arg);
      index++;
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  const shouldNotarize = notarize ?? false;

  if (!identity && !adHoc) {
    throw new Error(
      'Signing identity is required: pass --identity "<Developer ID Application: ...>", set VISOR_SIGN_IDENTITY, or pass --ad-hoc.',
    );
  }

  if (shouldNotarize && !identity) {
    throw new Error('Notarizing requires a Developer ID signing identity.');
  }

  return {
    kind: 'build',
    identity,
    adHoc,
    bundleId,
    output,
    derivedData,
    payload,
    notarize: shouldNotarize,
    dryRun,
    notaryProfile,
  };
};

export const parseMacReleaseArgs = (
  args: readonly string[],
  env: NodeJS.ProcessEnv = process.env,
): ReleaseCommand => {
  if (args.includes('-h') || args.includes('--help')) return { kind: 'help' };

  if (args[0] === 'notarize') return parseNotarizeArgs(args, env);

  return parseBuildArgs(args, env);
};

const appVersion = async () => {
  const pkg = z
    .object({ version: z.string() })
    .safeParse(await Bun.file(join(ROOT, 'apps/app/package.json')).json());

  if (!pkg.success) throw new Error("The app's package.json has no version.");

  return pkg.data.version;
};

const buildNativeApp = async (command: BuildCommand, version: string) => {
  await linkGhostty();
  console.log(`Building VisorMac (Release, ${version}, ${command.bundleId})...`);
  xcodebuild('VisorMac', 'build', [
    '-configuration',
    'Release',
    '-destination',
    'platform=macOS',
    '-derivedDataPath',
    command.derivedData,
    ...MAC_SIGNING,
    `PRODUCT_BUNDLE_IDENTIFIER=${command.bundleId}`,
    `INFOPLIST_KEY_CFBundleDisplayName=${APP_NAME}`,
    `MARKETING_VERSION=${version}`,
    'VISOR_KEYCHAIN_SERVICE=visor',
  ]);

  return join(command.derivedData, 'Build/Products/Release/VisorMac.app');
};

const stageBundleMetadata = async (app: string, bundleId: string, version: string) => {
  const plistPath = join(app, 'Contents/Info.plist');
  const info = await readInfoPlist(plistPath);

  if (!info) throw new Error(`Missing Info.plist in ${app}`);

  await writeInfoPlist(plistPath, {
    ...info,
    CFBundleName: APP_NAME,
    CFBundleDisplayName: APP_NAME,
    CFBundleIdentifier: bundleId,
    CFBundleShortVersionString: version,
    VisorKeychainService: 'visor',
  });
};

const attachBackendPayload = async (app: string, existingPayload?: string) => {
  if (existingPayload) {
    console.log(`Installing backend payload from ${existingPayload}...`);
    await installBackendPayload(existingPayload, app);

    return;
  }

  console.log('Staging backend payload...');

  const payload = await realpath(await mkdtemp(join(tmpdir(), 'visor-mac-payload-')));
  const staged = await stageDesktop();

  try {
    await extractBackendPayload(staged.app, payload);
    await installBackendPayload(payload, app);
  } finally {
    await rm(staged.artifact, { recursive: true, force: true });
    await rm(payload, { recursive: true, force: true });
  }
};

const runNotarizeCommand = async (command: NotarizeCommand) => {
  const { target, notaryProfile } = command;

  console.log(`Notarizing and stapling ${target}...`);
  await notarizeAndStaple(target, { profile: notaryProfile });

  const isApp = target.endsWith('.app');

  const assessments = await verifyMacRelease(isApp ? { app: target } : { dmg: target }, {
    signed: true,
    notarized: true,
  });

  console.log(JSON.stringify({ target, notarized: true, assessments }, null, 2));
};

const runBuildCommand = async (command: BuildCommand) => {
  if (desktopPlatform() !== 'macos-arm64') {
    throw new Error('The native Mac release builds on macOS arm64.');
  }

  const version = await appVersion();
  const builtApp = await buildNativeApp(command, version);

  await mkdir(command.output, { recursive: true });

  const contents = await realpath(await mkdtemp(join(tmpdir(), 'visor-mac-release-')));
  const app = join(contents, MAC_APP);

  try {
    await cp(builtApp, app, { recursive: true, verbatimSymlinks: true });
    await stageBundleMetadata(app, command.bundleId, version);
    await attachBackendPayload(app, command.payload);

    console.log('Bundling Chromium (CEF)...');
    await installCefIntoApp(app, { sign: false });

    const dmg = await packageMacRelease(app, {
      title: APP_NAME,
      version,
      output: command.output,
      contents,
      identity: command.identity,
      entitlements: BACKEND_ENTITLEMENTS,
      host: { entitlements: HOST_ENTITLEMENTS },
      notarize: command.notarize,
      notaryProfile: command.notaryProfile,
    });

    console.log('Verifying codesign and spctl assessments...');

    const assessments = await verifyMacRelease(
      { app, dmg },
      { signed: Boolean(command.identity), notarized: command.notarize },
    );

    const digest = sha256(await readFile(dmg));

    await writeFile(`${dmg}.sha256`, `${digest}  ${basename(dmg)}\n`);
    console.log(
      JSON.stringify(
        {
          package: dmg,
          sha256: digest,
          version,
          bundleId: command.bundleId,
          signed: Boolean(command.identity),
          notarized: command.notarize,
          size: (await lstat(dmg)).size,
          assessments,
        },
        null,
        2,
      ),
    );
  } finally {
    await rm(contents, { recursive: true, force: true });
  }
};

if (import.meta.main) {
  const command = parseMacReleaseArgs(process.argv.slice(2));

  if (command.kind === 'help') {
    console.log(USAGE);
    process.exit(0);
  }

  if (command.kind === 'notarize') {
    await runNotarizeCommand(command);
  } else {
    await runBuildCommand(command);
  }
}
