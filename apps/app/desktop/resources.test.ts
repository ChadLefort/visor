import { expect, test } from 'bun:test';
import { rm, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { temporaryDirectories } from '@visor/testing/temporary/temporary.fixture';

import { allowedResourcePath, inspectResources } from './resources';

const temporary = temporaryDirectories('visor-native-test-');

test('resource inventory rejects traversal, environment files, links and source paths', async () => {
  for (const path of [
    '/tmp/file',
    '../file',
    'app/.env',
    'app/.env.local',
    'app/.data/file',
    'app/.git/config',
    String.raw`C:\secret`,
    'app//file',
  ]) {
    expect(allowedResourcePath(path)).toBe(false);
  }

  const root = await temporary();

  await writeFile(join(root, 'main.js'), 'export const fixture = true;');

  const files = await inspectResources(root);

  expect(files).toHaveLength(1);
  expect(files[0]?.sha256).toHaveLength(64);
  await writeFile(join(root, 'bad.js'), 'const path = "/fixture/source/private"');
  await expect(inspectResources(root, ['/fixture/source'])).rejects.toThrow('Absolute');
  await rm(join(root, 'bad.js'));
  await symlink(join(root, 'main.js'), join(root, 'linked.js'));
  await expect(inspectResources(root)).rejects.toThrow('symlink');
});
