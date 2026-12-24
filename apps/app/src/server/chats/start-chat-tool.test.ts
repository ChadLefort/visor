import { afterEach, expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai/providers/faux';
import { TOOL_NAMES } from '@visor/shared/tools/tool-catalog';

import type { Application } from '~/server/runtime/application';
import {
  createFixtureModels,
  FIXTURE_OWNER,
  openFixtureApplication,
  seedProjects,
} from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';
import { offeredIn, parametersOf } from '~/server/runtime/model-request.fixture';
import { BoardDoc, ItemDoc, requireItem } from '~/server/workflow/documents';
import type { StoredItem } from '~/server/workflow/documents';

import { inheritedBy, limitsOf } from './start-chat-tool';

const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

type Transcript = { messages: { role: string; content: unknown }[] };

const said = (message: Transcript['messages'][number] | undefined) => {
  const content = message?.content;

  if (typeof content === 'string') return content;

  return Array.isArray(content)
    ? content
        .flatMap((block: { type?: string; text?: string }) =>
          block.type === 'text' && block.text ? [block.text] : [],
        )
        .join('\n')
    : '';
};

const BRIEF = 'Find why the checkout test is flaky.';

const call = (name: string, input: Parameters<typeof fauxToolCall>[1]) =>
  fauxAssistantMessage(fauxToolCall(name, input), { stopReason: 'toolUse' });

const openApp = async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-start-chat-'));
  const { options, faux } = createFixtureModels();
  const replies: string[] = [];

  await mkdir(join(root, '.git'));

  faux.setResponses(
    Array.from({ length: 30 }, () => (transcript: Transcript) => {
      const first = said(transcript.messages.find((message) => message.role === 'user'));
      const last = transcript.messages.findLast((message) => message.role !== 'system');
      const results = transcript.messages.filter((message) => message.role === 'toolResult');

      if (last?.role === 'toolResult') replies.push(said(last));

      if (first.startsWith(BRIEF)) {
        if (results.length === 0) return call('bash', { command: 'gh pr merge 12' });

        if (results.length === 1) {
          return call('hand_off', { action: 'chat', prompt: 'And another.' });
        }

        if (results.length === 2) return call('write', { path: 'notes.txt', content: 'Too soon.' });

        return fauxAssistantMessage('Done.');
      }

      return said(last).includes('Split it off.')
        ? call('hand_off', { action: 'chat', prompt: BRIEF })
        : fauxAssistantMessage('Waiting.');
    }),
  );

  const config = {
    ...loadConfig({}),
    jiraProjects: { PROJ: [root] },
    database: join(root, 'state.sqlite'),
  };

  const app = await openFixtureApplication({ config, modelOptions: options });

  cleanup.push(async () => {
    await app.close();
    await rm(root, { recursive: true, force: true });
  });

  await app.jira.createTicket({
    key: 'PROJ-1',
    summary: 'Ticket PROJ-1',
    description: 'Fix checkout.',
  });

  return { app, replies, root };
};

const conversationOf = async (app: Application, key: string) => {
  const id = (await app.harness.snapshot(BoardDoc, app.root.id, BACKGROUND_CONTEXT))?.tickets[key];
  const conversation = id && (await app.harness.conversation(id, BACKGROUND_CONTEXT));

  if (!conversation) throw new Error(`Missing ${key}.`);

  return conversation;
};

const splitOff = async (app: Application) => {
  await app.conversations.message('PROJ-1', 'Split it off.', 'followUp', `request-${Date.now()}`);
  await (await conversationOf(app, 'PROJ-1')).waitForIdle(BACKGROUND_CONTEXT);
};

test('a ticket in a read-only stage cannot split work into a chat', async () => {
  const { app, replies } = await openApp();

  await (await conversationOf(app, 'PROJ-1')).waitForIdle(BACKGROUND_CONTEXT);
  await splitOff(app);

  expect(replies.at(-1)).toContain('Research is read-only');
  expect((await app.dashboard()).chats ?? []).toEqual([]);
});

test('a memory review starts no chat, which would work in the project without its limits', async () => {
  const { app, replies } = await openApp();
  const ticket = await conversationOf(app, 'PROJ-1');

  await ticket.waitForIdle(BACKGROUND_CONTEXT);
  await ticket.commit(async (tx) => {
    Object.assign(await requireItem(tx, ticket.id), { stage: 'implement', readOnly: [] });
  }, BACKGROUND_CONTEXT);
  await splitOff(app);

  expect(replies.at(-1)).toContain('A memory review only reads, so it cannot start chats.');
  expect((await app.dashboard()).chats ?? []).toEqual([]);
});

test("a ticket's split-off chat works in a worktree under the ticket's rules, and can't split further", async () => {
  const { app, replies } = await openApp();
  const ticket = await conversationOf(app, 'PROJ-1');

  await ticket.waitForIdle(BACKGROUND_CONTEXT);
  await ticket.commit(async (tx) => {
    // As a cron's chat would be, so what it starts is an automatic run's work too.
    Object.assign(await requireItem(tx, ticket.id), { stage: 'implement', origin: 'cron' });
  }, BACKGROUND_CONTEXT);
  await splitOff(app);

  const [chat] = (await app.dashboard()).chats ?? [];

  await (await conversationOf(app, chat?.key ?? '')).waitForIdle(BACKGROUND_CONTEXT);
  expect(replies).toHaveLength(4);

  expect(chat).toMatchObject({
    origin: 'agent',
    summary: BRIEF,
    workspaceMode: 'worktree',
    linkedTicket: { key: 'PROJ-1', summary: 'Ticket PROJ-1' },
  });
  expect(chat).not.toHaveProperty('guarded');

  const id = (await conversationOf(app, chat?.key ?? '')).id;

  expect((await app.harness.snapshot(ItemDoc, id, BACKGROUND_CONTEXT))?.item).toMatchObject({
    guarded: true,
    unattended: true,
  });
  expect(replies[0]).toContain(`Started the chat "${BRIEF}"`);
  expect(replies[1]).toContain('never merged');
  expect(replies[2]).toContain('A chat Visor started cannot start more');
  expect(replies[3]).toContain('Call prepare_workspace first');
});

const startedFrom = async (app: Application, key: string, parent: Partial<StoredItem>) => {
  const conversation = await conversationOf(app, key);

  await conversation.waitForIdle(BACKGROUND_CONTEXT);
  await conversation.commit(async (tx) => {
    Object.assign(await requireItem(tx, conversation.id), { guarded: true, ...parent });
  }, BACKGROUND_CONTEXT);
  await app.conversations.message(key, 'Split it off.', 'followUp', `split-${key}`);
  await conversation.waitForIdle(BACKGROUND_CONTEXT);

  const chat = (await app.dashboard()).chats?.find(({ origin }) => origin === 'agent');
  const started = await conversationOf(app, chat?.key ?? '');

  await started.waitForIdle(BACKGROUND_CONTEXT);

  return (await app.harness.snapshot(ItemDoc, started.id, BACKGROUND_CONTEXT))?.item;
};

test.each([
  { name: 'its own VM', shares: () => undefined, holds: false },
  { name: 'a VM that holds the project', shares: (root: string) => root, holds: true },
  { name: "a VM that can't see the project", shares: () => '/elsewhere', holds: false },
])('a chat split off from a ticket in $name runs in a VM too', async ({ shares, holds }) => {
  const { app, replies, root } = await openApp();
  const vm = shares(root);

  const started = await startedFrom(app, 'PROJ-1', {
    stage: 'implement',
    workspaceRuntime: 'vm',
    ...(vm ? { vm } : {}),
  });

  expect(started).toMatchObject({ workspaceMode: 'worktree', workspaceRuntime: 'vm' });
  expect(started?.vm).toBe(holds ? root : undefined);
  expect(replies[0]?.includes('gets its own VM')).toBe(!holds);
});

test.each([
  { where: 'its own VM', shared: false, mode: 'worktree' },
  { where: "the project's shared VM", shared: true, mode: 'folder' },
] as const)(
  'a chat started from a chat in $where works in a $mode, never on the computer',
  async ({ shared, mode }) => {
    const { app, root } = await openApp();

    await seedProjects(app, [root]);

    const { key } = await app.chats.createChat(
      { content: 'Hello', folder: root, mode: 'folder' },
      FIXTURE_OWNER,
    );

    await app.workspaces.setWorkspaceRuntime(key, 'vm', shared ? root : undefined);

    const started = await startedFrom(app, key, {});

    expect(started).toMatchObject({ workspaceMode: mode, workspaceRuntime: 'vm' });
    expect(started?.vm).toBe(shared ? root : undefined);
  },
);

test('a VM here is no part of what a linked instance is told', () => {
  const item = { kind: 'chat', workspaceRuntime: 'vm', vm: '/projects' } as StoredItem;

  expect(limitsOf(item)).toEqual({});
  expect(inheritedBy(item)).toEqual({});
});

test('a ticket with a fix waiting on the owner cannot start a chat to push it', async () => {
  const { app, replies } = await openApp();
  const ticket = await conversationOf(app, 'PROJ-1');

  await ticket.waitForIdle(BACKGROUND_CONTEXT);
  await ticket.commit(async (tx) => {
    Object.assign(await requireItem(tx, ticket.id), {
      stage: 'implement',
      pushHold: { pull: 'https://github.com/example/site/pull/12', since: '2026-10-26T00:00:00Z' },
    });
  }, BACKGROUND_CONTEXT);
  // Past the engine, as a heartbeat turn: the owner's own message would release the hold.
  await ticket.submit({ type: 'input', content: 'Split it off.' }, BACKGROUND_CONTEXT);
  await ticket.waitForIdle(BACKGROUND_CONTEXT);

  expect(replies.at(-1)).toContain('waiting for the owner to approve its push');
  expect((await app.dashboard()).chats ?? []).toEqual([]);
});

test('a guarded chat keeps its restrictions in handoffs to linked instances', () => {
  expect(limitsOf({ kind: 'chat', guarded: true, sandboxed: true } as StoredItem)).toEqual({
    guarded: true,
    sandboxed: true,
  });
  expect(limitsOf({ kind: 'chat' } as StoredItem)).toEqual({});
});

test("a chat a cron's or the heartbeat's chat starts is unattended too, and the owner's isn't", () => {
  expect(inheritedBy({ kind: 'chat', origin: 'cron', sandboxed: true } as StoredItem)).toEqual({
    sandboxed: true,
    unattended: true,
  });
  expect(inheritedBy({ kind: 'chat', origin: 'heartbeat' } as StoredItem)).toEqual({
    unattended: true,
  });
  expect(inheritedBy({ kind: 'chat' } as StoredItem)).toEqual({});
  expect(inheritedBy({ kind: 'chat', origin: 'discord' } as StoredItem)).toEqual({});
});

test('a conversation on an instance linked to no other hears nothing about instances', async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-unlinked-'));
  const { options, faux } = createFixtureModels();
  const requests: ReturnType<typeof offeredIn>[] = [];

  faux.setResponses(
    Array.from({ length: 5 }, () => (transcript: { messages: Parameters<typeof offeredIn>[0] }) => {
      requests.push(offeredIn(transcript.messages));

      return fauxAssistantMessage('Noted.');
    }),
  );

  const config = {
    ...loadConfig({}),
    jiraProjects: { PROJ: [root] },
    database: join(root, 'state.sqlite'),
  };

  const app = await openFixtureApplication({ config, modelOptions: options });

  cleanup.push(async () => {
    await app.close();
    await rm(root, { recursive: true, force: true });
  });

  const chat = await app.chats.createChat({ content: 'Hello', mode: 'folder' }, FIXTURE_OWNER);

  await (await conversationOf(app, chat.key)).waitForIdle(BACKGROUND_CONTEXT);

  const [request] = requests;

  if (!request) throw new Error('The chat made no request.');

  expect(parametersOf(request.tools.get(TOOL_NAMES.hand_off)).sort()).toEqual([
    'action',
    'agent',
    'background',
    'model',
    'prompt',
    'resume',
    'role',
    'todo',
    'workspace',
  ]);
  expect(request.tools.has(TOOL_NAMES.nothing_to_add)).toBe(false);
  expect(JSON.stringify([...request.tools.values()])).not.toMatch(/instance/i);
  expect(request.prompt).not.toMatch(/instance/i);
});
