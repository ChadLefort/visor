import { afterEach, expect, it } from 'bun:test';
import { appendFile, mkdtemp, rename, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';

import { eventually } from '@visor/testing/eventually.fixture';

import { openCodeFile } from './code-access';
import { readLargeCodeFile } from './files';
import { largeFileBody, largeFileHeader } from './large-file';

const directories: string[] = [];

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

const directory = async () => {
  const made = await mkdtemp(join(tmpdir(), 'pi-large-file-'));

  directories.push(made);

  return made;
};

it('refuses a link or a path that leads out of the directory', async () => {
  const root = await directory();
  const outside = join(await directory(), 'outside.txt');

  await writeFile(outside, 'secret\n');
  await symlink(outside, join(root, 'big.log'));

  await expect(readLargeCodeFile(root, 'big.log')).rejects.toThrow('links outside the directory');
  await expect(readLargeCodeFile(root, relative(root, outside))).rejects.toThrow(
    'inside this directory',
  );
});

it('opens an appended log using the opened handle metadata', async () => {
  const root = await directory();
  const target = join(root, 'big.log');

  await writeFile(target, 'checked\n');

  const handle = await openCodeFile(root, 'big.log');

  try {
    await appendFile(target, 'appended\n');

    const current = await stat(target);

    expect(await largeFileHeader(handle, 'big.log')).toMatchObject({
      size: current.size,
      largeStamp: `${current.size}-${current.mtimeMs}`,
    });

    const body = await largeFileBody(handle, 'big.log');

    expect(await new Response(body as ReadableStream).json()).toMatchObject({
      text: 'checked\nappended\n',
      size: current.size,
      revision: `${current.size}-${current.mtimeMs}`,
    });
  } finally {
    handle.close();
  }
});

it.each(['file', 'symlink'])(
  'reads through the checked handle after a swap to a %s',
  async (swap) => {
    const root = await directory();
    const target = join(root, 'big.log');
    const outside = join(root, 'outside.txt');

    await writeFile(target, 'checked\n');
    await writeFile(outside, 'secret\n');

    const handle = await openCodeFile(root, 'big.log');
    const info = await handle.stat();

    try {
      await rename(target, join(root, 'checked.log'));

      if (swap === 'symlink') await symlink(outside, target);
      else await writeFile(target, 'another\n');

      const body = await largeFileBody(handle, 'big.log');

      expect(await new Response(body as ReadableStream).json()).toMatchObject({
        text: 'checked\n',
        size: info.size,
        revision: `${info.size}-${info.mtimeMs}`,
      });
    } finally {
      handle.close();
    }
  },
);

it.each([
  ['utf8', Buffer.from('x'.repeat(65_535) + 'é終\n'), 'x'.repeat(65_535) + 'é終\n'],
  ['utf16', Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('hé\n', 'utf16le')]), 'hé\n'],
  ['windows1252', Buffer.from([0x93, 0x63, 0x61, 0x66, 0xe9, 0x94]), '“café”'],
] as const)(
  'streams %s text without splitting or changing characters',
  async (_encoding, bytes, text) => {
    const root = await directory();

    await writeFile(join(root, 'text.log'), bytes);

    const handle = await openCodeFile(root, 'text.log');
    const body = await largeFileBody(handle, 'text.log');

    expect(await new Response(body as ReadableStream).json()).toMatchObject({ text });
    await expect(handle.stat()).rejects.toThrow('closed');
  },
);

it('cancelling a large response closes its pinned file', async () => {
  const root = await directory();

  await writeFile(join(root, 'text.log'), 'x'.repeat(2 * 1024 * 1024));

  const handle = await openCodeFile(root, 'text.log');
  const body = await largeFileBody(handle, 'text.log');
  const reader = (body as ReadableStream).getReader();

  await reader.read();
  await reader.cancel();

  const closed = () => handle.stat().then(() => undefined, String);

  expect(await eventually(closed)).toContain('closed');
});
