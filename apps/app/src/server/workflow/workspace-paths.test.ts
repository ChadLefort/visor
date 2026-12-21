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
