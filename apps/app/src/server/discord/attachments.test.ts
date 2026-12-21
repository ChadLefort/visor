import { afterEach, expect, it } from 'bun:test';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createConfinement } from '~/server/files/confinement';

import { attachable } from './attachments';

const directories: string[] = [];

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((path) => rm(path, { recursive: true, force: true })),
  );
});

it("never posts a file out of the chat's reach, even through a link named like an image", async () => {
  const home = await mkdtemp(join(tmpdir(), 'discord-files-'));
  const vm = join(home, 'vm');

  directories.push(home);
  await mkdir(vm, { recursive: true });

  const secret = join(home, 'state.sqlite');
  const shared = join(vm, 'chart.png');
  const link = join(vm, 'innocent.png');

  await writeFile(secret, 'secret database');
  await writeFile(shared, 'a chart');
  await symlink(secret, link);

  const reach = createConfinement(join(home, 'memory'))({ sandboxed: true, vm });
  const files = await attachable([secret, link, shared, join(vm, 'missing.png')], reach);

  expect(files).toEqual([{ attachment: Buffer.from('a chart'), name: 'chart.png' }]);
});
