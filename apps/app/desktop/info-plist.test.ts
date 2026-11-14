import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { readInfoPlist } from './info-plist';

const folders: string[] = [];

afterEach(async () => {
  await Promise.all(folders.splice(0).map((path) => rm(path, { recursive: true, force: true })));
});

const plistFile = async (text: string) => {
  const folder = await mkdtemp(join(tmpdir(), 'pi-plist-'));

  folders.push(folder);
  await writeFile(join(folder, 'Info.plist'), text);

  return join(folder, 'Info.plist');
};

test('a plist that is not a dictionary reads as nothing', async () => {
  expect(await readInfoPlist(await plistFile('<plist><array/></plist>'))).toBeUndefined();
});
