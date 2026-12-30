import { afterEach, expect, test } from 'bun:test';
import { join } from 'node:path';

import type { SimpleStreamOptions } from '@earendil-works/pi-ai';
import {
  fauxAssistantMessage,
  fauxProvider,
  fauxToolCall,
} from '@earendil-works/pi-ai/providers/faux';
import { eventually } from '@visor/testing/eventually.fixture';

import type { ApplicationModelsOptions } from '~/server/models/model-runtime';
import {
  asOwner,
  closePeers,
  holdCheckouts,
  openInstance,
  peers,
  said,
  settle,
  TOWER,
} from '~/server/orchestration/peer-runs.fixture';
import type { Transcript } from '~/server/orchestration/peer-runs.fixture';
import type { Application } from '~/server/runtime/application';
import {
  createFixtureModels,
  FIXTURE_OWNER,
  seedProjects,
} from '~/server/runtime/application.fixture';
import { createMemoryKeptUsageRows } from '~/server/usage-history/kept-rows';
import { openVmVisor } from '~/server/vm-runs/vm-visor.fixture';
import type { VmVisor } from '~/server/vm-runs/vm-visor.fixture';
import { GUEST_MODEL_CALLS_PATH, GUEST_MODELS_PATH } from '~/server/vm-visors/guest-route';

const checkouts = holdCheckouts();

afterEach(closePeers);

const chatIn = async (owner: Application, vm: VmVisor, content = 'Plan it') => {
  const { folder } = vm;

  const { key } = await owner.vmVisors.start(
    { content, mode: 'folder', folder, vm: folder },
    { owner: FIXTURE_OWNER },
  );

  const texts = async () =>
    (await settle(vm.app, key)).messages.map(({ text }) => text).join('\n---\n');

  await eventually(async () => (await texts().catch(() => '')).includes('\n---\n'));

  const post = (path: string, body: object = {}) =>
    asOwner(TOWER, `/tickets/${key}/${path}`, { method: 'POST', body: JSON.stringify(body) });

  return {
    key,
    texts,
    post,
    say: (content: string, requestId: string) => post('messages', { content, requestId }),
  };
};

type Asked = { text: string; session: string | undefined; signal: AbortSignal | undefined };

const world = async (modelOptions?: ApplicationModelsOptions) => {
  const { tower: home } = await checkouts();
  const asked: Asked[] = [];
  const held: { for?: string; until?: Promise<unknown> } = {};
  const keptUsage = createMemoryKeptUsageRows();

  const vm = await openVmVisor(home, { relays: true });

  const answer = async ({ messages }: Transcript, options?: SimpleStreamOptions) => {
    const last = messages.findLast(({ role }) => role !== 'system');
    const text = said(last);

    asked.push({ text, session: options?.sessionId, signal: options?.signal });

    if (held.for && text.includes(held.for)) await held.until;

    if (last?.role === 'toolResult') return fauxAssistantMessage(`The file says ${text}`);

    return text.includes('Read it')
      ? fauxAssistantMessage(fauxToolCall('read', { path: 'a.txt' }), { stopReason: 'toolUse' })
      : fauxAssistantMessage(`Host heard ${text}`);
  };

  const { app: tower, serve } = await openInstance(TOWER, {}, answer, {
    linked: false,
    vmVisors: vm.outside,
    keptUsage,
    ...(modelOptions ? { modelOptions } : {}),
  });

  peers.set(TOWER, serve);
  await seedProjects(tower, [home]);

  const inside = (key: string, path: string, body: object = {}) =>
    asOwner(vm.address, `/tickets/${key}/${path}`, { method: 'POST', body: JSON.stringify(body) });

  const heard = (text: string) =>
    eventually(() => asked.find((each) => each.text.includes(text)), {
      message: `Timed out waiting for the host to run “${text}”.`,
    });

  return { vm, tower, home, asked, held, keptUsage, inside, heard };
};

test('a chat in a VM runs on the host’s model, uses a tool in the VM and counts once', async () => {
  const { vm, tower, asked, keptUsage } = await world();

  await Bun.write(join(vm.inside, 'a.txt'), 'inside the VM\n');

  const chat = await chatIn(tower, vm, 'Read it');

  expect(await chat.texts()).toContain('The file says');
  expect(await chat.texts()).toContain('inside the VM');
  expect(asked).toHaveLength(2);
  expect(asked[0]?.session).toMatch(/^vm-[\da-f]{12}-/);

  const { messages } = await settle(vm.app, chat.key);
  const rows = await keptUsage.since('2000-01-01');

  expect(messages.at(-1)?.role).toBe('assistant');
  expect(rows).toHaveLength(2);
  expect(new Set(rows.map(({ chatKey }) => chatKey))).toEqual(new Set([chat.key]));
  expect(rows.every(({ provider, output }) => provider === 'fixture' && output > 0)).toBe(true);
}, 60_000);

test('chats in one VM call the host at once, each in a session of its own', async () => {
  const { vm, tower, held, heard } = await world();
  const { promise, resolve } = Promise.withResolvers<void>();

  Object.assign(held, { for: 'Part', until: promise });

  const chats = Promise.all(['Part one', 'Part two'].map((text) => chatIn(tower, vm, text)));
  const [one, two] = [await heard('Part one'), await heard('Part two')];

  resolve();

  const texts = await Promise.all((await chats).map(({ texts }) => texts()));

  expect(texts[0]).toContain('Host heard Part one');
  expect(texts[1]).toContain('Host heard Part two');
  expect(one.session).not.toBe(two.session);
}, 60_000);

test('stopping the chat stops the host’s call', async () => {
  const { vm, tower, held, heard } = await world();
  const chat = await chatIn(tower, vm);
  const { promise, resolve } = Promise.withResolvers<void>();

  Object.assign(held, { for: 'Long one', until: promise });
  await chat.say('Long one', 'owner-word-1');

  const { signal } = await heard('Long one');

  expect(signal?.aborted).toBe(false);
  expect((await chat.post('stop')).status).toBeLessThan(300);
  await eventually(() => signal?.aborted);
  resolve();
  expect(await chat.texts()).not.toContain('Host heard Long one');
}, 60_000);

test('a call made while the host is away waits and carries on when it’s back', async () => {
  const { vm, tower, inside, asked } = await world();
  const chat = await chatIn(tower, vm);

  vm.stop();

  const sent = await inside(chat.key, 'messages', {
    content: 'Are you there',
    requestId: 'owner-word-1',
  });

  expect(sent.status).toBe(202);
  await eventually(async () => {
    const waiting = await asOwner(vm.address, GUEST_MODEL_CALLS_PATH.replace('/api', ''));

    return ((await waiting.json()) as { calls: string[] }).calls.length;
  });
  expect(asked.some(({ text }) => text.includes('Are you there'))).toBe(false);
  vm.start();
  await eventually(async () => (await chat.texts()).includes('Host heard Are you there'), {
    timeout: 20_000,
  });
}, 60_000);

test('a chat at work in a VM that was never given models waits for them after an update', async () => {
  const { vm, tower, asked, held, heard } = await world();
  const chat = await chatIn(tower, vm);
  const { promise, resolve } = Promise.withResolvers<void>();

  Object.assign(held, { for: 'Carry on', until: promise });
  await chat.say('Carry on', 'owner-word-1');
  await heard('Carry on');
  delete held.for;
  await vm.restart();
  resolve();
  await eventually(() => asked.filter(({ text }) => text.includes('Carry on')).length > 1, {
    timeout: 30_000,
  });
  expect(await chat.texts()).toContain('Host heard Carry on');
}, 60_000);

test('a provider the owner signs in to reaches a VM that’s running', async () => {
  const { options } = createFixtureModels();
  const { provider: openai } = fauxProvider({ provider: 'openai', models: [{ id: 'gpt-6-sol' }] });

  const signedIn = async () => {
    const saved = Bun.file(join(process.env.PI_CODING_AGENT_DIR ?? '', 'auth.json'));

    return (await saved.exists()) && 'openai' in ((await saved.json()) as object);
  };

  const createRuntime: NonNullable<typeof options.createRuntime> = async (given) => {
    const models = await options.createRuntime?.(given);

    if (!models) throw new Error('Missing fixture runtime');

    models.registerNativeProvider({
      ...openai,
      auth: {
        apiKey: {
          name: 'Key',
          resolve: async () => ((await signedIn()) ? { auth: { apiKey: 'key' } } : undefined),
        },
      },
    });

    return models;
  };

  const { vm, tower } = await world({ ...options, createRuntime });

  await chatIn(tower, vm);

  const given = () => vm.sent.filter(({ path }) => path === GUEST_MODELS_PATH).at(-1)?.text;

  expect(given()).not.toContain('gpt-6-sol');
  await tower.setup.models.start('openai', 'api_key');
  await eventually(async () => (await tower.setup.models.status()).login?.prompt);
  tower.setup.models.answer('sk-owner');
  await eventually(() => given()?.includes('gpt-6-sol'));
  expect(given()).not.toContain('sk-owner');
  await tower.setup.models.signOut('openai');
}, 60_000);

test('a call that’s cut halfway is tried again, on the host, when it’s back', async () => {
  const { vm, tower, held, heard, asked } = await world();
  const chat = await chatIn(tower, vm);
  const { promise, resolve } = Promise.withResolvers<void>();

  Object.assign(held, { for: 'Halfway', until: promise });
  await chat.say('Halfway', 'owner-word-1');

  const { signal } = await heard('Halfway');

  vm.stop();
  await eventually(() => signal?.aborted);
  delete held.for;
  resolve();
  vm.start();
  await eventually(async () => (await chat.texts()).includes('Host heard Halfway'), {
    timeout: 30_000,
  });
  expect(asked.filter(({ text }) => text.includes('Halfway')).length).toBeGreaterThan(1);
}, 60_000);

test('a chat without a model starts in a VM although VMs can’t run the default', async () => {
  const { options } = createFixtureModels();

  const { provider: antigravity } = fauxProvider({
    provider: 'antigravity',
    models: [{ id: 'gemini' }],
  });

  const { vm, tower, home } = await world({
    createRuntime: async (given) => {
      const models = await options.createRuntime?.(given);

      if (!models) throw new Error('Missing fixture runtime');

      models.registerNativeProvider(antigravity);

      return models;
    },
    readGlobalSettings: () => ({ defaultProvider: 'antigravity', defaultModel: 'gemini' }),
  });

  const { key } = await tower.chats.createChat(
    { content: 'Plan it', mode: 'folder', folder: home, vm: home },
    FIXTURE_OWNER,
  );

  await eventually(async () => (await tower.vmVisors.chatInVm(key))?.vm);

  const { messages } = await settle(vm.app, key);

  expect(messages.at(-1)?.text).toContain('Fixture response');
}, 60_000);
