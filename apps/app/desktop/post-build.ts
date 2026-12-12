import { chmodSync, copyFileSync, lstatSync, readFileSync, realpathSync } from 'node:fs';
import { isAbsolute, join, relative, sep } from 'node:path';

import { RELEASE_VERSION } from '@visor/shared/build/build-version';
import { bundleLayout, DESKTOP_RUNTIME } from '@visor/shared/build/desktop-runtime';
import type { DesktopPlatform } from '@visor/shared/build/desktop-runtime';
import { HTTPS_SERVICE, VISOR_SERVICE } from '@visor/shared/sharing/network-names';
import * as z from 'zod/mini';

import {
  BUILD_COMMIT_VARIABLE,
  handedCommit,
  recordBuildVersion,
  versionKeys,
} from './build-version';
import { keepEnglishLocales, keepEnglishPaks } from './cef-locales';
import { compileLauncher, compileNotifier } from './compile-launcher';
import { CEF_FRAMEWORK, signMacFramework } from './framework-signing';
import { finishMacHelperBundles } from './helper-bundles';
import { readInfoPlist, writeInfoPlist } from './info-plist';
import { readBuild, recordedRuntime, recordRuntime, verifyRuntimeBytes } from './runtime-integrity';
import { BUILD, STAGED } from './stage-layout';

const build = process.env.ELECTROBUN_BUILD_DIR;
const platform = `${process.env.ELECTROBUN_OS}-${process.env.ELECTROBUN_ARCH}`;

const isDesktopPlatform = (value: string): value is DesktopPlatform =>
  value === 'macos-arm64' || value === 'linux-x64';

if (!build || !isAbsolute(build) || !isDesktopPlatform(platform)) {
  throw new Error(
    'Native runtime replacement requires an explicit macOS arm64 or Linux x64 build.',
  );
}

const layout = bundleLayout(platform);

const project = realpathSync(process.cwd());
const local = relative(project, realpathSync(build));

if (!local.startsWith(`${BUILD}${sep}`) || local.split(sep).includes('..')) {
  throw new Error('Native build directory escapes the isolated project.');
}

const app = join(build, layout.bundle);

const binaries = join(app, layout.binaries);
const resources = join(app, layout.resources);
const runtime = join(project, STAGED.runtime, 'bun');
const backend = join(project, STAGED.runtime, DESKTOP_RUNTIME.helpers.backend);

if (!lstatSync(runtime).isFile() || lstatSync(runtime).isSymbolicLink()) {
  throw new Error('Staged Bun must be a regular executable.');
}

if (!lstatSync(backend).isFile() || lstatSync(backend).isSymbolicLink()) {
  throw new Error('Staged backend must be a regular executable.');
}

const record = await recordedRuntime(join(project, STAGED.runtime));

verifyRuntimeBytes(readFileSync(runtime), record);

if ((await readBuild(resources)).mainProcess !== 'bun') {
  throw new Error('Native build does not select Bun.');
}

const ReleasePackageSchema = z.object({ version: z.string().check(z.regex(RELEASE_VERSION)) });

const pkg = ReleasePackageSchema.safeParse(
  JSON.parse(readFileSync(join(project, 'package.json'), 'utf8')),
);

if (!pkg.success) {
  throw new Error("The app's package.json has no release version.");
}

const visorBuild = {
  version: pkg.data.version,
  commit: handedCommit(process.env[BUILD_COMMIT_VARIABLE]),
};

// macOS only allows these with a reason on file. Voice messages record from the microphone, and
// the backend reaches services on the local network, like Home Assistant; without a reason,
// macOS refuses those connections without asking.
const USAGE_REASONS = {
  NSMicrophoneUsageDescription: 'Visor records the voice messages you send it.',
  NSLocalNetworkUsageDescription:
    'Visor reaches services on your network, like Home Assistant and your other instances.',
};

// oxlint-disable-next-line visor/comments
// App Transport Security lets WebKit load plain HTTP only from localhost itself, not from a
// *.localhost dev server or any other http:// site.
const WEB_CONTENT_LOADS = { NSAppTransportSecurity: { NSAllowsArbitraryLoadsInWebContent: true } };

const finishMacBundle = async () => {
  const infoPlist = join(app, 'Contents/Info.plist');
  const info = await readInfoPlist(infoPlist);
  const identifier = info?.CFBundleIdentifier;

  if (!info || typeof identifier !== 'string' || !identifier) {
    throw new Error('Native build has no bundle identifier.');
  }

  const finished = {
    ...USAGE_REASONS,
    ...WEB_CONTENT_LOADS,
    NSBonjourServices: [HTTPS_SERVICE, VISOR_SERVICE],
    ...info,
    ...versionKeys(visorBuild),
  };

  await writeInfoPlist(infoPlist, finished);

  await keepEnglishLocales(join(app, 'Contents/Frameworks', CEF_FRAMEWORK));
  await signMacFramework(app);
  await finishMacHelperBundles(app, finished);

  await compileNotifier(
    join(project, 'desktop/notifier.m'),
    join(binaries, DESKTOP_RUNTIME.helpers.notifier),
    identifier,
  );
  // What the login agent runs, so macOS names the background item Visor, not bun.
  await compileLauncher(
    join(project, 'desktop/background.c'),
    join(binaries, DESKTOP_RUNTIME.helpers.background),
  );
  chmodSync(join(binaries, DESKTOP_RUNTIME.helpers.background), 0o755);
};

copyFileSync(runtime, join(binaries, 'bun'));
chmodSync(join(binaries, 'bun'), 0o755);
copyFileSync(backend, join(binaries, DESKTOP_RUNTIME.helpers.backend));
chmodSync(join(binaries, DESKTOP_RUNTIME.helpers.backend), 0o755);
// Ours in place of Electrobun's: Bun starts without reading a .env, in a known environment.
await compileLauncher(join(project, 'desktop/launcher.c'), join(binaries, 'launcher'));
chmodSync(join(binaries, 'launcher'), 0o755);

if (platform === 'macos-arm64') await finishMacBundle();
else await keepEnglishPaks(join(binaries, 'cef/locales'));

await recordBuildVersion(resources, visorBuild);
await recordRuntime(resources, record);
verifyRuntimeBytes(readFileSync(join(binaries, 'bun')), record);
