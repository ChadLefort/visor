import { afterEach, expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { createModels } from '@earendil-works/pi-ai/models';
import { fauxAssistantMessage, fauxText, fauxToolCall } from '@earendil-works/pi-ai/providers/faux';
import {
  AgentDoc,
  configure,
  type ConversationId,
  createRegistry,
  defineTask,
  Harness,
  LiveDoc,
  MemoryStorage,
} from '@earendil-works/pi-durable';
import { openNodeSqliteStorage } from '@earendil-works/pi-durable/storage/sqlite/node';
import { ConversationSnapshotSchema } from '@visor/shared/conversation';
import { eventually } from '@visor/testing/eventually.fixture';
import * as z from 'zod/mini';

import type { Application } from '@/server/runtime/application';
import {
  createFixtureModels,
  openFixtureApplication,
  seedProjects,
  settleChat,
} from '@/server/runtime/application.fixture';
import { loadConfig } from '@/server/runtime/config.fixture';

import { BoardDoc, ItemDoc, ParentDoc, TodosDoc } from '../documents';
import { PRIMARY_ONLY } from '../primary-only';
import { subagentTasks } from './delegation';
import { AgentsDoc } from './documents';

type Transcript = {
  messages: {
    role: string;
    content: unknown;
    toolName?: string;
    toolsAdded?: { name: string }[];
    toolsRemoved?: { name: string }[];
  }[];
};

const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const textOf = (message: Transcript['messages'][number] | undefined) => {
  const content = message?.content;

  if (typeof content === 'string') return content;

  return Array.isArray(content)
    ? content.flatMap((block: { type?: string; text?: string }) =>
        block.type === 'text' && block.text ? [block.text] : [],
      )
    : [];
};

const said = (message: Transcript['messages'][number] | undefined) =>
  [textOf(message)].flat().join('\n');

const ASSIGNMENT = 'Review the change.';

const reply = (text: string) => fauxAssistantMessage(text);

const call = (name: string, input: Parameters<typeof fauxToolCall>[1]) =>
  fauxAssistantMessage(fauxToolCall(name, input), { stopReason: 'toolUse' });

// The reviewer answers once the test lets it, so the primary acts while it works. Like a real
// model's stream, a request stops when the app aborts it, as closing does.
const gate = () => {
  let open = () => {};

  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });

  const reviewer = (signal?: AbortSignal) =>
    new Promise<ReturnType<typeof reply>>((resolve, reject) => {
      signal?.addEventListener('abort', () => reject(new Error('Aborted.')), { once: true });
      void opened.then(() => resolve(reply('Looks good to me.')));
    });

  return { open: () => open(), reviewer };
};

const isReviewer = (transcript: Transcript) =>
  said(transcript.messages.find((message) => message.role === 'user')).includes(ASSIGNMENT);

type Route = (
  transcript: Transcript,
  options?: { signal?: AbortSignal },
) => ReturnType<typeof reply> | Promise<ReturnType<typeof reply>>;

const openApp = async (route: Route) => {
  const root = await mkdtemp(join(tmpdir(), 'visor-background-'));
  const { options, faux } = createFixtureModels();

  faux.setResponses(Array.from({ length: 60 }, () => route));

  // Execution on from the start, as in the app, so work resumed after a restart has its models.
  const config = {
    ...loadConfig({}),
    jiraProjects: { PROJ: [root] },
    agentsRoot: join(root, 'global-agents'),
    database: join(root, 'state.sqlite'),
  };

  const open = () => openFixtureApplication({ config, modelOptions: options });
  let app: Application = await open();

  cleanup.push(async () => {
    await app.close();
    await rm(root, { recursive: true, force: true });
  });

  return {
    root,
    app: () => app,
    restart: async () => {
      await app.close();
      app = await open();
    },
  };
};

// The scope a conversation runs with: which extensions and tools it has.
const scope = async (app: Application, id: ConversationId) => {
  const agent = await app.harness.snapshot(AgentDoc, id, BACKGROUND_CONTEXT);

  return { extensions: agent?.extensions, tools: agent?.tools };
};

const subagentConversation = async (app: Application, key: string) => {
  const id = (await app.harness.snapshot(BoardDoc, app.root.id, BACKGROUND_CONTEXT))?.tickets[key];

  const [record] = Object.values(
    (id && (await app.harness.snapshot(AgentsDoc, id, BACKGROUND_CONTEXT))?.agents) || {},
  );

  if (!record) throw new Error('Missing the subagent.');

  return record.conversationId;
};

const reports = async (app: Application, key: string) =>
  (await app.conversations.snapshot(key)).messages.filter((message) => message.source === 'agent');

// A primary that hands the review to a background reviewer and reports once the review is in.
const waitingPrimary =
  (replies: string[], review: ReturnType<typeof gate>): Parameters<typeof openApp>[0] =>
  (transcript, options) => {
    if (isReviewer(transcript)) return review.reviewer(options?.signal);

    const last = transcript.messages.at(-1);

    const report = call('stage_report', {
      stage: 'research',
      outcome: 'completed',
      summary: 'Ok.',
    });

    if (last?.role === 'toolResult') replies.push(said(last));

    if (last?.role === 'toolResult' && last.toolName === 'delegate') return report;

    if (last?.role === 'toolResult' && last.toolName === 'stage_report')
      return reply(said(last).includes('Not recorded') ? 'Waiting for the review.' : 'Done.');

    if (last?.role === 'user' && said(last).includes('Looks good to me.')) return report;

    return call('delegate', { role: 'reviewer', assignment: ASSIGNMENT, background: true });
  };

const removedTools = (tools: Awaited<ReturnType<typeof scope>>['tools']) =>
  Array.isArray(tools) ? [] : (tools?.remove ?? []);

// The orchestrator's tools aren't installed with Orchestrator off, so there's nothing to take away.
const ORCHESTRATOR_ONLY = new Set(['propose_split', 'message_run', 'stop_run']);

const primaryOnly = Object.keys(PRIMARY_ONLY).filter((name) => !ORCHESTRATOR_ONLY.has(name));

// A subagent gets its parent's scope, less the tools only a primary uses.
const expectInheritedScope = async (
  app: Application,
  child: ConversationId,
  parent: ConversationId,
) => {
  const [own, inherited] = [await scope(app, child), await scope(app, parent)];

  expect(own.extensions).toEqual(inherited.extensions);
  expect(removedTools(own.tools).toSorted()).toEqual(
    [...new Set([...removedTools(inherited.tools), ...primaryOnly])].toSorted(),
  );
};

// A background subagent gets its parent's scope too, though another task owns it.
const expectParentScope = async (app: Application) => {
  const parent = await ticketId(app);

  if (!parent) throw new Error('Missing the ticket.');

  const [record] = Object.values(
    (await app.harness.snapshot(AgentsDoc, parent, BACKGROUND_CONTEXT))?.agents ?? {},
  );

  if (!record) throw new Error('Missing the subagent.');

  await expectInheritedScope(app, record.conversationId, parent);
};

test('a background subagent works while its stage waits, and its report finishes the stage', async () => {
  const replies: string[] = [];
  const review = gate();
  const { app } = await openApp(waitingPrimary(replies, review));

  await app().jira.createTicket({
    key: 'PROJ-1',
    summary: 'Ticket PROJ-1',
    description: 'Fix it.',
  });

  // The primary is quiet while the reviewer works, but the item isn't waiting on the owner.
  // Once the primary's own turn is over, only the reviewer keeps the item running.
  await eventually(
    async () => {
      const snapshot = await app().conversations.snapshot('PROJ-1');

      return (
        snapshot.messages.at(-1)?.text === 'Waiting for the review.' && !snapshot.responseActivity
      );
    },
    { message: 'Timed out waiting for the primary to wait.' },
  );
  expect(replies[1]).toContain('Not recorded yet');
  expect((await app().conversations.snapshot('PROJ-1')).ticket.status).toBe('running');
  review.open();

  await eventually(
    async () => (await app().conversations.snapshot('PROJ-1')).ticket.results.length > 0,
    { message: 'Timed out waiting for the stage.' },
  );

  const snapshot = await app().conversations.snapshot('PROJ-1');

  expect(replies[0]).toContain('working in the background');
  expect(snapshot.ticket.results.map((result) => result.outcome)).toEqual(['completed']);
  expect(await reports(app(), 'PROJ-1')).toEqual([
    expect.objectContaining({ agent: 'The reviewer', text: 'Looks good to me.' }),
  ]);
  expect(snapshot.agents).toEqual([
    expect.objectContaining({ background: true, status: 'reported', summary: 'Looks good to me.' }),
  ]);
  expect(snapshot.agents?.[0]).not.toHaveProperty('call');
  // The browser takes the snapshot with the report in it.
  expect(z.validate(ConversationSnapshotSchema, await Response.json(snapshot).json())).toBe(true);
  await expectParentScope(app());
});

test('a background report still arrives, once, after a restart while the subagent works', async () => {
  const review = gate();

  const { app, restart } = await openApp((transcript, options) => {
    if (isReviewer(transcript)) return review.reviewer(options?.signal);

    const last = transcript.messages.at(-1);

    if (last?.role === 'toolResult') return reply('Waiting for the review.');

    if (last?.role === 'user' && said(last).includes('Looks good to me.')) return reply('Thanks.');

    return call('delegate', { role: 'reviewer', assignment: ASSIGNMENT, background: true });
  });

  const chat = await app().chats.createChat(
    { content: 'Get this reviewed.', mode: 'folder' },
    { id: 'owner', username: 'owner', name: 'Owner' },
  );

  await eventually(
    async () => (await app().conversations.snapshot(chat.key)).agents?.[0]?.status === 'running',
    { message: 'Timed out waiting for the reviewer to start.' },
  );
  // A chat's turn ends with its primary's, so Discord and voice post the reply meanwhile.
  await eventually(
    async () =>
      (await app().conversations.snapshot(chat.key)).messages.at(-1)?.text ===
      'Waiting for the review.',
    { message: 'Timed out waiting for the primary to wait.' },
  );
  expect((await app().conversations.snapshot(chat.key)).ticket.status).toBe('waiting');
  await restart();
  review.open();
  await eventually(async () => (await reports(app(), chat.key)).length > 0, {
    message: 'Timed out waiting for the report.',
  });
  await eventually(
    async () => (await app().conversations.snapshot(chat.key)).messages.at(-1)?.text === 'Thanks.',
    { message: 'Timed out waiting for the answer to the report.' },
  );
  // The reporter has finished, so no other report can come, and the turn that read it has too.
  await eventually(
    async () =>
      !(await app().harness.inspect(BACKGROUND_CONTEXT)).tasks.some(
        ({ record }) => record.kind === 'durable.subagent-reporter',
      ),
  );
  await settleChat(app(), chat.key);

  expect(await reports(app(), chat.key)).toHaveLength(1);
  expect((await app().conversations.snapshot(chat.key)).agents?.[0]?.status).toBe('reported');
});

test('a report that came in while the primary worked holds the stage until it is read', async () => {
  const review = gate();
  const primary = gate();
  const replies: string[] = [];

  const { app } = await openApp((transcript, options) => {
    if (isReviewer(transcript)) return review.reviewer(options?.signal);

    const last = transcript.messages.at(-1);

    const report = call('stage_report', {
      stage: 'research',
      outcome: 'completed',
      summary: 'Ok.',
    });

    if (last?.role === 'toolResult') replies.push(said(last));

    // Still busy when the report comes in, then tries to finish without reading it.
    if (last?.role === 'toolResult' && last.toolName === 'delegate')
      return primary.reviewer(options?.signal).then(() => report);

    if (last?.role === 'toolResult' && last.toolName === 'stage_report')
      return reply(said(last).includes('Not recorded') ? 'Reading the report.' : 'Done.');

    if (last?.role === 'user' && said(last).includes('Looks good to me.')) return report;

    return call('delegate', { role: 'reviewer', assignment: ASSIGNMENT, background: true });
  });

  await app().jira.createTicket({
    key: 'PROJ-1',
    summary: 'Ticket PROJ-1',
    description: 'Fix it.',
  });
  await eventually(
    async () => (await app().conversations.snapshot('PROJ-1')).agents?.[0]?.status === 'running',
    { message: 'Timed out waiting for the reviewer to start.' },
  );
  review.open();
  // Posted while the primary works, so it waits in the inbox; it isn't one of the owner's messages.
  await eventually(
    async () => (await app().conversations.snapshot('PROJ-1')).agents?.[0]?.status === 'reported',
    { message: 'Timed out waiting for the queued report.' },
  );
  expect((await app().conversations.snapshot('PROJ-1')).pending).toEqual([]);
  primary.open();
  await eventually(
    async () => (await app().conversations.snapshot('PROJ-1')).ticket.results.length > 0,
    { message: 'Timed out waiting for the stage.' },
  );

  expect(replies.filter((text) => text.includes('Not recorded yet'))).toHaveLength(1);
  expect(await reports(app(), 'PROJ-1')).toHaveLength(1);
});

test('a report waiting when the owner stops the item is still there for their reply', async () => {
  const review = gate();
  const primary = gate();

  const { app } = await openApp((transcript, options) => {
    if (isReviewer(transcript)) return review.reviewer(options?.signal);

    const last = transcript.messages.at(-1);

    // Busy when the report comes in, until the owner stops it.
    if (last?.role === 'toolResult' && last.toolName === 'delegate')
      return primary.reviewer(options?.signal).then(() => reply('Still going.'));

    return call('delegate', { role: 'reviewer', assignment: ASSIGNMENT, background: true });
  });

  await app().jira.createTicket({
    key: 'PROJ-1',
    summary: 'Ticket PROJ-1',
    description: 'Fix it.',
  });
  await eventually(
    async () => (await app().conversations.snapshot('PROJ-1')).agents?.[0]?.status === 'running',
    { message: 'Timed out waiting for the reviewer to start.' },
  );
  review.open();
  await eventually(
    async () => (await app().conversations.snapshot('PROJ-1')).agents?.[0]?.status === 'reported',
    { message: 'Timed out waiting for the queued report.' },
  );
  await app().conversations.stop('PROJ-1');
  await eventually(async () => (await reports(app(), 'PROJ-1')).length === 1, {
    message: 'Timed out waiting for the report after Stop.',
  });
});

test.each([false, true])(
  'nested delegation with background=%s completes and delivers its answer to the parent',
  async (background) => {
    const replies: string[] = [];

    const { app } = await openApp((transcript) => {
      const first = said(transcript.messages.find((message) => message.role === 'user'));
      const last = transcript.messages.at(-1);

      if (first.includes('Check one detail.')) return reply('The detail checks out.');

      if (first.includes(ASSIGNMENT)) {
        if (last?.role !== 'toolResult')
          return call('delegate', {
            role: 'investigator',
            assignment: 'Check one detail.',
            background,
          });

        replies.push(said(last));

        return reply(`Reviewed: ${said(last)}`);
      }

      return last?.role === 'toolResult'
        ? reply('Done.')
        : call('delegate', { role: 'reviewer', assignment: ASSIGNMENT });
    });

    const chat = await app().chats.createChat(
      { content: 'Get this reviewed.', mode: 'folder' },
      { id: 'owner', username: 'owner', name: 'Owner' },
    );

    await eventually(
      async () => (await app().conversations.snapshot(chat.key)).messages.at(-1)?.text === 'Done.',
      { message: 'Timed out waiting for the review.' },
    );

    expect(replies).toHaveLength(1);
    expect(replies[0]).toContain('The detail checks out.');

    if (background) expect(replies[0]).toContain('foreground');

    const parent = (await app().conversations.snapshot(chat.key)).messages;

    expect(
      parent.some(
        (message) =>
          message.text?.includes('Reviewed:') && message.text.includes('The detail checks out.'),
      ),
    ).toBe(true);

    expect(
      (await app().conversations.snapshot(chat.key)).agents?.every((agent) => !agent.background),
    ).toBe(true);
  },
);

test('a named agent keeps its disallowed tools out even as an implementer', async () => {
  const { app, root } = await openApp((transcript) => {
    if (isReviewer(transcript)) return reply('Looks good to me.');

    return transcript.messages.at(-1)?.role === 'toolResult'
      ? reply('Done.')
      : call('delegate', { role: 'implementer', agent: 'Explore', assignment: ASSIGNMENT });
  });

  await mkdir(join(root, '.pi', 'agents'), { recursive: true });
  await writeFile(
    join(root, '.pi', 'agents', 'Explore.md'),
    '---\ndescription: Read-only.\ndisallowed_tools: "edit, write"\n---\n\nLook around.\n',
  );
  await app().jira.createTicket({
    key: 'PROJ-1',
    summary: 'Ticket PROJ-1',
    description: 'Fix it.',
  });
  await eventually(
    async () => (await app().conversations.snapshot('PROJ-1')).messages.at(-1)?.text === 'Done.',
    { message: 'Timed out waiting for the subagent.' },
  );

  const parent = await scope(app(), (await ticketId(app())) as ConversationId);
  const child = await scope(app(), await subagentConversation(app(), 'PROJ-1'));

  const removed = (tools: typeof child.tools) =>
    Array.isArray(tools) ? [] : (tools?.remove ?? []);

  expect(removed(child.tools)).toEqual(
    expect.arrayContaining([...removed(parent.tools), 'edit', 'write']),
  );
  expect(removed(parent.tools)).not.toContain('write');

  const snapshot = await app().conversations.snapshot('PROJ-1');

  const childAgent = await app().harness.snapshot(
    AgentDoc,
    await subagentConversation(app(), 'PROJ-1'),
    BACKGROUND_CONTEXT,
  );

  expect(snapshot.agents?.[0]?.thinking).toBeDefined();
  expect(snapshot.agents?.[0]?.thinking).toBe(childAgent?.thinkingLevel);
});

test('stopping the item stops its background subagent, and nothing reports afterwards', async () => {
  const review = gate();

  const { app } = await openApp((transcript, options) => {
    if (isReviewer(transcript)) return review.reviewer(options?.signal);

    return transcript.messages.at(-1)?.role === 'toolResult'
      ? reply('Waiting for the review.')
      : call('delegate', { role: 'reviewer', assignment: ASSIGNMENT, background: true });
  });

  const chat = await app().chats.createChat(
    { content: 'Get this reviewed.', mode: 'folder' },
    { id: 'owner', username: 'owner', name: 'Owner' },
  );

  await eventually(
    async () => (await app().conversations.snapshot(chat.key)).agents?.[0]?.status === 'running',
    { message: 'Timed out waiting for the reviewer to start.' },
  );
  await app().conversations.stop(chat.key);
  review.open();

  const child = await subagentConversation(app(), chat.key);

  // Stop reaches the subagent itself, not only the task waiting on it.
  await eventually(
    async () =>
      (await app().conversations.snapshot(chat.key)).agents?.[0]?.status === 'blocked' &&
      !(await app().harness.snapshot(LiveDoc, child, BACKGROUND_CONTEXT))?.run,
    { message: 'Timed out waiting for the reviewer to stop.' },
  );

  const snapshot = await app().conversations.snapshot(chat.key);

  expect(await reports(app(), chat.key)).toEqual([]);
  expect(snapshot.ticket.status).not.toBe('running');
  expect(
    (await app().conversations.agentTranscript(chat.key, snapshot.agents?.[0]?.id ?? '')).messages,
  ).not.toContainEqual(expect.objectContaining({ text: 'Looks good to me.' }));
});

// A ticket that delegates to a subagent which works until Stop aborts it.
const openDelegationApp = async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-delegation-'));
  const { options, faux } = createFixtureModels();
  const childStarted = Promise.withResolvers<void>();

  faux.setResponses([
    fauxAssistantMessage(
      fauxToolCall('delegate', { role: 'investigator', assignment: 'Look around.' }),
      { stopReason: 'toolUse' },
    ),
    // The subagent works until Stop aborts it.
    (_context, streamOptions) =>
      new Promise((resolve) => {
        streamOptions?.signal?.addEventListener('abort', () =>
          resolve(fauxAssistantMessage('Stopped.')),
        );
        childStarted.resolve();
      }),
    ...Array.from({ length: 10 }, () => fauxAssistantMessage('Waiting for the owner.')),
  ]);

  const config = {
    ...loadConfig({}),
    jiraProjects: { PROJ: [root] },
    database: join(root, 'state.sqlite'),
  };

  const app = await openFixtureApplication({
    config,
    storage: new MemoryStorage(),
    modelOptions: options,
  });

  cleanup.push(async () => {
    await app.close();
    await rm(root, { recursive: true, force: true });
  });

  return { app, childStarted };
};

const ticketId = async (app: Application) =>
  (await app.harness.snapshot(BoardDoc, app.root.id, BACKGROUND_CONTEXT))?.tickets['PROJ-1'];

test('a subagent stopped mid-assignment stops showing as running', async () => {
  const { app, childStarted } = await openDelegationApp();

  await app.jira.createTicket({
    key: 'PROJ-1',
    summary: 'Ticket PROJ-1',
    description: 'Look into it.',
  });
  await childStarted.promise;

  expect((await app.conversations.snapshot('PROJ-1')).agents?.map((agent) => agent.status)).toEqual(
    ['running'],
  );

  // The subagent gets its parent's scope: a ticket's never loads the bot's extensions.
  const parent = await ticketId(app);

  if (!parent) throw new Error('Missing the ticket.');

  const [record] = Object.values(
    (await app.harness.snapshot(AgentsDoc, parent, BACKGROUND_CONTEXT))?.agents ?? {},
  );

  if (!record) throw new Error('Missing the subagent.');

  expect((await scope(app, parent)).extensions).toBeDefined();
  await expectInheritedScope(app, record.conversationId, parent);

  await app.conversations.stop('PROJ-1');

  const id = await ticketId(app);

  await (id && (await app.harness.conversation(id, BACKGROUND_CONTEXT)))?.waitForIdle(
    BACKGROUND_CONTEXT,
  );

  expect((await app.conversations.snapshot('PROJ-1')).agents?.map((agent) => agent.status)).toEqual(
    ['blocked'],
  );
  // Its record still says `running`, yet its sheet and steering follow the stopped task.
  expect((await app.conversations.agentTranscript('PROJ-1', record.id)).agent.status).toBe(
    'blocked',
  );
  await expect(
    app.conversations.steerAgent('PROJ-1', record.id, 'Keep going.', 'steer-1'),
  ).rejects.toThrow('was stopped');
});

test("a model the owner names wins over a named agent's own, which applies otherwise", async () => {
  const results: string[] = [];

  const { app, root } = await openApp((transcript) => {
    if (isReviewer(transcript)) return reply('Looks good to me.');

    const first = said(transcript.messages.find((message) => message.role === 'user'));
    const last = transcript.messages.at(-1);

    if (last?.role === 'toolResult') {
      results.push(said(last));

      return reply('Done.');
    }

    const model = /Model: (\S+)/.exec(first)?.[1];

    return call('delegate', {
      role: 'reviewer',
      agent: 'Explore',
      assignment: ASSIGNMENT,
      ...(model ? { model } : {}),
    });
  });

  await mkdir(join(root, '.pi', 'agents'), { recursive: true });
  await writeFile(
    join(root, '.pi', 'agents', 'Explore.md'),
    '---\ndescription: Read-only.\nmodel: fixture/fixture\nthinking: low\n---\n\nLook around.\n',
  );

  const delegated = async (key: string, description: string) => {
    await app().jira.createTicket({ key, summary: `Ticket ${key}`, description });
    await eventually(
      async () => (await app().conversations.snapshot(key)).messages.at(-1)?.text === 'Done.',
      { message: `Timed out waiting for the delegation in ${key}.` },
    );

    return (await app().conversations.snapshot(key)).agents?.[0];
  };

  expect(await delegated('PROJ-1', 'Review it. Model: fixture/fixture:high')).toMatchObject({
    model: 'fixture/fixture',
    thinking: 'high',
  });
  expect(await delegated('PROJ-2', 'Review it.')).toMatchObject({
    model: 'fixture/fixture',
    thinking: 'low',
  });
  expect(await delegated('PROJ-3', 'Review it. Model: anthropic/claude-opus-5-5')).toBeUndefined();
  expect(results.at(-1)).toContain("anthropic/claude-opus-5-5 isn't signed in here.");
});

test('list_agents reads the configured global directory together with project overrides', async () => {
  let result = '';

  const { app, root } = await openApp((transcript) => {
    const last = transcript.messages.at(-1);

    if (last?.role === 'toolResult') {
      result = said(last);

      return reply('Done.');
    }

    return call('list_agents', {});
  });

  const global = join(root, 'global-agents');
  const project = join(root, '.pi', 'agents');

  await mkdir(global);
  await mkdir(project, { recursive: true });
  await writeFile(join(global, 'Coder.md'), '---\ndescription: Global coder\n---\nCode.');
  await writeFile(join(global, 'Reviewer.md'), '---\ndescription: Global reviewer\n---\nReview.');
  await writeFile(join(project, 'Reviewer.md'), '---\ndescription: Project reviewer\n---\nReview.');
  await app().jira.createTicket({
    key: 'PROJ-1',
    summary: 'Catalog fixture',
    description: 'List agents.',
  });
  await eventually(
    async () => (await app().conversations.snapshot('PROJ-1')).messages.at(-1)?.text === 'Done.',
    { message: 'Timed out waiting for the catalog.' },
  );
  expect(JSON.parse(result)).toEqual({
    agents: [
      { name: 'Coder', description: 'Global coder', source: 'global' },
      { name: 'Reviewer', description: 'Project reviewer', source: 'project' },
    ],
  });
});

test.each([
  { stage: 'chat', nested: false, writable: true },
  { stage: 'research', nested: true, writable: false },
  { stage: 'branch', nested: true, writable: false },
  { stage: 'implement', nested: true, writable: true },
] as const)(
  'a $stage delegate with nested=$nested has writable=$writable access',
  async ({ stage, nested, writable }) => {
    const results: string[] = [];

    const { app, root } = await openApp((transcript) => {
      const first = said(transcript.messages.find((message) => message.role === 'user'));
      const last = transcript.messages.at(-1);

      if (first.includes('Write the file.')) {
        if (last?.role !== 'toolResult')
          return call('write', { path: 'delegated.txt', content: 'changed' });

        results.push(said(last));

        return reply('Written.');
      }

      if (first.includes(ASSIGNMENT))
        return last?.role === 'toolResult'
          ? reply('Review done.')
          : call('delegate', { role: 'implementer', assignment: 'Write the file.' });

      if (last?.role === 'toolResult') return reply('Done.');

      if (said(last).includes('Run the delegation.'))
        return call('delegate', {
          role: 'reviewer',
          assignment: nested ? ASSIGNMENT : 'Write the file.',
        });

      return reply('Ready.');
    });

    await mkdir(join(root, '.git'));
    await seedProjects(app(), [root]);

    const item =
      stage === 'chat'
        ? await app().chats.createChat(
            { content: 'Hello.', folder: root, mode: 'folder' },
            { id: 'owner', username: 'owner', name: 'Owner' },
          )
        : await app().jira.createTicket({
            key: 'PROJ-1',
            summary: 'Ticket PROJ-1',
            description: 'Fix it.',
          });

    await eventually(
      async () => (await app().conversations.snapshot(item.key)).messages.at(-1)?.text === 'Ready.',
      { message: 'Timed out waiting for the initial response.' },
    );

    if (stage !== 'chat') {
      const id = await app().conversations.conversationId(item.key);

      await app().harness.commit(async (tx) => {
        const stored = (await tx.doc(ItemDoc, id)).item!;

        stored.stage = stage;
        stored.workspace = root;
        stored.services = [];
      }, BACKGROUND_CONTEXT);
    }

    await app().conversations.message(item.key, 'Run the delegation.', 'followUp', 'delegate-1');
    await eventually(
      async () => (await app().conversations.snapshot(item.key)).messages.at(-1)?.text === 'Done.',
      { message: 'Timed out waiting for the delegation.' },
    );

    expect(results).toHaveLength(1);

    // A chat has no stages, so its subagents say none; a ticket's say the stage it was in.
    const agents = (await app().conversations.snapshot(item.key)).agents ?? [];

    expect(agents[0]?.stage).toBe(stage === 'chat' ? undefined : stage);

    if (writable) {
      expect(await Bun.file(join(root, 'delegated.txt')).text()).toBe('changed');
      expect(results[0]).not.toContain('read-only');
    } else {
      expect(results[0]).toContain('read-only');
      expect(await Bun.file(join(root, 'delegated.txt')).exists()).toBe(false);
    }
  },
);

test('a pending background assignment from the old ownership layout still reports after upgrade', async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-legacy-agent-'));

  const config = {
    ...loadConfig({}),
    jiraProjects: { PROJ: [root] },
    database: join(root, 'state.sqlite'),
  };

  const legacy = await Harness.open(
    await openNodeSqliteStorage(config.database),
    { models: createModels(), registry: createRegistry() },
    BACKGROUND_CONTEXT,
  );

  const board = await legacy.root(BACKGROUND_CONTEXT);

  const anchor = defineTask<null, { phase: 'done' }, null>({
    name: 'durable.subagent-anchor',
    version: 1,
    initial: () => ({ phase: 'done' }),
    phases: {
      done: (_task, runtime, context) =>
        runtime.commit(
          () => ({ status: 'terminal', outcome: { status: 'completed', result: null } }),
          context,
        ),
    },
    abort: (_task, runtime, context) =>
      runtime.commit(() => ({ status: 'terminal', outcome: { status: 'aborted' } }), context),
  });

  const reporter = defineTask({ ...subagentTasks[0]!.definition, version: 1 });

  await board.commit(async (tx) => {
    const owner = (await tx.createConversation({ ownership: { kind: 'ownerless' } })).id;

    const background = {
      conversationId: owner,
      ownership: { kind: 'conversation' },
      background: true,
    } as const;

    const task = await tx.createTask(anchor, null, background);
    const child = (await tx.createConversation({ ownership: { kind: 'task', taskId: task } })).id;

    await configure(tx, owner, { model: { provider: 'fixture', modelId: 'fixture' } });
    await configure(tx, child, { model: { provider: 'fixture', modelId: 'fixture' } });

    const input = {
      owner,
      child,
      assignment: 'Finish the pending review.',
      name: 'Legacy reviewer',
    };

    const id = await tx.createTask(reporter, input, background);
    const at = new Date().toISOString();

    (await tx.doc(BoardDoc, board.id)).tickets['legacy-chat'] = owner;
    (await tx.doc(ItemDoc, owner)).item = {
      key: 'legacy-chat',
      kind: 'chat',
      source: 'local',
      summary: 'Legacy chat',
      description: '',
      conversationId: owner,
      owner: { id: 'owner', username: 'owner', name: 'Owner' },
      mode: 'manual',
      status: 'running',
      stage: 'research',
      results: [],
      createdAt: at,
      updatedAt: at,
    };
    (await tx.doc(ParentDoc, child)).owner = owner;
    (await tx.doc(AgentsDoc, owner)).agents[String(id)] = {
      id: String(id),
      conversationId: child,
      role: 'reviewer',
      stage: 'research',
      assignment: input.assignment,
      status: 'running',
      background: true,
    };
  }, BACKGROUND_CONTEXT);
  await legacy.close(BACKGROUND_CONTEXT);

  const { options } = createFixtureModels();
  const app = await openFixtureApplication({ config, modelOptions: options });

  cleanup.push(async () => {
    await app.close();
    await rm(root, { recursive: true, force: true });
  });
  await eventually(async () => (await reports(app, 'legacy-chat')).length === 1, {
    message: 'Timed out waiting for the legacy background report.',
  });
  expect((await app.conversations.snapshot('legacy-chat')).agents?.[0]?.status).toBe('reported');
});

type Reply = ReturnType<typeof reply>;

// The tools a request offers, as its system messages declare them.
const offeredTools = (transcript: Transcript) => {
  const names = new Set<string>();

  for (const message of transcript.messages) {
    for (const tool of message.toolsAdded ?? []) names.add(tool.name);

    for (const tool of message.toolsRemoved ?? []) names.delete(tool.name);
  }

  return [...names];
};

type SubagentRoute = (
  last: Transcript['messages'][number] | undefined,
  app: Application,
  signal?: AbortSignal,
) => Reply | Promise<Reply>;

const isReport = (message: Transcript['messages'][number] | undefined) =>
  message?.role === 'user' && said(message).includes('background assignment');

/**
 * What the primary and its subagent each read of a delegated assignment, and the tools each one's
 * first request offered. The subagent replies with `subagent`; in the background, the primary waits
 * for the report.
 */
const delegatedTurn = async (subagent: SubagentRoute, background = false) => {
  const heard = { subagent: [] as string[], primary: [] as string[] };
  const offered: { subagent?: string[]; primary?: string[] } = {};

  const { app } = await openApp((transcript, options) => {
    // A change of tools adds a system message after the last result.
    const last = transcript.messages.findLast((message) => message.role !== 'system');
    const result = last?.role === 'toolResult' ? said(last) : undefined;
    const who = isReviewer(transcript) ? 'subagent' : 'primary';

    offered[who] ??= offeredTools(transcript);

    if (who === 'subagent') {
      if (result !== undefined) heard.subagent.push(result);

      return subagent(last, app(), options?.signal);
    }

    if (isReport(last) || (result !== undefined && !background)) {
      heard.primary.push(result ?? said(last));

      return reply('Done.');
    }

    return transcript.messages.some((message) => message.role === 'toolResult')
      ? reply('Waiting.')
      : call('delegate', { role: 'reviewer', assignment: ASSIGNMENT, background });
  });

  await app().jira.createTicket({
    key: 'PROJ-1',
    summary: 'Ticket PROJ-1',
    description: 'Fix it.',
  });
  await eventually(
    async () => (await app().conversations.snapshot('PROJ-1')).messages.at(-1)?.text === 'Done.',
    { message: 'Timed out waiting for the primary to hear back.' },
  );

  return { heard, offered, app };
};

const REPORT = { stage: 'research', outcome: 'completed', summary: 'Reviewed.' };

const subagentDo = async <T>(
  app: Application,
  act: (child: ConversationId) => Promise<T>,
): Promise<T> => act(await subagentConversation(app, 'PROJ-1'));

// A subagent that calls a primary's tool though it isn't offered one, and what it reads back.
const primaryOnlyCall = (tool: string, input: Parameters<typeof fauxToolCall>[1]) =>
  delegatedTurn(async (last, app) => {
    if (last?.role === 'user') {
      // From its next request it has them back, as a subagent made before they were left out does.
      await subagentDo(app, (child) =>
        app.harness.commit((tx) => configure(tx, child, { tools: null }), BACKGROUND_CONTEXT),
      );

      return call('bash', { command: 'ls' });
    }

    return last?.role === 'toolResult' && last.toolName === 'bash'
      ? call(tool, input)
      : reply('Reviewed.');
  });

// Finding: a subagent that reports the stage reads "Ticket not found.", which real ones retried.
test('a subagent that reports the stage hears that only the primary does', async () => {
  const { heard, offered } = await primaryOnlyCall('stage_report', REPORT);

  expect(offered.primary).toEqual(expect.arrayContaining(['stage_report', 'ask_question']));
  expect(offered.subagent).toEqual(expect.arrayContaining(['bash', 'checklist', 'delegate']));

  for (const tool of Object.keys(PRIMARY_ONLY)) expect(offered.subagent).not.toContain(tool);

  expect(heard.subagent[1]).not.toContain('Ticket not found');
  expect(heard.subagent[1]).toContain(PRIMARY_ONLY.stage_report);
});

test.each([
  ['return_to_stage', { stage: 'research', reason: 'The fix fell short.' }],
  ['prepare_workspace', { branch: 'fix-it', services: [] }],
  ['ask_question', { question: 'Which one?', options: [{ label: 'This' }, { label: 'That' }] }],
  ['start_chat', { prompt: 'Look into the flaky test.' }],
] as const)('a subagent that calls %s hears what to do instead', async (tool, input) => {
  const { heard } = await primaryOnlyCall(tool, input);

  expect(heard.subagent[1]).toContain(PRIMARY_ONLY[tool]);
  // It answers in text, so its primary reads that rather than why it stopped.
  expect(heard.primary).toEqual(['Reviewed.']);
});

// Finding: when refusals end a subagent's turn, its primary reads only "The subagent did not answer."
test('the primary hears why a subagent stopped after three refused commands', async () => {
  const { heard } = await delegatedTurn(() => call('bash', { command: 'touch notes.txt' }));

  // The third refusal ends the subagent's turn, so it reads two of them and never answers.
  expect(heard.subagent).toHaveLength(2);
  expect(heard.primary[0]).toContain('bash calls were refused 3 times in a row');
  expect(heard.primary[0]).toContain('read-only');
  // The rule it quotes names the command that broke it.
  expect(heard.primary[0]).toContain('Visor refused `touch`');
});

test('the primary hears that its subagent was stopped, with what it said before', async () => {
  const { heard, app } = await delegatedTurn((last, app, signal) => {
    if (last?.role === 'user')
      return fauxAssistantMessage(
        [fauxText('Reading the change first.'), fauxToolCall('bash', { command: 'ls' })],
        { stopReason: 'toolUse' },
      );

    const working = new Promise<Reply>((_resolve, reject) => {
      signal?.addEventListener('abort', () => reject(new Error('Aborted.')), { once: true });
    });

    // Its own run is stopped, not its primary's.
    void subagentDo(app, async (child) =>
      (await app.harness.conversation(child, BACKGROUND_CONTEXT))?.abort(BACKGROUND_CONTEXT),
    );

    return working;
  });

  expect(heard.primary[0]).toContain('The subagent was stopped before it answered');
  expect(heard.primary[0]).toContain('The last it said:\n\nReading the change first.');
  expect((await app().conversations.snapshot('PROJ-1')).agents?.[0]?.status).toBe('blocked');
});

test('the primary hears the error that ended its subagent', async () => {
  const { heard } = await delegatedTurn(() =>
    fauxAssistantMessage([], { stopReason: 'error', errorMessage: 'Provider down.' }),
  );

  expect(heard.primary[0]).toContain('The subagent hit an error before it answered');
  expect(heard.primary[0]).toContain('Provider down.');
});

test('a background subagent that ends without an answer reports why', async () => {
  const { heard, app } = await delegatedTurn(
    () => call('bash', { command: 'touch notes.txt' }),
    true,
  );

  expect(heard.primary[0]).toContain('ended its background assignment without an answer');
  expect(heard.primary[0]).toContain('read-only');
  expect(await reports(app(), 'PROJ-1')).toEqual([
    expect.objectContaining({ text: expect.stringContaining('refused 3 times in a row') }),
  ]);
  expect((await app().conversations.snapshot('PROJ-1')).agents?.[0]?.status).toBe('blocked');
});

const step = (id: string, status = 'pending') => ({
  items: [{ id, subject: `Step ${id}`, status }],
});

// Finding: a subagent's checklist replaces its primary's, which the owner's panel then loses.
test("a subagent's checklist leaves its primary's items in place", async () => {
  const replies: string[] = [];

  const { app } = await openApp((transcript) => {
    const last = transcript.messages.at(-1);

    if (isReviewer(transcript))
      return last?.role === 'user' ? call('checklist', step('theirs')) : reply('Reviewed.');

    if (last?.role === 'toolResult') replies.push(said(last));

    if (last?.role === 'user') return call('checklist', step('mine', 'completed'));

    if (last?.role === 'toolResult' && last.toolName === 'checklist')
      return call('delegate', { role: 'reviewer', assignment: ASSIGNMENT });

    return last?.role === 'toolResult' && last.toolName === 'delegate'
      ? call('stage_report', REPORT)
      : reply('Done.');
  });

  await app().jira.createTicket({
    key: 'PROJ-1',
    summary: 'Ticket PROJ-1',
    description: 'Fix it.',
  });
  await eventually(
    async () => (await app().conversations.snapshot('PROJ-1')).ticket.results.length > 0,
    { message: 'Timed out waiting for the stage.' },
  );

  const { todos } = await app().conversations.snapshot('PROJ-1');

  const own = await subagentDo(app(), (child) =>
    app().harness.snapshot(TodosDoc, child, BACKGROUND_CONTEXT),
  );

  expect(todos?.map((todo) => todo.id)).toEqual(['mine']);
  expect(own?.items.map((todo) => todo.id)).toEqual(['theirs']);
  // The subagent's open item is its own, so it doesn't hold the primary's report.
  expect(replies.some((text) => text.includes('Not recorded yet'))).toBe(false);
});
