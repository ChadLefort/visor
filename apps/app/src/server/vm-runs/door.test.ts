import { afterEach, expect, spyOn, test } from 'bun:test';

import { MemoryStorage } from '@earendil-works/pi-durable';
import { LINK_REPOSITORY_PATH, LINK_RUN_EXEC_PATH, LINK_RUN_PATH } from '@visor/shared/link/link';
import { RequestError } from '@visor/shared/responses';
import { eventually } from '@visor/testing/eventually.fixture';

import {
  closePeers,
  context,
  holdCheckouts,
  itemOf,
  openMac,
  TOWER,
} from '~/server/orchestration/peer-runs.fixture';
import type { Application } from '~/server/runtime/application';
import { cronsVmPath } from '~/server/vm-visors/paths';

import { createPassedStore } from './passed';
import { openVmVisor } from './vm-visor.fixture';
import type { VmVisor } from './vm-visor.fixture';

const REPOSITORY = 'github.com/acme/site';
const GONE = 'That VM isn’t on this machine any more.';
const CALLER = { url: TOWER, name: 'Tower' };
const OTHER = { url: 'https://visor-other.example.test', name: 'Other' };
const RUN = { origin: 'PROJ-1', run: 'line-1' };
const checkouts = holdCheckouts();

afterEach(closePeers);

const start = (change: object = {}) => ({
  ...RUN,
  action: 'start',
  summary: 'Split it',
  path: '/work/PROJ-1',
  title: 'API part',
  brief: 'Change the API.',
  repository: REPOSITORY,
  ...change,
});

const world = async (extra: { storage?: MemoryStorage; vmRetryMs?: number } = {}) => {
  const { mac: folder } = await checkouts();
  const vm = await openVmVisor(folder);
  const { vmRetryMs = 20, ...kept } = extra;

  const open = () => openMac(folder, {}, { vmVisors: vm.outside, timings: { vmRetryMs }, ...kept });

  const mac = await open();

  const ask = async (body: object, caller = CALLER, at = folder) =>
    mac.vmDoor.vmFor(caller, { vm: at, path: LINK_RUN_PATH, body }) as Promise<{
      key?: string;
      refused?: string;
      removed?: true;
      look?: { state: string; mark: string; note?: string };
    }>;

  const exec = (body: object) =>
    mac.vmDoor.vmFor(CALLER, {
      vm: folder,
      path: LINK_RUN_EXEC_PATH,
      body: { origin: 'PROJ-1', exec: 'one', ...body },
    });

  const look = () => ask({ ...RUN, action: 'look' });

  const waiting = async () => {
    await eventually(async () => (await look()).look?.state === 'waiting');
  };

  const texts = async (key: string) =>
    (await vm.app.conversations.snapshot(key)).messages.map(({ text }) => text);

  return { vm, mac, open, folder, ask, exec, look, waiting, texts };
};

test('a run asked for while its VM won’t open is kept, starts once it does, and only once', async () => {
  const { vm, ask, look, waiting } = await world();

  vm.state.broken = 'The VM is still starting.';

  const first = await ask(start());

  expect(first).toMatchObject({ look: { state: 'working' } });
  expect(await ask(start())).toEqual(first);
  expect(await look()).toMatchObject({ look: { state: 'working' } });
  vm.state.broken = '';
  await waiting();
  expect(await ask(start())).toMatchObject({ key: first.key, look: { state: 'waiting' } });
  expect((await itemOf(vm.app, first.key ?? '')).item?.runOf).toMatchObject({
    summary: 'a larger piece of work',
    instance: { name: 'the Visor outside this VM', path: '/' },
  });
  expect(vm.sent.filter(({ text }) => text.includes('"start"'))).toHaveLength(1);
}, 60_000);

test('a VM that never opens fails the run once, with the reason', async () => {
  const { vm, ask, look } = await world();

  vm.state.broken = 'devvm needs more disk space.';
  await ask(start());
  await eventually(async () => (await look()).refused);
  expect(await look()).toMatchObject({ refused: 'devvm needs more disk space.' });

  vm.state.broken = '';
  expect(await ask(start({ attempt: 'again' }))).toMatchObject({ look: { state: 'working' } });
  await eventually(async () => (await look()).look?.state === 'waiting');
}, 60_000);

test('a message sent again under its id is one message, and wakes a stopped VM', async () => {
  const { vm, ask, waiting, texts } = await world();
  const { key = '' } = await ask(start());

  await waiting();
  vm.stop();

  const message = { ...RUN, action: 'message', id: 'owner-1', message: 'Use v2.' };

  await ask(message);
  await eventually(async () => (await texts(key)).some((text) => text.includes('Use v2.')));
  await ask(message);
  await ask({ ...message, id: 'owner-2', message: 'And tests.' });
  await eventually(async () => (await texts(key)).some((text) => text.includes('And tests.')));
  expect((await texts(key)).filter((text) => text.includes('Use v2.'))).toHaveLength(1);
}, 60_000);

test('looking at a run never wakes its VM, and stopping it does', async () => {
  const { vm, ask, look, waiting } = await world();
  const { key = '' } = await ask(start());

  await waiting();
  vm.stop();

  const { opened } = vm.state;

  await expect(look()).rejects.toMatchObject({ code: 'vm-stopped' });
  expect(vm.state).toMatchObject({ running: false, opened });
  expect(await ask({ ...RUN, action: 'stop' })).not.toHaveProperty('refused');
  expect(vm.state.running).toBe(true);
  expect((await itemOf(vm.app, key)).item?.runOf?.state).toBe('stopped');
}, 60_000);

test('a run at work says its VM is stopped until the VM is up again', async () => {
  const { vm, mac, ask, look, waiting } = await world();

  await ask(start());
  await eventually(async () => (await passedOf(mac))[0]?.state === 'sent');
  vm.stop();
  expect((await look()).look).toMatchObject({
    state: 'working',
    note: 'This VM is stopped.',
    mark: 'pending:vm',
  });
  expect(vm.state.running).toBe(false);
  vm.start();
  await waiting();
  expect((await look()).look?.note).toBeUndefined();
}, 60_000);

test('a look at a run never waits for a VM that’s starting', async () => {
  const { vm, mac, ask, look, waiting } = await world();
  const { promise, resolve } = Promise.withResolvers<void>();

  await ask(start());
  await eventually(async () => (await passedOf(mac))[0]?.state === 'sent');
  vm.gate.held = promise;
  vm.stop();
  await ask(start({ run: 'line-2' }));
  await eventually(async () => (await look()).look?.note === 'Its VM is starting.');
  resolve();
  await waiting();
  await eventually(async () => (await passedOf(mac)).every(({ state }) => state === 'sent'));
}, 60_000);

test('a run in a deleted VM is refused in plain words, and can still be removed', async () => {
  const { vm, ask, look, waiting } = await world();

  await ask(start());
  await waiting();
  vm.remove();
  await eventually(async () =>
    look().then(
      ({ refused }) => refused === GONE,
      () => false,
    ),
  );
  expect(await ask({ ...RUN, action: 'release', remove: true })).toMatchObject({ removed: true });
}, 60_000);

test('one machine can’t name another’s run, however it asks', async () => {
  const { ask, waiting } = await world();
  const { key } = await ask(start());

  await waiting();

  for (const action of ['look', 'stop', 'release']) {
    expect(await ask({ ...RUN, action }, OTHER)).toMatchObject({
      refused: expect.stringContaining('isn’t a run you started'),
    });
  }

  expect((await ask(start(), OTHER)).key).not.toBe(key);
}, 60_000);

test('a VM refuses another repository by name, Antigravity, and the crons’ VM', async () => {
  const { vm, mac, folder, ask } = await world();
  const crons = cronsVmPath(`${folder}/../profile`);

  expect((await ask(start({ repository: 'github.com/acme/other' }))).refused).toContain(
    'github.com/acme/other',
  );
  expect(
    (await ask(start({ model: { provider: 'antigravity', modelId: 'gemini-4' } }))).refused,
  ).toContain('Antigravity isn’t available in VMs yet');
  expect(await ask(start(), CALLER, crons)).toMatchObject({ refused: GONE });
  expect(vm.state.opened).toBe(0);

  const holds = (repository: string) =>
    mac.vmDoor.vmFor(CALLER, { vm: folder, path: LINK_REPOSITORY_PATH, body: { repository } });

  expect(await holds(REPOSITORY)).toEqual({ has: true, canClone: false });
  expect(await holds('github.com/acme/other')).toEqual({ has: false, canClone: false });
  expect(vm.state.opened).toBe(0);
}, 60_000);

test('files its caller won’t send fail the run with the caller’s own words', async () => {
  const { ask } = await world();
  const carry = { branch: 'PROJ-1-api', from: 'a-run-nobody-has' };

  await ask(start({ carry }), { url: '', name: 'Mac' });

  const failed = await eventually(async () => {
    const { refused, look: seen } = await ask({ ...RUN, action: 'look' }, { url: '', name: 'Mac' });

    return refused ?? (seen?.state === 'failed' ? JSON.stringify(seen) : undefined);
  });

  expect(failed).not.toContain('The Visor outside this VM');
}, 60_000);

test('a message its VM never takes is told once with the reason, and the run and the next message go on', async () => {
  const { vm, ask, look, waiting, texts } = await world();
  const { key = '' } = await ask(start());

  await waiting();

  const before = (await look()).look;

  vm.state.broken = 'devvm needs more disk space.';
  vm.stop();
  await ask({ ...RUN, action: 'message', id: 'owner-1', message: 'Use v2.' });

  const told = await eventually(async () => {
    const answer = await look();

    return answer.look?.state === 'waiting' ? answer.look : undefined;
  });

  expect(told.note).toContain('didn’t go in: devvm needs more disk space.');
  expect(told.mark).not.toBe(before?.mark);
  expect((await look()).look).toEqual(told);

  vm.state.broken = '';
  await ask({ ...RUN, action: 'message', id: 'owner-2', message: 'And tests.' });
  await eventually(async () => (await texts(key)).some((text) => text.includes('And tests.')));
  await eventually(async () => {
    const answer = await look().catch(() => undefined);

    return answer?.look && answer.look.state !== 'working' && !answer.look.note;
  });
}, 60_000);

test('a message stopped while its VM opens never goes in', async () => {
  const { vm, ask, waiting } = await world();
  const { promise, resolve } = Promise.withResolvers<void>();

  await ask(start());
  await waiting();
  vm.stop();

  const { opening } = vm.state;

  vm.gate.held = promise;
  await ask({ ...RUN, action: 'message', id: 'owner-1', message: 'Use v2.' });
  await eventually(() => vm.state.opening > opening);

  const stopping = ask({ ...RUN, action: 'stop' });

  await ask({ ...RUN, action: 'stop', attempt: 'another' });
  resolve();
  await stopping;
  await ask(start({ run: 'line-2' }));
  await eventually(() => vm.sent.some(({ text }) => text.includes('line-2')));
  expect(vm.words()).not.toContain('Use v2.');
}, 60_000);

test('a stop that comes before its start calls that try off, and only that one', async () => {
  const { vm, ask, exec } = await world();

  await ask({ ...RUN, action: 'stop', attempt: 'first' });
  expect(await ask(start({ attempt: 'first' }))).toMatchObject({ look: { state: 'stopped' } });

  await exec({ action: 'stop' });
  expect(
    await exec({ action: 'start', repository: REPOSITORY, command: 'ls', minutes: 5 }),
  ).toMatchObject({ state: 'failed' });
  expect(vm.state.opened).toBe(0);

  expect(await ask(start({ attempt: 'second' }))).toMatchObject({ look: { state: 'working' } });
}, 60_000);

test('a late stop for an earlier try leaves the newer one running', async () => {
  const { vm, ask, waiting } = await world();
  const { key = '' } = await ask(start({ attempt: 'second' }));

  await waiting();
  await ask({ ...RUN, action: 'stop', attempt: 'first' });
  expect((await itemOf(vm.app, key)).item?.runOf?.state).not.toBe('stopped');
}, 60_000);

test('a run or command stopped before its VM opens never starts', async () => {
  const { vm, ask, exec, look } = await world();

  vm.state.broken = 'The VM is still starting.';
  await ask(start());
  await exec({ action: 'start', repository: REPOSITORY, command: 'ls', minutes: 5 });
  await ask({ ...RUN, action: 'stop' });
  expect(await exec({ action: 'stop' })).toMatchObject({ state: 'failed' });
  vm.state.broken = '';
  expect(await look()).toMatchObject({ look: { state: 'stopped' } });

  await ask(start({ run: 'line-2' }));
  await eventually(() => vm.sent.some(({ text }) => text.includes('line-2')));
  expect(vm.words()).not.toContain('line-1');
  expect(vm.words()).not.toContain('"ls"');
}, 60_000);

test('the owning machine names who started a run, whatever the VM says', async () => {
  const { mac, ask, waiting } = await world();
  const { key } = await ask(start());

  await waiting();

  const listed = await eventually(async () => {
    const { tickets, chats = [] } = await mac.dashboard();

    return [...tickets, ...chats].find((each) => each.key === key);
  });

  expect(listed).toMatchObject({
    origin: 'agent',
    runOf: { key: 'PROJ-1', summary: 'Split it', instance: { url: TOWER, path: '/work/PROJ-1' } },
  });
}, 60_000);

const loseStart = (vm: VmVisor) => {
  let lost = false;

  vm.gate.answered = (text) => {
    if (lost || !text.includes('"start"')) return;

    lost = true;
    vm.state.broken = 'devvm needs more disk space.';
    vm.stop();

    throw new RequestError('unavailable', 'The VM’s connection closed.');
  };

  return {
    isLost: () => lost,
    recover: () => {
      vm.state.broken = '';
      vm.start();
    },
  };
};

const lostStart = async (extra?: Parameters<typeof world>[0]) => {
  const opened = await world(extra);
  const { isLost, recover } = loseStart(opened.vm);
  const { key = '' } = await opened.ask(start({ attempt: 'first' }));

  await eventually(isLost);

  return { ...opened, key, recover };
};

const passedOf = async (app: Application) =>
  Object.values(
    await createPassedStore({ harness: () => app.harness, root: () => app.root, context }).all(),
  );

test('a stop its VM never heard rests without waking it, and goes in once it’s up', async () => {
  const { vm, mac, ask, key, recover } = await lostStart();
  const stop = { ...RUN, action: 'stop', attempt: 'first' };

  await expect(ask(stop)).rejects.toThrow('disk space');
  await expect(ask(stop)).rejects.toThrow('disk space');
  vm.state.broken = '';
  await eventually(async () => (await passedOf(mac)).every(({ task }) => !task));
  expect((await passedOf(mac))[0]?.owed).toEqual({ action: 'stop', attempt: 'first' });
  expect(vm.state.running).toBe(false);
  expect((await itemOf(vm.app, key)).item?.runOf?.state).not.toBe('stopped');
  recover();
  await eventually(async () => (await itemOf(vm.app, key)).item?.runOf?.state === 'stopped');
  await eventually(async () => !(await passedOf(mac))[0]?.owed);
}, 60_000);

test('a run counts as removed only once its VM removed it', async () => {
  const { vm, ask, key, recover } = await lostStart();
  const release = { ...RUN, action: 'release', attempt: 'first', remove: true };

  await expect(ask({ ...RUN, action: 'stop', attempt: 'first' })).rejects.toThrow('disk space');
  await expect(ask(release)).rejects.toThrow('disk space');
  expect((await itemOf(vm.app, key)).item).toBeDefined();
  recover();
  await eventually(async () => !(await itemOf(vm.app, key)).item);
  expect(await ask(release)).toMatchObject({ removed: true });
}, 60_000);

test('a run waits for its VM only while the VM can’t be reached', async () => {
  const { vm, ask, look, waiting } = await world();
  const { promise, resolve } = Promise.withResolvers<void>();
  const message = { ...RUN, action: 'message', id: 'owner-1', message: 'Use v2.' };
  let taken = false;

  await ask(start());
  await waiting();
  vm.gate.answered = async (text) => {
    if (!text.includes('Use v2.')) return;

    taken = true;
    await promise;
  };
  await ask(message);
  await eventually(() => taken);
  expect((await look()).look).toEqual({ state: 'working', mark: 'pending:vm' });
  resolve();
  await eventually(async () => !(await look()).look?.mark.startsWith('pending:'));

  const opening = Promise.withResolvers<void>();

  vm.gate.held = opening.promise;
  vm.stop();
  await ask({ ...message, id: 'owner-2', message: 'And tests.' });
  expect((await look()).look).toMatchObject({ note: 'Waiting for its VM.' });
  opening.resolve();
  await eventually(async () => (await look().catch(() => undefined))?.look?.note === undefined);
}, 60_000);

test('an owed stop outlasts a restart of this Visor and goes in when the VM connects', async () => {
  const storage = new MemoryStorage();

  spyOn(storage, 'close').mockResolvedValue(undefined);

  const { vm, mac, open, ask, key, recover } = await lostStart({ storage, vmRetryMs: 600_000 });

  await expect(ask({ ...RUN, action: 'stop', attempt: 'first' })).rejects.toThrow('disk space');
  await mac.close();

  const again = await open();

  expect((await passedOf(again))[0]?.owed).toEqual({ action: 'stop', attempt: 'first' });
  recover();
  await eventually(async () => (await itemOf(vm.app, key)).item?.runOf?.state === 'stopped');
  await eventually(async () => !(await passedOf(again))[0]?.owed);
}, 60_000);

test('an owed command stop goes in when the VM connects', async () => {
  const { vm, mac, exec } = await world({ vmRetryMs: 600_000 });
  const { isLost, recover } = loseStart(vm);

  await exec({ action: 'start', repository: REPOSITORY, command: 'ls', minutes: 5 });
  await eventually(isLost);
  await expect(exec({ action: 'stop' })).rejects.toThrow('disk space');
  expect((await passedOf(mac))[0]?.owed).toEqual({ action: 'stop' });
  recover();
  await eventually(async () => !(await passedOf(mac))[0]?.owed);
  expect(vm.sent.filter(({ text }) => text.includes('"stop"'))).toHaveLength(1);
}, 60_000);

test('an owed stop is dropped once its VM is deleted', async () => {
  const { vm, mac, ask } = await lostStart({ vmRetryMs: 600_000 });

  await expect(ask({ ...RUN, action: 'stop', attempt: 'first' })).rejects.toThrow('disk space');
  expect((await passedOf(mac))[0]?.owed).toBeDefined();
  vm.remove();
  await eventually(async () => !(await passedOf(mac))[0]?.owed);
  expect(vm.words()).not.toContain('"stop"');
}, 60_000);

test('a start whose answer was lost is stopped in the VM after devvm fails every retry', async () => {
  const { vm, mac, ask, look, key, recover } = await lostStart();
  const release = { ...RUN, action: 'release', attempt: 'first', remove: true };

  await eventually(async () => (await look()).refused);
  expect((await look()).refused).toBe('devvm needs more disk space.');
  expect((await passedOf(mac))[0]?.owed).toEqual({ action: 'stop', attempt: 'first' });
  recover();
  await eventually(async () => (await itemOf(vm.app, key)).item?.runOf?.state === 'stopped');
  await eventually(async () => !(await passedOf(mac))[0]?.owed);
  expect(await ask(release)).toMatchObject({ removed: true });
  expect((await itemOf(vm.app, key)).item).toBeUndefined();
}, 60_000);

test('a start whose answer was lost is stopped when the VM refuses only what comes before the retry', async () => {
  const { vm, ask, look } = await world();
  let lost = false;

  vm.gate.answered = (text) => {
    if (lost && text.includes('"paths"')) {
      throw new RequestError('invalid-request', 'That folder can’t be a project.');
    }

    if (lost || !text.includes('"start"')) return;

    lost = true;

    throw new RequestError('unavailable', 'The VM’s connection closed.');
  };

  const { key = '' } = await ask(start({ attempt: 'first' }));

  await eventually(async () => (await look()).refused);
  await eventually(async () => (await itemOf(vm.app, key)).item?.runOf?.state === 'stopped');
}, 60_000);

test('removing a run in a stopped VM asks once, and says what the VM answered', async () => {
  const { vm, ask, waiting } = await world();
  const { key = '' } = await ask(start());

  await waiting();
  vm.stop();
  expect(await ask({ ...RUN, action: 'release', remove: true })).toMatchObject({ removed: true });
  expect((await itemOf(vm.app, key)).item).toBeUndefined();
  expect(vm.sent.filter(({ text }) => text.includes('"release"'))).toHaveLength(1);
}, 60_000);
