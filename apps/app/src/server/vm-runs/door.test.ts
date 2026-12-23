import { afterEach, expect, test } from 'bun:test';

import { LINK_REPOSITORY_PATH, LINK_RUN_EXEC_PATH, LINK_RUN_PATH } from '@visor/shared/link/link';
import { eventually } from '@visor/testing/eventually.fixture';

import {
  closePeers,
  holdCheckouts,
  itemOf,
  openMac,
  TOWER,
} from '~/server/orchestration/peer-runs.fixture';
import { cronsVmPath } from '~/server/vm-visors/paths';

import { openVmVisor } from './vm-visor.fixture';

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

const world = async () => {
  const { mac: folder } = await checkouts();
  const vm = await openVmVisor(folder);
  const mac = await openMac(folder, {}, { vmVisors: vm.outside, timings: { vmRetryMs: 20 } });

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

  return { vm, mac, folder, ask, exec, look, waiting, texts };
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

test('a VM refuses another repository by name, another provider’s model, and the crons’ VM', async () => {
  const { vm, mac, folder, ask } = await world();
  const crons = cronsVmPath(`${folder}/../profile`);

  expect((await ask(start({ repository: 'github.com/acme/other' }))).refused).toContain(
    'github.com/acme/other',
  );
  expect(
    (await ask(start({ model: { provider: 'openai-codex', modelId: 'gpt-6-sol' } }))).refused,
  ).toContain('only Claude Code');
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
