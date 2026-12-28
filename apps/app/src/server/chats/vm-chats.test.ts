import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai/providers/faux';
import { MemoryStorage } from '@earendil-works/pi-durable';
import { LINK_CHAT_PATH, LINK_VM_PATH, LinkViewSchema } from '@visor/shared/link/link';
import type { LinkedChatRequest } from '@visor/shared/link/link';
import { vmAddress } from '@visor/shared/link/vm-address';
import { eventually } from '@visor/testing/eventually.fixture';
import * as z from 'zod/mini';

import {
  asOwner,
  closePeers,
  context,
  holdCheckouts,
  MAC,
  openMac,
  openTower,
  peers,
  settle,
  TOWER,
  towerSigned,
} from '~/server/orchestration/peer-runs.fixture';
import type { Application } from '~/server/runtime/application';
import {
  createFixtureModels,
  FIXTURE_OWNER,
  openFixtureApplication,
} from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';
import { createTaskClock } from '~/server/runtime/task-clock.fixture';
import { GUEST_CHATS_PATH, GUEST_MESSAGES_PATH } from '~/server/vm-visors/guest-route';
import { createFakeVm } from '~/server/vm-visors/guest.fixture';
import type { FakeVm } from '~/server/vm-visors/guest.fixture';

const PROMPT = 'Run the migration audit.';
const checkouts = holdCheckouts();
const clocks: (() => void)[] = [];

afterEach(async () => {
  for (const stop of clocks.splice(0)) stop();

  await closePeers();
});

const timed = async (open: (now: () => number) => Promise<Application>) => {
  const clock = createTaskClock();
  const app = await open(clock.now);

  clocks.push(clock.start(app.harness));

  return app;
};

const world = async (asker: string) => {
  const { tower: home, mac: there } = await checkouts();
  const vm = createFakeVm(there);
  const mac = await timed((now) => openMac(there, {}, { now, vmVisors: vm.outside }));
  const app = asker === MAC ? mac : await timed((now) => openTower(home, undefined, { now }));
  const url = vmAddress({ folder: there, machine: asker === MAC ? '' : MAC });

  const chat = await app.chats.createChat(
    { content: 'Plan the release', mode: 'folder' },
    FIXTURE_OWNER,
  );

  await settle(app, chat.key);

  const mention = async (id: string, change: object = {}) => {
    const response = await asOwner(asker, `/tickets/${chat.key}/messages`, {
      method: 'POST',
      body: JSON.stringify({
        content: '@mac-vm run the audit',
        requestId: id,
        handOff: { instances: [url], prompt: PROMPT, ...change },
      }),
    });

    expect(response.status).toBe(202);

    return (await app.conversations.snapshot(chat.key)).handOffs?.at(-1);
  };

  const texts = async () =>
    (await settle(app, chat.key)).messages.map(({ text }) => text).join('\n---\n');

  const waiting = async () =>
    (await app.dashboard()).chats?.find(({ key }) => key === chat.key)?.remoteWaiting;

  return { vm, mac, app, chat, url, mention, texts, waiting };
};

const lookedAgain = async ({ harness }: Application) => {
  const sleepsUntil = async () => {
    const task = (await harness.inspect(context)).tasks.find(
      ({ record }) => record.kind === 'durable.linked-report',
    );

    return task?.state.kind === 'sleeping' ? task.state.until : undefined;
  };

  const before = await eventually(sleepsUntil);

  await eventually(async () => ((await sleepsUntil()) ?? 0) > before, {
    message: 'Timed out waiting for the watcher to look again.',
  });
};

const startedIn = async (vm: FakeVm) => {
  await eventually(() => vm.posted(GUEST_CHATS_PATH).length > 0, {
    message: 'Timed out waiting for the chat to start in the VM.',
  });

  return vm.posted(GUEST_CHATS_PATH)[0];
};

const says = (text: string) => ({ role: 'assistant' as const, text });

const OUTCOMES: [string, string][] = [
  ['the machine that has it', MAC],
  ['a machine linked to that one', TOWER],
];

test.each(OUTCOMES)('a chat starts in a VM from %s, reports and carries on', async (_, asker) => {
  const { vm, mac, chat, url, mention, texts, waiting } = await world(asker);
  const handOff = await mention('request-audit');
  const key = handOff?.chat?.key ?? '';

  expect(handOff).toMatchObject({
    status: 'started',
    instance: { url },
    chat: { summary: PROMPT },
  });
  expect(await startedIn(vm)).toMatchObject({
    key,
    origin: 'agent',
    chat: { content: PROMPT, folder: vm.folder },
    word: { id: 'request-audit', age: expect.any(Number) },
    asides: [expect.stringContaining('A chat outside this VM asked for this.')],
  });

  const given = JSON.stringify(await startedIn(vm));

  for (const outside of ['Mac', 'Tower', MAC, TOWER, chat.key, 'Plan the release']) {
    expect(given).not.toContain(outside);
  }

  const listed = async () => (await mac.dashboard()).chats?.find((each) => each.key === key);

  await eventually(async () => (await listed()) && !(await listed())?.starting);
  expect(await listed()).toMatchObject({
    vm: vm.folder,
    linkedFrom: { chat: { key: chat.key } },
  });

  await vm.says(key, says('3 tables need indexes.'));
  await eventually(async () => (await texts()).includes('3 tables need indexes.'));

  const page = `${asker === MAC ? '' : MAC}/chat/${key}`;

  expect(await texts()).toContain(`(${page})`);

  await vm.says(
    key,
    {
      role: 'tool',
      text: '',
      toolName: 'ask',
      toolCallId: 'call-1',
      toolPhase: 'call',
      toolArguments: JSON.stringify({
        question: 'Which database?',
        options: [{ label: 'Main' }, { label: 'Logs' }],
      }),
    },
    { question: 'Which database?' },
  );
  await eventually(async () => (await texts()).includes('Which database?'));
  expect(await waiting()).toMatchObject({ kind: 'question', instance: { url }, chat: { key } });

  await mention('request-more', {
    instances: [],
    chats: [{ url, key }],
    prompt: 'The main one.',
  });
  expect(vm.posted(GUEST_MESSAGES_PATH)).toEqual([
    {
      key,
      content: 'The main one.',
      requestId: expect.stringMatching(/^linked-continue:/),
      word: { id: 'request-more', age: expect.any(Number) },
    },
  ]);
  expect(vm.posted(GUEST_CHATS_PATH)).toHaveLength(1);

  await vm.says(key, says('Done on the main one.'));
  await eventually(async () => (await texts()).includes('Done on the main one.'));
  expect((await texts()).split('Done on the main one.')).toHaveLength(2);
});

test('a repeated delivery, also at the same time, finds the chat it started', async () => {
  const { vm, mac, url, chat } = await world(MAC);

  const request: LinkedChatRequest = {
    idempotencyKey: 'delivery-1',
    prompt: PROMPT,
    guarded: true,
    sandboxed: true,
    word: { id: 'owner-1', age: 5000 },
    origin: { key: chat.key, summary: 'Plan the release', path: `/chat/${chat.key}` },
  };

  const [one, two] = await Promise.all([
    mac.linkedChats.startOn(url, request),
    mac.linkedChats.startOn(url, request),
  ]);

  expect(two.key).toBe(one.key);

  const posted = await startedIn(vm);

  expect(posted).toMatchObject({
    limits: { guarded: true, sandboxed: true },
    word: { id: 'owner-1' },
  });
  expect(
    z.parse(z.object({ word: z.object({ age: z.number() }) }), posted).word.age,
  ).toBeGreaterThanOrEqual(5000);

  expect((await mac.linkedChats.startOn(url, request)).key).toBe(one.key);
  expect(vm.posted(GUEST_CHATS_PATH)).toHaveLength(1);
});

test('a model VMs can’t run is refused in the card with the reason', async () => {
  const { vm, mention } = await world(TOWER);

  expect(
    await mention('request-model', {
      model: { provider: 'antigravity', modelId: 'gemini-4', thinkingLevel: 'high' },
    }),
  ).toMatchObject({
    status: 'failed',
    error:
      'Antigravity isn’t available in VMs yet. Gemini works in VMs with a Google API key. Pick another model, or run this on this computer.',
  });
  expect(vm.posted(GUEST_CHATS_PATH)).toEqual([]);
});

test('a start its VM refused reaches the chat that asked, with the reason', async () => {
  const { vm, mention, texts, waiting } = await world(TOWER);

  vm.state.refuses = 'The disk is full.';
  await mention('request-audit');
  await eventually(async () => (await texts()).includes("It couldn't start. The disk is full."));
  expect(await waiting()).toMatchObject({ kind: 'failure' });
});

test('watching a chat never wakes its stopped VM, and says that it’s stopped once', async () => {
  const { vm, mac, mention, texts } = await world(TOWER);
  const key = (await mention('request-audit'))?.chat?.key ?? '';

  await startedIn(vm);

  const { opened } = vm.state;

  await vm.stop();
  await eventually(async () => (await texts()).includes('Its VM is stopped'));
  await lookedAgain(mac);
  expect(vm.state.opened).toBe(opened);
  expect((await texts()).split('Its VM is stopped')).toHaveLength(2);

  await mention('request-more', {
    instances: [],
    chats: [{ url: vmAddress({ folder: vm.folder, machine: MAC }), key }],
  });
  expect(vm.state.opened).toBe(opened + 1);
  expect(vm.posted(GUEST_MESSAGES_PATH)).toHaveLength(1);
});

test('each follow-up’s answer comes back, and so does the question one ends with', async () => {
  const { vm, url, mention, texts, waiting } = await world(TOWER);
  const key = (await mention('request-audit'))?.chat?.key ?? '';
  const more = { instances: [], chats: [{ url, key }] };

  await startedIn(vm);
  await vm.says(key, says('First answer.'));
  await eventually(async () => (await texts()).includes('First answer.'));

  await mention('request-second', more);
  await vm.says(key, says('Second answer.'));
  await eventually(async () => (await texts()).includes('Second answer.'));
  expect(await waiting()).toBeUndefined();

  await mention('request-third', more);
  await vm.says(key, says('Main or logs?'), { question: 'Main or logs?' });
  await eventually(async () => (await texts()).includes('Main or logs?'));
});

test('an answer to an earlier message leaves the chat awaited until the later one is answered', async () => {
  const { vm, app, chat, url, mention, texts } = await world(TOWER);
  const key = (await mention('request-audit'))?.chat?.key ?? '';

  const replies = async () =>
    (await settle(app, chat.key)).messages.filter(({ role }) => role === 'assistant').length;

  await startedIn(vm);
  await vm.says(key, says('Reading.'), { status: 'running' });
  await mention('request-second', { instances: [], chats: [{ url, key }] });

  const before = await replies();

  await vm.says(key, says('First answer.'), { heard: [] });
  await eventually(async () => (await texts()).includes('First answer.'));
  expect(await replies()).toBe(before);

  await vm.says(key, says('Second answer.'));
  await eventually(async () => (await texts()).includes('Second answer.'));
  await eventually(async () => (await replies()) > before);
});

test('one report from a VM carries the answer to each message it covers', async () => {
  const { vm, url, mention, texts } = await world(TOWER);
  const key = (await mention('request-audit'))?.chat?.key ?? '';
  const more = { instances: [], chats: [{ url, key }] };

  await startedIn(vm);
  await vm.says(key, says('First answer.'), { status: 'running' });

  for (const nth of ['Second', 'Third']) {
    await mention(`request-${nth}`, more);
    await vm.says(key, says(`${nth} answer.`), nth === 'Second' ? { status: 'running' } : {});
  }

  await eventually(async () => (await texts()).includes('Third answer.'));
  expect(await texts()).toContain('First answer.\n\n---\n\nSecond answer.\n\n---\n\nThird answer.');
});

test('a follow-up with a model that isn’t listed is refused before it’s sent', async () => {
  const { vm, url, mention } = await world(TOWER);
  const key = (await mention('request-audit'))?.chat?.key ?? '';

  await startedIn(vm);
  expect(
    await mention('request-model', {
      instances: [],
      chats: [{ url, key }],
      model: { provider: 'claude-code', modelId: 'claude-unlisted', thinkingLevel: 'high' },
    }),
  ).toMatchObject({ status: 'failed', error: expect.stringContaining("isn't available") });
  expect(vm.posted(GUEST_MESSAGES_PATH)).toEqual([]);
});

const GONE: [string, string][] = [
  ['VM', 'This chat is gone, because its VM was deleted.'],
  ['chat', 'This chat is gone, because it was removed.'],
];

test.each(GONE)(
  'a %s removed while it still owes an answer says so once',
  async (removed, said) => {
    const { vm, mac, mention, texts } = await world(TOWER);
    const key = (await mention('request-audit'))?.chat?.key ?? '';

    await startedIn(vm);
    await vm.says(key, says('Still at it.'), { status: 'running', summary: 'Audit' });
    await eventually(async () =>
      (await mac.dashboard()).chats?.some(({ summary }) => summary === 'Audit'),
    );
    await (removed === 'VM' ? vm.remove() : vm.forget(key));
    await eventually(async () => (await texts()).includes(said));
    expect((await texts()).split(said)).toHaveLength(2);
  },
);

test.each(['VM', 'chat'])(
  'a removed %s that answered only clears what waited on it',
  async (removed) => {
    const { vm, app, chat, mention, texts, waiting } = await world(TOWER);
    const key = (await mention('request-audit'))?.chat?.key ?? '';

    await startedIn(vm);
    await vm.says(key, says('Stopped halfway.'), { status: 'blocked' });
    await eventually(async () => (await waiting())?.kind === 'blocked');

    const before = await texts();

    await (removed === 'VM' ? vm.remove() : vm.forget(key));
    await eventually(async () => !(await waiting()));
    expect(await texts()).toBe(before);
    expect(await app.remoteChats.list(chat.key)).toEqual([]);
  },
);

test('only a linked machine starts chats in a VM, and only in one this machine lists', async () => {
  const { vm } = await world(TOWER);

  const ask = (folder: string, signed: boolean) => {
    const text = JSON.stringify({
      vm: folder,
      path: LINK_CHAT_PATH,
      body: {
        prompt: PROMPT,
        origin: { key: 'chat-origin', summary: 'Plan', path: '/chat/chat-origin' },
      },
    });

    return peers.get(MAC)?.(
      new Request(`${MAC}${LINK_VM_PATH}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(signed ? towerSigned(LINK_VM_PATH, text) : {}),
        },
        body: text,
      }),
    );
  };

  expect((await ask(vm.folder, false))?.status).toBe(401);

  const unlisted = await ask('/work/elsewhere', true);

  expect(unlisted?.status).toBe(400);
  expect(await unlisted?.json()).toMatchObject({
    error: 'That VM isn’t on this machine any more.',
  });
  expect(vm.posted(GUEST_CHATS_PATH)).toEqual([]);
});

test('a machine on an older Visor asks for its update', async () => {
  const { mention } = await world(TOWER);

  peers.set(MAC, () => Response.json({ error: 'Endpoint not found.' }, { status: 404 }));
  expect(await mention('request-audit')).toMatchObject({
    status: 'failed',
    error: expect.stringContaining('Update it'),
  });
});

test('hand_off starts a chat in a VM of a machine that’s linked to nothing', async () => {
  const { mac: folder } = await checkouts();
  const vm = createFakeVm(folder);
  const { options, faux } = createFixtureModels();
  const directory = await mkdtemp(join(tmpdir(), 'visor-vm-chats-'));
  const results: string[] = [];

  faux.setResponses([
    fauxAssistantMessage('Hello.'),
    fauxAssistantMessage(
      fauxToolCall('hand_off', { action: 'chat', prompt: PROMPT, instance: 'mac VM' }),
      { stopReason: 'toolUse' },
    ),
    ({ messages }) => {
      results.push(JSON.stringify(messages.findLast(({ role }) => role === 'toolResult')));

      return fauxAssistantMessage('Handed off.');
    },
  ]);

  const app = await openFixtureApplication({
    config: { ...loadConfig({}), database: join(directory, 'app.sqlite') },
    storage: new MemoryStorage(),
    modelOptions: options,
    jiraReader: async () => [],
    vmVisors: vm.outside,
  });

  try {
    await app.link.loadVms();

    const chat = await app.chats.createChat({ content: 'Hello', mode: 'folder' }, FIXTURE_OWNER);

    await settle(app, chat.key);
    await app.conversations.message(chat.key, 'Use the VM', 'followUp', 'request-vm');
    await settle(app, chat.key);
    expect(results[0]).toContain('on mac VM: /chat/');
    expect(await startedIn(vm)).toMatchObject({ chat: { content: PROMPT } });
  } finally {
    await app.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test('a machine’s own VMs are listed, and a linked one’s with where they are', async () => {
  const { vm } = await world(TOWER);

  const vmsFor = async (self: string) =>
    LinkViewSchema.parse(await (await asOwner(self, '/link')).json()).vms;

  expect(await vmsFor(MAC)).toEqual([
    { url: vmAddress({ folder: vm.folder, machine: '' }), name: 'mac VM' },
  ]);

  await asOwner(TOWER, '/link/now');
  expect(await vmsFor(TOWER)).toEqual([
    { url: vmAddress({ folder: vm.folder, machine: MAC }), name: 'mac VM on Mac' },
  ]);
});
