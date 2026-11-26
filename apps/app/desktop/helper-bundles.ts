import { copyFile, lstat, mkdir, readdir } from 'node:fs/promises';
import { join } from 'node:path';

import { BUILD_COMMIT, RELEASE_VERSION } from '@visor/shared/build-version';
import { APP_NAME } from '@visor/shared/desktop-runtime';
import { isMissing } from '@visor/shared/fs-errors';

import { assertBundleDirectory, inspectBundleFiles } from './bundle-files';
import { adHocSign, verifySignature } from './codesign';
import { type InfoPlist, readInfoPlist, writeInfoPlist } from './info-plist';

const MAC_HELPERS = [
  ['', 'helper'],
  [' (Alerts)', 'helper.alerts'],
  [' (GPU)', 'helper.gpu'],
  [' (Plugin)', 'helper.plugin'],
  [' (Renderer)', 'helper.renderer'],
] as const;

export const MAC_HELPER_BUNDLES = MAC_HELPERS.map(([variant]) => `bun Helper${variant}.app`);

const optionalPlist = async (path: string) => {
  try {
    await lstat(path);
  } catch (error) {
    if (isMissing(error)) {
      return {};
    }

    throw error;
  }

  const info = await readInfoPlist(path);

  if (!info) {
    throw new Error(`Invalid helper Info.plist: ${path}`);
  }

  return info;
};

const identifier = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/.test(value);

const version = (value: unknown): value is string =>
  typeof value === 'string' && RELEASE_VERSION.test(value);

// The bundle version is the commit the build came from, which the About window shows beside the
// version, or a release version as Electrobun writes it.
const bundleVersion = (value: unknown): value is string =>
  version(value) || (typeof value === 'string' && BUILD_COMMIT.test(value));

const applicationIcon = async (app: string, name: unknown) => {
  if (typeof name !== 'string' || !name || /[/\\\0]/.test(name) || name === '.' || name === '..') {
    throw new Error('The main application must name a local icon file.');
  }

  const resources = join(app, 'Contents/Resources');

  await assertBundleDirectory(resources);

  const path = join(resources, name.endsWith('.icns') ? name : `${name}.icns`);
  const stat = await lstat(path);

  if (!stat.isFile() || stat.nlink !== 1) {
    throw new Error('The application icon must be a regular file, not a link.');
  }

  return path;
};

type PreparedHelper = {
  bundle: string;
  path: string;
  resources: string;
  info: InfoPlist;
  identifier: string;
};

const validateMainBundle = async (app: string, mainInfo: InfoPlist) => {
  if (
    !identifier(mainInfo.CFBundleIdentifier) ||
    !bundleVersion(mainInfo.CFBundleVersion) ||
    !version(mainInfo.CFBundleShortVersionString ?? mainInfo.CFBundleVersion)
  ) {
    throw new Error('Helper bundles require the main bundle identifier and version.');
  }

  const frameworks = join(app, 'Contents/Frameworks');

  await assertBundleDirectory(app);
  await assertBundleDirectory(join(app, 'Contents'));
  await assertBundleDirectory(frameworks);

  const icon = await applicationIcon(app, mainInfo.CFBundleIconFile);
  const expected = new Set(MAC_HELPER_BUNDLES);
  const entries = new Set(await readdir(frameworks));

  if (
    [...expected].some((name) => !entries.has(name)) ||
    [...entries].some((name) => name.startsWith('bun Helper') && !expected.has(name))
  ) {
    throw new Error('Missing or unexpected Bun helper bundle.');
  }

  return { frameworks, icon };
};

const prepareHelperBundle = async (
  frameworks: string,
  mainInfo: InfoPlist,
  variant: string,
  suffix: string,
): Promise<PreparedHelper> => {
  const executable = `bun Helper${variant}`;
  const bundle = join(frameworks, `${executable}.app`);
  const path = join(bundle, 'Contents/Info.plist');

  await inspectBundleFiles(bundle);
  await assertBundleDirectory(join(bundle, 'Contents/MacOS'));

  const resources = join(bundle, 'Contents/Resources');

  if ((await readdir(join(bundle, 'Contents'))).includes('Resources')) {
    await assertBundleDirectory(resources);
  }

  const stat = await lstat(join(bundle, 'Contents/MacOS', executable));

  if (!stat.isFile() || (stat.mode & 0o111) === 0) {
    throw new Error(`Missing regular helper executable: ${executable}`);
  }

  const info: InfoPlist = {
    CFBundleIdentifier: `${mainInfo.CFBundleIdentifier}.${suffix}`,
    CFBundleExecutable: executable,
    CFBundleName: `${APP_NAME} Helper${variant}`,
    CFBundleDisplayName: `${APP_NAME} Helper${variant}`,
    CFBundlePackageType: 'APPL',
    CFBundleVersion: mainInfo.CFBundleVersion,
    CFBundleShortVersionString: mainInfo.CFBundleShortVersionString ?? mainInfo.CFBundleVersion,
    ...(await optionalPlist(path)),
    CFBundleIconFile: `${APP_NAME}.icns`,
    LSUIElement: true,
  };

  // An asset-catalog name takes precedence over the copied app icon.
  delete info.CFBundleIconName;

  if (
    !identifier(info.CFBundleIdentifier) ||
    info.CFBundleExecutable !== executable ||
    info.CFBundlePackageType !== 'APPL' ||
    !bundleVersion(info.CFBundleVersion) ||
    !version(info.CFBundleShortVersionString)
  ) {
    throw new Error(`Invalid helper bundle metadata: ${executable}`);
  }

  return { bundle, path, resources, info, identifier: info.CFBundleIdentifier };
};

const signHelperBundle = async (helper: PreparedHelper, icon: string) => {
  await mkdir(helper.resources, { recursive: true });
  await copyFile(icon, join(helper.resources, `${APP_NAME}.icns`));
  await writeInfoPlist(helper.path, helper.info);

  // Bind the plist before the outer app is signed, without losing CEF's JIT entitlements.
  await adHocSign(helper.bundle, 'the helper bundle', [
    '--identifier',
    helper.identifier,
    '--preserve-metadata=entitlements,flags,runtime',
  ]);
  await verifySignature(helper.bundle, 'the helper bundle');
};

export const finishMacHelperBundles = async (app: string, mainInfo: InfoPlist) => {
  const { frameworks, icon } = await validateMainBundle(app, mainInfo);

  // Validate every helper before changing any of them.
  const helpers = await Promise.all(
    MAC_HELPERS.map(([variant, suffix]) =>
      prepareHelperBundle(frameworks, mainInfo, variant, suffix),
    ),
  );

  const identifiers = new Set([
    mainInfo.CFBundleIdentifier,
    ...helpers.map((item) => item.identifier),
  ]);

  if (identifiers.size !== helpers.length + 1) {
    throw new Error('Helper bundle identifiers must be unique.');
  }

  for (const helper of helpers) {
    await signHelperBundle(helper, icon);
  }
};
