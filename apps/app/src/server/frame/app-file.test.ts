import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createFrameAppFile } from './app-file';

const FIXTURES = join(import.meta.dir, 'apk-fixtures');
const folders: string[] = [];

afterEach(async () => {
  for (const folder of folders.splice(0)) await rm(folder, { recursive: true, force: true });
});

const folder = async () => {
  const made = await mkdtemp(join(tmpdir(), 'visor-frame-app-'));

  folders.push(made);

  return join(made, 'frame-app');
};

const body = (name: string) => Bun.file(join(FIXTURES, name)).stream();

describe('the frame app Visor holds', () => {
  test('keeps an APK only once it’s whole, the frame’s and still wanted', async () => {
    const at = await folder();
    const file = createFrameAppFile(at);

    expect(await file.held()).toBeUndefined();
    expect(await file.save(body('frame.apk'))).toMatchObject({ versionCode: 7 });

    // Refused: another app, or a sign-out while it arrived. The held one stays, with no leftovers.
    await expect(file.save(body('other.apk'))).rejects.toThrow('com.example.lantern');
    await expect(file.save(body('frame.apk'), undefined, async () => false)).rejects.toThrow(
      'Sign in',
    );
    expect(await file.held()).toMatchObject({ versionCode: 7 });
    expect(await readdir(at)).toEqual(['frame.apk']);
  });

  test('reads a held APK again once it changes on disk', async () => {
    const at = await folder();
    const file = createFrameAppFile(at);

    await file.save(body('frame.apk'));
    await Bun.write(file.path, 'damaged');
    expect(await file.held()).toBeUndefined();
  });
});
