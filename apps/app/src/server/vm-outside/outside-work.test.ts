import { afterEach, expect, spyOn, test } from 'bun:test';
import { join } from 'node:path';

import { MemoryStorage } from '@earendil-works/pi-durable';
import {
  LINK_CHAT_PATH,
  LINK_CHATS_PATH,
  LINK_FROM_VM_PATH,
  LINK_REPOSITORY_PATH,
  LINK_RUN_PATH,
  MAX_VM_HOPS,
} from '@visor/shared/link/link';
import type { FromVmPath } from '@visor/shared/link/link';
import { OWN_MACHINE, vmAddress } from '@visor/shared/link/vm-address';
import { eventually } from '@visor/testing/eventually.fixture';
import * as z from 'zod/mini';

import { BRIEF_CALL_MS, PEER_CALL_MS } from '~/server/link/peer-call';
import {
  asOwner,
  closePeers,
  context,
  git,
  holdCheckouts,
  itemOf,
  MAC,
  openMac,
  openTower,
  peers,
  settle,
  TOWER,
} from '~/server/orchestration/peer-runs.fixture';
import type { Application } from '~/server/runtime/application';
import { AsksSchema } from '~/server/vm-runs/asks';
import { openVmVisor } from '~/server/vm-runs/vm-visor.fixture';
import { requireItem } from '~/server/workflow/documents';

import { allowVms, callTool, chatIn, sideBySide, toolAgent } from './outside-vms.fixture';

const checkouts = holdCheckouts();

afterEach(closePeers);

const world = async (on = true) => {
  const { tower: home, mac: there } = await checkouts();
  const vm = await openVmVisor(home, { agent: toolAgent });
  const mac = await openMac(there);

  const tower = await openTower(home, undefined, {
    vmVisors: vm.outside,
    timings: { vmRetryMs: 20 },
  });

  if (on) await allowVms(TOWER, true);

  return { vm, mac, tower, home, there, chat: await chatIn(tower, TOWER, vm) };
};

const OUTSIDE: [string, string, (apps: { mac: Application; tower: Application }) => Application][] =
  [
    ['Tower', OWN_MACHINE, ({ tower }) => tower],
    ['Mac', MAC, ({ mac }) => mac],
  ];

const startedBy = async (app: Application, key: string) =>
  (await app.dashboard()).chats?.filter(({ linkedFrom }) => linkedFrom?.chat.key === key) ?? [];

test.each(OUTSIDE)(
  'a chat in a VM starts one on %s, hears its answer and carries it on',
  async (name, url, on) => {
    const { vm, chat, ...apps } = await world();
    const there = on(apps);

    await chat.say(`@${name} audit it`, 'owner-word-1', { instances: [url], prompt: 'Audit it.' });

    expect(await chat.handOff()).toMatchObject({ status: 'started', instance: { name } });
    expect(await startedBy(there, chat.key)).toMatchObject([{ summary: 'Audit it.' }]);

    const [started] = await startedBy(there, chat.key);
    const key = started?.key ?? '';

    expect((await itemOf(there, key)).item).toMatchObject({
      words: [{ id: 'owner-word-1' }],
      linkedFrom: { chat: { key: chat.key } },
    });
    expect((await itemOf(there, key)).item).not.toHaveProperty('guarded');
    await eventually(async () => (await chat.texts()).includes(`Open it on ${name}`));
    expect(await chat.shown()).toContain(`${url === MAC ? MAC : ''}/chat/${key}`);
    expect(await chat.shown()).not.toContain('place-');

    await chat.say('And the rest', 'owner-word-2', {
      instances: [],
      chats: [{ url, key }],
      prompt: 'The rest too.',
    });
    expect((await settle(there, key)).messages.map(({ text }) => text)).toContain('The rest too.');
    await eventually(async () => (await chat.texts()).split(`Open it on ${name}`).length === 3);

    for (const outside of [TOWER, MAC, OWN_MACHINE]) expect(vm.words()).not.toContain(outside);
  },
  60_000,
);

test.each(OUTSIDE)(
  'a command from a VM runs on %s against the VM’s uncommitted work',
  async (name) => {
    const { vm, chat } = await world();

    await Bun.write(join(vm.inside, 'a.txt'), 'one\nchanged in the VM\n');
    await chat.say(
      callTool('run', { action: 'exec', instance: name, command: 'cat a.txt' }),
      'owner-word-1',
    );
    await eventually(async () => (await chat.texts()).includes('It exited with 0.'));
    expect(await chat.texts()).toContain('changed in the VM');
  },
  60_000,
);

test.each(OUTSIDE)(
  'a part from a VM runs on %s, stays guarded and brings its branch home',
  async (name, url, on) => {
    const { vm, chat, home, there: other, ...apps } = await world();
    const there = on(apps);
    const checkout = name === 'Tower' ? home : other;

    await chat.say(
      callTool('run', {
        action: 'start',
        parts: [{ title: 'API part', brief: 'Change the API.', instance: name }],
      }),
      'owner-word-1',
    );
    await settle(vm.app, chat.key);

    const shownSplit = z.parse(
      z.object({ split: z.object({ proposal: z.object({ lines: z.array(z.looseObject({})) }) }) }),
      JSON.parse(await chat.shown()),
    ).split;

    expect(shownSplit.proposal.lines).toMatchObject([{ title: 'API part', instance: url }]);
    expect(await chat.post('split/start', shownSplit.proposal)).toMatchObject({ status: 200 });

    const run = await eventually(async () =>
      (await vm.app.split.readSplit(chat.key))?.runs.find(({ state }) => state === 'waiting'),
    );

    const key = run.instance?.key ?? '';
    const { id, item } = await itemOf(there, key);

    expect(item).toMatchObject({ guarded: true });

    git(checkout, 'checkout', '-q', '-b', 'api-part');
    await Bun.write(join(checkout, 'a.txt'), 'two\n');
    git(checkout, 'commit', '-q', '-am', 'The API part');
    git(checkout, 'checkout', '-q', 'main');
    await there.harness.commit(async (tx) => {
      const stored = await requireItem(tx, id ?? ('' as never));

      stored.branch = 'api-part';
      stored.workspace = checkout;
    }, context);

    await chat.say(
      callTool('run', { action: 'message', run: 'API part', message: 'Use v2.' }),
      'owner-word-2',
    );

    const landed = await eventually(async () =>
      (await vm.app.split.readSplit(chat.key))?.runs.find(({ state }) => state === 'handed-back'),
    );

    expect(git(vm.inside, 'rev-parse', landed.branch ?? '')).toBe(
      git(checkout, 'rev-parse', 'api-part'),
    );
  },
  60_000,
);

test('a VM starts a chat in another VM on its machine, and hears from it', async () => {
  const { tower: home, mac: there } = await checkouts();
  const vm = await openVmVisor(home, { agent: toolAgent });
  const other = await openVmVisor(there, { name: 'other' });

  const tower = await openTower(home, undefined, {
    vmVisors: sideBySide(vm, other),
    timings: { vmRetryMs: 20 },
  });

  await allowVms(TOWER, true);

  const chat = await chatIn(tower, TOWER, vm);
  const url = vmAddress({ folder: there, machine: '' });

  await eventually(() => vm.app.link.view().vms?.some(({ name }) => name === 'mac VM'));
  expect(vm.app.link.view().vms?.map(({ name }) => name)).toEqual(['Tower', 'Mac', 'mac VM']);

  await chat.say('@mac-VM audit it', 'owner-word-1', { instances: [url], prompt: 'Audit it.' });
  expect(await chat.handOff()).toMatchObject({ status: 'started' });
  await eventually(async () => (await chat.texts()).includes('Open it on mac VM'));

  const [started] = await startedBy(tower, chat.key);

  expect(started).toMatchObject({ vm: there, linkedFrom: { chat: { key: chat.key } } });
  expect(other.words()).not.toContain(chat.key);
  expect(vm.words()).not.toContain(there);
}, 60_000);

test('a VM starts a chat in a linked machine’s VM, and hears from it', async () => {
  const { tower: home, mac: there } = await checkouts();
  const vm = await openVmVisor(home, { agent: toolAgent });
  const other = await openVmVisor(there, { name: 'other' });
  const mac = await openMac(there, {}, { vmVisors: other.outside, timings: { vmRetryMs: 20 } });

  const tower = await openTower(home, undefined, {
    vmVisors: vm.outside,
    timings: { vmRetryMs: 20 },
  });

  await allowVms(TOWER, true);

  const chat = await chatIn(tower, TOWER, vm);
  const url = vmAddress({ folder: there, machine: MAC });

  await eventually(async () => {
    await asOwner(TOWER, '/link/now');

    return vm.app.link.view().vms?.some(({ name }) => name === 'mac VM on Mac');
  });
  await chat.say('@mac-VM audit it', 'owner-word-1', { instances: [url], prompt: 'Audit it.' });
  expect(await chat.handOff()).toMatchObject({ status: 'started' });
  await eventually(async () => (await chat.texts()).includes('Open it on mac VM on Mac'));

  const [started] = await startedBy(mac, chat.key);

  expect(started).toMatchObject({
    vm: there,
    linkedFrom: { instance: { url: vmAddress({ folder: home, machine: TOWER }) } },
  });
}, 60_000);

test('without the setting a VM is told of no other place, and can’t start anything outside', async () => {
  const { vm, mac, tower, chat } = await world(false);

  expect(vm.app.link.view()).toEqual({ linked: false });
  expect(tower.link.view().forVms).toBeUndefined();
  expect(
    await chat.say('@Mac audit it', 'owner-word-1', { instances: [MAC], prompt: 'Audit it.' }),
  ).toMatchObject({ status: 400 });

  await chat.say(
    callTool('run', { action: 'exec', instance: 'Mac', command: 'cat a.txt' }),
    'owner-word-2',
  );
  expect(await chat.texts()).toContain('Later.');
  expect(await startedBy(mac, chat.key)).toEqual([]);
  expect(await startedBy(tower, chat.key)).toEqual([]);
}, 60_000);

test('turning it off leaves work under way, which still reports, stops and takes no more', async () => {
  const { vm, mac, chat } = await world();

  await chat.say(
    callTool('run', {
      action: 'start',
      parts: [{ title: 'API part', brief: 'Change the API.', instance: 'Mac' }],
    }),
    'owner-word-1',
  );
  await settle(vm.app, chat.key);
  await vm.app.split.startSplit(chat.key);

  const runNow = async () => (await vm.app.split.readSplit(chat.key))?.runs[0];

  await allowVms(TOWER, false);
  await eventually(() => vm.app.link.view().vms === undefined);
  await eventually(async () => (await runNow())?.state === 'waiting');

  await chat.say(
    callTool('run', { action: 'message', run: 'API part', message: 'Use v2.' }),
    'owner-word-2',
  );
  await eventually(async () => (await chat.texts()).includes('Settings, Instances'));

  const key = (await runNow())?.instance?.key ?? '';

  expect((await mac.conversations.snapshot(key)).messages.map(({ text }) => text)).not.toContain(
    'Use v2.',
  );
  expect(await chat.post('runs/API%20part/stop')).toMatchObject({ status: 200 });
  await eventually(async () => (await runNow())?.state === 'stopped');
  await eventually(async () => (await mac.conversations.snapshot(key)).ticket.status !== 'running');
}, 60_000);

test('a VM’s Visor closes at once with a call open and its owner gone', async () => {
  const { vm, tower, chat } = await world();

  await tower.close();
  await asOwner(vm.address, `/tickets/${chat.key}/messages`, {
    method: 'POST',
    body: JSON.stringify({
      content: callTool('run', { action: 'exec', instance: 'Mac', command: 'cat a.txt' }),
      requestId: 'owner-word-1',
    }),
  });
  await eventually(async () =>
    (await (await asOwner(vm.address, '/vm/asks')).text()).includes('"kind":"call"'),
  );
  await vm.app.close();
}, 12_000);

test('a hand-off cut short by a restart goes on as the same one, before its owner is back', async () => {
  const { vm, tower, chat } = await world();

  await tower.close();
  await asOwner(vm.address, `/tickets/${chat.key}/messages`, {
    method: 'POST',
    body: JSON.stringify({
      content: callTool('hand_off', { action: 'chat', instance: 'Mac', prompt: 'Audit it.' }),
      requestId: 'owner-word-1',
    }),
  });

  const asking = () =>
    eventually(async () => {
      const { asks } = z.parse(AsksSchema, await (await asOwner(vm.address, '/vm/asks')).json());

      return asks.flatMap((ask) => (ask.kind === 'call' ? [ask.body] : []))[0];
    });

  const idOf = (body: unknown) =>
    z.parse(z.looseObject({ idempotencyKey: z.string() }), body).idempotencyKey;

  const before = await asking();

  await vm.restart();
  expect(vm.app.link.view().vms?.map(({ name }) => name)).toContain('Mac');
  expect(await asking()).toMatchObject({
    place: before.place,
    path: before.path,
    body: { idempotencyKey: idOf(before.body) },
  });
}, 30_000);

const NOT_THERE: [string, () => Promise<Response>, string][] = [
  [
    'asleep',
    async () => {
      throw new TypeError('fetch failed');
    },
    "Mac isn't answering.",
  ],
  [
    'on an older Visor',
    async () => Response.json({ error: 'Endpoint not found.' }, { status: 404 }),
    "Mac doesn't know this request, so it may run an older Visor.",
  ],
];

test.each(NOT_THERE)(
  'a machine that’s %s is called by its name alone inside a VM',
  async (_, answer, words) => {
    const { vm, tower, chat, home } = await world();
    const { host } = new URL(MAC);

    peers.set(MAC, answer);
    await chat.say(
      callTool('hand_off', { action: 'chat', instance: 'Mac', prompt: 'Audit it.' }),
      'owner-word-1',
    );
    await settle(vm.app, chat.key);
    expect(vm.words()).toContain(words);
    expect(vm.words()).not.toContain(host);

    const from = { folder: home, name: 'site VM' };
    const request = { origin: chat.key, run: 'line-1', repository: 'github.com/acme/site' };

    const failed = await tower.link
      .fetchFromVmBundle(MAC, { from, body: request }, join(home, 'run.bundle'))
      .catch(String);

    expect(failed).toContain(words);
    expect(failed).not.toContain(host);
  },
  60_000,
);

test('a call for a VM waits long only where a VM may have to start', async () => {
  const { tower, home } = await world();
  const waits = spyOn(AbortSignal, 'timeout');
  const from = { folder: home, name: 'site VM' };

  peers.set(MAC, async () => Response.json({}));

  const waitFor = async (path: FromVmPath, vm?: string) => {
    waits.mockClear();
    await tower.link.askFromVm(MAC, { from, hops: 1, path, body: {}, ...(vm ? { vm } : {}) });

    return waits.mock.calls[0]?.[0];
  };

  expect(await waitFor(LINK_CHATS_PATH, '/work/api')).toBe(BRIEF_CALL_MS);
  expect(await waitFor(LINK_REPOSITORY_PATH)).toBe(BRIEF_CALL_MS);
  expect(await waitFor(LINK_RUN_PATH)).toBe(PEER_CALL_MS);
  expect(await waitFor(LINK_RUN_PATH, '/work/api')).toBeGreaterThan(60_000);
}, 60_000);

test('the owner can split work in a VM that a long chain of VMs also reached', async () => {
  const { vm, mac, tower, chat, home } = await world();

  await tower.fromVmDoor.callFor(
    { url: MAC, name: 'Mac' },
    {
      vm: home,
      hops: MAX_VM_HOPS,
      path: LINK_CHAT_PATH,
      body: { prompt: 'Look.', origin: { key: 'chat-far', summary: 'Far', path: '/' } },
    },
  );
  await chat.say(
    callTool('run', {
      action: 'start',
      parts: [
        { title: 'API part', brief: 'Change the API.', instance: 'Mac' },
        { title: 'Web part', brief: 'Change the page.', instance: 'Mac' },
      ],
    }),
    'owner-word-1',
  );
  await settle(vm.app, chat.key);
  await vm.app.split.startSplit(chat.key);

  const runs = (await vm.app.split.readSplit(chat.key))?.runs ?? [];

  expect(runs.map(({ state, note }) => ({ state, note }))).toEqual([
    { state: 'working', note: undefined },
    { state: 'working', note: undefined },
  ]);

  for (const { instance } of runs) {
    expect((await itemOf(mac, instance?.key ?? '')).item).toMatchObject({ guarded: true });
  }
}, 60_000);

test('work goes on once each when the VM’s Visor and then its owner’s restart', async () => {
  const { tower: home, mac: there } = await checkouts();
  const vm = await openVmVisor(home, { agent: toolAgent });
  const mac = await openMac(there);
  const storage = new MemoryStorage();

  spyOn(storage, 'close').mockResolvedValue(undefined);

  const extra = { vmVisors: vm.outside, storage, timings: { vmRetryMs: 20 } };
  const before = await openTower(home, undefined, extra);

  await allowVms(TOWER, true);

  const chat = await chatIn(before, TOWER, vm);

  await chat.say('@Mac audit it', 'owner-word-1', { instances: [MAC], prompt: 'Audit it.' });
  await vm.restart();
  await eventually(async () => (await chat.texts()).includes('Open it on Mac'));

  const [started] = await startedBy(mac, chat.key);
  const key = started?.key ?? '';

  const carryOn = (id: string, prompt: string) =>
    chat.say('More', id, { instances: [], chats: [{ url: MAC, key }], prompt });

  await eventually(async () => (await carryOn('owner-word-2', 'The rest.')).status === 202);
  vm.stop();
  await before.close();
  vm.start();
  await openTower(home, undefined, extra);
  await allowVms(TOWER, true);
  await eventually(async () => (await chat.texts()).split('Open it on Mac').length === 3);
  await eventually(async () => (await carryOn('owner-word-3', 'The last.')).status === 202);
  await eventually(async () => (await chat.texts()).split('Open it on Mac').length === 4);

  const asked = (await settle(mac, key)).messages.filter(({ role }) => role === 'user');

  expect(asked.map(({ text }) => text)).toEqual(['Audit it.', 'The rest.', 'The last.']);
  expect(await startedBy(mac, chat.key)).toHaveLength(1);
}, 60_000);

test('only a linked machine may ask on behalf of one of its VMs', async () => {
  await world();

  const response = await peers.get(MAC)?.(
    new Request(`${MAC}${LINK_FROM_VM_PATH}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        from: { folder: '/work/site', name: 'site VM' },
        hops: 1,
        path: LINK_REPOSITORY_PATH,
        body: { repository: 'github.com/acme/site' },
      }),
    }),
  );

  expect(response?.status).toBe(401);
}, 60_000);
