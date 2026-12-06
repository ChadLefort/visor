import { afterEach, expect, test, vi } from 'bun:test';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { eventually } from '@visor/testing/eventually.fixture';

import type { RexHostEntry } from '~/server/rex/bridge';
import type { RexPart } from '~/server/rex/stream';

import { createRexHosts } from './registry';
import { fakeSsh } from './ssh.fixture';

const ATLAS = 'host:00000000-0000-4000-8000-00000000a71a';
const PBODY = 'host:00000000-0000-4000-8000-00000000b0d1';
const ATLAS_REX = '00000000-0000-4000-8000-0000000000a1';
const SESSION = 'session:00000000-0000-4000-8000-000000000001';
const BLOCK = 'block:00000000-0000-4000-8000-000000000002';

const entry = (id: string, label: string, endpoints: string[], icon?: string): RexHostEntry => ({
  id,
  label,
  endpoints,
  ...(icon ? { icon } : {}),
});

const cleanups: (() => Promise<unknown>)[] = [];

afterEach(async () => {
  vi.useRealTimers();
  await Promise.all(cleanups.splice(0).map((cleanup) => cleanup()));
});

// oxlint-disable-next-line visor/comments
// Fake timers stop Bun.sleep, which eventually waits with.
const heard = async (check: () => boolean) => {
  while (!check()) {
    await new Promise((resolve) => {
      setImmediate(resolve);
    });
  }
};

const open = async (
  entries: RexHostEntry[],
  hosts: Parameters<typeof fakeSsh>[0] = { 'chell@atlas': { rex: { hostId: ATLAS_REX } } },
) => {
  const directory = await mkdtemp(join(tmpdir(), 'rex-hosts-'));
  const ssh = fakeSsh(hosts);
  const listed = { entries };
  const recorded: number[] = [];

  const registry = createRexHosts({
    hosts: async () => listed.entries,
    spawn: ssh.spawn,
    env: { HOME: '/home/chell', PATH: '/owner/bin', GITHUB_TOKEN: 'secret' },
    directory: { path: async () => directory, record: async (pid) => void recorded.push(pid) },
  });

  cleanups.push(async () => {
    registry.close();
    ssh.drop();
    await rm(directory, { recursive: true, force: true });
  });

  return { registry, ssh, directory, listed, recorded };
};

test("lists Rex's hosts in its order with each one's Rex, and why one can't be read", async () => {
  const { registry, ssh } = await open([
    entry(ATLAS, 'Atlas', ['ssh://chell@atlas'], 'server.rack'),
    entry(PBODY, 'P-body\u0007', ['ssh://-oProxyCommand=touch /tmp/x'], 'macbook.gen2'),
  ]);

  const [atlas, pbody] = await registry.list();

  expect(atlas).toMatchObject({ id: ATLAS, name: 'Atlas', icon: 'server', problem: null });
  expect(atlas?.key).toMatch(/^[0-9a-f]{16}$/);
  expect(atlas?.rex?.hostId).toBe(ATLAS_REX);
  expect(
    atlas?.rex?.sessions.flatMap(({ windows }) => windows).flatMap(({ panes }) => panes),
  ).not.toHaveLength(0);
  expect(pbody).toMatchObject({
    name: 'P-body',
    icon: 'laptop',
    rex: null,
    problem: "Visor can't read P-body's Rex address.",
  });
  expect(
    ssh.spawned.every(({ args }) => !args.some((arg) => arg.includes('ProxyCommand=touch'))),
  ).toBe(true);
});

test('runs ssh with only the environment it needs', async () => {
  const { registry, ssh } = await open([entry(ATLAS, 'Atlas', ['ssh://chell@atlas'])]);

  await registry.list();

  expect(ssh.spawned.map(({ env }) => env)).toEqual([
    { HOME: '/home/chell', PATH: '/usr/bin:/bin:/usr/sbin:/sbin' },
    { HOME: '/home/chell', PATH: '/usr/bin:/bin:/usr/sbin:/sbin' },
  ]);
});

test('lists at most 16 hosts, and skips ids that are not Rex host ids', async () => {
  const entries = Array.from({ length: 20 }, (_, index) =>
    entry(`host:00000000-0000-4000-8000-${String(index).padStart(12, '0')}`, `Host ${index}`, []),
  );

  const { registry } = await open([entry('host:../../etc', 'Bad', []), ...entries]);
  const listed = await registry.list();

  expect(listed).toHaveLength(16);
  expect(listed[0]?.name).toBe('Host 0');
});

test('shares one tunnel between requests, and closes it once idle with no stream open', async () => {
  vi.useFakeTimers();

  const { registry, ssh } = await open([entry(ATLAS, 'Atlas', ['ssh://chell@atlas'])]);

  await registry.list();

  const rex = await registry.bridge(ATLAS);

  await registry.list();
  expect(ssh.tunnels()).toBe(1);
  expect(ssh.probes()).toBe(1);

  const stop = rex?.watch({ status: () => {}, ended: () => {} });

  vi.advanceTimersByTime(10 * 60_000);
  expect(ssh.tunnels()).toBe(1);

  stop?.();
  vi.advanceTimersByTime(5 * 60_000);
  expect(ssh.tunnels()).toBe(0);
});

test("closes a host's tunnel when it leaves Rex's list", async () => {
  vi.useFakeTimers();

  const { registry, ssh, listed } = await open([entry(ATLAS, 'Atlas', ['ssh://chell@atlas'])]);

  await registry.list();
  expect(ssh.tunnels()).toBe(1);

  listed.entries = [];
  vi.advanceTimersByTime(5000);

  expect(await registry.list()).toEqual([]);
  expect(ssh.tunnels()).toBe(0);
  expect(await registry.bridge(ATLAS)).toBeUndefined();
});

test("closes a host's tunnel when its address changes", async () => {
  vi.useFakeTimers();

  const { registry, ssh, listed } = await open([entry(ATLAS, 'Atlas', ['ssh://chell@atlas'])], {
    'chell@atlas': { rex: { hostId: ATLAS_REX } },
    'chell@atlas2': { rex: { hostId: ATLAS_REX } },
  });

  await registry.list();
  listed.entries = [entry(ATLAS, 'Atlas', ['ssh://chell@atlas2'])];
  vi.advanceTimersByTime(5000);
  await registry.list();

  expect(ssh.spawned.map(({ args }) => args.at(-1))).toContain('chell@atlas2');
  expect(ssh.tunnels()).toBe(1);
});

test("waits a minute before trying a host that didn't answer again", async () => {
  vi.useFakeTimers();

  const { registry, ssh } = await open([entry(ATLAS, 'Atlas', ['ssh://chell@gone'])]);

  expect((await registry.list())[0]?.problem).toBe("Atlas didn't answer.");
  expect((await registry.list())[0]?.problem).toBe("Atlas didn't answer.");
  expect(ssh.spawned).toHaveLength(1);

  vi.advanceTimersByTime(61_000);
  await registry.list();
  expect(ssh.spawned).toHaveLength(2);
});

test('waits longer after a host turns the key away', async () => {
  vi.useFakeTimers();

  const { registry, ssh } = await open([entry(ATLAS, 'Atlas', ['ssh://chell@atlas'])], {
    'chell@atlas': { refuse: true },
  });

  expect((await registry.list())[0]?.problem).toBe("Visor couldn't sign in to Atlas over SSH.");

  vi.advanceTimersByTime(61_000);
  await registry.list();
  expect(ssh.spawned).toHaveLength(1);
  await expect(registry.bridge(ATLAS)).rejects.toThrow("Visor couldn't sign in to Atlas over SSH.");
});

test('a host that never forwards settles under its deadline', async () => {
  vi.useFakeTimers();

  const { registry, ssh } = await open([entry(ATLAS, 'Atlas', ['ssh://chell@atlas'])], {
    'chell@atlas': { silent: true },
  });

  const listing = registry.list();

  await heard(() => ssh.spawned.length === 2);
  vi.advanceTimersByTime(12_000);

  expect((await listing)[0]).toMatchObject({ rex: null, problem: "Atlas didn't answer." });
  await heard(() => ssh.tunnels() === 0);
});

test('closing stops a tunnel that is still opening', async () => {
  const { registry, ssh } = await open([entry(ATLAS, 'Atlas', ['ssh://chell@atlas'])], {
    'chell@atlas': { silent: true },
  });

  const listing = registry.list();

  await eventually(() => ssh.tunnels() === 1);
  registry.close();

  expect(ssh.tunnels()).toBe(0);
  expect((await listing)[0]?.rex).toBeNull();
});

test("refuses a Rex address ssh's expansions could reach into", async () => {
  const { registry, ssh } = await open([entry(ATLAS, 'Atlas', ['ssh://chell@atlas'])], {
    'chell@atlas': { probe: 'Linux\n/home/${GITHUB_TOKEN}\n\n1000\n' },
  });

  expect((await registry.list())[0]?.problem).toBe("Visor couldn't find Atlas's Rex.");
  expect(ssh.spawned).toHaveLength(1);
});

test('names each tunnel anew and drops it when ssh exits', async () => {
  const { registry, ssh, directory } = await open([entry(ATLAS, 'Atlas', ['ssh://chell@atlas'])]);

  await registry.list();
  ssh.drop();
  await eventually(async () => (await readdir(directory)).length === 0);
  await registry.list();

  expect(
    ssh.spawned.flatMap(({ args }) =>
      args.includes('-L') ? [args[args.indexOf('-L') + 1]?.split(':')[0]] : [],
    ),
  ).toEqual([join(directory, '1.sock'), join(directory, '2.sock')]);
});

test("records each tunnel's process so the next start can stop one left running", async () => {
  const { registry, recorded } = await open([entry(ATLAS, 'Atlas', ['ssh://chell@atlas'])]);

  await registry.list();

  expect(recorded).toHaveLength(1);
});

test("ends a host's terminal streams when its tunnel is dropped", async () => {
  vi.useFakeTimers();

  const { registry, listed } = await open([entry(ATLAS, 'Atlas', ['ssh://chell@atlas'])]);
  const rex = await registry.bridge(ATLAS);
  const parts: RexPart[] = [];
  let ended = false;

  rex?.follow(SESSION, BLOCK, {
    part: (part) => parts.push(part),
    ended: () => {
      ended = true;
    },
  });
  await heard(() => parts.length > 0);

  listed.entries = [];
  vi.advanceTimersByTime(5000);
  await registry.list();

  expect(ended).toBe(true);
});

test("passes on no terminal size a phone can't draw", async () => {
  const { registry } = await open([entry(ATLAS, 'Atlas', ['ssh://chell@atlas'])], {
    'chell@atlas': { rex: { size: { columns: 70_000, rows: 24 } } },
  });

  const rex = await registry.bridge(ATLAS);
  const parts: RexPart[] = [];

  rex?.follow(SESSION, BLOCK, { part: (part) => parts.push(part), ended: () => {} });
  await eventually(() => parts.length > 0);

  expect(parts.some((part) => part.type === 'resize')).toBe(false);
});

test("a stream released after its tunnel dropped leaves the host's next tunnel open", async () => {
  vi.useFakeTimers();

  const { registry, ssh } = await open([entry(ATLAS, 'Atlas', ['ssh://chell@atlas'])]);
  const first = await registry.bridge(ATLAS);
  let ended = false;

  const release = first?.watch({
    status: () => {},
    ended: () => {
      ended = true;
    },
  });

  ssh.drop();
  await heard(() => ended);

  const next = await registry.bridge(ATLAS);

  next?.watch({ status: () => {}, ended: () => {} });
  release?.();
  vi.advanceTimersByTime(10 * 60_000);

  expect(ssh.tunnels()).toBe(1);
});
