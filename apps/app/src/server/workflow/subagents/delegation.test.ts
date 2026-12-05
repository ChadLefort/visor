import { afterEach, expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { fauxAssistantMessage, fauxText, fauxToolCall } from '@earendil-works/pi-ai/providers/faux';
import { AgentDoc, configure, LiveDoc, MemoryStorage } from '@earendil-works/pi-durable';
import type { ConversationId } from '@earendil-works/pi-durable';
import { ConversationSnapshotSchema } from '@visor/shared/chats/conversation';
import { priorityItems } from '@visor/shared/needs-you/priority';
import { eventually } from '@visor/testing/eventually.fixture';
import * as z from 'zod/mini';

import { turnFinished } from '~/server/chats/turn';
import { categoryOf } from '~/server/push/apns-alerts';
import { createNoticeWatch } from '~/server/push/notices';
import type { Application } from '~/server/runtime/application';
import {
  createFixtureModels,
  openFixtureApplication,
  seedProjects,
  settleChat,
} from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';

import { BoardDoc, ItemDoc, TodosDoc } from '../documents';
import { PRIMARY_ONLY } from '../primary-only';
import type { AgentDefinition } from './agent-catalog';
import { toolsFor } from './delegation';
import { AgentsDoc } from './documents';

type Transcript = {
  messages: {
    sections?: Record<string, string | null>;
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

const waitingPrimary =
  (replies: string[], review: ReturnType<typeof gate>): Parameters<typeof openApp>[0] =>
  (transcript, options) => {
    if (isReviewer(transcript)) return review.reviewer(options?.signal);

    const last = transcript.messages.at(-1);

    const report = call('stage', {
      action: 'finish',
      stage: 'research',
      outcome: 'completed',
      summary: 'Ok.',
    });

    if (last?.role === 'toolResult') replies.push(said(last));

    if (last?.role === 'toolResult' && last.toolName === 'hand_off') return report;

    if (last?.role === 'toolResult' && last.toolName === 'stage') {
      return reply(said(last).includes('Not recorded') ? 'Waiting for the review.' : 'Done.');
    }

    if (last?.role === 'user' && said(last).includes('Looks good to me.')) return report;

    return call('hand_off', {
      action: 'subagent',
      role: 'reviewer',
      prompt: ASSIGNMENT,
      background: true,
    });
  };

const removedTools = (tools: Awaited<ReturnType<typeof scope>>['tools']) =>
  Array.isArray(tools) ? [] : (tools?.remove ?? []);

const primaryOnly = Object.keys(PRIMARY_ONLY);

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

    return call('hand_off', {
      action: 'subagent',
      role: 'reviewer',
      prompt: ASSIGNMENT,
      background: true,
    });
  });

  const chat = await app().chats.createChat(
    { content: 'Get this reviewed.', mode: 'folder' },
    { id: 'owner', username: 'owner', name: 'Owner' },
  );

  await eventually(
    async () => (await app().conversations.snapshot(chat.key)).agents?.[0]?.status === 'running',
    { message: 'Timed out waiting for the reviewer to start.' },
  );
  await eventually(
    async () =>
      (await app().conversations.snapshot(chat.key)).messages.at(-1)?.text ===
      'Waiting for the review.',
    { message: 'Timed out waiting for the primary to wait.' },
  );
  expect((await app().conversations.snapshot(chat.key)).ticket.status).toBe('running');
  await restart();
  review.open();
  await eventually(async () => (await reports(app(), chat.key)).length > 0, {
    message: 'Timed out waiting for the report.',
  });
  await eventually(
    async () => (await app().conversations.snapshot(chat.key)).messages.at(-1)?.text === 'Thanks.',
    { message: 'Timed out waiting for the answer to the report.' },
  );
  await eventually(
    async () =>
      !(await app().harness.inspect(BACKGROUND_CONTEXT)).tasks.some(
        ({ record }) => record.kind === 'durable.subagent-reporter',
      ),
  );
  await settleChat(app(), chat.key);

  expect((await app().conversations.snapshot(chat.key)).ticket.status).toBe('waiting');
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

    const report = call('stage', {
      action: 'finish',
      stage: 'research',
      outcome: 'completed',
      summary: 'Ok.',
    });

    if (last?.role === 'toolResult') replies.push(said(last));

    if (last?.role === 'toolResult' && last.toolName === 'hand_off') {
      return primary.reviewer(options?.signal).then(() => report);
    }

    if (last?.role === 'toolResult' && last.toolName === 'stage') {
      return reply(said(last).includes('Not recorded') ? 'Reading the report.' : 'Done.');
    }

    if (last?.role === 'user' && said(last).includes('Looks good to me.')) return report;

    return call('hand_off', {
      action: 'subagent',
      role: 'reviewer',
      prompt: ASSIGNMENT,
      background: true,
    });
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

    if (last?.role === 'toolResult' && last.toolName === 'hand_off') {
      return primary.reviewer(options?.signal).then(() => reply('Still going.'));
    }

    return call('hand_off', {
      action: 'subagent',
      role: 'reviewer',
      prompt: ASSIGNMENT,
      background: true,
    });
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

test.each([undefined, false, true])(
  'nested delegation with background=%s completes and delivers its answer to the parent',
  async (background) => {
    const replies: string[] = [];

    const { app } = await openApp((transcript) => {
      const first = said(transcript.messages.find((message) => message.role === 'user'));
      const last = transcript.messages.at(-1);

      if (first.includes('Check one detail.')) return reply('The detail checks out.');

      if (first.includes(ASSIGNMENT)) {
        if (last?.role !== 'toolResult') {
          return call('hand_off', {
            action: 'subagent',
            role: 'investigator',
            prompt: 'Check one detail.',
            ...(background === undefined ? {} : { background }),
          });
        }

        replies.push(said(last));

        return reply(`Reviewed: ${said(last)}`);
      }

      return last?.role === 'toolResult'
        ? reply('Done.')
        : call('hand_off', {
            action: 'subagent',
            role: 'reviewer',
            prompt: ASSIGNMENT,
            background: false,
          });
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
    else expect(replies[0]).not.toContain('foreground');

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
      : call('hand_off', {
          action: 'subagent',
          role: 'implementer',
          agent: 'Explore',
          prompt: ASSIGNMENT,
          background: false,
        });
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
      : call('hand_off', {
          action: 'subagent',
          role: 'reviewer',
          prompt: ASSIGNMENT,
          background: true,
        });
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

const openDelegationApp = async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-delegation-'));
  const { options, faux } = createFixtureModels();
  const childStarted = Promise.withResolvers<void>();

  faux.setResponses([
    fauxAssistantMessage(
      fauxToolCall('hand_off', {
        action: 'subagent',
        role: 'investigator',
        prompt: 'Look around.',
        background: false,
      }),
      { stopReason: 'toolUse' },
    ),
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

  const transcript = await app.conversations.agentTranscript('PROJ-1', record.id);

  expect(transcript.agent).toMatchObject({ status: 'blocked', statusLabel: 'Blocked' });
  expect(transcript.messages.some((message) => message.text.includes('Look around.'))).toBe(false);
  await app.conversations.steerAgent('PROJ-1', record.id, 'Keep going.', 'steer-1');
  await app.conversations.steerAgent('PROJ-1', record.id, 'Keep going.', 'steer-1');
  await eventually(async () => (await reports(app, 'PROJ-1')).length === 1, {
    message: 'Timed out waiting for the resumed subagent to report.',
  });
  expect((await app.conversations.snapshot('PROJ-1')).agents).toEqual([
    expect.objectContaining({ id: record.id, background: true, status: 'reported' }),
  ]);
  expect((await app.conversations.snapshot('PROJ-1')).agents?.[0]).not.toHaveProperty('task');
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

    return call('hand_off', {
      action: 'subagent',
      role: 'reviewer',
      agent: 'Explore',
      prompt: ASSIGNMENT,
      background: false,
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

const agentsPrompt = async (files: Record<string, string>) => {
  let prompt = '';

  const { app, root } = await openApp((transcript) => {
    prompt = transcript.messages
      .flatMap((message) =>
        message.role === 'system' ? Object.values(message.sections ?? {}) : [],
      )
      .join('\n');

    return reply('Done.');
  });

  for (const [path, text] of Object.entries(files)) {
    await mkdir(join(root, path, '..'), { recursive: true });
    await writeFile(join(root, path), text);
  }

  await app().jira.createTicket({
    key: 'PROJ-1',
    summary: 'Catalog fixture',
    description: 'List agents.',
  });
  await eventually(
    async () => (await app().conversations.snapshot('PROJ-1')).messages.at(-1)?.text === 'Done.',
    { message: 'Timed out waiting for the catalog.' },
  );

  return prompt;
};

test('the instructions list the global agents together with project overrides', async () => {
  const prompt = await agentsPrompt({
    'global-agents/Coder.md': '---\ndescription: Global coder\n---\nCode.',
    'global-agents/Reviewer.md': '---\ndescription: Global reviewer\n---\nReview.',
    'global-agents/Off.md': '---\ndescription: Hidden\nenabled: false\n---\nNo.',
    '.pi/agents/Reviewer.md': '---\ndescription: Project reviewer\n---\nReview.',
  });

  expect(prompt).toContain(
    '- Coder (global): Global coder\n- Reviewer (project): Project reviewer',
  );
  expect(prompt).not.toContain('Global reviewer');
  expect(prompt).not.toContain('Hidden');
});

test('the instructions say when the agents did not load, and the turn still runs', async () => {
  const prompt = await agentsPrompt({ 'global-agents/Broken.md': 'No front matter.' });

  expect(prompt).toContain("The owner's agent definitions didn't load");
  expect(prompt).toContain('Agent Broken requires YAML frontmatter.');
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
        if (last?.role !== 'toolResult') {
          return call('write', { path: 'delegated.txt', content: 'changed' });
        }

        results.push(said(last));

        return reply('Written.');
      }

      if (first.includes(ASSIGNMENT)) {
        return last?.role === 'toolResult'
          ? reply('Review done.')
          : call('hand_off', {
              action: 'subagent',
              role: 'implementer',
              prompt: 'Write the file.',
            });
      }

      if (last?.role === 'toolResult') return reply('Done.');

      if (said(last).includes('Run the delegation.')) {
        return call('hand_off', {
          action: 'subagent',
          role: 'reviewer',
          prompt: nested ? ASSIGNMENT : 'Write the file.',
          background: false,
        });
      }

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

type Reply = ReturnType<typeof reply>;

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

const delegatedTurn = async (subagent: SubagentRoute, background = false) => {
  const heard = { subagent: [] as string[], primary: [] as string[] };
  const offered: { subagent?: string[]; primary?: string[] } = {};

  const { app } = await openApp((transcript, options) => {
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
      : call('hand_off', { action: 'subagent', role: 'reviewer', prompt: ASSIGNMENT, background });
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

const REPORT = { action: 'finish', stage: 'research', outcome: 'completed', summary: 'Reviewed.' };

const subagentDo = async <T>(
  app: Application,
  act: (child: ConversationId) => Promise<T>,
): Promise<T> => act(await subagentConversation(app, 'PROJ-1'));

const primaryOnlyCall = (tool: string, input: Parameters<typeof fauxToolCall>[1]) =>
  delegatedTurn(async (last, app) => {
    if (last?.role === 'user') {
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
  const { heard, offered } = await primaryOnlyCall('stage', REPORT);

  expect(offered.primary).toEqual(expect.arrayContaining(['stage', 'ask']));
  expect(offered.subagent).toEqual(expect.arrayContaining(['bash', 'checklist', 'hand_off']));

  for (const tool of Object.keys(PRIMARY_ONLY)) expect(offered.subagent).not.toContain(tool);

  expect(heard.subagent[1]).not.toContain('Ticket not found');
  expect(heard.subagent[1]).toContain(PRIMARY_ONLY.stage);
});

test.each([
  ['stage', { action: 'return', stage: 'research', reason: 'The fix fell short.' }],
  ['prepare_workspace', { branch: 'fix-it', services: [] }],
  ['ask', { question: 'Which one?', options: [{ label: 'This' }, { label: 'That' }] }],
] as const)('a subagent that calls %s hears what to do instead', async (tool, input) => {
  const { heard } = await primaryOnlyCall(tool, input);

  expect(heard.subagent[1]).toContain(PRIMARY_ONLY[tool]);
  expect(heard.primary).toEqual(['Reviewed.']);
});

test('a subagent that hands off a chat hears that only the primary starts chats', async () => {
  const { heard } = await primaryOnlyCall('hand_off', {
    action: 'chat',
    prompt: 'Look into the flaky test.',
  });

  expect(heard.subagent[1]).toContain('Only the primary starts chats.');
  expect(heard.primary).toEqual(['Reviewed.']);
});

// Finding: when refusals end a subagent's turn, its primary reads only "The subagent did not answer."
test('the primary hears why a subagent stopped after three refused commands', async () => {
  const { heard } = await delegatedTurn(() => call('bash', { command: 'touch notes.txt' }));

  expect(heard.subagent).toHaveLength(2);
  expect(heard.primary[0]).toContain('bash calls were refused 3 times in a row');
  expect(heard.primary[0]).toContain('read-only');
  expect(heard.primary[0]).toContain('Visor refused `touch`');
});

test('the primary hears that its subagent was stopped, with what it said before', async () => {
  const { heard, app } = await delegatedTurn((last, app, signal) => {
    if (last?.role === 'user') {
      return fauxAssistantMessage(
        [fauxText('Reading the change first.'), fauxToolCall('bash', { command: 'ls' })],
        { stopReason: 'toolUse' },
      );
    }

    const working = new Promise<Reply>((_resolve, reject) => {
      signal?.addEventListener('abort', () => reject(new Error('Aborted.')), { once: true });
    });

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

    if (isReviewer(transcript)) {
      return last?.role === 'user' ? call('checklist', step('theirs')) : reply('Reviewed.');
    }

    if (last?.role === 'toolResult') replies.push(said(last));

    if (last?.role === 'user') return call('checklist', step('mine', 'completed'));

    if (last?.role === 'toolResult' && last.toolName === 'checklist') {
      return call('hand_off', {
        action: 'subagent',
        role: 'reviewer',
        prompt: ASSIGNMENT,
        background: false,
      });
    }

    return last?.role === 'toolResult' && last.toolName === 'hand_off'
      ? call('stage', REPORT)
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
  expect(replies.some((text) => text.includes('Not recorded yet'))).toBe(false);
});

test('a subagent handed a checklist item is linked to it, and an unknown item is refused', async () => {
  const replies: string[] = [];

  const handOff = (todo: string) =>
    call('hand_off', {
      action: 'subagent',
      role: 'reviewer',
      prompt: ASSIGNMENT,
      todo,
      background: false,
    });

  const { app } = await openApp((transcript) => {
    const last = transcript.messages.at(-1);

    if (isReviewer(transcript)) return reply('Reviewed.');

    if (last?.role === 'user') {
      return call('checklist', {
        items: [{ id: 'dash', subject: 'Build the dashboard', status: 'in_progress' }],
      });
    }

    if (last?.role !== 'toolResult') return reply('Done.');

    replies.push(said(last));

    if (last.toolName === 'checklist') {
      return replies.length === 1 ? handOff('missing') : call('stage', REPORT);
    }

    if (last.toolName === 'hand_off') {
      return replies.length === 2
        ? handOff('dash')
        : call('checklist', {
            items: [{ id: 'dash', subject: 'Build the dashboard', status: 'completed' }],
          });
    }

    return reply('Done.');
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

  const { agents } = await app().conversations.snapshot('PROJ-1');

  expect(replies[1]).toContain(
    "No checklist item has id missing. The checklist's items: dash Build the dashboard.",
  );
  expect(agents?.map((agent) => agent.todo)).toEqual(['dash']);
});

test('a stored list naming a tool Visor no longer has leaves the rest as they were', () => {
  const api = {
    registry: {
      tools: () => ['read', 'cron', 'screen', 'vault'].map((name) => ({ tool: { name } })),
    },
  } as unknown as Parameters<typeof toolsFor>[0];

  const definition = { disallowedTools: ['gone_tool', 'vault'] } as unknown as AgentDefinition;
  const removed = toolsFor(api, { remove: ['cron', 'older_tool'] }, definition, ['lost_tool']);
  const allowed = toolsFor(api, ['read', 'older_tool', 'screen']);

  expect(removed && 'remove' in removed ? removed.remove.map(({ name }) => name) : removed).toEqual(
    ['cron', 'vault'],
  );
  expect(Array.isArray(allowed) ? allowed.map(({ name }) => name) : allowed).toEqual([
    'read',
    'screen',
  ]);
});

const AGENT_OWNER = { id: 'owner', username: 'owner', name: 'Owner' };

const extractAgentId = (text: string) => /\(id (\d+)\)/.exec(text)?.[1] ?? '';

const seedCouncilMember = async (app: Application, key: string, id = 'council-1') => {
  const ownerId = await app.conversations.conversationId(key);

  await app.harness.commit(async (tx) => {
    const child = await tx.createConversation({ ownership: { kind: 'ownerless' } });

    (await tx.doc(AgentsDoc, ownerId)).agents[id] = {
      id,
      role: 'reviewer',
      assignment: 'Council review.',
      status: 'reported',
      council: 'run-1',
      conversationId: child.id,
    };
  }, BACKGROUND_CONTEXT);
};

const openResumeFixture = async (holdThird = gate()) => {
  const childSeen: string[][] = [];
  const toolReplies: string[] = [];
  let rememberedId = '';

  const prompts: Record<string, () => Parameters<typeof fauxToolCall>[1]> = {
    'Resume it.': () => ({
      action: 'subagent',
      resume: rememberedId,
      model: 'fixture/fixture:high',
      prompt: 'Check the edge case too.',
    }),
    'Resume missing.': () => ({ action: 'subagent', resume: '999999', prompt: 'Hello?' }),
    'Resume council.': () => ({ action: 'subagent', resume: 'council-1', prompt: 'Hello?' }),
    'Resume third.': () => ({ action: 'subagent', resume: rememberedId, prompt: 'Third pass.' }),
  };

  const { app } = await openApp((transcript, options) => {
    const last = transcript.messages.at(-1);

    if (isReviewer(transcript)) {
      const users = transcript.messages.filter((m) => m.role === 'user').map(said);

      childSeen.push(users);

      return said(last).includes('Third pass')
        ? holdThird.reviewer(options?.signal)
        : reply(`Saw ${users.length}`);
    }

    if (last?.role === 'toolResult') {
      toolReplies.push(said(last));

      return reply(`Tool: ${toolReplies.length}`);
    }

    if (isReport(last)) {
      rememberedId = extractAgentId(said(last)) || rememberedId;

      return reply(`Report: ${said(last).split('\n\n')[1]}`);
    }

    const next = prompts[said(last)];

    return call(
      'hand_off',
      next ? next() : { action: 'subagent', role: 'reviewer', prompt: ASSIGNMENT },
    );
  });

  const chat = await app().chats.createChat({ content: 'Start.', mode: 'folder' }, AGENT_OWNER);

  await eventually(
    async () => (await app().conversations.snapshot(chat.key)).ticket.status === 'waiting',
  );

  return { app, chat, childSeen, toolReplies, agentId: () => rememberedId, holdThird };
};

test('top-level delegation defaults to background and keeps a chat running while the owner chats', async () => {
  const review = gate();
  const replies: string[] = [];
  const headers: string[] = [];

  const { app } = await openApp((transcript, options) => {
    if (isReviewer(transcript)) return review.reviewer(options?.signal);

    const last = transcript.messages.at(-1);

    if (last?.role === 'toolResult') {
      replies.push(said(last));

      return reply('Handed off.');
    }

    if (isReport(last)) {
      headers.push(said(last).split('\n\n')[0] ?? '');

      return reply('Got the review.');
    }

    return said(last) === 'Quick question.'
      ? reply('Quick answer.')
      : call('hand_off', { action: 'subagent', role: 'reviewer', prompt: ASSIGNMENT });
  });

  const chat = await app().chats.createChat({ content: 'Review.', mode: 'folder' }, AGENT_OWNER);

  await eventually(async () => {
    const snap = await app().conversations.snapshot(chat.key);

    return snap.messages.at(-1)?.text === 'Handed off.' && !snap.responseActivity;
  });

  const started = await app().conversations.snapshot(chat.key);
  const agentId = started.agents?.[0]?.id;

  expect(started.ticket.status).toBe('running');
  expect(started.agents?.[0]).toMatchObject({ background: true, status: 'running' });
  expect(replies[0]).toContain(`(id ${agentId}) is working in the background`);

  await app().conversations.message(chat.key, 'Quick question.', 'steer', 'chat-side-1');
  await eventually(
    async () =>
      (await app().conversations.snapshot(chat.key)).messages.at(-1)?.text === 'Quick answer.',
  );
  expect((await app().conversations.snapshot(chat.key)).agents?.[0]?.status).toBe('running');

  review.open();
  await eventually(
    async () => (await app().conversations.snapshot(chat.key)).ticket.status === 'waiting',
  );
  expect(headers[0]).toContain(`(id ${agentId})`);
});

test('hand_off resume continues a finished subagent with its history and changes model', async () => {
  const { app, chat, childSeen, toolReplies, agentId } = await openResumeFixture();

  expect(agentId()).not.toBe('');
  await app().conversations.message(chat.key, 'Resume it.', 'followUp', 'resume-1');
  await eventually(async () => (await reports(app(), chat.key)).length === 2);
  await eventually(
    async () => (await app().conversations.snapshot(chat.key)).ticket.status === 'waiting',
  );

  const after = await app().conversations.snapshot(chat.key);

  expect(after.agents).toHaveLength(1);
  expect(after.agents?.[0]).toMatchObject({
    id: agentId(),
    status: 'reported',
    model: 'fixture/fixture',
    thinking: 'high',
  });
  expect(childSeen[1]).toEqual([ASSIGNMENT, 'Check the edge case too.']);
  expect(toolReplies[1]).toContain(`(id ${agentId()}) resumed in the background`);
});

test('resume rejects unknown and council ids, and Stop aborts a resumed subagent', async () => {
  const { app, chat, toolReplies, agentId, holdThird } = await openResumeFixture();

  await seedCouncilMember(app(), chat.key);
  await expect(
    app().conversations.steerAgent(chat.key, 'council-1', 'Again.', 'owner-council-1'),
  ).rejects.toThrow('council member');

  await app().conversations.message(chat.key, 'Resume missing.', 'followUp', 'resume-missing');
  await eventually(async () => toolReplies.length === 2);
  expect(toolReplies[1]).toContain(`id ${agentId()}`);

  await app().conversations.message(chat.key, 'Resume council.', 'followUp', 'resume-council');
  await eventually(async () => toolReplies.length === 3);
  expect(toolReplies[2]).toContain("council member can't be resumed");

  const resumed = async () =>
    (await app().conversations.snapshot(chat.key)).agents?.find(({ id }) => id === agentId());

  await app().conversations.message(chat.key, 'Resume third.', 'followUp', 'resume-third');
  await eventually(async () => (await resumed())?.status === 'running');

  const childId = await subagentConversation(app(), chat.key);

  await app().conversations.stop(chat.key);
  holdThird.open();
  await eventually(
    async () =>
      (await resumed())?.status === 'blocked' &&
      !(await app().harness.snapshot(LiveDoc, childId, BACKGROUND_CONTEXT))?.run,
  );
});

test('hand_off resume steers an already-running subagent in place without starting a duplicate', async () => {
  const firstStep = gate();
  const childInputs: string[] = [];
  const toolReplies: string[] = [];
  let agentId = '';

  const { app } = await openApp((transcript, options) => {
    const last = transcript.messages.at(-1);

    if (isReviewer(transcript)) {
      if (last?.role === 'user' && said(last) === ASSIGNMENT) {
        return firstStep.reviewer(options?.signal).then(() => call('bash', { command: 'echo ok' }));
      }

      childInputs.push(...transcript.messages.filter((m) => m.role === 'user').map(said));

      return reply(`Final: ${said(last)}`);
    }

    if (last?.role === 'toolResult') {
      agentId = extractAgentId(said(last)) || agentId;
      toolReplies.push(said(last));

      return reply(`Ack ${toolReplies.length}`);
    }

    if (isReport(last)) return reply('All done.');

    return said(last) === 'Add check.'
      ? call('hand_off', { action: 'subagent', resume: agentId, prompt: 'Also check tests.' })
      : call('hand_off', { action: 'subagent', role: 'reviewer', prompt: ASSIGNMENT });
  });

  const chat = await app().chats.createChat({ content: 'Start.', mode: 'folder' }, AGENT_OWNER);

  await eventually(async () => {
    const snap = await app().conversations.snapshot(chat.key);
    const childId = snap.agents?.[0] && (await subagentConversation(app(), chat.key));

    return Boolean(
      agentId &&
      childId &&
      (await app().harness.snapshot(LiveDoc, childId, BACKGROUND_CONTEXT))?.run,
    );
  });

  await app().conversations.message(chat.key, 'Add check.', 'followUp', 'steer-via-primary');
  await eventually(async () => toolReplies.length === 2);
  expect(toolReplies[1]).toContain(`Steered The reviewer (id ${agentId})`);
  expect((await app().conversations.snapshot(chat.key)).agents).toHaveLength(1);

  firstStep.open();
  await eventually(
    async () =>
      (await app().conversations.snapshot(chat.key)).messages.at(-1)?.text === 'All done.',
  );
  expect(childInputs).toContain('Also check tests.');
  expect(await reports(app(), chat.key)).toHaveLength(1);
});

test('aborting a foreground resume stops the resumed child conversation', async () => {
  const started = Promise.withResolvers<void>();
  let agentId = '';

  const { app } = await openApp((transcript, options) => {
    const last = transcript.messages.at(-1);

    if (isReviewer(transcript)) {
      if (!said(last).includes('Hang now.')) return reply('Initial done.');

      started.resolve();

      return new Promise((_resolve, reject) => {
        options?.signal?.addEventListener('abort', () => reject(new Error('Aborted.')), {
          once: true,
        });
      });
    }

    if (isReport(last)) {
      agentId = extractAgentId(said(last));

      return reply('Ready.');
    }

    if (said(last) === 'Interrupt.') return reply('Stopped.');

    if (said(last) === 'Resume blocking.') {
      return call('hand_off', {
        action: 'subagent',
        resume: agentId,
        prompt: 'Hang now.',
        background: false,
      });
    }

    return last?.role === 'toolResult'
      ? reply('Started.')
      : call('hand_off', { action: 'subagent', role: 'reviewer', prompt: ASSIGNMENT });
  });

  const chat = await app().chats.createChat({ content: 'Go.', mode: 'folder' }, AGENT_OWNER);

  await eventually(async () => Boolean(agentId));
  await app().conversations.message(chat.key, 'Resume blocking.', 'followUp', 'fg-resume');
  await started.promise;

  const childId = await subagentConversation(app(), chat.key);

  await app().conversations.message(chat.key, 'Interrupt.', 'followUp', 'fg-interrupt');
  await app().conversations.sendNow(
    chat.key,
    (await app().conversations.snapshot(chat.key)).pending[0].id,
  );
  await eventually(
    async () => !(await app().harness.snapshot(LiveDoc, childId, BACKGROUND_CONTEXT))?.run,
  );
  expect((await app().conversations.snapshot(chat.key)).agents?.[0]?.status).toBe('blocked');
});

test('resuming a subagent refreshes cwd, workplace, and permission while keeping its prompt', async () => {
  const worktree = await mkdtemp(join(tmpdir(), 'visor-worktree-'));
  const childInstructionsSeen: string[] = [];
  let scoutId = '';

  cleanup.push(() => rm(worktree, { recursive: true, force: true }));

  const { app, root } = await openApp((transcript) => {
    const first = said(transcript.messages.find((message) => message.role === 'user'));
    const last = transcript.messages.findLast((message) => message.role !== 'system');

    if (first.includes('Check layout.')) {
      const latestInstructions = transcript.messages.findLast(
        (message) => message.role === 'system' && message.sections?.instructions,
      )?.sections?.instructions;

      if (typeof latestInstructions === 'string') childInstructionsSeen.push(latestInstructions);

      if (last?.role === 'user' && said(last) === 'Write the file.') {
        return call('write', { path: 'resumed.txt', content: 'in-worktree' });
      }

      if (last?.role === 'toolResult') return reply(`Wrote: ${said(last)}`);

      return reply(`Checked: ${said(last)}`);
    }

    if (isReport(last)) {
      scoutId = extractAgentId(said(last)) || scoutId;

      return reply(`Report ${said(last).split('\n\n')[1]}`);
    }

    if (last?.role === 'toolResult') return reply('Delegated.');

    if (said(last).includes('Resume scout.')) {
      return call('hand_off', {
        action: 'subagent',
        resume: scoutId,
        prompt: 'Write the file.',
      });
    }

    if (said(last).includes('Check then edit.')) {
      return call('hand_off', {
        action: 'subagent',
        role: 'implementer',
        agent: 'Scout',
        prompt: 'Check layout.',
      });
    }

    return reply('Unexpected.');
  });

  await mkdir(join(root, '.git'));
  await mkdir(join(worktree, '.git'));
  await mkdir(join(root, 'global-agents'), { recursive: true });
  await writeFile(
    join(root, 'global-agents/Scout.md'),
    '---\ndescription: Path checker\n---\nAlways verify paths.',
  );
  await seedProjects(app(), [root]);

  await app().jira.createTicket({
    key: 'PROJ-1',
    summary: 'Resume workspace fixture',
    description: 'Check then edit.',
  });
  await eventually(
    async () =>
      (await reports(app(), 'PROJ-1')).length === 1 &&
      (await app().conversations.snapshot('PROJ-1')).ticket.status === 'waiting',
    { message: 'Timed out waiting for initial scout report.' },
  );

  const ownerId = await app().conversations.conversationId('PROJ-1');
  const childId = await subagentConversation(app(), 'PROJ-1');
  const initialAgent = await app().harness.snapshot(AgentDoc, childId, BACKGROUND_CONTEXT);

  const initialRecord = (await app().harness.snapshot(AgentsDoc, ownerId, BACKGROUND_CONTEXT))
    ?.agents[scoutId];

  expect(initialAgent?.cwd).toBe(root);
  expect(initialAgent?.instructions).toContain('Always verify paths.');
  expect(initialAgent?.instructions).toContain('You are read-only');
  expect(initialAgent?.instructions).not.toContain("primary's workspace");
  expect(initialRecord?.prompt).toBe('Always verify paths.');
  expect(typeof initialRecord?.endedAt).toBe('number');

  await app().harness.commit(async (tx) => {
    const stored = (await tx.doc(ItemDoc, ownerId)).item!;

    stored.stage = 'implement';
    stored.workspace = worktree;
    stored.branch = 'fix-it';
    stored.services = [{ service: 'web', kind: 'client', origin: 'http://localhost:3000' }];
    await configure(tx, ownerId, { cwd: worktree });
    await configure(tx, childId, { instructions: 'stale custom instructions without marker' });
  }, BACKGROUND_CONTEXT);

  await app().conversations.message('PROJ-1', 'Resume scout.', 'followUp', 'resume-after-prepare');
  await eventually(
    async () =>
      (await reports(app(), 'PROJ-1')).length === 2 &&
      (await app().conversations.snapshot('PROJ-1')).ticket.status === 'waiting',
    { message: 'Timed out waiting for resumed scout report.' },
  );

  const resumedAgent = await app().harness.snapshot(AgentDoc, childId, BACKGROUND_CONTEXT);
  const expectedPlace = `You work in your primary's workspace, ${worktree} on branch fix-it. Its dev servers: web at http://localhost:3000.`;

  expect((await app().conversations.snapshot('PROJ-1')).agents).toHaveLength(1);
  expect(resumedAgent?.cwd).toBe(worktree);
  expect(resumedAgent?.instructions).toContain('Always verify paths.');
  expect(resumedAgent?.instructions).not.toContain('stale custom instructions without marker');
  expect(resumedAgent?.instructions).toContain(expectedPlace);
  expect(resumedAgent?.instructions).toContain('You may edit the shared worktree.');
  expect(resumedAgent?.instructions).not.toContain('You are read-only');
  expect(childInstructionsSeen.at(-1)).toContain(expectedPlace);
  expect(await Bun.file(join(worktree, 'resumed.txt')).text()).toBe('in-worktree');
  expect(await Bun.file(join(root, 'resumed.txt')).exists()).toBe(false);

  await app().harness.commit(async (tx) => {
    (await tx.doc(ItemDoc, ownerId)).item!.stage = 'research';
  }, BACKGROUND_CONTEXT);

  await app().conversations.steerAgent('PROJ-1', scoutId, 'Inspect it.', 'owner-research-1');
  await eventually(
    async () =>
      (await reports(app(), 'PROJ-1')).length === 3 &&
      (await app().conversations.snapshot('PROJ-1')).ticket.status === 'waiting',
    { message: 'Timed out waiting for owner-resumed scout report.' },
  );

  const reviewAgent = await app().harness.snapshot(AgentDoc, childId, BACKGROUND_CONTEXT);

  expect(reviewAgent?.cwd).toBe(worktree);
  expect(reviewAgent?.instructions).toContain('Always verify paths.');
  expect(reviewAgent?.instructions).toContain(expectedPlace);
  expect(reviewAgent?.instructions).toContain('You are read-only');
  expect(reviewAgent?.instructions).not.toContain('You may edit the shared worktree.');
});

test('a waiting question exposes status and question while a background subagent works', async () => {
  const review = gate();
  const askGate = gate();
  const watch = createNoticeWatch();

  const { app } = await openApp(async (transcript, options) => {
    if (isReviewer(transcript)) return review.reviewer(options?.signal);

    const last = transcript.messages.at(-1);

    if (isReport(last)) return reply('All wrapped up.');

    if (last?.role === 'toolResult' && last.toolName === 'hand_off') {
      await askGate.reviewer(options?.signal);

      return call('ask', {
        question: 'Which branch?',
        options: [{ label: 'main' }, { label: 'dev' }],
      });
    }

    if (said(last) === 'main') {
      return fauxAssistantMessage(
        [
          fauxText('Noted.'),
          fauxToolCall('ask', {
            waiting: false,
            question: 'Next step?',
            options: [{ label: 'Ship' }, { label: 'Hold' }],
          }),
        ],
        { stopReason: 'toolUse' },
      );
    }

    return call('hand_off', { action: 'subagent', role: 'reviewer', prompt: ASSIGNMENT });
  });

  const chat = await app().chats.createChat({ content: 'Start.', mode: 'folder' }, AGENT_OWNER);

  await eventually(
    async () => (await app().conversations.snapshot(chat.key)).agents?.[0]?.status === 'running',
    { message: 'Timed out waiting for background subagent to start.' },
  );

  watch(await app().dashboard(), new Set());
  askGate.open();

  await eventually(async () => !(await app().conversations.snapshot(chat.key)).responseActivity, {
    message: 'Timed out waiting for primary ask turn to end.',
  });

  const askedSnapshot = await app().conversations.snapshot(chat.key);
  const dashboard = await app().dashboard();
  const dashboardChat = dashboard.chats?.find((item) => item.key === chat.key);

  expect(askedSnapshot.agents?.[0]?.status).toBe('running');
  expect(askedSnapshot.ticket.status).toBe('waiting');
  expect(askedSnapshot.ticket.question).toBe('Which branch?');
  expect(askedSnapshot.ticket.completion).toBeUndefined();
  expect(priorityItems(dashboard).waiting.map((item) => item.key)).toContain(chat.key);
  expect(dashboardChat && categoryOf(dashboardChat)).toBe('VISOR_QUESTION');
  expect(watch(dashboard, new Set()).map((notice) => notice.tag)).toContain(chat.key);
  expect(
    turnFinished({ status: askedSnapshot.ticket.status, messages: askedSnapshot.messages }),
  ).toBe(true);

  await app().conversations.message(chat.key, 'main', 'followUp', 'answer-branch');
  await eventually(
    async () => {
      const snap = await app().conversations.snapshot(chat.key);

      return snap.messages.some((message) => message.text === 'Noted.') && !snap.responseActivity;
    },
    { message: 'Timed out waiting for suggested replies turn.' },
  );

  const suggestedSnapshot = await app().conversations.snapshot(chat.key);

  expect(suggestedSnapshot.agents?.[0]?.status).toBe('running');
  expect(suggestedSnapshot.ticket.status).toBe('running');
  expect(suggestedSnapshot.ticket.question).toBeUndefined();

  review.open();
  await eventually(
    async () => (await app().conversations.snapshot(chat.key)).ticket.status === 'waiting',
    { message: 'Timed out waiting for background report to settle.' },
  );
});

test('nested subagents refuse to resume an ancestor through creation or resume chains', async () => {
  const refusals: string[] = [];
  const ids = { a: '', b: '', c: '', peerB: '' };

  const captureIds = async (application: Application) => {
    const key = chatKey || (await application.dashboard()).chats?.[0]?.key;

    if (!key) return;

    const agents = (await application.conversations.snapshot(key)).agents ?? [];

    for (const agent of agents) {
      if (agent.assignment === 'Node A') ids.a = agent.id;
      else if (agent.assignment === 'Node B') ids.b = agent.id;
      else if (agent.assignment === 'Node C') ids.c = agent.id;
      else if (agent.assignment === 'Peer B') ids.peerB = agent.id;
    }
  };

  let chatKey = '';

  const { app } = await openApp(async (transcript) => {
    const first = said(transcript.messages.find((message) => message.role === 'user'));
    const last = transcript.messages.at(-1);

    await captureIds(app());

    if (first === 'Node C') {
      const results = transcript.messages.filter((message) => message.role === 'toolResult');

      if (last?.role === 'toolResult') refusals.push(said(last));

      if (results.length === 0) {
        return call('hand_off', { action: 'subagent', resume: ids.c, prompt: 'Ping self.' });
      }

      if (results.length === 1) {
        return call('hand_off', { action: 'subagent', resume: ids.b, prompt: 'Ping parent.' });
      }

      if (results.length === 2) {
        return call('hand_off', {
          action: 'subagent',
          resume: ids.a,
          prompt: 'Ping grandparent.',
        });
      }

      return reply('C done.');
    }

    if (first === 'Node B') {
      return last?.role === 'toolResult'
        ? reply('B done.')
        : call('hand_off', { action: 'subagent', role: 'investigator', prompt: 'Node C' });
    }

    if (first === 'Node A') {
      if (said(last) === 'Resume peer B.') {
        return call('hand_off', {
          action: 'subagent',
          resume: ids.peerB,
          prompt: 'Now ping peer A.',
        });
      }

      if (last?.role === 'toolResult') return reply('A done.');

      return call('hand_off', { action: 'subagent', role: 'investigator', prompt: 'Node B' });
    }

    if (first === 'Peer B') {
      if (said(last) === 'Now ping peer A.') {
        return call('hand_off', { action: 'subagent', resume: ids.a, prompt: 'Loop back.' });
      }

      if (last?.role === 'toolResult') {
        refusals.push(said(last));

        return reply('Peer B refused.');
      }

      return reply('Peer B initial.');
    }

    if (isReport(last)) return reply('Got report.');

    if (last?.role === 'toolResult') return reply('Started.');

    if (said(last) === 'Spawn peer B.') {
      return call('hand_off', { action: 'subagent', role: 'investigator', prompt: 'Peer B' });
    }

    if (said(last) === 'Resume A then peer B.') {
      return call('hand_off', { action: 'subagent', resume: ids.a, prompt: 'Resume peer B.' });
    }

    return call('hand_off', { action: 'subagent', role: 'investigator', prompt: 'Node A' });
  });

  const chat = await app().chats.createChat({ content: 'Go.', mode: 'folder' }, AGENT_OWNER);

  chatKey = chat.key;

  await eventually(
    async () => (await app().conversations.snapshot(chat.key)).ticket.status === 'waiting',
    { message: 'Timed out waiting for creation chain.' },
  );

  expect(refusals).toHaveLength(3);
  expect(refusals[0]).toContain("can't resume itself");
  expect(refusals[1]).toContain("can't resume an ancestor");
  expect(refusals[2]).toContain("can't resume an ancestor");

  await app().conversations.message(chat.key, 'Spawn peer B.', 'followUp', 'spawn-peer-b');
  await eventually(
    async () =>
      (await reports(app(), chat.key)).length === 2 &&
      (await app().conversations.snapshot(chat.key)).ticket.status === 'waiting',
    { message: 'Timed out waiting for peer B.' },
  );

  await app().conversations.message(
    chat.key,
    'Resume A then peer B.',
    'followUp',
    'resume-dynamic-chain',
  );
  await eventually(
    async () =>
      (await reports(app(), chat.key)).length === 3 &&
      (await app().conversations.snapshot(chat.key)).ticket.status === 'waiting',
    { message: 'Timed out waiting for dynamic resume chain.' },
  );

  expect(refusals).toHaveLength(4);
  expect(refusals[3]).toContain("can't resume an ancestor");
});
