import { afterEach, beforeEach, expect, test } from 'bun:test';
import { mkdir, readdir } from 'node:fs/promises';
import { join } from 'node:path';

import type { DistroReady } from './inspect';
import { installBuild } from './install';
import { PACKAGE, packBuild } from './linux-build.fixture';
import { standInDistro } from './stand-in.fixture';

let distro: Awaited<ReturnType<typeof standInDistro>>;
let packed: Awaited<ReturnType<typeof packBuild>>;
let downloads: string;

beforeEach(async () => {
  distro = await standInDistro();
  packed = await packBuild(distro.root);
  downloads = join(distro.root, 'downloads');
});

afterEach(() => distro.remove());

const target = (): DistroReady => ({
  kind: 'ready',
  distro: 'Ubuntu',
  user: 'sam',
  home: distro.home,
  arch: 'x64',
  builds: [],
  network: { mirrored: false, avahi: false },
});

const install = async (origin: URL | string, signal = new AbortController().signal) => {
  const asked: string[] = [];
  const progress: number[] = [];

  const download = ((url: string, init: RequestInit) => {
    asked.push(url);

    return fetch(origin, init);
  }) as typeof fetch;

  const failed = await installBuild({
    wsl: distro.wsl,
    target: target(),
    build: packed.build,
    downloads,
    download,
    onProgress: (value) => progress.push(value),
    signal,
  }).then(
    () => undefined,
    (error: unknown) => error,
  );

  return { asked, progress, error: failed };
};

const serving = (answer: () => Response) => Bun.serve({ port: 0, fetch: answer });

const cuttingShort = (body: Uint8Array) =>
  Bun.listen({
    hostname: '127.0.0.1',
    port: 0,
    socket: {
      data: (socket) => {
        socket.write(`HTTP/1.1 200 OK\r\nContent-Length: ${body.length * 2}\r\n\r\n`);
        socket.write(body);
        socket.end();
      },
    },
  });

const installedBuilds = () =>
  readdir(join(distro.home, '.local/share/visor-windows')).catch(() => []);

test('downloads the release for the distro and unpacks it under its own name', async () => {
  using server = serving(() => new Response(Bun.file(packed.path)));
  const { asked, progress, error } = await install(server.url);

  expect(error).toBeUndefined();
  expect(asked).toEqual([
    `https://github.com/ChadLefort/visor/releases/download/v0.2.0/${PACKAGE}`,
  ]);
  expect(progress.at(-1)).toBe(1);
  expect(await installedBuilds()).toEqual([packed.folder]);
  expect(await readdir(join(distro.home, '.local/share/visor-windows', packed.folder))).toEqual([
    'visor',
  ]);
  expect(await readdir(downloads)).toEqual([]);
});

test('a file that is already there and right is not downloaded again, and stays for the next distro', async () => {
  await mkdir(downloads);
  await Bun.write(join(downloads, PACKAGE), Bun.file(packed.path));

  const { asked, error } = await install('http://127.0.0.1:1');

  expect(error).toBeUndefined();
  expect(asked).toEqual([]);
  expect(await installedBuilds()).toEqual([packed.folder]);
  expect(await readdir(downloads)).toEqual([PACKAGE]);
});

test('a download that is wrong, missing or cut short leaves nothing behind', async () => {
  using wrong = serving(() => new Response('something else'));
  using missing = serving(() => new Response('', { status: 404 }));
  using cut = cuttingShort(await Bun.file(packed.path).bytes());

  for (const [origin, detail] of [
    [wrong.url, 'published checksum'],
    [missing.url, 'GitHub has no '],
    [`http://127.0.0.1:${cut.port}`, 'connection was lost'],
  ] as const) {
    expect((await install(origin)).error).toMatchObject({
      code: 'download-failed',
      detail: expect.stringContaining(detail),
    });
    expect(await readdir(downloads)).toEqual([]);
    expect(await installedBuilds()).toEqual([]);
  }
});

test('cancelling a download leaves nothing behind', async () => {
  const cancel = new AbortController();

  using server = serving(() => {
    cancel.abort();

    return new Response(Bun.file(packed.path));
  });

  const { error } = await install(server.url, cancel.signal);

  expect(error).toBe(cancel.signal.reason);
  expect(await readdir(downloads)).toEqual([]);
});

test('starts over after an unpack that was cut short', async () => {
  const next = join(distro.home, '.local/share/visor-windows/.next');

  await mkdir(next, { recursive: true });
  await Bun.write(join(next, 'half'), 'a file');

  using server = serving(() => new Response(Bun.file(packed.path)));

  await install(server.url);
  expect(await installedBuilds()).toEqual([packed.folder]);
  expect(await readdir(join(next, '..', packed.folder))).toEqual(['visor']);
});
