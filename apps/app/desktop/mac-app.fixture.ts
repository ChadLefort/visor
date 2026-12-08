import { afterAll, beforeAll, test } from 'bun:test';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { capture } from '../src/server/processes/capture';
import { compileLauncher } from './compile-launcher';
import { writeInfoPlist } from './info-plist';
import type { InfoPlist } from './info-plist';

export const macTest = test.skipIf(process.platform !== 'darwin');

export const nativeBinaries = () => {
  const built = { executable: '', library: '' };
  let directory = '';

  beforeAll(async () => {
    if (process.platform !== 'darwin') return;

    directory = await mkdtemp(join(tmpdir(), 'visor-native-fixture-'));

    const source = join(directory, 'fixture.c');

    await Bun.write(source, 'int main(void) { return 0; }\n');
    await compileLauncher(source, join(directory, 'executable'));

    const compiled = await capture([
      '/usr/bin/clang',
      '-dynamiclib',
      source,
      '-o',
      join(directory, 'library'),
    ]);

    if (compiled.code !== 0) throw new Error(compiled.stderr);

    built.executable = join(directory, 'executable');
    built.library = join(directory, 'library');
  });

  afterAll(async () => {
    if (directory) await rm(directory, { recursive: true, force: true });
  });

  return built;
};

export const APP_INFO: InfoPlist = {
  CFBundleIdentifier: 'dev.visor.fixture',
  CFBundleExecutable: 'launcher',
  CFBundlePackageType: 'APPL',
  CFBundleVersion: '1.0',
};

export const visorApp = async (root: string, info = APP_INFO) => {
  const app = join(root, 'Visor.app');

  await mkdir(join(app, 'Contents/MacOS'), { recursive: true });
  await writeInfoPlist(join(app, 'Contents/Info.plist'), info);

  return app;
};
