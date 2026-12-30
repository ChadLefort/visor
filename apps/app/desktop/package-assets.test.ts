import { expect, test } from 'bun:test';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { temporaryDirectories } from '@visor/testing/temporary/temporary.fixture';

import { linkDependencies } from './package-assets';

const temporary = temporaryDirectories('visor-native-test-');

test('staged workspace imports use the copied source while external packages use installed files', async () => {
  const source = await temporary();
  const project = await temporary();

  await mkdir(join(source, 'node_modules/external'), { recursive: true });
  await mkdir(join(source, 'node_modules/@visor/shared'), { recursive: true });
  await mkdir(join(project, 'packages/shared'), { recursive: true });
  await writeFile(join(source, 'package.json'), JSON.stringify({ workspaces: ['packages/*'] }));
  await writeFile(join(project, 'package.json'), JSON.stringify({ workspaces: ['packages/*'] }));
  await writeFile(
    join(project, 'packages/shared/package.json'),
    JSON.stringify({ name: '@visor/shared' }),
  );
  await writeFile(join(project, 'packages/shared/value.ts'), 'staged source');
  await writeFile(join(source, 'node_modules/external/value.js'), 'installed dependency');
  await linkDependencies(source, project);

  expect(await Bun.file(join(project, 'node_modules/@visor/shared/value.ts')).text()).toBe(
    'staged source',
  );
  expect(await Bun.file(join(project, 'node_modules/external/value.js')).text()).toBe(
    'installed dependency',
  );
});

test('workspace links follow manifest names and locations without shadowing external scope siblings', async () => {
  const source = await temporary();
  const project = await temporary();

  await mkdir(join(source, 'node_modules/@example/external'), { recursive: true });
  await mkdir(join(source, 'node_modules/ordinary'), { recursive: true });
  await mkdir(join(project, 'modules/different-directory'), { recursive: true });
  await mkdir(join(project, 'tools/command'), { recursive: true });
  await writeFile(
    join(project, 'package.json'),
    JSON.stringify({ workspaces: ['modules/*', 'tools/command'] }),
  );
  await writeFile(
    join(project, 'modules/different-directory/package.json'),
    JSON.stringify({ name: '@example/renamed' }),
  );
  await writeFile(
    join(project, 'tools/command/package.json'),
    JSON.stringify({ name: 'ordinary' }),
  );
  await writeFile(join(project, 'modules/different-directory/value.ts'), 'copied workspace');
  await writeFile(join(project, 'tools/command/value.ts'), 'copied CLI');
  await writeFile(join(source, 'node_modules/@example/external/value.ts'), 'external sibling');
  await linkDependencies(source, project);

  expect(await Bun.file(join(project, 'node_modules/@example/renamed/value.ts')).text()).toBe(
    'copied workspace',
  );
  expect(await Bun.file(join(project, 'node_modules/ordinary/value.ts')).text()).toBe('copied CLI');
  expect(await Bun.file(join(project, 'node_modules/@example/external/value.ts')).text()).toBe(
    'external sibling',
  );
});
