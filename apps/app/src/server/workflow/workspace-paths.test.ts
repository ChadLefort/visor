import { afterEach, expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { ToolExecutionApi } from '@earendil-works/pi-durable';
import { NodeExecutionEnv } from '@earendil-works/pi-durable/env/node';

import { createConfinement } from '~/server/files/confinement';
import { createSandboxedCodingTools } from '~/server/sandbox/tools';

const directories: string[] = [];

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

test('the executing environment confines normalized tool paths and resolved links, retaining scratch access', async () => {
  const root = await mkdtemp(join(tmpdir(), 'pi-worktree-files-'));

  directories.push(root);

  const workspace = join(root, 'workspace');

  await mkdir(workspace);
  await symlink('/etc', join(workspace, 'escape'));
  await Bun.write(join(workspace, 'local.txt'), '');

  const api = {
    env: new NodeExecutionEnv({ cwd: workspace }),
    snapshot: async () => ({ item: { kind: 'coding', workspace } }),
  } as unknown as ToolExecutionApi;

  const write = createSandboxedCodingTools({
    confinement: createConfinement('/memory'),
  }).tools!.find(({ name }) => name === 'write')!;

  for (const path of ['/etc/pi-test', '@escape/pi-test', 'file:///etc/pi-test']) {
    await expect(
      write.execute({ path, content: 'blocked' } as never, api, BACKGROUND_CONTEXT),
    ).rejects.toThrow('Edits stay in the worktree');
  }

  for (const path of ['@local.txt', `file://${workspace}/url.txt`, join(root, 'scratch.txt')]) {
    await write.execute({ path, content: 'allowed' } as never, api, BACKGROUND_CONTEXT);
  }

  expect(await Bun.file(join(workspace, 'local.txt')).text()).toBe('allowed');
  expect(await Bun.file(join(root, 'scratch.txt')).text()).toBe('allowed');
});

test('a mention copied into a path reaches the file it names, and a real @ name stays', async () => {
  const workspace = await mkdtemp(join(tmpdir(), 'pi-mentioned-files-'));

  directories.push(workspace);

  for (const path of ['src/a.ts', 'types/a.ts', '@types/a.ts']) {
    await Bun.write(join(workspace, path), path);
  }

  const api = {
    env: new NodeExecutionEnv({ cwd: workspace }),
    snapshot: async () => ({ item: { kind: 'coding', workspace } }),
  } as unknown as ToolExecutionApi;

  const { tools } = createSandboxedCodingTools({ confinement: createConfinement('/memory') });

  const use = (name: string, args: object) =>
    tools!.find((tool) => tool.name === name)!.execute(args as never, api, BACKGROUND_CONTEXT);

  const text = (path: string) => Bun.file(join(workspace, path)).text();

  expect(JSON.stringify(await use('read', { path: '@src/a.ts' }))).toContain('src/a.ts');
  expect(JSON.stringify(await use('read', { path: '@types/a.ts' }))).toContain('@types/a.ts');

  await use('edit', { path: '@src/a.ts', edits: [{ oldText: 'src', newText: 'edited' }] });
  await use('write', { path: '@src/new.ts', content: 'beside it' });
  await use('write', { path: `@${join(workspace, 'src/whole.ts')}`, content: 'whole path' });
  await use('write', { path: '@types/new.ts', content: 'scoped' });
  await use('write', { path: '@scope/new.ts', content: 'new scope' });

  expect(await text('src/a.ts')).toBe('edited/a.ts');
  expect(await text('src/new.ts')).toBe('beside it');
  expect(await text('src/whole.ts')).toBe('whole path');
  expect(await text('@types/new.ts')).toBe('scoped');
  expect(await text('@scope/new.ts')).toBe('new scope');
});
