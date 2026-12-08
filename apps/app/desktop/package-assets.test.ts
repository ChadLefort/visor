import { expect, test } from 'bun:test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { copyProductionDependencies, linkDependencies, UNTRACEABLE } from './package-assets';
import { inspectResources } from './resources';
import { LANGUAGE_SERVER } from './stage-manifest';
import { temporaryDirectories } from './temporary.fixture';

const temporary = temporaryDirectories('visor-native-test-');

const modules = join(import.meta.dir, '../../../node_modules');

test('every path the tracer cannot see is still where the stage copies it from', () => {
  const missing = Object.values(UNTRACEABLE)
    .flatMap(({ scripts = [], imports = [], files = [] }) => [...scripts, ...imports, ...files])
    .filter((pattern) => [...new Bun.Glob(pattern).scanSync({ cwd: modules })].length === 0);

  expect(missing).toEqual([]);
});

test('copies declared production closure and preserves nested dependency versions without dev packages', async () => {
  const root = await temporary();
  const output = join(await temporary(), 'app');

  const packages = [
    ['', { name: 'fixture', dependencies: { one: '1' }, devDependencies: { dev: '1' } }],
    [
      'node_modules/one',
      { name: 'one', dependencies: { two: '2' }, optionalDependencies: { absent: '1' } },
    ],
    ['node_modules/one/node_modules/two', { name: 'two' }],
    ['node_modules/dev', { name: 'dev' }],
  ] as const;

  for (const [path, metadata] of packages) {
    const directory = join(root, path);

    await mkdir(directory, { recursive: true });
    await writeFile(join(directory, 'package.json'), JSON.stringify(metadata));
    await writeFile(join(directory, 'runtime.js'), 'export const fixture = true;');
    await writeFile(join(directory, '.env'), 'FIXTURE_ONLY=1');
  }

  expect(await copyProductionDependencies(root, output)).toEqual([
    'node_modules/one',
    'node_modules/one/node_modules/two',
  ]);

  const files = await inspectResources(output);

  expect(files.some((file) => file.path.includes('dev/'))).toBe(false);
  expect(files.some((file) => file.path.includes('.env'))).toBe(false);
  expect(
    await readFile(join(output, 'node_modules/one/node_modules/two/runtime.js'), 'utf8'),
  ).toContain('fixture');
});

test('leaves out declarations, package docs and tests, but keeps licences and files packages read', async () => {
  const root = await temporary();
  const output = join(await temporary(), 'app');

  const files = {
    'node_modules/plain/index.js': 'export {};',
    'node_modules/plain/index.d.ts': 'export {};',
    'node_modules/plain/dist/index.d.mts': 'export {};',
    'node_modules/plain/dist/runtime.ts': 'export {};',
    'node_modules/plain/README.md': 'docs',
    'node_modules/plain/CHANGELOG.md': 'changes',
    'node_modules/plain/LICENSE.md': 'licence',
    'node_modules/plain/skills/tool/SKILL.md': 'skill',
    'node_modules/plain/test/index.js': 'test',
    'node_modules/plain/lib/test/helper.js': 'runtime',
    'node_modules/@typescript/typescript-fixture/lib/lib.es5.d.ts': 'standard library',
  };

  await writeFile(
    join(root, 'package.json'),
    JSON.stringify({
      name: 'fixture',
      dependencies: { plain: '1', '@typescript/typescript-fixture': '1' },
    }),
  );

  for (const name of ['plain', '@typescript/typescript-fixture']) {
    await mkdir(join(root, 'node_modules', name), { recursive: true });
    await writeFile(join(root, 'node_modules', name, 'package.json'), JSON.stringify({ name }));
  }

  for (const [path, text] of Object.entries(files)) {
    await mkdir(join(root, path, '..'), { recursive: true });
    await writeFile(join(root, path), text);
  }

  await copyProductionDependencies(root, output);

  expect((await inspectResources(output)).map((file) => file.path).sort()).toEqual([
    'node_modules/@typescript/typescript-fixture/lib/lib.es5.d.ts',
    'node_modules/@typescript/typescript-fixture/package.json',
    'node_modules/plain/LICENSE.md',
    'node_modules/plain/dist/runtime.ts',
    'node_modules/plain/index.js',
    'node_modules/plain/lib/test/helper.js',
    'node_modules/plain/package.json',
    'node_modules/plain/skills/tool/SKILL.md',
  ]);
});

test("keeps the standard library the Code view's TypeScript server loads", async () => {
  const output = join(await temporary(), 'app');

  await copyProductionDependencies(join(import.meta.dir, '../../..'), output, [LANGUAGE_SERVER]);

  expect(
    await Bun.file(join(output, `node_modules/${LANGUAGE_SERVER}/lib/lib.es5.d.ts`)).exists(),
  ).toBe(true);
});

test('leaves out bundled packages and what only they depend on', async () => {
  const root = await temporary();
  const output = join(await temporary(), 'app');

  const packages = [
    ['node_modules/whole', { name: 'whole', dependencies: { bundled: '1', shared: '1' } }],
    ['node_modules/bundled', { name: 'bundled', dependencies: { folded: '1' } }],
    ['node_modules/folded', { name: 'folded' }],
    ['node_modules/shared', { name: 'shared' }],
  ] as const;

  for (const [path, metadata] of packages) {
    await mkdir(join(root, path), { recursive: true });
    await writeFile(join(root, path, 'package.json'), JSON.stringify(metadata));
  }

  expect(await copyProductionDependencies(root, output, ['whole', 'bundled'], ['bundled'])).toEqual(
    ['node_modules/shared', 'node_modules/whole'],
  );
});

test('does not resolve runtime built-ins as production npm dependencies', async () => {
  const root = await temporary();
  const output = join(await temporary(), 'app');

  expect(
    await copyProductionDependencies(root, output, [
      'path',
      'node:path',
      'fs/promises',
      'node:fs/promises',
      'bun',
      'bun:sqlite',
    ]),
  ).toEqual([]);
  await expect(copyProductionDependencies(root, output, ['missing-package'])).rejects.toThrow(
    'Missing production dependency: missing-package',
  );
});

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
