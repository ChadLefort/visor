import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test';
import { copyFile, link, mkdir, mkdtemp, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { capture } from '../src/server/processes/capture';
import { compileLauncher } from './compile-launcher';
import { signMacFramework } from './framework-signing';
import { writeInfoPlist } from './info-plist';
import type { InfoPlist } from './info-plist';

const directories: string[] = [];
let nativeDirectory = '';
let nativeExecutable = '';
let nativeLibrary = '';

beforeAll(async () => {
  if (process.platform !== 'darwin') return;

  nativeDirectory = await mkdtemp(join(tmpdir(), 'pi-framework-native-'));
  nativeExecutable = join(nativeDirectory, 'launcher');
  nativeLibrary = join(nativeDirectory, 'library');

  const source = join(nativeDirectory, 'fixture.c');

  await Bun.write(source, 'int main(void) { return 0; }\n');
  await compileLauncher(source, nativeExecutable);

  const compiled = await capture(['/usr/bin/clang', '-dynamiclib', source, '-o', nativeLibrary]);

  if (compiled.code !== 0) throw new Error(compiled.stderr);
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
  const root = await mkdtemp(join(tmpdir(), 'pi-framework-'));
  const app = join(root, 'Visor.app');
  const framework = join(app, 'Contents/Frameworks/Chromium Embedded Framework.framework');
  const library = join(framework, 'Chromium Embedded Framework');
  const plist = join(framework, 'Resources/Info.plist');
  const resource = join(framework, 'Resources/fixture.pak');
  const bun = join(app, 'Contents/MacOS/bun');

  directories.push(root);
  await mkdir(join(framework, 'Resources'), { recursive: true });
  await mkdir(join(app, 'Contents/MacOS'), { recursive: true });
  await writeInfoPlist(plist, {
    CFBundleExecutable: 'Chromium Embedded Framework',
    CFBundleIdentifier: 'org.cef.fixture',
    CFBundlePackageType: 'FMWK',
    CFBundleVersion: '1.0',
  });
  await writeInfoPlist(join(app, 'Contents/Info.plist'), {
    CFBundleIdentifier: 'dev.visor.fixture',
    CFBundleExecutable: 'launcher',
    CFBundlePackageType: 'APPL',
    CFBundleVersion: '1.0',
  });
  await Bun.write(library, 'fixture library');
  await Bun.write(bun, 'pinned runtime fixture');
  await Bun.write(resource, 'framework resource');

  return { root, app, framework, library, plist, resource, bun };
};

const codesign = (...args: string[]) => capture(['/usr/bin/codesign', ...args]);
const macTest = test.skipIf(process.platform !== 'darwin');

macTest(
  'seals a linker-signed framework and verifies the whole app without changing Bun',
  async () => {
    const { app, framework, library, plist, resource, bun } = await fixture();

    await copyFile(nativeLibrary, library);
    await copyFile(nativeExecutable, join(app, 'Contents/MacOS/launcher'));
    await copyFile(nativeExecutable, bun);

    const before = await Bun.file(bun).bytes();
    const info = await Bun.file(plist).text();
    const unsigned = await codesign('--verify', '--deep', '--strict', framework);

    expect(unsigned.code).not.toBe(0);
    expect(unsigned.stderr).toContain('code has no resources');
    await signMacFramework(app);
    expect(await Bun.file(bun).bytes()).toEqual(before);
    expect(await Bun.file(plist).text()).toBe(info);
    expect((await codesign('--verify', '--deep', '--strict', framework)).code).toBe(0);
    expect((await codesign('--force', '--sign', '-', app)).code).toBe(0);
    expect((await codesign('--verify', '--deep', '--strict', app)).code).toBe(0);

    const signature = await codesign('--display', '--verbose=4', framework);

    expect(signature.stderr).not.toContain('Info.plist=not bound');
    expect(signature.stderr).not.toContain('Sealed Resources=none');
    await Bun.write(resource, 'modified after signing');
    expect((await codesign('--verify', '--deep', '--strict', app)).code).not.toBe(0);
  },
);

macTest('preserves the framework identifier and runtime flags', async () => {
  const { app, framework, library } = await fixture();

  await copyFile(nativeLibrary, library);
  expect(
    (
      await codesign(
        '--force',
        '--sign',
        '-',
        '--identifier',
        'org.cef.custom',
        '--options',
        'runtime',
        library,
      )
    ).code,
  ).toBe(0);
  await signMacFramework(app);

  const signature = await codesign('--display', '--verbose=4', framework);

  expect(signature.stderr).toContain('Identifier=org.cef.custom');
  expect(signature.stderr).toContain('runtime');
});

test.each([
  '',
  'Contents',
  'Contents/Frameworks',
  'Contents/Frameworks/Chromium Embedded Framework.framework',
  'Contents/Frameworks/Chromium Embedded Framework.framework/Chromium Embedded Framework',
  'Contents/Frameworks/Chromium Embedded Framework.framework/Resources',
  'Contents/Frameworks/Chromium Embedded Framework.framework/Resources/Info.plist',
  'Contents/Frameworks/Chromium Embedded Framework.framework/_CodeSignature',
])('rejects a symlink at %s before signing', async (relative) => {
  const { root, app } = await fixture();
  const outside = join(root, 'outside');
  const path = join(app, relative);

  await Bun.write(outside, 'untouched');
  await rm(path, { recursive: true, force: true });
  await symlink(outside, path);
  await expect(signMacFramework(app)).rejects.toThrow();
  expect(await Bun.file(outside).text()).toBe('untouched');
});

test('rejects hardlinked framework files before signing', async () => {
  const { root, app, library } = await fixture();
  const outside = join(root, 'outside');

  await Bun.write(outside, 'untouched');
  await rm(library);
  await link(outside, library);
  await expect(signMacFramework(app)).rejects.toThrow('link or special file');
  expect(await Bun.file(outside).text()).toBe('untouched');
});

test.each<InfoPlist>([
  {},
  { CFBundleExecutable: '../escape', CFBundlePackageType: 'FMWK' },
  { CFBundleExecutable: 'Chromium Embedded Framework', CFBundlePackageType: 'APPL' },
])('rejects incompatible framework metadata %j', async (info) => {
  const { app, plist } = await fixture();

  await writeInfoPlist(plist, info);
  await expect(signMacFramework(app)).rejects.toThrow('Invalid Chromium framework metadata');
});

macTest('fails packaging when the framework cannot be signed', async () => {
  const { app, framework, library } = await fixture();

  await copyFile(nativeLibrary, library);
  await Bun.write(join(framework, '_CodeSignature'), 'not a directory');
  await expect(signMacFramework(app)).rejects.toThrow('Signing the Chromium framework failed');
});
