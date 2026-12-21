import { cp, lstat, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';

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
import {
  desktopPlatform,
  NATIVE_APP_NAME,
  NATIVE_BUNDLE_ID,
  NATIVE_KEYCHAIN_SERVICE,
} from '@visor/shared/build/desktop-runtime';
import * as z from 'zod/mini';

import { ROOT } from '../repo';
import { xcodebuild } from './bench-build';
import { installCefIntoApp } from './ios-cef';
import { linkGhostty } from './ios-ghostty';
import { parseMacReleaseArgs } from './mac-release-args';
import type { BuildCommand, NotarizeCommand } from './mac-release-args';
import { MAC_SIGNING } from './xcode';

const BACKEND_ENTITLEMENTS = join(ROOT, 'apps/app/desktop/entitlements.plist');
const HOST_ENTITLEMENTS = join(ROOT, 'apps/ios/VisorMac/VisorMac.entitlements');

const USAGE = `Usage:
  bun run mac:release [options]
  bun run mac:release notarize <path.dmg|path.app> [--notary-profile <profile>]

Build options:
  --identity <name>        Codesign identity (default: VISOR_SIGN_IDENTITY)
  --ad-hoc                 Allow ad-hoc signing when no identity is provided
  --bundle-id <id>         Release bundle identifier (default: ${NATIVE_BUNDLE_ID})
  --output <dir>           Output directory for DMG and .sha256 (default: apps/app/${RELEASE})
  --derived-data <dir>     Xcode DerivedData path (default: temp dir)
  --payload <dir>          Reuse an existing backend payload directory
  --notarize               Submit to Apple notarytool and staple (off by default)
  --no-notarize            Skip notarization (default)
  --dry-run                Local dry run (implies --no-notarize)
  --notary-profile <name>  Keychain profile name for xcrun notarytool (default: APPLE_NOTARY_PROFILE)
  -h, --help               Show this help`;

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
    `INFOPLIST_KEY_CFBundleDisplayName=${NATIVE_APP_NAME}`,
    `MARKETING_VERSION=${version}`,
    `VISOR_KEYCHAIN_SERVICE=${NATIVE_KEYCHAIN_SERVICE}`,
  ]);

  return join(command.derivedData, 'Build/Products/Release/VisorMac.app');
};

const stageBundleMetadata = async (app: string, bundleId: string, version: string) => {
  const plistPath = join(app, 'Contents/Info.plist');
  const info = await readInfoPlist(plistPath);

  if (!info) throw new Error(`Missing Info.plist in ${app}`);

  await writeInfoPlist(plistPath, {
    ...info,
    CFBundleName: NATIVE_APP_NAME,
    CFBundleDisplayName: NATIVE_APP_NAME,
    CFBundleIdentifier: bundleId,
    CFBundleShortVersionString: version,
    VisorKeychainService: NATIVE_KEYCHAIN_SERVICE,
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
  const app = join(contents, `${NATIVE_APP_NAME}.app`);

  try {
    await cp(builtApp, app, { recursive: true, verbatimSymlinks: true });
    await stageBundleMetadata(app, command.bundleId, version);
    await attachBackendPayload(app, command.payload);

    console.log('Bundling Chromium (CEF)...');
    await installCefIntoApp(app, { sign: false });

    const dmg = await packageMacRelease(app, {
      title: NATIVE_APP_NAME,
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
