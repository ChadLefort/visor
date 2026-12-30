import { afterEach, expect, test } from 'bun:test';
import { join } from 'node:path';

import { LinkedItemsSchema } from '@visor/shared/link/link';
import { vmAddress } from '@visor/shared/link/vm-address';
import { THIS_INSTANCE } from '@visor/shared/workflow/orchestration';
import { eventually } from '@visor/testing/eventually.fixture';

import { gitAt } from '~/server/git/repo.fixture';
import {
  closePeers,
  context,
  holdCheckouts,
  itemOf,
  MAC,
  openMac,
  openTower,
  peers,
  RUN_ON_MAC,
  settle,
  TOWER,
} from '~/server/orchestration/peer-runs.fixture';
import type { Application } from '~/server/runtime/application';
import { BoardDoc, requireItem } from '~/server/workflow/documents';

import { openVmVisor } from './vm-visor.fixture';
import type { VmVisor } from './vm-visor.fixture';

const checkouts = holdCheckouts();

afterEach(closePeers);

const linesOn = (instance: string) => [{ title: 'API part', brief: 'Change the API.', instance }];

const RARELY = { pollMs: 10 * 60_000 };

const world = async (timings = {}) => {
  const { tower: home, mac: there } = await checkouts();
  const vm = await openVmVisor(there);

  const mac = await openMac(there, {}, { vmVisors: vm.outside, timings: { vmRetryMs: 20 } });

  const url = vmAddress({ folder: there, machine: MAC });
  const tower = await openTower(home, linesOn(url), { timings });

  return { vm, mac, tower, url, home, there };
};

const keyIn = async ({ app }: VmVisor) =>
  eventually(async () => {
    const tickets = (await app.harness.snapshot(BoardDoc, app.root.id, context))?.tickets ?? {};

    return Object.keys(tickets)[0];
  });

const ownVm = async (lines: Parameters<typeof openTower>[1], timings = {}, unlisted = '') => {
  const { tower: home } = await checkouts();
  const vm = await openVmVisor(home);

  vm.state.unlisted = unlisted;

  const url = vmAddress({ folder: home, machine: '' });

  const tower = await openTower(home, lines ?? linesOn(url), {
    vmVisors: vm.outside,
    timings: { vmRetryMs: 20, ...timings },
  });

  return { vm, tower, url, home };
};

const listedIn = async (app: Application, key: string) => {
  const { tickets, chats = [] } = await app.dashboard();

  return [...tickets, ...chats].find((each) => each.key === key);
};

const commitsIn = async ({ app, inside }: VmVisor, key: string, branch: string) => {
  gitAt(inside, 'checkout', '-q', '-b', branch);
  await Bun.write(join(inside, 'a.txt'), 'two\n');
  gitAt(inside, 'commit', '-q', '-am', 'The API part');
  gitAt(inside, 'checkout', '-q', 'main');

  const { id } = await itemOf(app, key);

  await app.harness.commit(async (tx) => {
    const item = await requireItem(tx, id ?? ('' as never));

    item.branch = branch;
    item.workspace = inside;
  }, context);
};

test('a part runs in a linked machine’s VM, asks its owner there, and its branch comes home', async () => {
  const { vm, tower, url, home } = await world();
  const [run] = (await tower.split.startSplit('PROJ-1'))?.runs ?? [];

  expect(run).toMatchObject({ instance: { url } });

  const key = await keyIn(vm);

  await eventually(
    async () => (await tower.conversations.snapshot('PROJ-1')).ticket.runsWaiting?.length,
  );
  expect((await tower.conversations.snapshot('PROJ-1')).ticket.runsWaiting?.[0]).toMatchObject({
    instance: { url, key },
  });

  await commitsIn(vm, key, 'PROJ-1-api');
  await settle(tower, 'PROJ-1');
  await tower.conversations.message('PROJ-1', 'Tell API part: Use v2.', 'followUp', 'owner-1', []);

  await eventually(
    async () => (await tower.conversations.snapshot('PROJ-1')).ticket.stage === 'combine',
  );

  const landed = (await tower.split.readSplit('PROJ-1'))?.runs[0];

  expect(landed?.state).toBe('handed-back');
  expect(gitAt(home, 'rev-parse', landed?.branch ?? '')).toBe(
    gitAt(vm.inside, 'rev-parse', 'PROJ-1-api'),
  );

  for (const outside of [TOWER, MAC, 'Tower', 'Split it']) {
    expect(vm.words()).not.toContain(outside);
  }
}, 60_000);

test.each([
  ['a linked machine’s VM', () => world(RARELY)],
  ['this machine’s own VM', () => ownVm(undefined, RARELY)],
])(
  'a part in %s is heard of the moment it hands back, long before it is looked at again',
  async (_, open) => {
    const { tower } = await open();

    await tower.split.startSplit('PROJ-1');
    await eventually(
      async () => (await tower.conversations.snapshot('PROJ-1')).ticket.runsWaiting?.length,
    );
    await settle(tower, 'PROJ-1');
    await tower.conversations.message(
      'PROJ-1',
      'Tell API part: Use v2.',
      'followUp',
      'owner-1',
      [],
    );
    await eventually(
      async () => (await tower.split.readSplit('PROJ-1'))?.runs[0]?.state === 'handed-back',
    );
  },
  60_000,
);

test('a command runs in the VM against the conversation’s uncommitted work', async () => {
  const { vm, tower } = await world();
  const { item } = await itemOf(tower, 'PROJ-1');
  const work = item?.workspace ?? item?.sourceRepo ?? '';

  await Bun.write(join(work, 'a.txt'), 'one\nchanged here\n');
  await tower.conversations.message(
    'PROJ-1',
    `${RUN_ON_MAC}cat a.txt missing.txt`,
    'followUp',
    'owner-1',
    [],
  );

  const report = await eventually(async () =>
    (await tower.conversations.snapshot('PROJ-1')).messages.find(
      (message) => message.source === 'agent' && message.text.includes('It exited with 1.'),
    ),
  );

  expect(report.text).toContain('changed here');
  expect(vm.words()).not.toContain(TOWER);
  await eventually(
    () => gitAt(vm.inside, 'worktree', 'list', '--porcelain').split('\n\n').length === 1,
  );
}, 60_000);

test('a part in this machine’s own VM is listed as that conversation’s run', async () => {
  const { vm, tower, url } = await ownVm(undefined);
  const [run] = (await tower.split.startSplit('PROJ-1'))?.runs ?? [];

  expect(run).toMatchObject({ instance: { url } });

  const key = await keyIn(vm);

  const listed = await eventually(() => listedIn(tower, key));

  expect(listed).toMatchObject({ vm: vm.folder, runOf: { key: 'PROJ-1', stem: 'PROJ-1' } });
  expect(listed.runOf).not.toHaveProperty('instance');
  await eventually(async () => (await listedIn(tower, 'PROJ-1'))?.runsWaiting?.length);
  expect((await listedIn(tower, 'PROJ-1'))?.runs ?? []).toEqual([]);
}, 60_000);

test('a part whose VM devvm can’t list right now can start again, rather than failing for good', async () => {
  const { vm, tower } = await ownVm(undefined, {}, 'devvm failed: starting');
  const runs = async () => (await tower.split.readSplit('PROJ-1'))?.runs ?? [];

  await tower.split.startSplit('PROJ-1');
  expect(await runs()).toMatchObject([{ state: 'working' }]);

  vm.state.unlisted = '';
  await tower.split.startSplit('PROJ-1');
  await keyIn(vm);
}, 60_000);

test('a VM is never given Antigravity, when a part is proposed and when it moves', async () => {
  const { tower, url, home } = await ownVm([{ title: 'API part', brief: 'Change the API.' }]);
  const model = { provider: 'antigravity', modelId: 'gemini-4' };
  const line = { id: 'api', title: 'API part', brief: 'Change the API.', model };

  await expect(
    tower.split.editSplit('PROJ-1', { lines: [{ ...line, instance: url }] }),
  ).rejects.toThrow('Antigravity isn’t available in VMs yet');

  const { instances } = await tower.split.runInstances(home);

  expect(instances.find((each) => each.url === url)).toMatchObject({
    run: { status: 'Has the repository', pickable: true },
    todo: { pickable: false },
  });
}, 60_000);

test('a run moves into a VM, with commits only this checkout has', async () => {
  const { vm, tower, url, home } = await ownVm([{ title: 'API part', brief: 'Change the API.' }]);
  const [run] = (await tower.split.startSplit('PROJ-1'))?.runs ?? [];

  await eventually(
    async () => (await tower.conversations.snapshot('PROJ-1')).ticket.runsWaiting?.length,
  );
  gitAt(home, 'checkout', '-q', '-b', 'PROJ-1-api-tower');
  await Bun.write(join(home, 'a.txt'), 'two\n');
  gitAt(home, 'commit', '-q', '-am', 'The API part');
  gitAt(home, 'checkout', '-q', 'main');

  const { id } = await itemOf(tower, run?.key ?? '');

  await tower.harness.commit(async (tx) => {
    const item = await requireItem(tx, id ?? ('' as never));

    item.branch = 'PROJ-1-api-tower';
    item.workspace = home;
  }, context);
  await tower.split.moveRun('PROJ-1', 'API part', url);

  const key = await keyIn(vm);

  const told = (await vm.app.conversations.snapshot(key)).messages[0]?.text ?? '';
  const branch = /Carry on from the branch `([^`]+)`/.exec(told)?.[1] ?? '';

  expect(gitAt(vm.inside, 'rev-parse', branch)).toBe(gitAt(home, 'rev-parse', 'PROJ-1-api-tower'));
  expect(vm.words()).not.toContain('api-tower');
  expect(gitAt(vm.inside, 'for-each-ref')).not.toContain('api-tower');
}, 60_000);

const runInOwnVm = async () => {
  const { vm, tower, ...rest } = await ownVm(undefined);

  await tower.split.startSplit('PROJ-1');
  await eventually(
    async () => (await tower.conversations.snapshot('PROJ-1')).ticket.runsWaiting?.length,
  );

  const runs = async () => (await tower.split.readSplit('PROJ-1'))?.runs ?? [];

  const reports = async (words: string) =>
    (await tower.conversations.snapshot('PROJ-1')).messages.filter(({ text }) =>
      text.includes(words),
    );

  return { ...rest, vm, tower, runs, reports };
};

test('a message the VM never takes reaches the agent once, and the run goes on', async () => {
  const { vm, tower, runs, reports } = await runInOwnVm();

  vm.state.broken = 'devvm needs more disk space.';
  vm.stop();
  await settle(tower, 'PROJ-1');
  await tower.conversations.message('PROJ-1', 'Tell API part: Use v2.', 'followUp', 'owner-1', []);
  await eventually(async () => (await reports('devvm needs more disk space.')).length);
  expect((await runs())[0]?.state).toBe('waiting');

  vm.state.broken = '';
  await settle(tower, 'PROJ-1');
  await tower.conversations.message('PROJ-1', 'Tell API part: Use v3.', 'followUp', 'owner-2', []);
  await eventually(async () => (await runs())[0]?.state === 'handed-back');
  expect(await reports('devvm needs more disk space.')).toHaveLength(1);
}, 60_000);

test('a run that’s stopped no longer says it waits for its VM', async () => {
  const { vm, tower, runs } = await runInOwnVm();
  const { promise, resolve } = Promise.withResolvers<void>();

  vm.gate.held = promise;
  vm.stop();
  await settle(tower, 'PROJ-1');
  await tower.conversations.message('PROJ-1', 'Tell API part: Use v2.', 'followUp', 'owner-1', []);
  await eventually(async () => (await runs())[0]?.note === 'Waiting for its VM.');
  resolve();
  await tower.split.stopRun('PROJ-1', 'API part');

  const [run] = await runs();

  expect(run?.state).toBe('stopped');
  expect(run?.note).toBeUndefined();
}, 60_000);

test('a move ends with the reason when the VM never takes the wrap-up', async () => {
  const { vm, tower, runs, reports } = await runInOwnVm();

  vm.state.broken = 'devvm needs more disk space.';
  vm.stop();
  await tower.split.moveRun('PROJ-1', 'API part', THIS_INSTANCE);
  await eventually(async () => (await reports("It wasn't moved")).length);

  const [run, ...others] = await runs();

  expect(run?.note).toContain('devvm needs more disk space.');
  expect(run?.state).toBe('waiting');
  expect(others).toEqual([]);
}, 60_000);

test('a move out of a VM that’s deleted ends with the reason', async () => {
  const { vm, tower, runs } = await runInOwnVm();
  const { promise, resolve } = Promise.withResolvers<void>();

  vm.gate.held = promise;
  vm.stop();
  await tower.split.moveRun('PROJ-1', 'API part', THIS_INSTANCE);
  vm.remove();
  resolve();
  await eventually(async () => (await runs())[0]?.state === 'failed');
  expect((await runs())[0]?.note).toContain("It wasn't moved: That VM isn’t on this machine");
}, 60_000);

test('a linked machine sees a run in this machine’s VM as it stands', async () => {
  const { tower } = await runInOwnVm();

  const listed = await eventually(async () => {
    const { items } = LinkedItemsSchema.parse(await tower.link.nowFor(MAC));
    const runs = items.flatMap((item) => item.runs ?? []);

    return runs.length ? runs : undefined;
  });

  expect(listed).toMatchObject([{ state: 'waiting', waiting: 'question' }]);
}, 60_000);

test('a machine on an older Visor asks for its update, and the run isn’t started outside the VM', async () => {
  const { mac, tower } = await world();

  peers.set(MAC, () => Response.json({ error: 'Endpoint not found.' }, { status: 404 }));

  const [run] = (await tower.split.startSplit('PROJ-1'))?.runs ?? [];

  await eventually(
    async () => (await tower.split.readSplit('PROJ-1'))?.runs[0]?.state === 'failed',
  );
  expect((await tower.split.readSplit('PROJ-1'))?.runs[0]?.note).toContain('Update it');
  expect((await itemOf(mac, run?.instance?.key ?? '')).item).toBeUndefined();
}, 60_000);
