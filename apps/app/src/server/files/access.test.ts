import { afterEach, expect, test } from 'bun:test';
import { mkdir, mkdtemp, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { NodeExecutionEnv } from '@earendil-works/pi-durable/env/node';

import { FileAccessDenied, fileEnvironment, openDirectory, readAccess } from './access';

const directories: string[] = [];

const fixture = async () => {
  const root = await mkdtemp(join(tmpdir(), 'pi-access-'));

  directories.push(root);
  await mkdir(join(root, 'inside'));
  await mkdir(join(root, 'outside'));
  await writeFile(join(root, 'inside', 'data'), 'allowed');
  await writeFile(join(root, 'outside', 'data'), 'secret');

  return root;
};

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

test('owned reads, creation and enumeration stay in the acquired directory after a parent swap', async () => {
  const root = await fixture();
  const directory = await openDirectory(join(root, 'inside'));
  const file = directory.open('data');

  try {
    await rename(join(root, 'inside'), join(root, 'original'));
    await symlink(join(root, 'outside'), join(root, 'inside'));
    expect((await file.bytes(100)).toString()).toBe('allowed');

    const made = directory.open('new', 'wx');

    made.write(Buffer.from('new'));
    made.close();
    expect(
      directory
        .entries()
        .map(({ name }) => name)
        .sort(),
    ).toEqual(['data', 'new']);
    expect(await readFile(join(root, 'original', 'new'), 'utf8')).toBe('new');
    expect(await readFile(join(root, 'outside', 'data'), 'utf8')).toBe('secret');
    await expect(readFile(join(root, 'outside', 'new'))).rejects.toThrow();
  } finally {
    directory.close();
    file.close();
  }
});

test('a parent changed into a link while authorizing cannot redirect acquisition', async () => {
  const root = await fixture();
  let calls = 0;

  await expect(
    readAccess(join(root, 'inside', 'data'), 100, async () => {
      if (++calls !== 2) return;

      await rename(join(root, 'inside'), join(root, 'original'));
      await symlink(join(root, 'outside'), join(root, 'inside'));
    }),
  ).rejects.toThrow();
});

test('exclusive rename never replaces a destination and keeps the source when refused', async () => {
  const root = await fixture();
  const directory = await openDirectory(root);

  try {
    expect(() => directory.move('inside', directory, 'outside')).toThrow();
    directory.move('inside', directory, 'moved');
    expect(await readFile(join(root, 'moved', 'data'), 'utf8')).toBe('allowed');
    expect(await readFile(join(root, 'outside', 'data'), 'utf8')).toBe('secret');
  } finally {
    directory.close();
  }
});

test('reads enforce their bound and dangling links are authorized at their target', async () => {
  const root = await fixture();

  await expect(readAccess(join(root, 'inside', 'data'), 3)).rejects.toThrow('limit');
  await symlink(join(root, 'outside', 'missing'), join(root, 'inside', 'link'));
  await expect(
    fileEnvironment(new NodeExecutionEnv({ cwd: root }), (path) => {
      if (path.includes('/outside/')) throw new FileAccessDenied('private');
    }).writeFile(join(root, 'inside', 'link'), 'no', BACKGROUND_CONTEXT),
  ).rejects.toThrow('private');
  await expect(readFile(join(root, 'outside', 'missing'))).rejects.toThrow();
});

test('closed capabilities cannot access a reused descriptor', async () => {
  const root = await fixture();
  const directory = await openDirectory(join(root, 'inside'));
  const file = directory.open('data');

  directory.close();
  file.close();

  const other = await openDirectory(join(root, 'outside'));

  try {
    await expect(file.bytes(100)).rejects.toThrow('closed');
    expect(() => directory.open('data')).toThrow('closed');
  } finally {
    other.close();
  }
});

test('bounded reads start at the beginning each time on the same pinned file', async () => {
  const root = await fixture();
  using directory = await openDirectory(join(root, 'inside'));
  using file = directory.open('data');

  expect((await file.bytes(100)).toString()).toBe('allowed');
  await expect(file.bytes(3)).rejects.toThrow('limit');
  expect((await file.bytes(100)).toString()).toBe('allowed');
});

test('text reads keep a UTF-8 BOM, so an edit writes it back', async () => {
  const root = await fixture();
  const path = join(root, 'inside', 'bom.txt');

  await writeFile(path, '﻿keep');

  const read = await fileEnvironment(new NodeExecutionEnv({ cwd: root })).readTextFile(
    path,
    BACKGROUND_CONTEXT,
  );

  expect(read).toEqual({ ok: true, value: '﻿keep' });
});

test('directories answer exists and fileInfo, and hidden paths stay refused', async () => {
  const root = await fixture();

  const env = fileEnvironment(new NodeExecutionEnv({ cwd: root }), (path) => {
    if (path.startsWith(join(root, 'outside'))) throw new FileAccessDenied('hidden');
  });

  expect(await env.exists(join(root, 'inside'), BACKGROUND_CONTEXT)).toEqual({
    ok: true,
    value: true,
  });
  expect(await env.fileInfo(join(root, 'inside'), BACKGROUND_CONTEXT)).toMatchObject({
    ok: true,
    value: { kind: 'directory' },
  });
  expect(await env.exists(join(root, 'missing'), BACKGROUND_CONTEXT)).toEqual({
    ok: true,
    value: false,
  });
  await expect(env.exists(join(root, 'outside', 'data'), BACKGROUND_CONTEXT)).rejects.toThrow(
    'hidden',
  );
});
