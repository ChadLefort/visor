import { afterEach, expect, mock, test } from 'bun:test';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { createModels } from '@earendil-works/pi-ai/models';
import {
  createRegistry,
  defineExtension,
  Harness,
  MemoryStorage,
} from '@earendil-works/pi-durable';
import type { ToolExecutionApi } from '@earendil-works/pi-durable';
import type { CronInput } from '@visor/shared/crons/crons';

import type { AutomaticRunGate } from '~/server/automation/gate';
import { ItemDoc, ParentDoc } from '~/server/workflow/documents';
import { AgentsDoc } from '~/server/workflow/subagents/documents';

import { createCronActions } from './actions';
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
    conversationId: child ? 'child' : 'parent',
    snapshot: async (doc: unknown, id: string) => {
      if (doc === ParentDoc && id === 'child') return { owner: 'parent' };

      if (doc === ItemDoc && id === 'parent') return { item: { kind: 'chat', sandboxed } };

      return undefined;
    },
  }) as unknown as ToolExecutionApi;

const fixture = async (gate: AutomaticRunGate = async () => undefined) => {
  const startChat = mock<StartCronChat>(async () => ({ status: 'started' }));

  const task = createCronTask({
    startChat,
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
    harness: () => harness,
    root: () => root,
    task,
    startChat,
    owner,
    context,
    now: Date.now,
    chatState: async () => undefined,
    gate,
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

test('sandboxed callers and subagents cannot enable or run an unsandboxed cron', async () => {
  const { actions, startChat, tool } = await fixture();
  const cron = await actions.createCron(draft);

  for (const child of [false, true]) {
    const api = apiFor(true, child);

    await expect(
      tool('save').execute({ id: cron.id, enabled: true }, api, context),
    ).rejects.toThrow('unsandboxed cron');
    await expect(tool('run').execute({ id: cron.id }, api, context)).rejects.toThrow(
      'unsandboxed cron',
    );
  }

  expect(await actions.listCrons()).toEqual([cron]);
  expect(startChat).not.toHaveBeenCalled();
});

test('linked private context cannot be created, edited, enabled or run by a sandboxed caller', async () => {
  const { actions, startChat, tool } = await fixture();

  for (const references of [
    { todoIds: ['todo-private'] },
    { eventIds: ['event-private'] },
    { conversationKeys: ['chat-private'] },
  ]) {
    for (const sandboxed of [false, true]) {
      const cron = await actions.createCron({ ...draft, context: references, sandboxed });
      const api = apiFor(true, sandboxed);

      await expect(
        tool('save').execute({ ...draft, context: references }, api, context),
      ).rejects.toThrow("save doesn't take `context`.");
      await expect(
        tool('save').execute({ id: cron.id, name: 'Changed' }, api, context),
      ).rejects.toThrow('linked private context');
      await expect(
        tool('save').execute({ id: cron.id, enabled: false, prompt: 'Changed' }, api, context),
      ).rejects.toThrow('linked private context');
      await expect(
        tool('save').execute({ id: cron.id, enabled: true }, api, context),
      ).rejects.toThrow('linked private context');
      await expect(tool('run').execute({ id: cron.id }, api, context)).rejects.toThrow(
        'linked private context',
      );
      await expect(
        actions.editCron(
          cron.id,
          { ...draft, sandboxed: true, revision: cron.revision },
          { sandboxed: true },
        ),
      ).rejects.toThrow('linked private context');
      expect(await actions.listCrons()).toEqual([cron]);

      await tool('save').execute({ id: cron.id, enabled: false }, api, context);
      expect((await actions.listCrons())[0]?.enabled).toBe(false);
      await expect(tool('delete').execute({ id: cron.id }, api, context)).rejects.toThrow(
        'can delete only sandboxed crons',
      );
      await actions.deleteCron(cron.id);
      expect(await actions.listCrons()).toEqual([]);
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

test('sandboxed callers can still create and run sandboxed crons without linked context', async () => {
  const { actions, startChat, tool } = await fixture();
  const api = apiFor(true);

  await tool('save').execute(draft, api, context);

  const [cron] = await actions.listCrons();

  if (!cron) throw new Error('Missing fixture cron.');

  expect(cron.sandboxed).toBe(true);
  await tool('save').execute({ id: cron.id, enabled: true }, api, context);
  await tool('run').execute({ id: cron.id }, api, context);
  expect(startChat).toHaveBeenCalledTimes(1);

  const unconfined = await actions.createCron(draft);

  await tool('save').execute({ id: unconfined.id, name: 'Confined', enabled: false }, api, context);
  expect((await actions.listCrons()).find((item) => item.id === unconfined.id)?.sandboxed).toBe(
    true,
  );

  const owners = await actions.createCron(draft);

  await expect(tool('delete').execute({ id: owners.id }, api, context)).rejects.toThrow(
    'can delete only sandboxed crons',
  );
  await tool('delete').execute({ id: cron.id }, api, context);
  expect((await actions.listCrons()).map((item) => item.id)).toEqual([unconfined.id, owners.id]);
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

test('activation checks the current cron even when context changes after the tool reads it', async () => {
  const { actions, startChat, tool } = await fixture();
  const cron = await actions.createCron({ ...draft, sandboxed: true });

  const raced = {
    ...actions,
    listCrons: async () => {
      const previous = await actions.listCrons();

      await actions.editCron(cron.id, {
        ...draft,
        sandboxed: true,
        context: { todoIds: ['todo-private'] },
        revision: cron.revision,
      });

      return previous;
    },
  };

  await expect(
    tool('save', raced).execute({ id: cron.id, enabled: true }, apiFor(true), context),
  ).rejects.toThrow('linked private context');
  expect((await actions.listCrons())[0]).toMatchObject({
    enabled: false,
    context: { todoIds: ['todo-private'] },
  });
  expect(startChat).not.toHaveBeenCalled();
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
