import { afterEach, expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { createModels } from '@earendil-works/pi-ai/models';
import { fauxAssistantMessage } from '@earendil-works/pi-ai/providers/faux';
import {
  createRegistry,
  defineExtension,
  defineTask,
  Harness,
  LiveDoc,
  MemoryStorage,
} from '@earendil-works/pi-durable';
import type { Conversation, ConversationId, TaskId } from '@earendil-works/pi-durable';

import { abortTask, startBackgroundTask } from '~/server/runtime/harness';
import { BoardDoc, ItemDoc } from '~/server/workflow/documents';

import { createFixtureModels, FIXTURE_OWNER, openFixtureApplication } from './application.fixture';
import { conversationCache, countCommits } from './commits';
import { loadConfig } from './config.fixture';

const context = BACKGROUND_CONTEXT;
const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const openHarness = async () => {
  const harness = await Harness.open(
    new MemoryStorage(),
    { models: createModels(), registry: createRegistry() },
    context,
  );

  cleanup.push(() => harness.close(context));

  const conversation = await harness.root(context);
  const commits = countCommits(harness);

  cleanup.push(async () => commits.stop());

  const note = (text: string) =>
    conversation.commit(async (tx) => {
      await tx.appendEntry(conversation.id, {
        kind: 'fixture.message',
        model: [{ role: 'user', content: text, timestamp: 0 }],
      });
    }, context);

  return { conversation, counts: commits.counts, watch: commits.watch, note };
};

it('tells every watcher of a settled commit until it stops watching', async () => {
  const { note, watch } = await openHarness();
  const heard = [0, 0];
  const stop = watch(() => heard[0]++);

  watch(() => heard[1]++);
  await note('one');
  stop();
  await note('two');
  expect(heard).toEqual([1, 2]);
});

it('goes on counting and telling the others when a watcher fails', async () => {
  const { counts, note, watch } = await openHarness();
  let told = 0;

  watch(() => {
    throw new Error('The watcher failed.');
  });
  watch(() => told++);
  await note('one');
  await note('two');
  expect(told).toBe(2);
  expect(counts.settled).toBe(2);
});

it("counts a reply's streaming text for its conversation but not as settled", async () => {
  const { conversation, counts, watch } = await openHarness();
  const { id } = conversation;
  let told = 0;

  watch(() => told++);

  await conversation.commit(async (tx) => {
    (await tx.doc(LiveDoc, id)).generation = { attempt: 1 };
  }, context);

  expect(counts).toMatchObject({ count: 1, settled: 0 });
  expect(told).toBe(0);
  expect(counts.conversations.get(id)).toBe(1);

  await conversation.commit(async (tx) => {
    (await tx.doc(LiveDoc, id)).run = { taskId: 1 as TaskId, inputs: [], turns: 0 };
  }, context);

  expect(counts).toMatchObject({ count: 2, settled: 1 });
  expect(counts.conversations.get(id)).toBe(2);
});

const idle = defineTask<null, { phase: 'idle' }, null>({
  name: 'test.idle-subagent',
  version: 1,
  initial: () => ({ phase: 'idle' }),
  phases: {
    idle: async (_task, runtime, taskContext) => {
      await runtime.commit(
        async () =>
          ({ status: 'terminal', outcome: { status: 'completed', result: null } }) as const,
        taskContext,
      );
    },
  },
  abort: abortTask,
});

it("keeps a value through its subagents' commits, and forgets them all once it leaves the board", async () => {
  const registry = createRegistry();

  registry.install(defineExtension({ name: 'test-subagents', tasks: [idle] }));

  const harness = await Harness.open(
    new MemoryStorage(),
    { models: createModels(), registry },
    context,
  );

  cleanup.push(() => harness.close(context));

  const root = await harness.root(context);
  const commits = countCommits(harness);
  const { counts } = commits;

  cleanup.push(async () => commits.stop());

  const list = (key: string, id?: ConversationId) =>
    root.commit(async (tx) => {
      const board = await tx.doc(BoardDoc, root.id);

      if (id === undefined) delete board.tickets[key];
      else board.tickets[key] = id;
    }, context);

  const note = (conversation: Conversation, id: ConversationId) =>
    conversation.commit(async (tx) => {
      await tx.appendEntry(id, { kind: 'fixture.message' });
    }, context);

  const ownerless = { ownership: { kind: 'ownerless' } } as const;
  const removed = await harness.createConversation(ownerless, context);
  const kept = await harness.createConversation(ownerless, context);

  const subagent = await removed.commit(async (tx) => {
    const task = await startBackgroundTask(tx, idle, null);

    return (await tx.createConversation({ ownership: { kind: 'task', taskId: task } })).id;
  }, context);

  const nested = await (await harness.conversation(subagent, context))!.commit(async (tx) => {
    const task = await startBackgroundTask(tx, idle, null);

    return (await tx.createConversation({ ownership: { kind: 'task', taskId: task } })).id;
  }, context);

  await list('CHAT-1', removed.id);
  await list('CHAT-2', kept.id);
  await note(removed, subagent);
  await note(removed, nested);
  await note(kept, kept.id);

  expect(counts.conversations.has(removed.id)).toBe(true);
  expect(counts.conversations.has(nested)).toBe(true);

  const reads = conversationCache<string>(counts);

  reads().set(removed.id, 'owner');
  await note(removed, nested);
  expect(reads().get(removed.id)).toBe('owner');

  await list('CHAT-1');

  for (const id of [removed.id, subagent, nested]) {
    expect(counts.conversations.has(id)).toBe(false);
    expect(counts.ownConversations.has(id)).toBe(false);
    expect(counts.settledConversations.has(id)).toBe(false);
    expect(counts.owners.has(id)).toBe(false);
  }

  expect(counts.conversations.has(kept.id)).toBe(true);
});

it('reuses a value until its conversation commits or the cache is cleared', async () => {
  const { conversation, counts, note } = await openHarness();
  const { id } = conversation;
  const reads = conversationCache<string>(counts);

  const first = reads();

  expect(first.get(id)).toBeUndefined();
  first.set(id, 'first');
  expect(reads().get(id)).toBe('first');

  await note('changed');
  expect(reads().get(id)).toBeUndefined();

  const during = reads();

  await note('during');
  during.set(id, 'during');
  expect(reads().get(id)).toBeUndefined();

  const settled = reads();

  settled.set(id, 'settled');
  expect(reads().get(id)).toBe('settled');

  const underway = reads();

  reads.clear();
  underway.set(id, 'before the clear');
  expect(reads().get(id)).toBeUndefined();
});

it('counts only what it kept up front, so anything new set after a commit is read again', async () => {
  const { conversation, counts, note } = await openHarness();
  const reads = conversationCache<string>(counts);
  const fresh = 9001 as ConversationId;
  const quiet = 9002 as ConversationId;

  reads().set(conversation.id, 'kept');

  const during = reads();

  expect(during.get(conversation.id)).toBe('kept');
  await note('during');
  during.set(fresh, 'new');

  const next = reads();

  expect(next.get(fresh)).toBeUndefined();
  expect(next.get(conversation.id)).toBeUndefined();

  next.set(quiet, 'quiet');
  expect(reads().get(quiet)).toBe('quiet');
});

it('drops what two reads in a row left alone, and shares the rest with a read under way', async () => {
  const { conversation, counts } = await openHarness();
  const reads = conversationCache<string>(counts);

  reads().set(conversation.id, 'kept');

  const first = reads();
  const second = reads();

  expect(second.get(conversation.id)).toBe('kept');
  expect(first.get(conversation.id)).toBe('kept');
  reads();
  reads();
  expect(reads().get(conversation.id)).toBeUndefined();
});

it('shows a change to one ticket on the next dashboard read and keeps the others', async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-commits-'));
  const { options, faux } = createFixtureModels();

  faux.setResponses([fauxAssistantMessage('One.'), fauxAssistantMessage('Two.')]);

  const app = await openFixtureApplication({
    config: { ...loadConfig({ JIRA_WORKSPACE: root }), database: join(root, 'state.sqlite') },
    storage: new MemoryStorage(),
    modelOptions: options,
  });

  cleanup.push(async () => {
    await app.close();
    await rm(root, { recursive: true, force: true });
  });

  const chats = [
    await app.chats.createChat({ content: 'First chat', mode: 'folder' }, FIXTURE_OWNER),
    await app.chats.createChat({ content: 'Second chat', mode: 'folder' }, FIXTURE_OWNER),
  ];

  for (const chat of chats) {
    const conversation = await app.harness.conversation(
      await app.conversations.conversationId(chat.key),
      context,
    );

    await conversation?.waitForIdle(context);
  }

  const before = await app.dashboard();
  const [first, second] = chats;

  if (!first || !second) throw new Error('Both chats should exist.');

  const id = await app.conversations.conversationId(first.key);

  await app.harness.commit(async (tx) => {
    const doc = await tx.doc(ItemDoc, id);

    if (doc.item) doc.item.summary = 'Renamed chat';
  }, context);

  const after = await app.dashboard();

  const find = (dashboard: typeof before, key: string) =>
    dashboard.chats?.find((chat) => chat.key === key);

  expect(find(before, first.key)?.summary).not.toBe('Renamed chat');
  expect(find(after, first.key)?.summary).toBe('Renamed chat');
  expect(find(after, second.key)).toEqual(find(before, second.key));
});
