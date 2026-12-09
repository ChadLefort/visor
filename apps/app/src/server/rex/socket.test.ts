import { expect, test } from 'bun:test';
import { mkdtemp, readlink, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { eventually } from '@visor/testing/eventually.fixture';

import { reachableSocket, rexSocket, watchSocket } from './socket';

test('finds the socket REX_SERVER names, and none for a network server', () => {
  expect(rexSocket({ REX_SERVER: 'unix:///tmp/rex%20one/server.sock' }, '/home/owner')).toBe(
    '/tmp/rex one/server.sock',
  );
  expect(rexSocket({ REX_SERVER: 'studio:7400' }, '/home/owner')).toBeUndefined();
});

test("finds Rex's own socket on a Mac and in the runtime directory on Linux", () => {
  expect(rexSocket({}, '/Users/owner', 'darwin')).toBe(
    '/Users/owner/Library/Application Support/rex/server.sock',
  );
  expect(rexSocket({ XDG_RUNTIME_DIR: '/run/user/1000' }, '/home/owner', 'linux')).toBe(
    '/run/user/1000/rex/server.sock',
  );
  expect(rexSocket({}, '/home/owner', 'linux', 1000)).toBe('/run/user/1000/rex/server.sock');
});

test('links a socket whose path has a space from one without', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'rex socket '));
  const socket = join(directory, 'server.sock');

  try {
    const link = await reachableSocket(socket);

    try {
      expect(link).not.toContain(' ');
      expect(await readlink(link)).toBe(socket);
      expect(await reachableSocket('/tmp/plain.sock')).toBe('/tmp/plain.sock');
    } finally {
      await rm(dirname(link), { recursive: true, force: true });
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('says when Rex opens its socket', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'visor-rex-watch-'));
  const socket = join(directory, 'server.sock');
  let appeared = 0;

  const stop = watchSocket(socket, () => (appeared += 1));

  try {
    await writeFile(join(directory, 'other.log'), '');

    // oxlint-disable-next-line visor/comments -- FSEvents drops events from before its stream starts
    // macOS's FSEvents drops what happens before the watcher's stream starts, which can lag under load,
    // so Rex opens its socket again until the watcher has seen it.
    await eventually(async () => {
      await rm(socket, { force: true });
      await writeFile(socket, '');

      return appeared > 0;
    });
  } finally {
    stop();
    await rm(directory, { recursive: true, force: true });
  }
});
