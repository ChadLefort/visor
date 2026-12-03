import { afterEach, expect, it } from 'bun:test';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { eventually } from '@visor/testing/eventually.fixture';

import { COPILOT_SERVER, createCopilotServer } from './copilot';

const directories: string[] = [];

const scratch = async () => {
  const directory = await mkdtemp(join(tmpdir(), 'pi-copilot-'));

  directories.push(directory);

  return directory;
};

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

const packed = async () => {
  const bytes = await new Bun.Archive(
    {
      'package/copilot-language-server': new Blob(['#!/bin/sh\n']),
      'package/package.json': '{}',
    },
    { compress: 'gzip' },
  ).bytes();

  return { bytes, integrity: `sha512-${createHash('sha512').update(bytes).digest('base64')}` };
};

const PLATFORM = 'darwin-arm64';

const serving = (bytes: Uint8Array<ArrayBuffer>, urls: string[] = []) =>
  (async (url: string | URL | Request) => {
    urls.push(typeof url === 'string' ? url : url instanceof URL ? url.href : url.url);

    return new Response(bytes);
  }) as typeof fetch;

it('pins the version and integrity bun.lock installs in a checkout', async () => {
  const lock = await Bun.file(resolve(import.meta.dir, '../../../../../../bun.lock')).text();

  for (const [platform, integrity] of Object.entries(COPILOT_SERVER.integrity)) {
    const name = `@github/copilot-language-server-${platform}`;

    expect(lock).toContain(
      `"${name}": ["${name}@${COPILOT_SERVER.version}", "", { "os": "${platform.split('-')[0]}", "cpu": "${platform.split('-')[1]}" }, "${integrity}"]`,
    );
  }
});

it('uses a checkout’s own install and downloads nothing', async () => {
  const copilot = createCopilotServer({
    folder: await scratch(),
    platform: PLATFORM,
    checkout: () => '/repo/node_modules/copilot-language-server',
    download: (() => Promise.reject(new Error('no downloads'))) as unknown as typeof fetch,
  });

  expect(copilot.binary()).toBe('/repo/node_modules/copilot-language-server');
  expect(copilot.status()).toEqual({ state: 'ready' });
  await copilot.install();
});

it('downloads the pinned package once, keeps only this version, and removes it', async () => {
  const directory = await scratch();
  const { bytes, integrity } = await packed();
  const urls: string[] = [];

  COPILOT_SERVER.integrity.test = integrity;

  try {
    await mkdir(join(directory, '1.0.0'));

    const copilot = createCopilotServer({
      folder: directory,
      platform: 'test',
      checkout: () => undefined,
      download: serving(bytes, urls),
    });

    expect(copilot.status()).toEqual({ state: 'missing' });

    const first = copilot.install();

    expect(copilot.status()).toEqual({ state: 'downloading' });
    await Promise.all([first, copilot.install()]);

    const binary = join(directory, COPILOT_SERVER.version, 'copilot-language-server');

    expect(urls).toEqual([
      `https://registry.npmjs.org/@github/copilot-language-server-test/-/copilot-language-server-test-${COPILOT_SERVER.version}.tgz`,
    ]);
    expect(copilot.binary()).toBe(binary);
    expect((await stat(binary)).mode & 0o111).toBeTruthy();
    expect(copilot.status()).toEqual({ state: 'ready', downloaded: true });
    expect(await readdir(directory)).toEqual([COPILOT_SERVER.version]);

    await copilot.remove();
    expect(copilot.binary()).toBeUndefined();
    expect(copilot.status()).toEqual({ state: 'missing' });
  } finally {
    delete COPILOT_SERVER.integrity.test;
  }
});

it('says how far along the download is while it runs', async () => {
  const directory = await scratch();
  const { bytes, integrity } = await packed();
  const half = Math.floor(bytes.length / 2);
  const { promise: rest, resolve: sendRest } = Promise.withResolvers<void>();

  COPILOT_SERVER.integrity.test = integrity;

  try {
    const body = new ReadableStream<Uint8Array>({
      async start(controller) {
        controller.enqueue(bytes.slice(0, half));
        await rest;
        controller.enqueue(bytes.slice(half));
        controller.close();
      },
    });

    const copilot = createCopilotServer({
      folder: directory,
      platform: 'test',
      checkout: () => undefined,
      download: (async () =>
        new Response(body, {
          headers: { 'content-length': String(bytes.length) },
        })) as unknown as typeof fetch,
    });

    const done = copilot.install();

    await eventually(() => copilot.status().received === half);
    expect(copilot.status()).toEqual({ state: 'downloading', received: half, total: bytes.length });

    sendRest();
    await done;
    expect(copilot.status()).toEqual({ state: 'ready', downloaded: true });
  } finally {
    delete COPILOT_SERVER.integrity.test;
  }
});

it('keeps nothing that doesn’t match the lockfile, and says why', async () => {
  const directory = await scratch();
  const { bytes } = await packed();

  const copilot = createCopilotServer({
    folder: directory,
    platform: PLATFORM,
    checkout: () => undefined,
    download: serving(bytes),
  });

  await expect(copilot.install()).rejects.toThrow('didn’t match its published checksum');
  expect(copilot.binary()).toBeUndefined();
  expect(copilot.status()).toEqual({
    state: 'missing',
    error: 'The Copilot language server didn’t match its published checksum.',
  });
  expect(await readdir(directory)).toEqual([]);
});

it('offers nothing on a platform GitHub doesn’t build for', async () => {
  const copilot = createCopilotServer({
    folder: await scratch(),
    platform: 'plan9-mips',
    checkout: () => undefined,
  });

  expect(copilot.status()).toEqual({ state: 'unsupported' });
  await expect(copilot.install()).rejects.toThrow('no Copilot language server for this computer');
});
