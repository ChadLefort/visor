import { expect, test } from 'bun:test';
import { mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { temporaryDirectories } from '@visor/testing/temporary/temporary.fixture';

import { materializeReleaseArchive } from './release-archive';

const temporary = temporaryDirectories('visor-archive-test-');

test('release extraction preserves an existing destination and rejects foreign roots and symlinks', async () => {
  const root = await temporary();
  const env = { HOME: root, PATH: '/usr/bin:/bin', TMPDIR: root };

  const source = join(root, 'source with spaces');
  const destination = join(root, 'destination with spaces');

  await mkdir(source);
  await Promise.all([
    mkdir(join(source, 'Visor')),
    mkdir(join(source, 'Foreign.app')),
    mkdir(join(source, 'Durable.app')),
    mkdir(destination),
  ]);
  await writeFile(join(source, 'Visor/fixture.txt'), 'archive-fixture');

  const archive = join(root, 'Visor.tar');

  const pack = async (name: string) => {
    const child = Bun.spawn(['/usr/bin/tar', '-cf', archive, '-C', source, name], {
      env,
      stdout: 'ignore',
      stderr: 'pipe',
    });

    expect(await child.exited).toBe(0);
  };

  await pack('Foreign.app');
  await expect(materializeReleaseArchive(archive, destination, env, 'Visor')).rejects.toThrow(
    'Unsafe',
  );
  await pack('Durable.app');
  await expect(materializeReleaseArchive(archive, destination, env, 'Visor')).rejects.toThrow(
    'Unsafe',
  );
  await symlink('/fixture-never-follow', join(source, 'Visor/link'));
  await pack('Visor');
  await expect(materializeReleaseArchive(archive, destination, env, 'Visor')).rejects.toThrow(
    'links',
  );
  await rm(join(source, 'Visor/link'));
  await pack('Visor');

  const app = await materializeReleaseArchive(archive, destination, env, 'Visor');

  expect(app).toBe(join(destination, 'Visor'));
  expect(await readFile(join(app, 'fixture.txt'), 'utf8')).toBe('archive-fixture');
  await expect(materializeReleaseArchive(archive, destination, env, 'Visor')).rejects.toThrow(
    'already exists',
  );
  expect(await readFile(join(app, 'fixture.txt'), 'utf8')).toBe('archive-fixture');
});
