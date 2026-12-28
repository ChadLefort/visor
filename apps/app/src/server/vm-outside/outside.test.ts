import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { MemoryStorage } from '@earendil-works/pi-durable';
import type { Ticket } from '@visor/shared/chats/ticket';
import {
  LINK_CHAT_PATH,
  LINK_CHATS_PATH,
  LINK_REPOSITORY_PATH,
  LINK_RUN_EXEC_PATH,
  LINK_RUN_PATH,
  MAX_VM_HOPS,
} from '@visor/shared/link/link';
import type { FromVmPath } from '@visor/shared/link/link';
import { listedVms, OWN_MACHINE, vmAddress, vmHere } from '@visor/shared/link/vm-address';

import { PeerRefusedError } from '~/server/link/peer-call';
import { context } from '~/server/orchestration/peer-runs.fixture';
import type { Application } from '~/server/runtime/application';
import { createFixtureModels, openFixtureApplication } from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';
import { defaultSettings } from '~/server/settings/settings';
import { createMemorySettings } from '~/server/settings/settings.fixture';
import { AsksSchema } from '~/server/vm-runs/asks';

import { createOutside } from './outside';
import { createAllowedPlaces, placeOf } from './places';
import { createOutsideRecords, TOO_DEEP } from './records';
import { TURN_ON } from './route-in-vm';

const VM = '/work/site';
const NEXT = '/work/api';
const CRONS = '/profile/vms/crons';
const MAC = 'https://visor-mac.example.test';
const REPOSITORY = 'github.com/acme/site';
const MOST_SENDS = 20;
const MOST_GOING = 1000;

const TICKETS = [
  { key: 'chat-mine', vm: VM },
  { key: 'chat-next', vm: NEXT },
  { key: 'chat-crons', vm: CRONS },
  { key: 'chat-home' },
].map(
  ({ key, vm }) => ({ key, kind: 'chat', source: 'local', summary: `About ${key}`, vm }) as Ticket,
);

const cleanups: (() => Promise<unknown>)[] = [];

afterEach(async () => {
  for (const clean of cleanups.splice(0).reverse()) await clean();
});

const openApp = async () => {
  const directory = await mkdtemp(join(tmpdir(), 'visor-outside-'));

  const app = await openFixtureApplication({
    config: { ...loadConfig({}), database: join(directory, 'app.sqlite') },
    storage: new MemoryStorage(),
    modelOptions: createFixtureModels().options,
    jiraReader: async () => [],
  });

  cleanups.push(async () => {
    await app.close();
    await rm(directory, { recursive: true, force: true });
  });

  return app;
};

const recordsOf = (app: Application) =>
  createOutsideRecords({ harness: () => app.harness, root: () => app.root, context });

type Asked = { address: string; path: string; body: Record<string, unknown>; hops: number };

const world = async () => {
  const app = await openApp();
  const records = recordsOf(app);
  const here = listedVms([VM, NEXT]);
  const asked: Asked[] = [];
  const state: { on: boolean; reply?: object; fail?: Error } = { on: true };

  const allowed = createAllowedPlaces({
    settings: createMemorySettings({
      ...defaultSettings(),
      instanceName: 'Tower',
      vmsUseInstances: true,
    }),
    here: () => here,
    changed: () => {},
  });

  await allowed.load();

  const outside = createOutside({
    records,
    cronsVm: CRONS,
    listed: () => here,
    nameOf: () => undefined,
    view: () => ({
      linked: false,
      ...(state.on
        ? {
            forVms: allowed.forVms({
              machines: [{ url: MAC, name: 'Mac' }],
              vms: here.map(vmHere),
            }),
          }
        : {}),
    }),
    tickets: async (keys) => TICKETS.filter(({ key }) => keys.includes(key)),
    holds: async (vm, repository) => vm === VM && repository === REPOSITORY,
    ask: async (address, path, body, from) => {
      asked.push({ address, path, body: body as Asked['body'], hops: from?.hops ?? 0 });

      if (state.fail) throw state.fail;

      if (state.reply) return state.reply;

      return path === LINK_CHAT_PATH || path === LINK_RUN_PATH
        ? { key: `there-${asked.length}`, summary: 'Audit it.' }
        : {};
    },
    passing: () => ({
      reach: async () => {
        throw new Error('Nothing is reached here.');
      },
    }),
    fetchBundle: async () => false,
  });

  let calls = 0;

  const call = (path: FromVmPath, body: object, address = MAC, vm = VM) =>
    outside.answer(vm, { id: `call-${(calls += 1)}`, place: placeOf(vm, address), path, body });

  return { outside, records, asked, state, call, again: () => recordsOf(app) };
};

const chat = (change: object = {}) => ({
  idempotencyKey: 'one',
  prompt: 'Audit it.',
  origin: { key: 'chat-mine', summary: 'Forged', path: '/chat/forged' },
  ...change,
});

const run = (change: object = {}) => ({
  action: 'start',
  origin: 'chat-mine',
  run: 'line-1',
  summary: 'Forged',
  path: '/chat/forged',
  title: 'API part',
  brief: 'Change the API.',
  repository: REPOSITORY,
  ...change,
});

const exec = (change: object = {}) => ({
  action: 'start',
  origin: 'chat-mine',
  exec: 'exec-1',
  repository: REPOSITORY,
  command: 'ls',
  minutes: 5,
  ...change,
});

const START: [FromVmPath, object][] = [
  [LINK_CHAT_PATH, chat()],
  [LINK_RUN_PATH, run()],
  [LINK_RUN_EXEC_PATH, exec()],
  [LINK_REPOSITORY_PATH, { repository: REPOSITORY }],
];

const reasonOf = (answer: Record<string, unknown>) => JSON.stringify(answer);

test.each(START)(
  '%s is refused with the setting off, with where to turn it on',
  async (path, body) => {
    const { asked, state, call } = await world();

    state.on = false;
    expect(reasonOf(await call(path, body))).toContain(TURN_ON);
    expect(asked).toEqual([]);
  },
);

test.each(START)('%s reaches only a place this VM was given', async (path, body) => {
  const { outside, asked, call } = await world();

  for (const place of [
    MAC,
    OWN_MACHINE,
    vmAddress({ folder: NEXT, machine: '' }),
    placeOf(NEXT, MAC),
    placeOf(VM, 'https://elsewhere.example.test'),
    placeOf(VM, vmAddress({ folder: CRONS, machine: '' })),
    placeOf(VM, vmAddress({ folder: VM, machine: '' })),
  ]) {
    expect(reasonOf(await outside.answer(VM, { id: 'call', place, path, body }))).toContain(
      TURN_ON,
    );
  }

  expect(asked).toEqual([]);
  expect(await call(path, body)).toHaveProperty('answer');
  expect(asked).toMatchObject([{ address: MAC }]);
});

test('the VM of shared crons is given nothing and can’t call out', async () => {
  const { outside, asked, call } = await world();

  expect(outside.placesFor(CRONS)).toEqual([]);
  expect(outside.placesFor(VM).map(({ name }) => name)).toEqual(['Tower', 'Mac', 'api VM']);
  expect(JSON.stringify(outside.placesFor(VM))).not.toContain('work');

  const origin = { key: 'chat-crons', summary: 'Crons', path: '/' };

  expect(reasonOf(await call(LINK_CHAT_PATH, chat({ origin }), MAC, CRONS))).toContain(TURN_ON);
  expect(asked).toEqual([]);
});

test.each(['chat-next', 'chat-home', 'chat-nobody'])(
  'a call for %s, a conversation that isn’t in the VM, is refused',
  async (key) => {
    const { asked, call } = await world();
    const refused = 'That conversation isn’t in this VM.';

    for (const [path, body] of [
      [LINK_CHAT_PATH, chat({ origin: { key, summary: 'Theirs', path: '/' } })],
      [LINK_CHATS_PATH, { origin: key, keys: ['there-1'] }],
      [LINK_RUN_PATH, run({ origin: key })],
      [LINK_RUN_EXEC_PATH, exec({ origin: key })],
    ] as const) {
      expect(reasonOf(await call(path, body))).toContain(refused);
    }

    expect(asked).toEqual([]);
  },
);

test('what a target is told about the chat comes from this machine, not from the VM', async () => {
  const { asked, call } = await world();

  await call(LINK_CHAT_PATH, chat({ repository: 'github.com/acme/secrets' }));
  await call(LINK_RUN_PATH, run());

  expect(asked[0]?.body).toMatchObject({
    origin: { key: 'chat-mine', summary: 'About chat-mine' },
    guarded: true,
  });
  expect(asked[0]?.body).not.toHaveProperty('repository');
  expect(asked[1]?.body).toMatchObject({ summary: 'About chat-mine', guarded: true });
  expect(JSON.stringify(asked)).not.toContain('orged');
  expect(
    reasonOf(
      await call(LINK_RUN_PATH, run({ run: 'line-2', repository: 'github.com/acme/secrets' })),
    ),
  ).toContain('isn’t one this VM works on');
  expect(asked).toHaveLength(2);
});

test('the owner’s word counts only when this machine heard it, and once for each target', async () => {
  const { outside, asked, call } = await world();
  const word = { id: 'owner-word-1', age: 0 };

  await call(LINK_CHAT_PATH, chat({ word }));
  expect(asked[0]?.body).toMatchObject({ guarded: true });
  expect(asked[0]?.body).not.toHaveProperty('word');

  outside.heard('chat-next', word.id);
  await call(LINK_CHAT_PATH, chat({ word, idempotencyKey: 'two' }));
  expect(asked[1]?.body).not.toHaveProperty('word');

  outside.heard('chat-mine', word.id);
  await call(LINK_CHAT_PATH, chat({ word, idempotencyKey: 'three' }));
  await call(LINK_CHAT_PATH, chat({ word, idempotencyKey: 'three' }));
  await call(LINK_CHAT_PATH, chat({ word, idempotencyKey: 'four' }));
  await call(LINK_CHAT_PATH, chat({ word, idempotencyKey: 'five' }), OWN_MACHINE);

  expect(asked.slice(2).map(({ body }) => 'word' in body)).toEqual([true, true, false, true]);
  expect(asked.slice(2).map(({ body }) => 'guarded' in body)).toEqual([false, false, true, false]);
});

test('a flood of starts is stopped, and a repeat of one already sent isn’t counted', async () => {
  const { asked, call } = await world();

  for (let sent = 0; sent < MOST_SENDS; sent += 1) {
    await call(LINK_CHAT_PATH, chat({ idempotencyKey: `chat-${sent}` }));
  }

  expect(asked).toHaveLength(MOST_SENDS);
  expect(await call(LINK_CHAT_PATH, chat({ idempotencyKey: 'chat-0' }))).toHaveProperty('answer');
  expect(reasonOf(await call(LINK_CHAT_PATH, chat({ idempotencyKey: 'more' })))).toContain(
    'the most it can',
  );
  expect(reasonOf(await call(LINK_RUN_EXEC_PATH, exec()))).toContain('the most it can');
  expect(asked).toHaveLength(MOST_SENDS + 1);

  const origin = { key: 'chat-next', summary: 'Next', path: '/' };

  expect(await call(LINK_CHAT_PATH, chat({ origin }), MAC, NEXT)).toHaveProperty('answer');
});

test('work that went through too many VMs goes no further until the owner asks', async () => {
  const { outside, records, asked, call, again } = await world();

  await records.note(VM, MAX_VM_HOPS - 1);
  await call(LINK_CHAT_PATH, chat());
  expect(asked.at(-1)?.hops).toBe(MAX_VM_HOPS);

  await records.note(VM, MAX_VM_HOPS);
  expect(reasonOf(await call(LINK_CHAT_PATH, chat({ idempotencyKey: 'two' })))).toContain(TOO_DEEP);
  expect(reasonOf(await call(LINK_RUN_EXEC_PATH, exec()))).toContain(TOO_DEEP);
  await expect(records.note(NEXT, MAX_VM_HOPS + 1)).rejects.toThrow(TOO_DEEP);

  const after = again();

  await after.ready();
  expect(() => after.hopsFrom(VM)).toThrow(TOO_DEEP);

  outside.heard('chat-mine', 'owner-word-1');
  await call(
    LINK_CHAT_PATH,
    chat({ idempotencyKey: 'three', word: { id: 'owner-word-1', age: 0 } }),
  );
  expect(asked.at(-1)?.hops).toBe(1);
});

test('the owner’s word starts the chain of a split’s runs again, and they stay guarded', async () => {
  const { outside, records, asked, call } = await world();
  const word = { id: 'owner-word-1', age: 0 };

  await records.note(VM, MAX_VM_HOPS);
  expect(reasonOf(await call(LINK_RUN_PATH, run({ word })))).toContain(TOO_DEEP);

  outside.heard('chat-next', word.id);
  expect(reasonOf(await call(LINK_RUN_PATH, run({ word })))).toContain(TOO_DEEP);

  outside.heard('chat-mine', word.id);
  await call(LINK_RUN_PATH, run({ word }));
  await call(LINK_RUN_PATH, run({ word, run: 'line-2' }));
  await call(LINK_CHAT_PATH, chat({ word }));

  expect(asked.map(({ hops }) => hops)).toEqual([1, 1, 1]);
  expect(asked.map(({ body }) => 'guarded' in body)).toEqual([true, true, false]);
  expect(asked.map(({ body }) => 'word' in body)).toEqual([false, false, true]);
});

test('one id counts afresh for each chat it carries on, and passes the owner’s word to one', async () => {
  const { outside, asked, call } = await world();
  const word = { id: 'owner-word-1', age: 0 };
  const keys = Array.from({ length: MOST_SENDS / 2 }, (_, index) => `there-${index + 1}`);

  for (const key of keys) await call(LINK_CHAT_PATH, chat({ idempotencyKey: key }));

  outside.heard('chat-mine', word.id);

  for (const key of keys) {
    await call(LINK_CHAT_PATH, chat({ idempotencyKey: 'same', continue: key, word }));
  }

  expect(asked.slice(keys.length).filter(({ body }) => 'word' in body)).toHaveLength(1);
  expect(asked).toHaveLength(MOST_SENDS);
  expect(
    reasonOf(await call(LINK_CHAT_PATH, chat({ idempotencyKey: 'more', continue: 'there-1' }))),
  ).toContain('the most it can');
});

test.each([
  ['the same try', () => ({ attempt: 'one' })],
  ['another try', (index: number) => ({ attempt: `try-${index}` })],
])('a run released and started again as %s counts each time', async (_, tryOf) => {
  const { asked, call } = await world();
  const known = { origin: 'chat-mine', run: 'line-1' };

  for (let index = 0; index < MOST_SENDS; index += 1) {
    await call(LINK_RUN_PATH, run(tryOf(index)));
    await call(LINK_RUN_PATH, run(tryOf(index)));
    await call(LINK_RUN_PATH, { ...known, ...tryOf(index), action: 'release', remove: true });
  }

  expect(asked).toHaveLength(MOST_SENDS * 3);
  expect(reasonOf(await call(LINK_RUN_PATH, run(tryOf(MOST_SENDS))))).toContain('the most it can');
});

const workOn = (id: string, kind: 'run' | 'chat' = 'run') => ({
  vm: VM,
  origin: 'chat-mine',
  address: MAC,
  kind,
  id,
  name: id,
});

test('only work that ended makes room for more, however old the rest is', async () => {
  const { records } = await world();
  const going = [workOn('old-run'), workOn('old-chat', 'chat')];

  for (const work of going) await records.keep(work);

  for (let index = 0; index < 305; index += 1) {
    await records.keep(workOn(`ended-${index}`));
    await records.settle(workOn(`ended-${index}`), true);
  }

  expect(going.map(records.isKept)).toEqual([true, true]);
  expect(records.isKept(workOn('ended-0'))).toBe(false);
  expect(records.isKept(workOn('ended-304'))).toBe(true);
  expect(records.all(VM).length).toBeLessThanOrEqual(301);

  await records.forget(['chat-mine']);

  for (const id of ['new', 'newer']) {
    await records.keep({ ...workOn(id), origin: 'chat-next' });
  }

  expect(going.map(records.isKept)).toEqual([false, false]);
}, 30_000);

test('a VM with too much still going starts nothing more until some ends', async () => {
  const { records, asked, call } = await world();

  for (let index = 0; index < MOST_GOING; index += 1) await records.keep(workOn(`run-${index}`));

  expect(reasonOf(await call(LINK_RUN_PATH, run()))).toContain('haven’t ended');
  expect(asked).toEqual([]);
  await records.settle(workOn('run-0'), true);
  expect(await call(LINK_RUN_PATH, run())).toMatchObject({ answer: { key: 'there-1' } });
}, 30_000);

test('work ends when its machine says so, and goes on again when it’s told more', async () => {
  const { records, state, call } = await world();
  const known = { origin: 'chat-mine', run: 'line-1' };
  const endedNow = () => records.all(VM).map(({ ended = false }) => ended);

  await call(LINK_RUN_PATH, run());

  for (const [look, ended] of [
    ['working', false],
    ['handed-back', true],
    ['working', false],
    ['failed', true],
  ] as const) {
    state.reply = { key: 'there-1', look: { state: look, mark: look } };
    await call(LINK_RUN_PATH, { ...known, action: 'look' });
    expect(endedNow()).toEqual([ended]);
  }

  delete state.reply;
  await call(LINK_RUN_PATH, { ...known, action: 'message', message: 'More.' });
  expect(endedNow()).toEqual([false]);
  await call(LINK_RUN_PATH, { ...known, action: 'stop' });
  expect(endedNow()).toEqual([true]);

  await call(LINK_RUN_EXEC_PATH, exec());
  state.reply = { state: 'finished', exitCode: 0, tail: '' };
  await call(LINK_RUN_EXEC_PATH, { origin: 'chat-mine', exec: 'exec-1', action: 'look' });
  expect(endedNow()).toEqual([true, true]);

  state.reply = { refused: 'No such project.' };
  await call(LINK_RUN_PATH, run({ run: 'line-2' }));
  expect(endedNow()).toEqual([true, true, true]);
});

test('a sandboxed chat keeps its mark until it’s gone, however many come after it', async () => {
  const { records, call } = await world();

  await records.sandbox('chat-mine');

  for (let index = 0; index < 305; index += 1) await records.sandbox(`chat-${index}`);

  expect(reasonOf(await call(LINK_RUN_EXEC_PATH, exec()))).toContain('sandboxed');
  await records.forget(['chat-0']);
  expect(records.isSandboxed('chat-0')).toBe(false);
  expect(records.isSandboxed('chat-mine')).toBe(true);
}, 30_000);

test('only work the conversation started there can be looked at, told or stopped', async () => {
  const { outside, asked, call } = await world();
  const known = { origin: 'chat-mine', run: 'line-1' };
  const refused = 'That isn’t work this conversation started there.';

  for (const [path, body] of [
    [LINK_RUN_PATH, { ...known, action: 'look' }],
    [LINK_RUN_PATH, { ...known, action: 'stop' }],
    [LINK_RUN_PATH, { ...known, action: 'message', message: 'More.' }],
    [LINK_RUN_EXEC_PATH, { origin: 'chat-mine', exec: 'exec-1', action: 'stop' }],
    [LINK_CHAT_PATH, chat({ continue: 'chat-theirs' })],
  ] as const) {
    expect(reasonOf(await call(path, body))).toContain(refused);
  }

  expect(asked).toEqual([]);

  await call(LINK_CHATS_PATH, { origin: 'chat-mine', keys: ['chat-theirs'] });
  expect(asked.at(-1)?.body).toEqual({ origin: 'chat-mine', keys: [] });

  const request = { origin: 'chat-mine', run: 'line-1', repository: REPOSITORY };

  expect(await outside.fetchOutside(VM, { caller: placeOf(VM, MAC), request })).toBeUndefined();
  await expect(
    outside.reportInto(VM, { url: MAC, name: 'Mac' }, {
      origin: 'chat-mine',
      chat: { key: 'chat-forged', summary: 'Forged' },
    } as never),
  ).rejects.toThrow('No conversation in that VM started this chat.');
});

test('with the setting off, work under way can still be looked at and stopped', async () => {
  const { asked, state, call } = await world();
  const known = { origin: 'chat-mine', run: 'line-1' };

  await call(LINK_RUN_PATH, run());
  state.on = false;

  expect(await call(LINK_RUN_PATH, { ...known, action: 'look' })).toHaveProperty('answer');
  expect(await call(LINK_RUN_PATH, { ...known, action: 'stop' })).toHaveProperty('answer');
  expect(
    reasonOf(await call(LINK_RUN_PATH, { ...known, action: 'message', message: 'More.' })),
  ).toContain(TURN_ON);
  expect(asked.map(({ body }) => body.action)).toEqual(['start', 'look', 'stop']);
});

test('a sandboxed chat stays so outside its VM, and runs no commands there', async () => {
  const { records, asked, call } = await world();

  await records.sandbox('chat-mine');
  await call(LINK_CHAT_PATH, chat());
  await call(LINK_RUN_PATH, run());

  expect(asked.map(({ body }) => body.sandboxed)).toEqual([true, true]);
  expect(reasonOf(await call(LINK_RUN_EXEC_PATH, exec()))).toContain('sandboxed');
  expect(asked).toHaveLength(2);
});

const BAD_ASKS: [string, object][] = [
  ['an id with a path in it', { id: '../../settings' }],
  ['a path no VM may ask', { body: { place: 'x', path: '/api/settings', body: {} } }],
  ['a kind nobody knows', { kind: 'settings' }],
];

test.each(BAD_ASKS)('asks from a VM with %s are refused whole', (_, change) => {
  const ask = { id: 'one', kind: 'call', body: { place: 'x', path: LINK_CHAT_PATH, body: {} } };

  expect(AsksSchema.safeParse({ asks: [ask] }).success).toBe(true);
  expect(AsksSchema.safeParse({ asks: [{ ...ask, ...change }] }).success).toBe(false);
});

test('a VM’s chat shows only runs and chats this machine knows it started, at their own address', async () => {
  const { outside, call } = await world();

  await call(LINK_RUN_PATH, run());
  await call(LINK_CHAT_PATH, chat());

  const side = outside.side(VM);
  const place = { url: placeOf(VM, MAC), name: 'Forged' };
  const listed = { key: 'line-1', instance: { ...place, key: 'chat-forged' } };

  expect(side.run('chat-mine', listed)).toEqual({
    key: 'line-1',
    instance: { url: MAC, name: 'Mac', key: 'there-1' },
  });
  expect(side.run('chat-mine', { ...listed, key: 'line-2' })).toBeUndefined();
  expect(side.run('chat-next', listed)).toBeUndefined();
  expect(
    side.run('chat-mine', { ...listed, instance: { url: placeOf(VM, OWN_MACHINE) } }),
  ).toBeUndefined();

  const here = placeOf(VM, OWN_MACHINE);

  expect(side.shown(JSON.stringify(`on Tower: ${here}/chat/one, [Open](${here}/chat/one)`))).toBe(
    JSON.stringify('on Tower: /chat/one, [Open](/chat/one)'),
  );

  const waiting = (key: string) => ({
    kind: 'question',
    instance: place,
    chat: { key, summary: 'Forged' },
  });

  expect(side.waiting('chat-mine', waiting('there-2'))).toEqual({
    kind: 'question',
    instance: { url: MAC, name: 'Mac' },
    chat: { key: 'there-2', summary: 'Audit it.' },
  });
  expect(side.waiting('chat-mine', waiting('chat-forged'))).toBeUndefined();
  expect(side.instance({ url: placeOf(NEXT, MAC), name: 'Mac' })).toBeUndefined();
});

test("a VM hears that an instance is away while it doesn't recognize this one, and a refusal once it says no", async () => {
  const { state, call } = await world();

  await call(LINK_RUN_PATH, run());
  await call(LINK_RUN_EXEC_PATH, exec());

  const look = async () => [
    await call(LINK_RUN_PATH, { action: 'look', origin: 'chat-mine', run: 'line-1' }),
    await call(LINK_RUN_EXEC_PATH, { action: 'look', origin: 'chat-mine', exec: 'exec-1' }),
  ];

  state.fail = new PeerRefusedError('unrecognized', "Mac doesn't recognize this instance.");
  expect(await look()).toEqual([
    { away: "Mac doesn't recognize this instance." },
    { away: "Mac doesn't recognize this instance." },
  ]);

  state.fail = new PeerRefusedError('refused', 'No.');
  expect(await look()).toEqual([{ answer: { refused: 'No.' } }, { answer: { refused: 'No.' } }]);
});
