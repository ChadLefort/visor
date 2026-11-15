import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test';
import { chmod, copyFile, link, mkdir, mkdtemp, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { capture } from '../src/server/processes/capture';
import { compileLauncher } from './compile-launcher';
import { finishMacHelperBundles } from './helper-bundles';
import { type InfoPlist, readInfoPlist, writeInfoPlist } from './info-plist';

const variants = ['', ' (Alerts)', ' (GPU)', ' (Plugin)', ' (Renderer)'];

const mainInfo = {
  CFBundleIdentifier: 'dev.visor.fixture',
  CFBundleExecutable: 'launcher',
  CFBundlePackageType: 'APPL',
  CFBundleVersion: '1.2.3',
  CFBundleIconFile: 'AppIcon',
};

const directories: string[] = [];
let nativeDirectory = '';
let nativeExecutable = '';

beforeAll(async () => {
  if (process.platform !== 'darwin') return;

  nativeDirectory = await mkdtemp(join(tmpdir(), 'pi-helper-native-'));
  nativeExecutable = join(nativeDirectory, 'fixture');
  await Bun.write(join(nativeDirectory, 'fixture.c'), 'int main(void) { return 0; }\n');
  await compileLauncher(join(nativeDirectory, 'fixture.c'), nativeExecutable);
});

afterAll(async () => {
  if (nativeDirectory) await rm(nativeDirectory, { recursive: true, force: true });
});

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((path) => rm(path, { recursive: true, force: true })),
  );
});

const fixture = async () => {
  const root = await mkdtemp(join(tmpdir(), 'pi-helpers-'));
  const app = join(root, 'Visor.app');
  const frameworks = join(app, 'Contents/Frameworks');

  directories.push(root);
  await mkdir(join(app, 'Contents/MacOS'), { recursive: true });
  await mkdir(join(app, 'Contents/Resources'), { recursive: true });
  await Bun.write(join(app, 'Contents/Resources/AppIcon.icns'), 'fixture Visor app icon');
  await writeInfoPlist(join(app, 'Contents/Info.plist'), mainInfo);
  await Bun.write(join(app, 'Contents/MacOS/bun'), 'pinned runtime fixture');

  for (const variant of variants) {
    const executable = `bun Helper${variant}`;
    const bin = join(frameworks, `${executable}.app/Contents/MacOS`);

    await mkdir(bin, { recursive: true });
    await Bun.write(join(bin, executable), 'fixture executable');
    await chmod(join(bin, executable), 0o755);
  }

  return { root, app, frameworks };
};

const nativeFixture = async () => {
  const result = await fixture();

  await copyFile(nativeExecutable, join(result.app, 'Contents/MacOS/launcher'));
  await copyFile(nativeExecutable, join(result.app, 'Contents/MacOS/bun'));

  for (const variant of variants) {
    const executable = `bun Helper${variant}`;

    await copyFile(
      nativeExecutable,
      join(result.frameworks, `${executable}.app/Contents/MacOS`, executable),
    );
  }

  return result;
};

const codesign = async (...args: string[]) => {
  const result = await capture(['/usr/bin/codesign', ...args]);

  if (result.code !== 0) throw new Error(`codesign failed: ${result.stderr}`);

  return result;
};

const macTest = test.skipIf(process.platform !== 'darwin');

macTest(
  'all helper variants get agent metadata and sealed signatures without changing Visor or nonhelpers',
  async () => {
    const { app, frameworks } = await nativeFixture();
    const other = join(frameworks, 'Unrelated.app/Contents/Info.plist');
    const mainPath = join(app, 'Contents/Info.plist');
    const mainBefore = await Bun.file(mainPath).text();
    const bunPath = join(app, 'Contents/MacOS/bun');
    const bunBefore = await Bun.file(bunPath).bytes();

    await mkdir(join(frameworks, 'Unrelated.app/Contents'), { recursive: true });
    await writeInfoPlist(other, { LSUIElement: false, CFBundleName: 'Unrelated' });

    const otherBefore = await Bun.file(other).text();

    await finishMacHelperBundles(app, mainInfo);

    const identifiers = new Set<string>();

    for (const variant of variants) {
      const executable = `bun Helper${variant}`;
      const bundle = join(frameworks, `${executable}.app`);
      const info = await readInfoPlist(join(bundle, 'Contents/Info.plist'));

      expect(info).toMatchObject({
        CFBundleExecutable: executable,
        CFBundleName: `Visor Helper${variant}`,
        CFBundleDisplayName: `Visor Helper${variant}`,
        CFBundlePackageType: 'APPL',
        CFBundleVersion: '1.2.3',
        CFBundleShortVersionString: '1.2.3',
        CFBundleIconFile: 'Visor.icns',
        LSUIElement: true,
      });

      if (typeof info?.CFBundleIdentifier !== 'string') throw new Error('Missing identifier');

      expect(info.CFBundleIdentifier).toStartWith(`${mainInfo.CFBundleIdentifier}.helper`);
      identifiers.add(info.CFBundleIdentifier);
      expect(await Bun.file(join(bundle, 'Contents/Resources/Visor.icns')).bytes()).toEqual(
        await Bun.file(join(app, 'Contents/Resources/AppIcon.icns')).bytes(),
      );

      const signature = await codesign('--display', '--verbose=4', bundle);

      expect(signature.stderr).toContain(`Identifier=${info.CFBundleIdentifier}`);
      expect(signature.stderr).not.toContain('Info.plist=not bound');
      expect(signature.stderr).not.toContain('Sealed Resources=none');
      await codesign('--verify', '--strict', bundle);
    }

    expect(identifiers.size).toBe(variants.length);
    expect(await Bun.file(mainPath).text()).toBe(mainBefore);
    expect(await Bun.file(bunPath).bytes()).toEqual(bunBefore);
    expect(await Bun.file(other).text()).toBe(otherBefore);
  },
);

macTest(
  'preserves existing helper metadata and entitlements, and seals the plist before outer signing',
  async () => {
    const { root, app, frameworks } = await nativeFixture();
    const bundle = join(frameworks, 'bun Helper (Renderer).app');
    const path = join(bundle, 'Contents/Info.plist');

    const existing = {
      CFBundleIdentifier: 'dev.visor.custom.renderer',
      CFBundleExecutable: 'bun Helper (Renderer)',
      CFBundleName: 'Custom renderer',
      CFBundleDisplayName: 'Custom display name',
      CFBundlePackageType: 'APPL',
      CFBundleVersion: '4.5.6',
      CFBundleShortVersionString: '4.5',
      LSUIElement: false,
      CustomMetadata: { values: [true, 'preserved'] },
    };

    const entitlements = { 'com.apple.security.cs.allow-jit': true };
    const entitlementsPath = join(root, 'entitlements.plist');

    await writeInfoPlist(path, existing);
    await writeInfoPlist(entitlementsPath, entitlements);
    await codesign('--force', '--sign', '-', '--entitlements', entitlementsPath, bundle);
    await finishMacHelperBundles(app, mainInfo);
    expect(await readInfoPlist(path)).toEqual({
      ...existing,
      CFBundleIconFile: 'Visor.icns',
      LSUIElement: true,
    });

    const signedEntitlements = await codesign('--display', '--entitlements', ':-', bundle);
    const extracted = join(root, 'extracted.plist');

    await Bun.write(extracted, signedEntitlements.stdout);
    expect(await readInfoPlist(extracted)).toEqual(entitlements);
    await codesign('--force', '--sign', '-', app);
    await codesign('--verify', '--strict', app);
    await codesign('--verify', '--strict', bundle);
    await writeInfoPlist(path, { ...existing, LSUIElement: false });
    expect((await capture(['/usr/bin/codesign', '--verify', '--strict', bundle])).code).not.toBe(0);
    expect(
      (await capture(['/usr/bin/codesign', '--verify', '--deep', '--strict', app])).code,
    ).not.toBe(0);
  },
);

// As post-build writes them, so the About window says "Version 1.2.3 (abc123def-dirty)".
macTest('helpers carry the release version and the commit the build came from', async () => {
  const { app, frameworks } = await nativeFixture();

  await finishMacHelperBundles(app, {
    ...mainInfo,
    CFBundleShortVersionString: '1.2.3',
    CFBundleVersion: 'abc123def-dirty',
  });

  expect(
    await readInfoPlist(join(frameworks, 'bun Helper (GPU).app/Contents/Info.plist')),
  ).toMatchObject({ CFBundleShortVersionString: '1.2.3', CFBundleVersion: 'abc123def-dirty' });
});

macTest(
  'copies the app icon over helper artwork and removes an overriding asset-catalog name',
  async () => {
    const { app, frameworks } = await nativeFixture();
    const bundle = join(frameworks, 'bun Helper.app');
    const resources = join(bundle, 'Contents/Resources');
    const path = join(bundle, 'Contents/Info.plist');

    await mkdir(resources);
    await Bun.write(join(resources, 'Visor.icns'), 'old helper artwork');
    await writeInfoPlist(path, { CFBundleIconFile: 'Old.icns', CFBundleIconName: 'OldAsset' });
    await finishMacHelperBundles(app, { ...mainInfo, CFBundleIconFile: 'AppIcon.icns' });

    const info = await readInfoPlist(path);

    expect(info?.CFBundleIconFile).toBe('Visor.icns');
    expect(info).not.toHaveProperty('CFBundleIconName');
    expect(await Bun.file(join(resources, 'Visor.icns')).text()).toBe('fixture Visor app icon');
    await codesign('--verify', '--strict', bundle);
    await Bun.write(join(resources, 'Visor.icns'), 'changed after signing');
    expect((await capture(['/usr/bin/codesign', '--verify', '--strict', bundle])).code).not.toBe(0);
  },
);

test.each([undefined, '', '..', '../outside.icns', '/tmp/outside.icns', 'nested\\\\icon.icns'])(
  'rejects an unsafe parent icon name %j before changing helpers',
  async (CFBundleIconFile) => {
    const { app, frameworks } = await fixture();

    const info: InfoPlist = { ...mainInfo };

    if (CFBundleIconFile === undefined) delete info.CFBundleIconFile;
    else info.CFBundleIconFile = CFBundleIconFile;

    await expect(finishMacHelperBundles(app, info)).rejects.toThrow('local icon');
    expect(await Bun.file(join(frameworks, 'bun Helper.app/Contents/Info.plist')).exists()).toBe(
      false,
    );
  },
);

test.each(['missing', 'symlink', 'hardlink', 'resource-file'])(
  'rejects a %s icon layout before changing helper metadata',
  async (layout) => {
    const { app, root, frameworks } = await fixture();
    const icon = join(app, 'Contents/Resources/AppIcon.icns');
    const target = join(root, 'outside.icns');

    if (layout === 'resource-file') {
      await Bun.write(
        join(frameworks, 'bun Helper (Renderer).app/Contents/Resources'),
        'not a directory',
      );
    } else {
      await rm(icon);
      await Bun.write(target, 'must remain unchanged');

      if (layout === 'symlink') await symlink(target, icon);

      if (layout === 'hardlink') await link(target, icon);
    }

    await expect(finishMacHelperBundles(app, mainInfo)).rejects.toThrow();
    expect(await Bun.file(join(frameworks, 'bun Helper.app/Contents/Info.plist')).exists()).toBe(
      false,
    );

    if (layout !== 'resource-file')
      expect(await Bun.file(target).text()).toBe('must remain unchanged');
  },
);

test.each(['all', 'renderer', 'unexpected'])(
  'rejects %s helper layout changes before writing metadata',
  async (change) => {
    const { app, frameworks } = await fixture();

    if (change === 'all') await rm(frameworks, { recursive: true });

    if (change === 'renderer')
      await rm(join(frameworks, 'bun Helper (Renderer).app'), { recursive: true });

    if (change === 'unexpected') await mkdir(join(frameworks, 'bun Helper (Unknown).app'));

    await expect(finishMacHelperBundles(app, mainInfo)).rejects.toThrow();
    expect(await Bun.file(join(frameworks, 'bun Helper.app/Contents/Info.plist')).exists()).toBe(
      false,
    );
  },
);

test.each([
  {},
  { CFBundleIdentifier: '../escape' },
  { CFBundleVersion: 'bad' },
  { CFBundleShortVersionString: false },
  // A commit as the bundle version needs the release version beside it.
  { CFBundleVersion: 'abc123def' },
  { CFBundleShortVersionString: 'abc123def', CFBundleVersion: 'abc123def' },
])('rejects incomplete or malformed parent metadata %j', async (override) => {
  const { app } = await fixture();
  const info = Object.keys(override).length ? { ...mainInfo, ...override } : {};

  await expect(finishMacHelperBundles(app, info)).rejects.toThrow(
    'main bundle identifier and version',
  );
});

test.each<InfoPlist>([
  { CFBundleExecutable: '../bun' },
  { CFBundlePackageType: 'FMWK' },
  { CFBundleIdentifier: mainInfo.CFBundleIdentifier },
  { CFBundleIdentifier: `${mainInfo.CFBundleIdentifier}.helper.renderer` },
  { CFBundleVersion: false },
])('rejects incompatible helper metadata %j', async (info) => {
  const { app, frameworks } = await fixture();
  const path = join(frameworks, 'bun Helper.app/Contents/Info.plist');

  await writeInfoPlist(path, info);

  const before = await Bun.file(path).text();

  await expect(finishMacHelperBundles(app, mainInfo)).rejects.toThrow();
  expect(await Bun.file(path).text()).toBe(before);
});

test('rejects malformed plist and missing executables without replacing metadata', async () => {
  const { app, frameworks } = await fixture();
  const path = join(frameworks, 'bun Helper.app/Contents/Info.plist');

  await Bun.write(path, 'not a plist');
  await expect(finishMacHelperBundles(app, mainInfo)).rejects.toThrow('Invalid helper Info.plist');
  expect(await Bun.file(path).text()).toBe('not a plist');
  await rm(path);
  await rm(join(frameworks, 'bun Helper.app/Contents/MacOS/bun Helper'));
  await expect(finishMacHelperBundles(app, mainInfo)).rejects.toThrow();
  expect(await Bun.file(path).exists()).toBe(false);
});

test.each([
  '',
  'Contents',
  'Contents/Frameworks',
  'Contents/Frameworks/bun Helper.app',
  'Contents/Frameworks/bun Helper.app/Contents',
  'Contents/Frameworks/bun Helper.app/Contents/MacOS',
  'Contents/Frameworks/bun Helper.app/Contents/MacOS/bun Helper',
  'Contents/Frameworks/bun Helper.app/Contents/Info.plist',
  'Contents/Frameworks/bun Helper.app/Contents/_CodeSignature',
])('rejects symlink at %s without writing through it', async (relative) => {
  const { root, app } = await fixture();
  const outside = join(root, 'outside');
  const path = join(app, relative);

  await Bun.write(outside, 'untouched');
  await rm(path, { recursive: true, force: true });
  await symlink(outside, path);
  await expect(finishMacHelperBundles(app, mainInfo)).rejects.toThrow();
  expect(await Bun.file(outside).text()).toBe('untouched');
});

test('rejects hardlinked helper files before codesign can modify them', async () => {
  const { root, app, frameworks } = await fixture();
  const outside = join(root, 'outside');

  await Bun.write(outside, 'untouched');
  await link(outside, join(frameworks, 'bun Helper.app/Contents/Info.plist'));
  await expect(finishMacHelperBundles(app, mainInfo)).rejects.toThrow('link or special file');
  expect(await Bun.file(outside).text()).toBe('untouched');
});

macTest('fails packaging when a helper cannot be signed', async () => {
  const { app, frameworks } = await fixture();

  await Bun.write(join(frameworks, 'bun Helper.app/Contents/_CodeSignature'), 'not a directory');
  await expect(finishMacHelperBundles(app, mainInfo)).rejects.toThrow(
    'Signing the helper bundle failed',
  );
});
