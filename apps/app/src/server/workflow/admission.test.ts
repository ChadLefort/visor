import { afterEach, expect, spyOn, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { TranscriptContext } from '@earendil-works/pi-ai';
import { createModels } from '@earendil-works/pi-ai/models';
import { fauxAssistantMessage, fauxProvider } from '@earendil-works/pi-ai/providers/faux';
import { createRegistry, Harness, MemoryStorage } from '@earendil-works/pi-durable';
import { DEFAULT_WORKFLOW } from '@visor/shared/workflow/workflow-config';

import { createCalendarActions } from '~/server/calendar/actions';
import { CALENDAR_OWNER, calendarDraft } from '~/server/calendar/calendar.fixture';
import { createChatScopes } from '~/server/chats/scope';
import { readTicketState } from '~/server/conversations/tickets';
import { readImageDimensions } from '~/server/images/dimensions';
import { gradientPng } from '~/server/images/png.fixture';
import { createManualCompactions } from '~/server/models/compaction/manual';
import { createPlanningActions } from '~/server/planning/actions';
import { createPlanningContext } from '~/server/planning/context';
import { PlanningSourcesSchema } from '~/server/planning/sources';
import { readTranscript } from '~/server/runtime/snapshot/snapshot';
import type { Workspaces } from '~/server/workspaces/managed';

import { BoardDoc, ItemDoc, requireItem, userText, WorkspaceDoc } from './documents';
import type { StoredItem } from './documents';
import { createEngine } from './engine';
import { createSendNow } from './send-now';

const context = BACKGROUND_CONTEXT;
const owner = CALENDAR_OWNER;
const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const fixture = async (workspaces?: Pick<Workspaces, 'startServices'>) => {
  const directory = await mkdtemp(join(tmpdir(), 'pi-admission-'));
  const registry = createRegistry();
  const models = createModels();

  const faux = fauxProvider({
    provider: 'fixture',
    models: [{ id: 'fixture' }],
    tokensPerSecond: Infinity,
  });

  models.setProvider(faux.provider);

  const harness = await Harness.open(new MemoryStorage(), { models, registry }, context);
  const root = await harness.root(context);

  cleanup.push(async () => {
    await harness.close(context);
    await rm(directory, { recursive: true, force: true });
  });

  const options = { harness: () => harness, root: () => root, owner, context };

  const engine = createEngine({
    ...options,
    sendNow: createSendNow(options.harness),
    compactions: createManualCompactions(options.harness),
    makeChange: async () => {
      throw new Error('Admission must not change Jira.');
    },
    workspaces: () => {
      if (workspaces) return workspaces as Workspaces;

      throw new Error('Admission must not prepare a workspace.');
    },
    agentDefaults: async () => ({ provider: 'fixture', modelId: 'fixture', thinkingLevel: 'off' }),
    defaultMode: async () => 'manual',
    workflows: async () => () => DEFAULT_WORKFLOW,
    chatWorkspace: async () => directory,
    scopes: createChatScopes([]),
    releaseRemote: async () => [],
  });

  return {
    folder: directory,
    harness,
    root,
    engine,
    faux,
    calendar: createCalendarActions(options),
    planning: createPlanningActions(options),
    linked: createPlanningContext(options),
  };
};

test('admitted source context is available on the first turn, private, and independent of forward-link capacity', async () => {
  const f = await fixture();
  const keys = Array.from({ length: 20 }, () => `chat-${randomUUID()}`);

  const event = await f.calendar.createCalendarEvent({
    ...calendarDraft,
    links: { conversationKeys: keys },
  });

  const key = `chat-${randomUUID()}`;
  const planningSources = { eventIds: [event.id] };

  const input = {
    key,
    source: 'local' as const,
    kind: 'chat' as const,
    summary: 'Scheduled review',
    description: 'Read current context.',
    origin: 'cron' as const,
    planningSources,
  };

  let turns = 0;
  let firstContext = '';

  f.faux.setResponses([
    async () => {
      turns++;
      firstContext = await f.linked.forAgent(key, owner, context);

      return fauxAssistantMessage('Reviewed current context.');
    },
  ]);

  const ticket = await f.engine.admit(input, owner);
  const conversation = await f.engine.conversationFor(key);

  await conversation.waitForIdle(context);
  expect(firstContext).toContain(event.id);
  expect(firstContext).toContain(event.body);
  expect(ticket).not.toHaveProperty('planningSources');
  expect(
    await f.root.commit((tx) => readTicketState(tx, conversation.id), context),
  ).not.toHaveProperty('planningSources');
  expect(
    (await f.harness.snapshot(ItemDoc, conversation.id, context))?.item?.planningSources,
  ).toEqual(planningSources);
  expect(await f.calendar.getCalendarEvent(event.id)).toEqual(event);

  const again = await f.engine.admit(input, owner);

  await conversation.waitForIdle(context);
  expect(again.conversationId).toBe(ticket.conversationId);
  expect(again).not.toHaveProperty('planningSources');
  expect(turns).toBe(1);
  expect((await f.harness.snapshot(BoardDoc, f.root.id, context))?.tickets).toEqual({
    [key]: conversation.id,
  });
});

test('a retry after admission fails before submission starts exactly one kickoff', async () => {
  const f = await fixture();
  const key = `chat-${randomUUID()}`;

  const input = {
    key,
    source: 'local' as const,
    kind: 'chat' as const,
    summary: 'Retry the hand-off',
    description: 'Run the migration audit.',
  };

  let turns = 0;

  f.faux.setResponses([
    () => {
      turns++;

      return fauxAssistantMessage('Audit done.');
    },
  ]);

  const lookup = spyOn(f.harness, 'conversation').mockRejectedValueOnce(
    new Error('Receiver failed before kickoff.'),
  );

  try {
    await expect(f.engine.admit(input, owner)).rejects.toThrow('Receiver failed before kickoff.');
  } finally {
    lookup.mockRestore();
  }

  const conversation = await f.engine.conversationFor(key);
  const requestId = `kickoff:${conversation.id}`;

  const kickoff = () =>
    f.harness.commit((tx) => tx.submissionByRequest(conversation.id, requestId), context);

  expect((await f.harness.snapshot(BoardDoc, f.root.id, context))?.tickets).toEqual({
    [key]: conversation.id,
  });
  expect(await kickoff()).toBeUndefined();

  const retry = await f.engine.admit(input, owner);

  await conversation.waitForIdle(context);
  expect(retry.conversationId).toBe(String(conversation.id));
  expect(await kickoff()).toMatchObject({ requestId, type: 'input' });
  expect(turns).toBe(1);

  const submitted = await kickoff();

  await f.engine.admit(input, owner);
  await conversation.waitForIdle(context);
  expect(await kickoff()).toEqual(submitted);
  expect(turns).toBe(1);
  expect(
    (await conversation.context(context)).messages.filter(({ role }) => role === 'user'),
  ).toHaveLength(1);
});

test('admission stores todo-only and event-only sources as strict JSON even with explicit undefined arrays', async () => {
  const f = await fixture();
  const todoIds = [`todo-${randomUUID()}`];
  const eventIds = [`event-${randomUUID()}`];

  const cases = [
    { input: { todoIds, eventIds: undefined }, expected: { todoIds } },
    { input: { todoIds: undefined, eventIds }, expected: { eventIds } },
    { input: { todoIds: undefined, eventIds: undefined }, expected: {} },
  ];

  f.faux.setResponses(cases.map(() => fauxAssistantMessage('Stored JSON references.')));

  for (const entry of cases) {
    const key = `chat-${randomUUID()}`;

    await f.engine.admit(
      {
        key,
        source: 'local',
        kind: 'chat',
        origin: 'cron',
        summary: 'Single source kind',
        description: 'Keep admitted references.',
        planningSources: entry.input,
      },
      owner,
    );

    const conversation = await f.engine.conversationFor(key);

    await conversation.waitForIdle(context);

    const stored = (await f.harness.snapshot(ItemDoc, conversation.id, context))?.item
      ?.planningSources;

    expect(stored).toEqual(entry.expected);
    expect(Object.keys(stored ?? {})).toEqual(Object.keys(entry.expected));
  }
});

test('admission separates transient model and image inputs from persisted runtime and private metadata', async () => {
  const f = await fixture();

  f.faux.setResponses([
    fauxAssistantMessage('Unplaced.'),
    fauxAssistantMessage('Chosen to run here.'),
  ]);

  for (const runsHere of [undefined, true] as const) {
    const key = `chat-${randomUUID()}`;

    const ticket = await f.engine.admit(
      {
        key,
        source: 'local',
        kind: 'chat',
        origin: 'agent',
        summary: 'Admission fields',
        description: 'Inspect this image.',
        sourceRepo: f.folder,
        workspaceMode: 'folder',
        runsHere,
        agent: { provider: 'fixture', modelId: 'fixture', thinkingLevel: 'off' },
        images: [{ mimeType: 'image/png', data: 'iVBORw0KGgo=' }],
        guarded: true,
        sandboxed: true,
        planningSources: { todoIds: [], eventIds: undefined },
      },
      owner,
    );

    const conversation = await f.engine.conversationFor(key);

    await conversation.waitForIdle(context);

    const item = (await f.harness.snapshot(ItemDoc, conversation.id, context))?.item;

    expect(item).toMatchObject({
      sourceRepo: f.folder,
      workspaceMode: 'folder',
      workspaceRuntime: 'host',
      guarded: true,
      sandboxed: true,
      origin: 'agent',
      planningSources: { todoIds: [] },
    });
    expect(item).not.toHaveProperty('runsHere');
    expect(item).not.toHaveProperty('agent');
    expect(item).not.toHaveProperty('images');
    expect(Object.keys(item?.planningSources ?? {})).toEqual(['todoIds']);
    expect(ticket.repository).toBe(f.folder);
    expect(ticket).not.toHaveProperty('planningSources');
    expect(ticket).not.toHaveProperty('guarded');
    expect(ticket).not.toHaveProperty('sandboxed');
  }
});

test('an attached image over chat size is stored shrunk, and one nothing can read as it came', async () => {
  const f = await fixture();
  const key = `chat-${randomUUID()}`;
  const small = gradientPng(40, 30);
  const requests: TranscriptContext[] = [];

  f.faux.setResponses([
    (request: TranscriptContext) => {
      requests.push(request);

      return fauxAssistantMessage('Seen.');
    },
  ]);

  await f.engine.admit(
    {
      key,
      source: 'local',
      kind: 'chat',
      summary: 'Images',
      description: 'Look at these.',
      images: [
        { mimeType: 'image/png', data: gradientPng(2400, 12) },
        { mimeType: 'image/png', data: small },
        { mimeType: 'image/png', data: 'aGVsbG8=' },
      ],
    },
    owner,
  );
  await (await f.engine.conversationFor(key)).waitForIdle(context);

  const sent = requests[0]?.messages.findLast(({ role }) => role === 'user')?.content ?? [];

  const data = (typeof sent === 'string' ? [] : sent).flatMap((block) =>
    block.type === 'image' ? [block.data] : [],
  );

  expect(readImageDimensions(data[0] ?? '')).toEqual({ width: 2000, height: 10 });
  expect(readImageDimensions(data[1] ?? '')).toEqual({ width: 40, height: 30 });
  expect(data[1]?.length).toBeLessThan(small.length);
  expect(data.slice(2)).toEqual(['aGVsbG8=']);
});

test('a missing admitted-source field never turns historical description text into a live link', async () => {
  const f = await fixture();
  const event = await f.calendar.createCalendarEvent(calendarDraft);
  const key = `chat-${randomUUID()}`;

  f.faux.setResponses([fauxAssistantMessage('Historical reference only.')]);

  await f.engine.admit(
    {
      key,
      source: 'local',
      kind: 'chat',
      origin: 'cron',
      summary: 'Historical source text',
      description: JSON.stringify({ events: [event] }),
    },
    owner,
  );

  const conversation = await f.engine.conversationFor(key);

  await conversation.waitForIdle(context);
  expect((await f.harness.snapshot(ItemDoc, conversation.id, context))?.item).not.toHaveProperty(
    'planningSources',
  );
  expect(await f.linked.read(key, owner, context)).toEqual({ todos: [], events: [] });
});

test('admission rejects malformed, duplicate, over-limit and extra source references before creating an item', async () => {
  const f = await fixture();
  const todoId = `todo-${randomUUID()}`;

  for (const planningSources of [
    { todoIds: ['__proto__'] },
    { eventIds: [todoId] },
    { todoIds: [todoId, todoId] },
    { todoIds: Array.from({ length: 21 }, () => `todo-${randomUUID()}`) },
    { todoIds: [todoId], conversationKeys: [`chat-${randomUUID()}`] },
  ]) {
    await expect(
      f.engine.admit(
        {
          key: `chat-${randomUUID()}`,
          source: 'local',
          kind: 'chat',
          summary: 'Invalid sources',
          description: 'Do not start.',
          planningSources,
        },
        owner,
      ),
    ).rejects.toMatchObject({ code: 'invalid-request' });
  }

  expect((await f.harness.snapshot(BoardDoc, f.root.id, context))?.tickets ?? {}).toEqual({});
  expect(PlanningSourcesSchema.safeParse(null).success).toBe(false);
  expect(PlanningSourcesSchema.safeParse({ taskIds: [] }).success).toBe(false);
  expect(PlanningSourcesSchema.safeParse({ todoIds: [42] }).success).toBe(false);
  expect(PlanningSourcesSchema.safeParse({}).success).toBe(true);
  expect(PlanningSourcesSchema.safeParse({ eventIds: [] }).success).toBe(true);
});

test('an admission link runs once in the commit that creates the item, and a refused link creates nothing', async () => {
  const f = await fixture();
  const event = await f.calendar.createCalendarEvent(calendarDraft);
  const source = { kind: 'event' as const, id: event.id };
  const key = `chat-${randomUUID()}`;

  const input = {
    key,
    source: 'local' as const,
    kind: 'chat' as const,
    summary: 'Linked chat',
    description: 'Help with this event.',
    planningSources: { eventIds: [event.id] },
  };

  f.faux.setResponses([fauxAssistantMessage('Linked.')]);

  const missing = { kind: 'todo' as const, id: `todo-${randomUUID()}` };

  await expect(
    f.engine.admit(input, owner, f.planning.linkAdmittedChat(missing, owner)),
  ).rejects.toThrow('Todo not found.');
  expect((await f.harness.snapshot(BoardDoc, f.root.id, context))?.tickets ?? {}).toEqual({});

  await f.engine.admit(input, owner, f.planning.linkAdmittedChat(source, owner));
  await (await f.engine.conversationFor(key)).waitForIdle(context);
  await f.engine.admit(input, owner, f.planning.linkAdmittedChat(source, owner));

  expect((await f.calendar.getCalendarEvent(event.id)).links?.conversationKeys).toEqual([key]);
  expect((await f.linked.read(key, owner, context)).events.map((item) => item.id)).toEqual([
    event.id,
  ]);
});

const lastExchange = async (
  f: Awaited<ReturnType<typeof fixture>>,
  key: string,
  requests: TranscriptContext[],
) => {
  const conversation = await f.engine.conversationFor(key);

  await conversation.waitForIdle(context);

  const request = requests.at(-1)?.messages.findLast(({ role }) => role === 'user');

  const { messages } = await conversation.commit(
    (tx) => readTranscript(tx, conversation.id),
    context,
  );

  return {
    model: request?.role === 'user' ? userText(request.content) : undefined,
    shown: messages.findLast(({ role }) => role === 'user')?.text,
  };
};

const settledChat = async (
  f: Awaited<ReturnType<typeof fixture>>,
  change: (item: StoredItem) => void,
  services?: string[],
) => {
  const key = `chat-${randomUUID()}`;
  const requests: TranscriptContext[] = [];

  f.faux.setResponses(
    Array.from({ length: 2 }, () => (request: TranscriptContext) => {
      requests.push(request);

      return fauxAssistantMessage('Noted.');
    }),
  );

  await f.engine.admit(
    { key, source: 'local', kind: 'chat', summary: 'Notes', description: 'Start.' },
    owner,
  );

  const conversation = await f.engine.conversationFor(key);

  await conversation.waitForIdle(context);
  await conversation.commit(async (tx) => {
    change(await requireItem(tx, conversation.id));

    if (services) (await tx.doc(WorkspaceDoc, conversation.id)).services = services;
  }, context);

  return { key, requests };
};

test("opening a working conversation brings its worktree's services back, once, and a stopped one's stay down", async () => {
  let starts = 0;
  let finish = () => {};

  const f = await fixture({
    startServices: () => {
      starts += 1;

      return new Promise((resolve) => {
        finish = () => resolve({ services: [], notes: [] });
      });
    },
  });

  const { key } = await settledChat(
    f,
    (item) => {
      item.workspace = f.folder;
      item.status = 'running';
    },
    ['web'],
  );

  await Promise.all([f.engine.warmServices(key), f.engine.warmServices(key)]);
  expect(starts).toBe(1);
  finish();

  const stopped = await settledChat(
    f,
    (item) => {
      item.workspace = f.folder;
      item.status = 'stopped';
    },
    ['web'],
  );

  const bare = await settledChat(f, (item) => {
    item.workspace = f.folder;
    item.status = 'running';
  });

  await f.engine.warmServices(stopped.key);
  await f.engine.warmServices(bare.key);
  expect(starts).toBe(1);
});

test("a reply goes in at once while the worktree's services start again, and tells the agent", async () => {
  const f = await fixture({ startServices: () => new Promise(() => {}) });

  const { key, requests } = await settledChat(
    f,
    (item) => {
      item.workspace = f.folder;
      item.status = 'stopped';
    },
    ['web'],
  );

  await f.engine.message(key, { content: 'Carry on (when you can).', requestId: 'reply-1' });

  expect(await lastExchange(f, key, requests)).toEqual({
    model:
      "Carry on (when you can).\n\n(The worktree's dev services are starting again and can take a minute. Check they're up before relying on them, and tell the owner if they don't come up.)",
    shown: 'Carry on (when you can).',
  });
});

test("a reply after the worktree's services failed to start tells the agent why", async () => {
  const failure = Promise.withResolvers<never>();
  const f = await fixture({ startServices: () => failure.promise });

  const { key, requests } = await settledChat(
    f,
    (item) => {
      item.workspace = f.folder;
      item.status = 'blocked';
    },
    ['web'],
  );

  await f.engine.warmServices(key);
  failure.reject(new Error('Docker is not running.'));
  await failure.promise.catch(() => undefined);
  await f.engine.message(key, { content: 'Carry on.', requestId: 'reply-1' });

  const { model } = await lastExchange(f, key, requests);

  expect(model).toContain(
    "(The worktree's dev services didn't start again: Docker is not running. Don't rely on them; tell the owner if the work needs them.)",
  );
});

test('a reply in a worktree with no dev services says nothing about them', async () => {
  const f = await fixture({ startServices: () => new Promise(() => {}) });

  const { key, requests } = await settledChat(f, (item) => {
    item.workspace = f.folder;
    item.status = 'stopped';
  });

  await f.engine.message(key, { content: 'Carry on.', requestId: 'reply-1' });

  expect(await lastExchange(f, key, requests)).toEqual({ model: 'Carry on.', shown: 'Carry on.' });
});

test('a reply while a stage waits for approval tells the agent not to start it, and shows as typed', async () => {
  const f = await fixture();

  const { key, requests } = await settledChat(f, (item) => {
    item.status = 'approval';
    item.stage = 'implement';
  });

  await f.engine.message(key, {
    content: 'What would you change?',
    requestId: 'reply-1',
    note: { asides: ['(Asked Friday.)'] },
  });

  expect(await lastExchange(f, key, requests)).toEqual({
    model:
      'What would you change?\n\n(Asked Friday.)\n\n(The implement stage is not approved yet. Answer without starting it.)',
    shown: 'What would you change?',
  });
});

test("a literal chat's first message leaves its comment ids unread", async () => {
  const f = await fixture();

  f.faux.setResponses([fauxAssistantMessage('Read.'), fauxAssistantMessage('Read.')]);

  const description = '### 1. Fix the header\n<!-- comment: c-1 -->';

  for (const literal of [undefined, true] as const) {
    const key = `chat-${randomUUID()}`;

    await f.engine.admit(
      {
        key,
        source: 'local',
        kind: 'chat',
        summary: 'Comments',
        description,
        sourceRepo: f.folder,
        workspaceMode: 'folder',
        ...(literal ? { literal } : {}),
      },
      owner,
    );

    const conversation = await f.engine.conversationFor(key);

    await conversation.waitForIdle(context);

    const item = (await f.harness.snapshot(ItemDoc, conversation.id, context))?.item;

    if (literal) expect(item).not.toHaveProperty('commentIds');
    else expect(item?.commentIds).toEqual(['c-1']);

    expect(item).not.toHaveProperty('literal');
  }
});
