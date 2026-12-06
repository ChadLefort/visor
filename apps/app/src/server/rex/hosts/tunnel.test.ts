import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { SshChild } from './ssh';
import { HostFailure, openTunnel, probeHost } from './tunnel';

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

const held = () => new ReadableStream<Uint8Array>();

const exitedWith = (code: number, pipes: () => ReadableStream<Uint8Array>) => {
  const kills: number[] = [];

  const child: SshChild = {
    stdout: pipes(),
    stderr: pipes(),
    exited: Promise.resolve(code),
    kill: () => void kills.push(code),
  };

  return { child, kills };
};

const ssh = (child: SshChild, signal = new AbortController().signal) => {
  const spawns: string[][] = [];

  return {
    spawns,
    ssh: {
      spawn: (args: string[]) => {
        spawns.push(args);

        return child;
      },
      env: {},
      endpoint: { user: 'chell', host: 'atlas' },
      ms: 50,
      signal,
    },
  };
};

test("a probe settles at its deadline when a helper holds ssh's pipes open", async () => {
  const { child } = exitedWith(0, held);

  expect(await probeHost(ssh(child).ssh).catch((error: unknown) => error)).toMatchObject(
    new HostFailure('unreachable', null),
  );
});

test("a tunnel that exits settles at its deadline when a helper holds ssh's stderr open", async () => {
  const root = await mkdtemp(join(tmpdir(), 'rex-tunnel-'));

  roots.push(root);

  const { child } = exitedWith(255, held);

  const failure = await openTunnel(
    ssh(child).ssh,
    join(root, '1.sock'),
    '/run/rex.sock',
    () => {},
  ).catch((error: unknown) => error);

  expect(failure).toBeInstanceOf(HostFailure);
  expect(failure).toMatchObject({ reason: 'unreachable', code: 255 });
});

test('starts no ssh once Visor is closing', async () => {
  const closing = new AbortController();

  closing.abort();

  const { child } = exitedWith(0, () => new Blob(['']).stream());
  const { ssh: closed, spawns } = ssh(child, closing.signal);

  await expect(probeHost(closed)).rejects.toThrow();

  const root = await mkdtemp(join(tmpdir(), 'rex-tunnel-'));

  roots.push(root);
  await expect(
    openTunnel(closed, join(root, '1.sock'), '/run/rex.sock', () => {}),
  ).rejects.toThrow();
  expect(spawns).toEqual([]);
});

test('closing later leaves an ssh that already exited alone', async () => {
  const closing = new AbortController();
  const { child, kills } = exitedWith(1, () => new Blob(['']).stream());

  await probeHost(ssh(child, closing.signal).ssh).catch(() => {});
  closing.abort();

  expect(kills).toEqual([]);
});

test('records the tunnel ssh as it starts, before its socket appears', async () => {
  const root = await mkdtemp(join(tmpdir(), 'rex-tunnel-'));

  roots.push(root);

  const { child } = exitedWith(255, held);
  const started: number[] = [];

  await openTunnel(
    ssh({ ...child, pid: 4242 }).ssh,
    join(root, '1.sock'),
    '/run/rex.sock',
    (pid) => void started.push(pid),
  ).catch(() => {});

  expect(started).toEqual([4242]);
});
