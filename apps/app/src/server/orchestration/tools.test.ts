import { expect, test } from 'bun:test';
import { tmpdir } from 'node:os';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { ToolExecutionApi } from '@earendil-works/pi-durable';
import { DEFAULT_WORKFLOW } from '@visor/shared/workflow/workflow-config';

import { ItemDoc } from '~/server/workflow/documents';

import { SplitDoc } from './documents';
import { createExecWatchTask } from './exec';
import type { MoveDependencies } from './move';
import { createRunTools } from './tools';

const apiFor = (item: Record<string, unknown>) =>
  ({
    conversationId: 'chat',
    snapshot: async (doc: unknown) => (doc === ItemDoc ? { item } : undefined),
    commit: async (change: (tx: unknown) => unknown) => change({ doc: async () => ({ item }) }),
  }) as unknown as ToolExecutionApi;

const toolsOf = (dependencies: MoveDependencies) =>
  createRunTools({
    runs: dependencies,
    exec: {
      peers: dependencies.peers,
      temp: tmpdir(),
      task: createExecWatchTask({
        peers: dependencies.peers,
        newsOf: async () => ({
          settling: false,
          within: (ms) => ms,
          changed: async () => undefined,
        }),
      }),
    },
  });

const run = (
  dependencies: MoveDependencies,
  args: Record<string, unknown>,
  api: ToolExecutionApi,
) => toolsOf(dependencies).linked.execute(args as never, api, BACKGROUND_CONTEXT);

const namedBy =
  (other: (name: string) => { url: string; name: string } | undefined) => (name: string) => {
    const found = other(name);

    if (!found) throw new Error(`No linked instance or VM is called ${name}.`);

    return found;
  };

const propose = (item: Record<string, unknown>, part: Record<string, unknown> = {}) => {
  const other = (name: string) =>
    ['Mac', 'https://mac.example.test'].includes(name)
      ? { url: 'https://mac.example.test', name: 'Mac' }
      : undefined;

  const dependencies = {
    readSettings: async () => ({ workflow: DEFAULT_WORKFLOW, orchestrator: true }),
    projectDirectories: async () => [],
    checkModel: async () => undefined,
    peers: {
      other,
      named: namedBy(other),
      identity: async () => undefined,
    },
    engine: () => {
      throw new Error('Nothing may take on stages.');
    },
  } as unknown as MoveDependencies;

  return run(
    dependencies,
    { action: 'start', parts: [{ title: 'One part', brief: 'Do it.', ...part }] },
    apiFor({ key: 'chat-1', kind: 'chat', ...item }),
  );
};

test("a run, a sandboxed conversation or a read-only review can't propose a split", async () => {
  await expect(propose({ runOf: { key: 'PROJ-1', summary: 'Split' } })).rejects.toThrow(
    "A run, or a chat Visor started, can't split its work.",
  );
  await expect(propose({ origin: 'agent' })).rejects.toThrow("can't split its work");
  await expect(propose({ sandboxed: true })).rejects.toThrow(
    "A sandboxed conversation can't split its work",
  );

  await expect(propose({ origin: 'memory', readOnly: ['/fixture/site'] })).rejects.toThrow(
    "A memory review only reads, so it can't split its work.",
  );
});

test('a part for another instance names a linked one, in a repository it can find', async () => {
  await expect(propose({}, { instance: 'Studio' })).rejects.toThrow(
    'No linked instance or VM is called Studio.',
  );
  await expect(propose({ sourceRepo: '/fixture/site' }, { instance: 'Mac' })).rejects.toThrow(
    '/fixture/site has no origin remote',
  );
});

test('a part that follows no workflow here is refused a stage to stop after, not started without it', async () => {
  const chat = propose({ repository: '/repo' }, { chat: true, stopsAfter: 'implement' });

  await expect(chat).rejects.toThrow('"One part" can\'t take `stopsAfter`');
});

test('a command runs only on another linked instance, and not from a sandbox', async () => {
  const other = (name: string) =>
    name === 'Mac' ? { url: 'https://mac.example.test', name } : undefined;

  const peers = {
    other,
    named: namedBy(other),
    identity: async () => undefined,
  };

  const exec = (item: Record<string, unknown>, instance: string) =>
    run(
      { peers } as unknown as MoveDependencies,
      { action: 'exec', instance, command: 'bun test' },
      apiFor({ key: 'chat-1', kind: 'chat', sourceRepo: '/fixture/site', ...item }),
    );

  await expect(exec({}, 'Studio')).rejects.toThrow('No linked instance or VM is called Studio.');
  await expect(exec({ sandboxed: true }, 'Mac')).rejects.toThrow(
    "A sandboxed conversation can't run commands on another instance.",
  );
  await expect(exec({}, 'Mac')).rejects.toThrow('/fixture/site has no origin remote');
});

test('a run moves only once the owner has written since the split started', async () => {
  await expect(
    run(
      {} as MoveDependencies,
      { action: 'move', run: 'API part', instance: 'Mac' },
      apiFor({ key: 'PROJ-1', kind: 'coding' }),
    ),
  ).rejects.toThrow(
    "Only the owner moves a run, and they haven't written since the split started.",
  );
});

test('a move that names no instance brings the run back here', async () => {
  const self = { url: 'https://tower.example.test', name: 'Tower' };
  const runs = [{ key: 'chat-2', line: 'api', title: 'API part', state: 'working' }];

  await expect(
    run(
      {
        self: () => self,
        engine: () => ({ conversationFor: async () => ({ id: 'here' }) }),
        harness: () => ({
          snapshot: async (doc: unknown) =>
            doc === SplitDoc ? { runs, used: [] } : { item: { key: 'chat-1', kind: 'chat' } },
        }),
      } as unknown as MoveDependencies,
      { action: 'move', run: 'API part' },
      apiFor({ key: 'chat-1', kind: 'chat', words: [{ id: 'sent-1', at: 1, from: 'owner' }] }),
    ),
  ).rejects.toThrow('"API part" already runs on Tower.');
});

test('a run carries on only once the owner has written since its runs started', async () => {
  await expect(
    run(
      {} as MoveDependencies,
      { action: 'continue', run: 'API part', stage: 'publish' },
      apiFor({ key: 'chat-1', kind: 'chat' }),
    ),
  ).rejects.toThrow("Only the owner carries a run on, and they haven't written since");
});

test("an action refuses what it doesn't take and asks for what it needs", async () => {
  const api = apiFor({ key: 'chat-1', kind: 'chat' });

  await expect(
    run({} as MoveDependencies, { action: 'stop', run: 'API part', stage: 'publish' }, api),
  ).rejects.toThrow("stop doesn't take `stage`.");
  await expect(
    run({} as MoveDependencies, { action: 'message', run: 'API part' }, api),
  ).rejects.toThrow('message needs `message`.');
});

test('only a linked Visor offers another instance', () => {
  const { local, linked } = toolsOf({} as MoveDependencies);

  expect(JSON.stringify([linked.description, linked.parameters])).toMatch(/instance/u);
  expect(JSON.stringify([local.description, local.parameters])).not.toMatch(/instance|exec|move/u);
});
