import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { readInfoPlist } from './info-plist';

const directories: string[] = [];

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((path) => rm(path, { recursive: true, force: true })),
  );
});

const plistFile = async (text: string) => {
  const directory = await mkdtemp(join(tmpdir(), 'pi-plist-'));

  directories.push(directory);
  await writeFile(join(directory, 'Info.plist'), text);

  return join(directory, 'Info.plist');
};

test('a plist that is not a dictionary reads as nothing', async () => {
  expect(await readInfoPlist(await plistFile('<plist><array/></plist>'))).toBeUndefined();
});
