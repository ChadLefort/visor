import { expect, test } from 'bun:test';
import { chmod, copyFile, lstat, mkdir, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';

import { DESKTOP_RUNTIME } from '@visor/shared/build/desktop-runtime';

import { capture } from '../src/lib/processes/capture';
import { daemonLaunch } from '../src/server/local-backend/login-agent';
import { appBundle } from '../src/server/runtime/app-bundle';
import { builtFrom } from '../src/server/runtime/build-version';
import { BACKEND_PAYLOAD, extractBackendPayload, installBackendPayload } from './backend-payload';
import { BACKEND_FILES, ELECTROBUN_ONLY, stagedMacApp } from './backend-payload.fixture';
import { writeInfoPlist } from './info-plist';
import { APP_INFO, macTest, nativeBinaries } from './mac-app.fixture';
import { stageRelease } from './stage-manifest';
import { temporaryDirectories } from './temporary.fixture';

const temporary = temporaryDirectories('visor-backend-payload-');

const native = nativeBinaries();

const filesUnder = async (root: string) =>
  (await readdir(root, { recursive: true, withFileTypes: true }))
    .filter((entry) => !entry.isDirectory())
    .map((entry) => relative(root, join(entry.parentPath, entry.name)))
    .toSorted();

const nativeContents = async () => {
  const root = await temporary();
  const contents = join(root, 'Native.app/Contents');

  await mkdir(contents, { recursive: true });

  return { root, contents };
};

test('the payload has what the backend, its launcher and login item need, where they look', async () => {
  const { root, contents } = await nativeContents();

  await extractBackendPayload(await stagedMacApp(root), contents);

  const bun = join(contents, 'MacOS/bun');
  const resources = join(contents, 'Resources/app');

  for (const program of BACKEND_PAYLOAD.programs) {
    expect((await lstat(join(contents, 'MacOS', program))).mode & 0o111).not.toBe(0);
  }

  const launch = daemonLaunch(
    ['bun', '/$bunfs/root/backend.js', '--root', '/profile'],
    bun,
    'darwin',
  );

  expect(launch).toEqual({
    executable: bun,
    daemon: join(resources, DESKTOP_RUNTIME.daemonProgram),
    root: '/profile',
    resources: expect.any(String),
  });
  expect(await Bun.file(launch!.daemon).exists()).toBe(true);
  expect(appBundle(resources)).toEqual({
    tools: join(resources, DESKTOP_RUNTIME.tools),
    skills: join(resources, DESKTOP_RUNTIME.skills),
    manifest: join(resources, DESKTOP_RUNTIME.manifest),
  });
  expect(await Bun.file(join(resources, DESKTOP_RUNTIME.manifest)).json()).toEqual(
    stageRelease().manifest,
  );
  expect((await readdir(join(resources, DESKTOP_RUNTIME.skills))).toSorted()).toEqual(
    stageRelease().skills.toSorted(),
  );
  expect(await builtFrom(resources)).toBe('0.2.0 (abc123def)');
});

test('the payload carries nothing of Electrobun', async () => {
  const { root, contents } = await nativeContents();

  await extractBackendPayload(await stagedMacApp(root), contents);

  const backendFiles = Object.keys(BACKEND_FILES).map((path) => relative('Contents', path));
  const files = await filesUnder(contents);

  expect(files.filter((path) => !path.startsWith('Resources/app/skills/'))).toEqual(
    [
      ...backendFiles,
      'MacOS/bun',
      'Resources/build.json',
      `Resources/app/${DESKTOP_RUNTIME.manifest}`,
    ].toSorted(),
  );

  for (const path of Object.keys(ELECTROBUN_ONLY)) {
    expect(files).not.toContain(relative('Contents', path));
  }
});

test('a payload without the backend is refused', async () => {
  const root = await temporary();
  const payload = join(root, 'payload');

  await mkdir(payload);
  await extractBackendPayload(await stagedMacApp(root), payload);
  await rm(join(payload, 'Resources/app', DESKTOP_RUNTIME.daemonProgram));

  await expect(installBackendPayload(payload, await builtNativeApp(root))).rejects.toThrow(
    'missing the backend',
  );
});

test('the payload refuses a Bun its build did not record, and a directory in use', async () => {
  const { root, contents } = await nativeContents();
  const app = await stagedMacApp(root);

  await writeFile(join(app, 'Contents/MacOS/bun'), 'another bun');
  await expect(extractBackendPayload(app, contents)).rejects.toThrow('differs');

  const used = join(root, 'used');

  await mkdir(used);
  await writeFile(join(used, 'file'), '');
  await expect(extractBackendPayload(app, used)).rejects.toThrow('empty directory');
  await expect(extractBackendPayload(app, 'relative')).rejects.toThrow('absolute path');
});

const builtNativeApp = async (root: string, executable = 'VisorMac') => {
  const app = join(root, 'Visor Native.app');

  await mkdir(join(app, 'Contents/MacOS'), { recursive: true });
  await mkdir(join(app, 'Contents/Resources'), { recursive: true });
  await writeInfoPlist(join(app, 'Contents/Info.plist'), {
    ...APP_INFO,
    CFBundleIdentifier: 'com.visor.ios.mac.preview',
    CFBundleExecutable: executable,
    VisorKeychainService: 'visor.preview',
  });
  await writeFile(join(app, 'Contents/MacOS', executable), 'native-binary');
  await chmod(join(app, 'Contents/MacOS', executable), 0o755);
  await writeFile(join(app, 'Contents/Resources/Assets.car'), 'assets');

  return app;
};

test('installs the payload into a built native app without touching its own files, and rejects executable Visor', async () => {
  const root = await temporary();
  const payload = join(root, 'payload');

  await mkdir(payload);
  await extractBackendPayload(await stagedMacApp(root), payload);

  const app = await builtNativeApp(root);

  await installBackendPayload(payload, app);
  await installBackendPayload(payload, app);

  expect(await Bun.file(join(app, 'Contents/MacOS/VisorMac')).text()).toBe('native-binary');
  expect(await Bun.file(join(app, 'Contents/Resources/Assets.car')).text()).toBe('assets');

  for (const program of BACKEND_PAYLOAD.programs) {
    expect((await lstat(join(app, 'Contents/MacOS', program))).mode & 0o111).not.toBe(0);
  }

  expect(await builtFrom(join(app, 'Contents/Resources/app'))).toBe('0.2.0 (abc123def)');

  const colliding = await builtNativeApp(join(root, 'collide'), 'Visor');

  await expect(installBackendPayload(payload, colliding)).rejects.toThrow(
    'cannot be named "Visor"',
  );

  const link = join(root, 'Link.app');

  await symlink(app, link);
  await expect(installBackendPayload(payload, link)).rejects.toThrow('existing .app directory');
  await expect(installBackendPayload(payload, 'relative.app')).rejects.toThrow('absolute path');
});

macTest(
  'a native preview app staged with the payload seals cleanly with deep preserve-metadata codesign',
  async () => {
    const root = await temporary();
    const payload = join(root, 'payload');

    const staged = await stagedMacApp(root, {
      'Contents/MacOS/bun': await Bun.file(process.execPath).bytes(),
      'Contents/MacOS/launcher': await Bun.file(native.executable).bytes(),
      'Contents/MacOS/Visor': await Bun.file(native.executable).bytes(),
    });

    await mkdir(payload);
    await extractBackendPayload(staged, payload);

    const app = await builtNativeApp(root);

    await copyFile(native.executable, join(app, 'Contents/MacOS/VisorMac'));
    await chmod(join(app, 'Contents/MacOS/VisorMac'), 0o755);
    await installBackendPayload(payload, app);

    const signed = await capture([
      '/usr/bin/codesign',
      '--force',
      '--deep',
      '--preserve-metadata=entitlements',
      '-s',
      '-',
      app,
    ]);

    expect(signed.code, signed.stderr).toBe(0);

    const verified = await capture(['/usr/bin/codesign', '--verify', '--deep', '--strict', app]);

    expect(verified.code, verified.stderr).toBe(0);
  },
  60_000,
);
