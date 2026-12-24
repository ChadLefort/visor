import { copyFile, lstat, mkdir, readdir, readFile, rename, rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

import { keepEnglishLocales } from '@visor/app/desktop/cef-locales';
import { CEF_FRAMEWORK } from '@visor/app/desktop/framework-signing';
import { readInfoPlist, writeInfoPlist } from '@visor/app/desktop/info-plist';
import { sha256 } from '@visor/app/desktop/runtime-integrity';
import { stageCache } from '@visor/app/desktop/stage-cache';

import { CEF } from './cef-pin';

const REPO_ROOT = resolve(import.meta.dir, '../..');
const BRIDGE_DIR = join(import.meta.dir, 'cef');
const ENTITLEMENTS = join(REPO_ROOT, 'apps/macos/VisorMac/VisorMac.entitlements');

const HELPERS = [
  ['', 'helper'],
  [' (Alerts)', 'helper.alerts'],
  [' (GPU)', 'helper.gpu'],
  [' (Plugin)', 'helper.plugin'],
  [' (Renderer)', 'helper.renderer'],
] as const;

const run = async (cmd: string[]) => {
  const proc = Bun.spawn(cmd, { stdout: 'pipe', stderr: 'pipe' });

  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);

  if (code !== 0) {
    throw new Error(`${cmd.join(' ')} failed (${code}): ${stderr || stdout}`);
  }

  return stdout.trim();
};

const exists = async (path: string) => {
  try {
    await lstat(path);

    return true;
  } catch {
    return false;
  }
};

const downloadCef = async (into: string) => {
  const archive = `${into}.tar.bz2`;
  const partial = `${into}.partial`;
  const url = `https://cef-builds.spotifycdn.com/cef_binary_${encodeURIComponent(CEF.build)}_macosarm64_minimal.tar.bz2`;

  await mkdir(dirname(into), { recursive: true });

  try {
    await run(['curl', '-fsSL', '-o', archive, url]);

    const found = sha256(await readFile(archive));

    if (found !== CEF.sha256) {
      throw new Error(`CEF's download has the SHA-256 ${found}, not the pinned ${CEF.sha256}.`);
    }

    await rm(partial, { recursive: true, force: true });
    await mkdir(partial);
    await run(['tar', '-xjf', archive, '--strip-components=1', '-C', partial]);
    await rename(partial, into);
  } finally {
    await rm(archive, { force: true });
  }
};

const cefDistribution = async () => {
  const directory = join(stageCache, 'cef', CEF.sha256);

  if (!(await exists(directory))) await downloadCef(directory);

  return directory;
};

const compileArtifacts = async (cefRoot: string, outDir: string) => {
  await mkdir(outDir, { recursive: true });

  const dylib = join(outDir, 'libVisorCEF.dylib');
  const helper = join(outDir, 'visor-cef-helper');

  await run([
    'clang',
    '-fobjc-arc',
    '-dynamiclib',
    '-arch',
    'arm64',
    '-mmacosx-version-min=26.0',
    '-install_name',
    '@rpath/libVisorCEF.dylib',
    `-I${cefRoot}`,
    `-I${BRIDGE_DIR}`,
    join(BRIDGE_DIR, 'visor-cef-bridge.m'),
    '-framework',
    'Cocoa',
    '-o',
    dylib,
  ]);

  await run([
    'clang',
    '-arch',
    'arm64',
    '-mmacosx-version-min=26.0',
    `-I${cefRoot}`,
    join(BRIDGE_DIR, 'visor-cef-helper.c'),
    '-o',
    helper,
  ]);

  return { dylib, helper };
};

export const installCefIntoApp = async (
  app: string,
  { identity = '-', sign: signAll = true }: { identity?: string; sign?: boolean } = {},
) => {
  const distDir = await cefDistribution();
  const buildDir = join(stageCache, 'cef-bridge', CEF.build);
  const { dylib, helper } = await compileArtifacts(distDir, buildDir);

  const info = await readInfoPlist(join(app, 'Contents/Info.plist'));

  const bundleId =
    typeof info?.CFBundleIdentifier === 'string' ? info.CFBundleIdentifier : undefined;

  const appName =
    typeof info?.CFBundleExecutable === 'string' ? info.CFBundleExecutable : 'VisorMac';

  const appVersion =
    typeof info?.CFBundleShortVersionString === 'string' ? info.CFBundleShortVersionString : '1.0';

  const buildVersion = typeof info?.CFBundleVersion === 'string' ? info.CFBundleVersion : '1';

  if (!bundleId) throw new Error(`Missing CFBundleIdentifier in ${app}`);

  const frameworks = join(app, 'Contents/Frameworks');

  await mkdir(frameworks, { recursive: true });

  const destFramework = join(frameworks, CEF_FRAMEWORK);

  await rm(destFramework, { recursive: true, force: true });
  // APFS clone avoids copying 276 MB on local dev builds.
  await run(['cp', '-cR', join(distDir, 'Release', CEF_FRAMEWORK), destFramework]);
  await keepEnglishLocales(destFramework);

  // oxlint-disable-next-line visor/comments -- CEF's README lists these two as optional, for software rendering only
  // Chromium's software renderer, for a machine without a working GPU. Every Mac the app runs on has one.
  for (const file of ['libvk_swiftshader.dylib', 'vk_swiftshader_icd.json']) {
    await rm(join(destFramework, 'Libraries', file), { force: true });
  }

  await copyFile(
    join(distDir, 'CREDITS.html'),
    join(app, 'Contents/Resources/Chromium-CREDITS.html'),
  );

  const destDylib = join(frameworks, 'libVisorCEF.dylib');

  await copyFile(dylib, destDylib);

  const helperApps: string[] = [];

  for (const [variant, suffix] of HELPERS) {
    const helperName = `${appName} Helper${variant}`;
    const helperApp = join(frameworks, `${helperName}.app`);
    const macosDir = join(helperApp, 'Contents/MacOS');

    await rm(helperApp, { recursive: true, force: true });
    await mkdir(macosDir, { recursive: true });
    await copyFile(helper, join(macosDir, helperName));
    await writeInfoPlist(join(helperApp, 'Contents/Info.plist'), {
      CFBundleIdentifier: `${bundleId}.${suffix}`,
      CFBundleExecutable: helperName,
      CFBundleName: helperName,
      CFBundleDisplayName: helperName,
      CFBundlePackageType: 'APPL',
      CFBundleVersion: buildVersion,
      CFBundleShortVersionString: appVersion,
      LSUIElement: true,
    });
    helperApps.push(helperApp);
  }

  const signTarget = async (target: string, targetIdentity: string, withEntitlements = false) => {
    const args = ['codesign', '--force', '--sign', targetIdentity, '--options', 'runtime'];

    // Notarization rejects code without a secure timestamp; ad hoc signatures can't carry one.
    if (targetIdentity !== '-') args.push('--timestamp');

    if (withEntitlements) args.push('--entitlements', ENTITLEMENTS);

    args.push(target);
    await run(args);
  };

  if (signAll) {
    const libsDir = join(destFramework, 'Libraries');

    if (await exists(libsDir)) {
      for (const file of await readdir(libsDir)) {
        if (file.endsWith('.dylib')) await signTarget(join(libsDir, file), identity);
      }
    }

    await signTarget(destFramework, identity);
    await signTarget(destDylib, identity);

    for (const helperApp of helperApps) await signTarget(helperApp, identity, true);

    await signTarget(app, identity, true);
    await run(['codesign', '--verify', '--deep', '--strict', app]);
  } else {
    for (const helperApp of helperApps) await signTarget(helperApp, '-', true);
  }

  return { version: CEF.build, app, destFramework, destDylib, helpers: helperApps.length };
};

if (import.meta.main) {
  const args = process.argv.slice(2);
  const app = args[0];
  const identityFlag = args.indexOf('--sign');
  const identity = identityFlag >= 0 ? (args[identityFlag + 1] ?? '-') : '-';

  if (!app || app.startsWith('-')) {
    console.error(
      'Usage: bun tooling/ios/ios-cef.ts /path/to/VisorMac.app [--sign "Apple Development: ..."]',
    );
    process.exit(1);
  }

  const result = await installCefIntoApp(resolve(app), { identity });

  console.log(JSON.stringify(result, null, 2));
}
