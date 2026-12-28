import { afterEach, expect, mock, test } from 'bun:test';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { createModels } from '@earendil-works/pi-ai/models';
import {
  createRegistry,
  defineExtension,
  Harness,
  MemoryStorage,
} from '@earendil-works/pi-durable';
import type { PromptInput, ToolExecutionApi } from '@earendil-works/pi-durable';
import type { CronInput } from '@visor/shared/crons/crons';

import type { AutomaticRunGate } from '~/server/automation/gate';
import { requireModelForVm } from '~/server/vm-models/offers';
import { ItemDoc, ParentDoc } from '~/server/workflow/documents';
import { AgentsDoc } from '~/server/workflow/subagents/documents';

import { createCronActions } from './actions';
import type { ChatState } from './documents';
import { createCronTask } from './task';
import type { StartCronChat } from './task';
import { createCronToolsExtension } from './tools';

const cleanup: (() => Promise<void>)[] = [];
const context = BACKGROUND_CONTEXT;
const owner = { id: 'owner', username: 'owner', name: 'Owner' };

const draft: CronInput = {
  name: 'Fixture cron',
  prompt: 'Summarize the notes.',
  schedule: { kind: 'interval', every: 1, unit: 'hours' },
  timeZone: 'UTC',
  enabled: false,
};

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const apiFor = (sandboxed: boolean, child = false) =>
  ({
    commit: async (change: (tx: unknown) => unknown) => change({ doc: async () => ({}) }),
    conversationId: child ? 'child' : 'parent',
    snapshot: async (doc: unknown, id: string) => {
      if (doc === ParentDoc && id === 'child') return { owner: 'parent' };

      if (doc === ItemDoc && id === 'parent') return { item: { kind: 'chat', sandboxed } };

      return undefined;
    },
  }) as unknown as ToolExecutionApi;

const fixture = async (
  gate: AutomaticRunGate = async () => undefined,
  chatState: ChatState = async () => undefined,
) => {
  const startChat = mock<StartCronChat>(async () => ({ status: 'started' }));

  const task = createCronTask({
    startChat,
    dropChat: async () => undefined,
    gate: async () => undefined,
    chatState: async () => undefined,
  });

  const registry = createRegistry();

  registry.install(defineExtension({ name: 'fixture.crons', tasks: [task] }));

  const harness = await Harness.open(
    new MemoryStorage(),
    { registry, models: createModels() },
    context,
  );

  const root = await harness.root(context);

  cleanup.push(() => harness.close(context));

  const actions = createCronActions({
    requireModelForVm: (model) =>
      requireModelForVm({ whenLoaded: async () => {}, fromPackage: () => false }, model),
    harness: () => harness,
    root: () => root,
    task,
    startChat,
    owner,
    context,
    now: Date.now,
    chatState,
    gate,
    scripts: { list: async () => ['bench.sh', 'other.sh'] },
  });

  const tool = (action: string, crons = actions) => {
    const found = createCronToolsExtension(crons).tools?.find((item) => item.name === 'cron');

    if (!found) throw new Error('Missing the cron tool.');

    return {
      execute: (args: Record<string, unknown>, api: ToolExecutionApi, at: typeof context) =>
        found.execute({ action, ...args }, api, at),
    };
  };

  return { actions, startChat, tool };
};

test('a sandboxed conversation and its subagents can only list crons and turn them off', async () => {
  const { actions, startChat, tool } = await fixture();

  for (const child of [false, true]) {
    const api = apiFor(true, child);

    for (const inVm of [false, true]) {
      const cron = await actions.createCron({ ...draft, inVm });

      for (const [action, args] of [
        ['save', draft],
        ['save', { id: cron.id, name: 'Changed' }],
        ['save', { id: cron.id, enabled: false, prompt: 'Changed' }],
        ['save', { id: cron.id, enabled: true }],
        ['run', { id: cron.id }],
        ['delete', { id: cron.id }],
      ] as const) {
        await expect(tool(action).execute(args, api, context)).rejects.toThrow(
          'can only list crons and turn them off',
        );
      }

      expect(await actions.listCrons()).toEqual([cron]);

      await actions.setCronEnabled(cron.id, { enabled: true });
      await tool('save').execute({ id: cron.id, enabled: false }, api, context);
      expect((await actions.listCrons())[0]?.enabled).toBe(false);
      await actions.deleteCron(cron.id);
    }
  }

  expect(startChat).not.toHaveBeenCalled();
});

test('a run asked for by a chat nobody started is held like any automatic run', async () => {
  const { actions, startChat, tool } = await fixture(async () => 'Automatic runs are paused.');
  const cron = await actions.createCron(draft);

  const from = (item: Record<string, unknown> = {}) =>
    ({
      conversationId: 'parent',
      snapshot: async (doc: unknown) =>
        doc === ItemDoc ? { item: { kind: 'chat', ...item } } : undefined,
    }) as unknown as ToolExecutionApi;

  for (const item of [
    { origin: 'cron' },
    { origin: 'heartbeat' },
    { origin: 'agent', unattended: true },
  ]) {
    await expect(tool('run').execute({ id: cron.id }, from(item), context)).rejects.toThrow(
      'Automatic runs are paused.',
    );
  }

  expect(startChat).not.toHaveBeenCalled();

  await tool('run').execute({ id: cron.id }, from(), context);
  await tool('run').execute({ id: cron.id }, from({ origin: 'agent' }), context);
  await actions.runCron(cron.id);
  expect(startChat).toHaveBeenCalledTimes(3);
});

test('ordinary owner actions and unsandboxed tools retain access to linked schedules', async () => {
  const { actions, startChat, tool } = await fixture();

  const cron = await actions.createCron({
    ...draft,
    context: { eventIds: ['event-owner'] },
    enabled: true,
  });

  const api = apiFor(false);

  await tool('save').execute({ id: cron.id, name: 'Owner edit' }, api, context);
  await tool('run').execute({ id: cron.id }, api, context);
  await actions.setCronEnabled(cron.id, { enabled: false });
  await actions.setCronEnabled(cron.id, { enabled: true });

  const current = (await actions.listCrons())[0];

  expect(current).toMatchObject({ name: 'Owner edit', enabled: true, context: cron.context });
  expect(startChat).toHaveBeenCalledTimes(1);
});

test("a cron keeps whether its prompt is the owner's, through edits that leave the prompt alone", async () => {
  const { actions, startChat, tool } = await fixture();

  const from = (asked?: true) => {
    const item = { kind: 'chat', words: asked && [{ id: 'sent-1', at: 1, from: 'owner' }] };

    return {
      conversationId: 'parent',
      snapshot: async (doc: unknown) => (doc === ItemDoc ? { item } : undefined),
      commit: async (change: (tx: unknown) => unknown) => change({ doc: async () => ({ item }) }),
    } as unknown as ToolExecutionApi;
  };

  const unasked = async (id: string) => {
    await actions.runCron(id);

    return startChat.mock.lastCall?.[0].unaskedPrompt;
  };

  const saves = async (args: object, api: ToolExecutionApi) => {
    await tool('save').execute({ ...draft, ...args }, api, context);

    return (await actions.listCrons()).at(-1)?.id ?? '';
  };

  expect(await unasked((await actions.createCron(draft)).id)).toBeUndefined();
  expect(await unasked(await saves({ name: 'Asked for' }, from(true)))).toBeUndefined();

  const id = await saves({ name: 'Its own idea' }, from());

  expect(await unasked(id)).toBe(true);
  await tool('save').execute({ id, name: 'Renamed' }, from(true), context);
  expect(await unasked(id)).toBe(true);
  await tool('save').execute({ id, prompt: 'What the owner asked.' }, from(true), context);
  expect(await unasked(id)).toBeUndefined();
  await tool('save').execute({ id, prompt: 'Something else.' }, from(), context);
  expect(await unasked(id)).toBe(true);
});

test('moving a cron into a VM starts a new chat, and an app that never heard of VMs keeps it there', async () => {
  const { actions, startChat } = await fixture(undefined, async () => 'open');
  const asked = { ...draft, reuseChat: 'today' as const };
  const cron = await actions.createCron(asked);
  const ran = async () => (await actions.runCron(cron.id)).runs[0]?.chat;
  const first = await ran();

  expect(await ran()).toBe(first);

  const moved = await actions.editCron(cron.id, { ...asked, inVm: true, revision: 0 });
  const second = await ran();

  expect(second).not.toBe(first);
  expect(
    await actions.editCron(cron.id, { ...asked, name: 'Renamed', revision: moved.revision }),
  ).toMatchObject({ name: 'Renamed', inVm: true });
  expect(await ran()).toBe(second);
  expect(startChat.mock.lastCall?.[0]).toMatchObject({ inVm: true });
});

test('a cron in a VM can’t be saved with a model VMs don’t run', async () => {
  const { actions } = await fixture();
  const model = { provider: 'antigravity', modelId: 'gemini-4', thinkingLevel: 'high' as const };
  const here = await actions.createCron({ ...draft, model });

  await expect(actions.createCron({ ...draft, model, inVm: true })).rejects.toThrow(
    'isn’t available in VMs yet',
  );
  await expect(
    actions.editCron(here.id, { ...draft, model, inVm: true, revision: here.revision }),
  ).rejects.toThrow('isn’t available in VMs yet');
  expect(await actions.listCrons()).toEqual([here]);
});

test('clearing a script forgets that its output was hidden', async () => {
  const { actions, tool } = await fixture();
  const cron = await actions.createCron({ ...draft, script: 'bench.sh', hideScriptOutput: true });
  const save = tool('save');

  await save.execute({ id: cron.id, name: 'Renamed' }, apiFor(false), context);
  expect((await actions.listCrons())[0]?.hideScriptOutput).toBe(true);
  await save.execute({ id: cron.id, script: null }, apiFor(false), context);
  await save.execute({ id: cron.id, script: 'other.sh' }, apiFor(false), context);
  expect((await actions.listCrons())[0]).not.toHaveProperty('hideScriptOutput');
});

test('cron tools save, list, retain, change and clear a script time limit', async () => {
  const { actions, tool } = await fixture();
  const api = apiFor(false);
  const save = tool('save');

  await save.execute({ ...draft, script: 'bench.sh', scriptTimeoutMinutes: 15 }, api, context);

  const [cron] = await actions.listCrons();

  if (!cron) throw new Error('Missing fixture cron.');

  expect(cron.scriptTimeoutMinutes).toBe(15);
  expect(JSON.stringify(await tool('list').execute({}, api, context))).toContain(
    'script time limit: 15 minutes',
  );

  await save.execute({ id: cron.id, name: 'Renamed' }, api, context);
  expect((await actions.listCrons())[0]?.scriptTimeoutMinutes).toBe(15);
  await save.execute({ id: cron.id, scriptTimeoutMinutes: 1 }, api, context);
  expect((await actions.listCrons())[0]?.scriptTimeoutMinutes).toBe(1);
  await expect(
    save.execute({ id: cron.id, scriptTimeoutMinutes: 61 }, api, context),
  ).rejects.toThrow();
  await save.execute({ id: cron.id, scriptTimeoutMinutes: null }, api, context);
  expect((await actions.listCrons())[0]).not.toHaveProperty('scriptTimeoutMinutes');
  expect(JSON.stringify(await tool('list').execute({}, api, context))).toContain(
    'script time limit: 5 minutes',
  );

  await save.execute({ id: cron.id, scriptTimeoutMinutes: 15 }, api, context);

  const current = (await actions.listCrons())[0];

  if (!current) throw new Error('Missing fixture cron.');

  await actions.editCron(cron.id, { ...draft, revision: current.revision });
  expect((await actions.listCrons())[0]).not.toHaveProperty('scriptTimeoutMinutes');
});

test('saving sets where runs go, keeps it through other edits and null resets it', async () => {
  const { actions, tool } = await fixture();
  const api = apiFor(false);
  const save = (args: Record<string, unknown>) => tool('save').execute(args, api, context);

  await save({ ...draft, reuseChat: 'today' });

  const [cron] = await actions.listCrons();

  expect(cron?.reuseChat).toBe('today');
  await save({ id: cron?.id, name: 'Renamed' });
  expect((await actions.listCrons())[0]?.reuseChat).toBe('today');
  await save({ id: cron?.id, reuseChat: 'unresolved' });
  expect((await actions.listCrons())[0]?.reuseChat).toBe('unresolved');
  await save({ id: cron?.id, reuseChat: null });
  expect((await actions.listCrons())[0]).not.toHaveProperty('reuseChat');
});

test('each action takes only its own fields and names the one it misses', async () => {
  const { tool } = await fixture();
  const api = apiFor(false);

  await expect(tool('run').execute({}, api, context)).rejects.toThrow('run needs `id`.');
  await expect(tool('list').execute({ id: 'cron-1' }, api, context)).rejects.toThrow(
    "list doesn't take `id`.",
  );
  await expect(tool('delete').execute({ id: 'cron-1', name: 'x' }, api, context)).rejects.toThrow(
    "delete doesn't take `name`.",
  );
});

test("a council's member keeps no crons, even one whose stored list names only the old tools", async () => {
  const { actions, tool } = await fixture();
  const cron = await actions.createCron(draft);
  const member = apiFor(false, true);

  const api = {
    ...member,
    snapshot: async (doc: unknown, id: string) =>
      doc === AgentsDoc && id === 'parent'
        ? { agents: { 'agent-1': { conversationId: 'child', council: 'run-1' } } }
        : member.snapshot(doc as never, id as never, context),
  } as unknown as ToolExecutionApi;

  for (const [action, args] of [
    ['list', {}],
    ['run', { id: cron.id }],
    ['save', { id: cron.id, enabled: true }],
  ] as const) {
    await expect(tool(action).execute(args, api, context)).rejects.toThrow("council's members");
  }

  await tool('list').execute({}, member, context);
});

test('a cron says whether its clean runs reach the owner, and saving can change that', async () => {
  const { actions, tool } = await fixture();
  const api = apiFor(false);

  const save = async (args: Record<string, unknown>) =>
    JSON.stringify(await tool('save').execute(args, api, context));

  expect(await save(draft)).toContain('clean runs: archived, no notification');

  const [cron] = await actions.listCrons();

  expect(await save({ id: cron?.id, keepFinishedRuns: true })).toContain(
    'clean runs: stay in the list and notify the owner',
  );
  expect((await actions.listCrons())[0]?.keepFinishedRuns).toBe(true);
});

test('a cron that could never run is refused with the reason', async () => {
  const { actions, tool } = await fixture();

  const save = (args: Record<string, unknown>) =>
    tool('save').execute({ ...draft, ...args }, apiFor(false), context);

  await expect(save({ schedule: { kind: 'weekly', days: [], times: ['09:00'] } })).rejects.toThrow(
    'Pick at least one day.',
  );
  await expect(save({ timeZone: 'Chicago' })).rejects.toThrow('America/Chicago');
  await expect(save({ script: 'missing.sh' })).rejects.toThrow(
    'The scripts are bench.sh, other.sh.',
  );
  await expect(save({ prompt: undefined })).rejects.toThrow('save needs `prompt`.');
  expect(await actions.listCrons()).toEqual([]);
});

test("a chat hears the names of the owner's crons, so it knows which one they mean", async () => {
  const { actions } = await fixture();

  const [section] = createCronToolsExtension(actions).sections ?? [];

  const input = {
    conversationId: 'parent',
    read: apiFor(false),
    agent: { tools: [] },
  } as unknown as PromptInput;

  expect(await section?.render(input, context)).not.toContain('They have these');
  await actions.createCron({ ...draft, name: 'Morning word' });
  expect(await section?.render(input, context)).toContain('They have these: "Morning word".');
});
