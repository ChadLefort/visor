import { expect, test } from 'bun:test';
import { mkdtemp, readlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { reachableSocket, rexSocket } from './socket';

test('finds the socket REX_SERVER names, and none for a network server', () => {
  expect(rexSocket({ REX_SERVER: 'unix:///tmp/rex%20one/server.sock' }, '/home/owner')).toBe(
    '/tmp/rex one/server.sock',
  );
  expect(rexSocket({ REX_SERVER: 'studio:7400' }, '/home/owner')).toBeUndefined();
});

test("finds Rex's own socket on a Mac and in the runtime folder on Linux", () => {
  expect(rexSocket({}, '/Users/owner', 'darwin')).toBe(
    '/Users/owner/Library/Application Support/rex/server.sock',
  );
  expect(rexSocket({ XDG_RUNTIME_DIR: '/run/user/1000' }, '/home/owner', 'linux')).toBe(
    '/run/user/1000/rex/server.sock',
  );
  expect(rexSocket({}, '/home/owner', 'linux', 1000)).toBe('/run/user/1000/rex/server.sock');
  expect(rexSocket({}, '/home/owner', 'linux', undefined)).toBeUndefined();
});

test('links a socket whose path has a space from one without', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'rex socket '));
  const socket = join(folder, 'server.sock');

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
    await rm(folder, { recursive: true, force: true });
  }
});
