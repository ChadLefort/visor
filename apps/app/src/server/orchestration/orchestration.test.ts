import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { JsonObject, TranscriptContext } from '@earendil-works/pi-ai';
import { fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai/providers/faux';
import { AgentDoc, MemoryStorage } from '@earendil-works/pi-durable';
import { needsOwner } from '@visor/shared/chats/ticket';
import type { SettingsValues } from '@visor/shared/settings/settings';
import type { Split } from '@visor/shared/workflow/orchestration';
import { DEFAULT_WORKFLOW } from '@visor/shared/workflow/workflow-config';
import { eventually } from '@visor/testing/eventually.fixture';

import { mountRoutes } from '~/lib/http/routes.fixture';
import type { Application } from '~/server/runtime/application';
import {
  createFixtureModels,
  FIXTURE_OWNER,
  openFixtureApplication,
  seedProjects,
} from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';
import { BoardDoc, ItemDoc, requireItem } from '~/server/workflow/documents';
import { readWords } from '~/server/workflow/owners-word';

import { runKey, SplitDoc } from './documents';
import { createSplitRoutes } from './route';

const context = BACKGROUND_CONTEXT;
const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const textOf = (message: TranscriptContext['messages'][number]) =>
  typeof message.content === 'string'
    ? message.content
    : message.content.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('\n');

const call = (name: string, args: JsonObject) =>
  fauxAssistantMessage(fauxToolCall(name, args), { stopReason: 'toolUse' });

const currentStage = (transcript: TranscriptContext) => {
  for (const message of [...transcript.messages].reverse()) {
    const stage = textOf(message)
      .match(/## Stage: ([a-z][a-z0-9-]*)/g)
      ?.at(-1);

    if (stage) return stage.slice('## Stage: '.length);
  }

  return undefined;
};

const LINES = [
  { title: 'API part', brief: 'Change the API.' },
  { title: 'Web part', brief: 'Change the page.' },
];

const runAgent = (transcript: TranscriptContext, asks?: string) => {
  const last = transcript.messages.findLast((message) => message.role !== 'system');
  const kickoff = textOf(transcript.messages.find((message) => message.role === 'user') ?? last!);

  if (
    last?.role === 'toolResult' &&
    last.toolName === 'stage' &&
    !textOf(last).includes('## Stage:')
  ) {
    return fauxAssistantMessage('Handed back.');
  }

  if (last?.role === 'toolResult' && last.toolName === 'ask') {
    return fauxAssistantMessage('Waiting for the answer.');
  }

  const asked = transcript.messages.some(
    (message) => message.role === 'toolResult' && message.toolName === 'ask',
  );

  if (asks && kickoff.includes(asks) && !asked) {
    return call('ask', {
      question: 'Which API version?',
      options: [{ label: 'v1' }, { label: 'v2' }],
    });
  }

  const stage = currentStage(transcript);

  return stage
    ? call('stage', {
        action: 'finish',
        stage,
        outcome: 'completed',
        summary: `Finished ${stage}.`,
      })
    : fauxAssistantMessage('Done.');
};

// The conversation that splits: it reports its first stage with split, proposes the lines, and in
// the Run stage tries to report it whenever a run's report wakes it. The owner's "Tell <run>:
// <message>" goes to that run.
// With `loop`, it goes on past Combine and, at Review, sends the API part back once.
const loopAgent = (transcript: TranscriptContext, stage: string | undefined, loaded: boolean) => {
  const lastText = textOf(
    transcript.messages.at(-1) ?? { role: 'user', content: '', timestamp: 0 },
  );

  if (stage === 'run' && lastText.includes('You came back to this stage')) {
    return loaded
      ? call('run', { action: 'message', run: 'API part', message: 'Cover the empty case too.' })
      : call('tool_search', { query: 'runs' });
  }

  const returned = transcript.messages.some(
    (message) =>
      message.role === 'assistant' &&
      message.content.some(
        (block) =>
          block.type === 'toolCall' &&
          block.name === 'stage' &&
          block.arguments.action === 'return',
      ),
  );

  if (stage === 'review' && !returned) {
    return call('stage', {
      action: 'return',
      stage: 'run',
      reason: 'The API part misses the empty case.',
    });
  }

  if (stage === 'publish') return fauxAssistantMessage('Stopping before publishing.');

  return stage
    ? call('stage', {
        action: 'finish',
        stage,
        outcome: 'completed',
        summary: `Finished ${stage}.`,
      })
    : undefined;
};

const orchestratorAgent = (
  transcript: TranscriptContext,
  lines: readonly JsonObject[] = LINES,
  loop = false,
) => {
  const last = transcript.messages.findLast((message) => message.role !== 'system');
  const stage = currentStage(transcript);
  const lastText = last ? textOf(last) : '';

  const owner = transcript.messages.findLast(
    (message) => message.role === 'user' && textOf(message).startsWith('Tell '),
  );

  const told = owner && /^Tell (.+?): (.+)$/s.exec(textOf(owner));

  if (last?.role === 'toolResult' && last.toolName === 'tool_search') {
    if (told) {
      return call('run', { action: 'message', run: told[1] ?? '', message: told[2] ?? '' });
    }

    if (loop && stage === 'run') {
      return call('run', {
        action: 'message',
        run: 'API part',
        message: 'Cover the empty case too.',
      });
    }

    return call('run', { action: 'start', parts: [...lines] });
  }

  if (
    last?.role === 'toolResult' &&
    (last.toolName !== 'stage' || lastText.includes('Not recorded'))
  ) {
    return fauxAssistantMessage('Waiting.');
  }

  if (stage === 'research') {
    return call('stage', {
      action: 'finish',
      stage,
      outcome: 'completed',
      summary: 'Two parts.',
      split: true,
    });
  }

  if (stage === 'split' || (!stage && lastText.startsWith('Split this'))) {
    return call('tool_search', { query: 'runs' });
  }

  const loaded = transcript.messages.some(
    (message) =>
      message.role === 'toolResult' &&
      message.toolName === 'tool_search' &&
      textOf(message).includes('- run:'),
  );

  if (lastText.startsWith('Tell ') && told && loaded) {
    return call('run', { action: 'message', run: told[1] ?? '', message: told[2] ?? '' });
  }

  if (lastText.startsWith('Tell ')) return call('tool_search', { query: 'runs' });

  const looped = loop && stage !== 'run' ? loopAgent(transcript, stage, loaded) : undefined;

  if (looped) return looped;

  if (loop && stage === 'run' && lastText.includes('You came back to this stage')) {
    return loopAgent(transcript, stage, loaded) ?? fauxAssistantMessage('Waiting.');
  }

  if (stage === 'run') {
    return call('stage', {
      action: 'finish',
      stage,
      outcome: 'completed',
      summary: 'Every part is in.',
    });
  }

  return fauxAssistantMessage('Carrying on later.');
};

const isRun = (transcript: TranscriptContext) =>
  transcript.messages.some(
    (message) => message.role === 'user' && textOf(message).includes('one part of'),
  );

const openSplitApp = async (
  settings: Partial<SettingsValues>,
  asks?: string,
  lines?: readonly JsonObject[],
  loop = false,
) => {
  const root = await mkdtemp(join(tmpdir(), 'visor-split-'));
  const { options, faux } = createFixtureModels();

  await Bun.spawn(['git', 'init', '--quiet', root]).exited;

  faux.setResponses(
    Array.from(
      { length: 300 },
      () => (transcript: TranscriptContext) =>
        isRun(transcript) ? runAgent(transcript, asks) : orchestratorAgent(transcript, lines, loop),
    ),
  );

  const app = await openFixtureApplication({
    config: {
      ...loadConfig({}),
      workflowDefaultMode: 'auto',
      ...settings,
      jiraProjects: { PROJ: [root] },
      database: join(root, 'state.sqlite'),
    },
    storage: new MemoryStorage(),
    modelOptions: options,
    orchestrationTimings: { pollMs: 100 },
  });

  cleanup.push(async () => {
    await app.close();
    await rm(root, { recursive: true, force: true });
  });

  return { app, root };
};

const settle = async (app: Application, key: string) => {
  const conversation = await app.harness.conversation(
    await app.conversations.conversationId(key),
    context,
  );

  await conversation?.waitForIdle(context);

  return app.conversations.snapshot(key);
};

const item = async (app: Application, key: string) => {
  const id = (await app.harness.snapshot(BoardDoc, app.root.id, context))?.tickets[key];

  return id ? (await app.harness.snapshot(ItemDoc, id, context))?.item : undefined;
};

test("with Orchestrator off, a ticket's split is ignored, and a chat still proposes runs", async () => {
  const { app } = await openSplitApp({ orchestrator: false });

  await app.jira.createTicket({ key: 'PROJ-1', summary: 'Two parts', description: '' });

  const { ticket } = await settle(app, 'PROJ-1');

  expect(ticket.lane).toBeUndefined();
  expect(ticket.stages.map((stage) => stage.id)).not.toContain('split');
  expect(ticket.stage).not.toBe('split');

  const chat = await app.chats.createChat(
    { content: 'Split this.', mode: 'folder' },
    FIXTURE_OWNER,
  );

  const after = await settle(app, chat.key);

  expect(after.ticket).toMatchObject({ kind: 'chat' });
  expect(after.ticket.lane).toBeUndefined();
  expect(after.split).toMatchObject({ mode: 'chat', runs: [] });
  expect(after.split?.proposal?.lines).toHaveLength(2);
});

test('a ticket splits, waits for Start, starts one run per line once, and its runs report back', async () => {
  const { app, root } = await openSplitApp({ orchestrator: true }, 'Change the API.');

  await app.jira.createTicket({ key: 'PROJ-1', summary: 'Two parts', description: '' });

  let snapshot = await settle(app, 'PROJ-1');

  expect(snapshot.ticket).toMatchObject({ lane: 'split', stage: 'split' });
  expect(snapshot.ticket.stages.map((stage) => stage.id)).toEqual([
    'research',
    'split',
    'run',
    'combine',
    'validate',
    'review',
    'publish',
    'babysit',
  ]);
  expect(snapshot.split?.proposal?.lines.map((line) => line.title)).toEqual([
    'API part',
    'Web part',
  ]);
  expect(needsOwner(snapshot.ticket)).toBe(true);
  await expect(app.split.stopRun('PROJ-1', 'API part')).rejects.toThrow(
    'Its split still waits for the owner to press Start.',
  );

  await app.conversations.setMode('PROJ-1', 'auto');
  snapshot = await settle(app, 'PROJ-1');
  expect(snapshot.split?.runs).toEqual([]);
  expect(snapshot.ticket.stage).toBe('split');

  const lines = snapshot.split?.proposal?.lines ?? [];

  await app.split.editSplit('PROJ-1', {
    lines: lines.map((line, index) => (index === 1 ? { ...line, title: 'Page part' } : line)),
  });

  const started = await app.split.startSplit('PROJ-1');
  const again = await app.split.startSplit('PROJ-1');

  expect(started?.runs.map((run) => run.title)).toEqual(['API part', 'Page part']);
  expect(again?.runs.map((run) => run.key)).toEqual(started?.runs.map((run) => run.key));
  expect(started?.proposal).toBeUndefined();

  const board = (await app.harness.snapshot(BoardDoc, app.root.id, context))?.tickets ?? {};

  expect(Object.keys(board)).toHaveLength(3);

  for (const run of started?.runs ?? []) {
    expect(await item(app, run.key)).toMatchObject({
      runOf: { key: 'PROJ-1', summary: 'Two parts' },
      origin: 'agent',
      guarded: true,
      mode: 'auto',
      sourceRepo: root,
      stagePlan: ['branch', 'reproduce', 'implement', 'validate'],
    });
  }

  const [api, page] = started?.runs ?? [];

  if (!api || !page) throw new Error('No runs.');

  expect((await settle(app, api.key)).messages[0]?.text).toContain('`PROJ-1-`');

  await eventually(
    async () => (await app.conversations.snapshot('PROJ-1')).ticket.runsWaiting?.length,
  );
  snapshot = await app.conversations.snapshot('PROJ-1');
  expect(snapshot.ticket.runsWaiting).toMatchObject([
    { key: api.key, summary: 'API part', kind: 'question' },
  ]);
  expect(needsOwner(snapshot.ticket)).toBe(true);
  expect(needsOwner((await app.conversations.snapshot(api.key)).ticket)).toBe(false);

  const report = await eventually(async () =>
    (await app.conversations.snapshot('PROJ-1')).messages.find(
      (message) => message.source === 'agent' && message.text.includes('Which API version?'),
    ),
  );

  expect(report).toMatchObject({
    agent: 'API part',
    run: { key: api.key, title: 'API part', state: 'waiting', waiting: 'question' },
  });

  await eventually(
    async () =>
      (await app.split.readSplit('PROJ-1'))?.runs.find((run) => run.key === page.key)?.state ===
      'handed-back',
  );
  await eventually(async () =>
    (await app.conversations.snapshot('PROJ-1')).messages.some(
      (message) =>
        message.toolName === 'stage' &&
        message.toolPhase === 'result' &&
        message.text.includes('API part'),
    ),
  );
  expect((await app.conversations.snapshot('PROJ-1')).ticket.stage).toBe('run');

  await app.conversations.message('PROJ-1', 'Tell API part: Use v2.', 'followUp', 'owner-1', []);

  await eventually(async () =>
    (await app.conversations.snapshot(api.key)).messages.some((message) =>
      message.text.includes('Use v2.'),
    ),
  );
  await eventually(
    async () => (await app.conversations.snapshot('PROJ-1')).ticket.stage === 'combine',
  );

  snapshot = await app.conversations.snapshot('PROJ-1');
  expect(snapshot.ticket.runsWaiting).toBeUndefined();
  expect(snapshot.split?.runs.map((run) => run.state)).toEqual(['handed-back', 'handed-back']);

  await app.conversations.message(
    'PROJ-1',
    'Tell Page part: Cover the empty page too.',
    'followUp',
    'owner-2',
    [],
  );
  await eventually(async () =>
    (await app.conversations.snapshot(page.key)).ticket.results.some(
      (result) => result.outcome === 'returned' && result.returnedTo === 'reproduce',
    ),
  );
  await eventually(async () => {
    const { ticket } = await app.conversations.snapshot(page.key);

    return ticket.status === 'completed' && ticket.results.length > 5;
  });
  await eventually(
    async () =>
      (await app.split.readSplit('PROJ-1'))?.runs.find((run) => run.key === page.key)?.state ===
      'handed-back',
  );
}, 90_000);

test('Start makes a chat of a chat line, and runs a line on its own workflow and model', async () => {
  const { app } = await openSplitApp({ orchestrator: true }, undefined, [
    { title: 'Ask around', brief: 'Find out who uses it.', chat: true },
    {
      title: 'Read up',
      brief: 'Read the history.',
      workflow: 'research-only',
      model: 'fixture/fixture:low',
    },
  ]);

  await app.jira.createTicket({ key: 'PROJ-1', summary: 'Two parts', description: '' });
  await settle(app, 'PROJ-1');

  const routes = mountRoutes('/api', createSplitRoutes(app));

  const send = (path: string, body: unknown = {}) =>
    routes.request(`/api/tickets/PROJ-1/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

  const post = async (path: string, body?: unknown) => {
    const response = await send(path, body);

    expect(response.status).toBe(200);

    return ((await response.json()) as { split?: Split }).split;
  };

  const lines = (await app.conversations.snapshot('PROJ-1')).split?.proposal?.lines ?? [];

  expect(
    (await send('split/start', { lines: lines.map((line) => ({ ...line, id: `${line.id}-old` })) }))
      .status,
  ).not.toBe(200);
  expect((await app.split.readSplit('PROJ-1'))?.runs).toEqual([]);

  const split = await post('split/start', { lines });
  const [chat, research] = split?.runs ?? [];

  if (!chat || !research) throw new Error('No runs.');

  expect(chat.key).toStartWith('chat-');
  expect(await item(app, chat.key)).toMatchObject({
    kind: 'chat',
    summary: 'Ask around',
    runOf: { key: 'PROJ-1' },
    origin: 'agent',
  });
  expect(research).toMatchObject({
    workflow: 'research-only',
    model: { provider: 'fixture', modelId: 'fixture', thinkingLevel: 'low' },
  });
  expect(await item(app, research.key)).toMatchObject({
    workflow: 'research-only',
    stagePlan: ['research'],
  });

  const conversation = await app.harness.conversation(
    await app.conversations.conversationId(research.key),
    context,
  );

  expect(
    conversation && (await app.harness.snapshot(AgentDoc, conversation.id, context))?.thinkingLevel,
  ).toBe('low');

  const stopped = await post(`runs/${chat.key}/stop`);

  expect(stopped?.runs.find((run) => run.key === chat.key)?.state).toBe('stopped');
});

test('a project chat and a chat with no project start runs and stay chats, with no switch', async () => {
  const { app, root } = await openSplitApp({ orchestrator: false });

  await seedProjects(app, [root]);

  const project = await app.chats.createChat(
    { content: 'Split this.', folder: root, mode: 'folder' },
    FIXTURE_OWNER,
  );

  const general = await app.chats.createChat(
    { content: 'Split this too.', mode: 'folder' },
    FIXTURE_OWNER,
  );

  for (const chat of [project, general]) {
    const { ticket, split } = await settle(app, chat.key);

    expect(ticket.kind).toBe('chat');
    expect(ticket.lane).toBeUndefined();
    expect(split?.mode).toBe('chat');
  }

  const [part] = (await app.split.startSplit(general.key))?.runs ?? [];

  expect(part).toMatchObject({ workflow: 'research-only', stopsAfter: 'research' });
  expect(await item(app, part?.key ?? '')).toMatchObject({
    kind: 'general',
    workflow: 'research-only',
    stagePlan: ['research'],
  });

  // A chat's generated key would make long branch names, so its runs' start from its title.
  const [run] = (await app.split.startSplit(project.key))?.runs ?? [];
  const stem = `split-this-${project.key.slice(5, 9)}`;

  expect((await item(app, run?.key ?? ''))?.runOf?.stem).toBe(stem);

  const started = await app.conversations.snapshot(project.key);

  expect(started.ticket.kind).toBe('chat');
  expect(
    started.messages.filter((message) => message.role === 'user').map(({ source }) => source),
  ).toEqual([undefined, 'workflow']);

  const id = (await app.harness.snapshot(BoardDoc, app.root.id, context))?.tickets[project.key];

  if (!id) throw new Error('The chat is gone.');

  expect((await app.harness.snapshot(SplitDoc, id, context))?.stem).toBe(stem);
});

test("starting runs, or a chat's stages, uses the owner's words so far", async () => {
  const { app, root } = await openSplitApp({ orchestrator: false });

  await seedProjects(app, [root]);

  const starts = [
    (key: string) => app.split.startSplit(key),
    (key: string) => app.conversations.workflowMention(key, '@workflow:research-only'),
  ];

  for (const start of starts) {
    const { key } = await app.chats.createChat(
      { content: 'Split this.', folder: root, mode: 'folder', said: 'owner' },
      FIXTURE_OWNER,
    );

    await settle(app, key);

    const id = await app.conversations.conversationId(key);

    const asked = () =>
      app.harness.commit(
        async (tx) => (await readWords(tx, await requireItem(tx, id))).asked,
        context,
      );

    expect(await asked()).toBe(true);
    await start(key);
    expect(await asked()).toBe(false);
  }
});

test('a Start that stopped halfway starts the rest on retry, and tells the agent once', async () => {
  const { app } = await openSplitApp({ orchestrator: true });

  await app.jira.createTicket({ key: 'PROJ-1', summary: 'Two parts', description: '' });
  await settle(app, 'PROJ-1');

  const id = await app.conversations.conversationId('PROJ-1');

  await app.root.commit(async (tx) => {
    const split = await tx.doc(SplitDoc, id);
    const lines = split.proposal?.lines ?? [];

    split.runs = lines.map((line) => ({
      key: runKey('PROJ-1', line.id, false),
      line: line.id,
      title: line.title,
      brief: line.brief,
      state: 'working' as const,
    }));
    split.used = lines.map((line) => line.id);
    delete split.proposal;
  }, context);

  const retried = await app.split.startSplit('PROJ-1');

  await app.split.startSplit('PROJ-1');

  for (const run of retried?.runs ?? []) {
    expect(await item(app, run.key)).toMatchObject({ runOf: { key: 'PROJ-1' } });
  }

  const { messages, ticket } = await app.conversations.snapshot('PROJ-1');

  expect(ticket.stage).toBe('run');
  expect(
    messages.filter((message) => message.text.startsWith('The owner started the split')),
  ).toHaveLength(1);
});

test('a run the owner answers in its own conversation stops waiting and wakes the orchestrator when it hands back', async () => {
  const { app } = await openSplitApp({ orchestrator: true }, 'Change the API.');

  await app.jira.createTicket({ key: 'PROJ-1', summary: 'Two parts', description: '' });
  await settle(app, 'PROJ-1');

  const [api] = (await app.split.startSplit('PROJ-1'))?.runs ?? [];

  if (!api) throw new Error('No runs.');

  await eventually(
    async () => (await app.conversations.snapshot('PROJ-1')).ticket.runsWaiting?.length,
  );
  await app.conversations.message(api.key, 'v2', 'followUp', 'owner-direct', []);

  await eventually(
    async () => (await app.conversations.snapshot('PROJ-1')).ticket.stage === 'combine',
  );
  expect((await app.conversations.snapshot('PROJ-1')).ticket.runsWaiting).toBeUndefined();
}, 60_000);

test('a chat hears it can start runs whether Orchestrator is on or not', async () => {
  const heard = async (orchestrator: boolean) => {
    const root = await mkdtemp(join(tmpdir(), 'visor-split-chat-'));
    const { options, faux } = createFixtureModels();
    const prompts: string[] = [];

    faux.setResponses(
      Array.from({ length: 4 }, () => (transcript: TranscriptContext) => {
        prompts.push(JSON.stringify(transcript));

        return fauxAssistantMessage('Hello.');
      }),
    );

    const app = await openFixtureApplication({
      config: { ...loadConfig({}), orchestrator, database: join(root, 'state.sqlite') },
      storage: new MemoryStorage(),
      modelOptions: options,
    });

    cleanup.push(async () => {
      await app.close();
      await rm(root, { recursive: true, force: true });
    });

    const owners = await app.chats.createChat({ content: 'Hi.', mode: 'folder' }, FIXTURE_OWNER);

    await settle(app, owners.key);

    return prompts.some(
      (prompt) => prompt.includes('`run` with `start`') && prompt.includes('Split this into 3'),
    );
  };

  expect(await heard(true)).toBe(true);
  expect(await heard(false)).toBe(true);
});

test('the orchestrator hears what its runs handed back, sends a part back from Review, and combines again', async () => {
  const { app } = await openSplitApp({ orchestrator: true }, undefined, undefined, true);

  await app.jira.createTicket({ key: 'PROJ-1', summary: 'Two parts', description: '' });
  await settle(app, 'PROJ-1');

  // Going back needs a worktree, which the scripted agent never prepares.
  const id = await app.conversations.conversationId('PROJ-1');

  await app.harness.commit(async (tx) => {
    const stored = (await tx.doc(ItemDoc, id)).item;

    if (stored) stored.workspace = '/fixture/PROJ-1-combined';
  }, context);

  const [api] = (await app.split.startSplit('PROJ-1'))?.runs ?? [];

  if (!api) throw new Error('No runs.');

  await eventually(
    async () => (await app.conversations.snapshot('PROJ-1')).ticket.stage === 'publish',
  );

  const { messages, ticket } = await app.conversations.snapshot('PROJ-1');
  const texts = messages.map((message) => message.text);

  expect(texts.filter((text) => text.includes('The runs, as they stand:'))).toHaveLength(2);
  expect(texts.some((text) => text.includes('API part') && text.includes('handed back'))).toBe(
    true,
  );
  expect(texts.some((text) => text.includes('You came back to this stage'))).toBe(true);
  expect(
    messages.filter((message) => message.run?.title === 'API part').map((message) => message.text),
  ).toEqual(['Finished validate.', 'Finished validate.']);
  expect(ticket.results.map((result) => `${result.stage}:${result.outcome}`)).toEqual([
    'research:completed',
    'split:completed',
    'run:completed',
    'combine:completed',
    'validate:completed',
    'review:returned',
    'run:completed',
    'combine:completed',
    'validate:completed',
    'review:completed',
  ]);

  const run = await app.conversations.snapshot(api.key);

  expect(run.ticket.results.some((result) => result.outcome === 'returned')).toBe(true);
  expect(run.ticket.status).toBe('completed');
}, 60_000);

const waitingSplit = async () => {
  const { app } = await openSplitApp({ orchestrator: true }, 'Change the API.');

  await app.jira.createTicket({ key: 'PROJ-1', summary: 'Two parts', description: '' });
  await settle(app, 'PROJ-1');

  const [api, web] = (await app.split.startSplit('PROJ-1'))?.runs ?? [];

  if (!api || !web) throw new Error('No runs.');

  await eventually(
    async () => (await app.conversations.snapshot('PROJ-1')).ticket.runsWaiting?.length,
  );

  return { app, api, web };
};

test('turning Orchestrator off mid-split keeps the split lane for the work that took it', async () => {
  const { app } = await waitingSplit();
  const { revision, settings } = await app.settings.snapshot();

  await app.settings.update({ revision, settings: { ...settings, orchestrator: false } });

  const { ticket } = await settle(app, 'PROJ-1');

  expect(ticket.stage).toBe('run');
  expect(ticket.stages.map((stage) => stage.id)).toContain('combine');
}, 30_000);

test('a stopped run reads as stopped, and the agent can not send it more work', async () => {
  const { app, api } = await waitingSplit();

  await app.split.stopRun('PROJ-1', 'API part');
  expect((await app.conversations.snapshot(api.key)).ticket.status).toBe('stopped');

  await app.conversations.message('PROJ-1', 'Tell API part: Go on.', 'followUp', 'owner-1', []);
  await eventually(async () =>
    (await app.conversations.snapshot('PROJ-1')).messages.some(
      (message) =>
        message.toolName === 'run' &&
        message.toolPhase === 'result' &&
        message.text.includes('was stopped'),
    ),
  );
}, 30_000);

test('removing the conversation that split frees its runs, which then stand on their own', async () => {
  const { app, api, web } = await waitingSplit();

  await app.chats.remove('PROJ-1');

  const asking = await app.conversations.snapshot(api.key);

  expect(asking.ticket.runOf).toBeUndefined();
  expect(needsOwner(asking.ticket)).toBe(true);
  expect((await item(app, web.key))?.runOf).toBeUndefined();
}, 30_000);

test('continuing split work as a chat leaves the lane, its proposal and its runs', async () => {
  const { app, api } = await waitingSplit();

  await app.conversations.continueAsChat('PROJ-1');

  const { ticket, split } = await app.conversations.snapshot('PROJ-1');

  expect(ticket.kind).toBe('chat');
  expect(ticket.lane).toBeUndefined();
  expect(ticket.runsWaiting).toBeUndefined();
  expect(split).toBeUndefined();
  expect((await item(app, api.key))?.runOf).toBeUndefined();
}, 30_000);

test("a run's watch ends once it hands back", async () => {
  const { app } = await openSplitApp({ orchestrator: true });

  await app.jira.createTicket({ key: 'PROJ-1', summary: 'Two parts', description: '' });
  await settle(app, 'PROJ-1');
  await app.split.startSplit('PROJ-1');

  const id = await app.conversations.conversationId('PROJ-1');

  const watchers = async () =>
    (await app.harness.snapshot(SplitDoc, id, context))?.runs.map((run) => run.watcher) ?? [];

  await eventually(async () => {
    const statuses = await Promise.all(
      (await watchers()).map(async (watcher) =>
        app.harness.commit(
          async (tx) => (await tx.task(Number(watcher) as never))?.state.status,
          context,
        ),
      ),
    );

    return statuses.length === 2 && statuses.every((status) => status === 'terminal');
  });
}, 30_000);

const chatWithRuns = async (lines: readonly JsonObject[]) => {
  const { app, root } = await openSplitApp({ orchestrator: false }, undefined, lines);

  await seedProjects(app, [root]);

  const chat = await app.chats.createChat(
    { content: 'Split this.', folder: root, mode: 'folder' },
    FIXTURE_OWNER,
  );

  await settle(app, chat.key);

  return { app, key: chat.key };
};

const handedBack = (app: Application, key: string) =>
  eventually(async () => {
    const split = await app.split.readSplit(key);

    return split?.runs.every((run) => run.state === 'handed-back') ? split : undefined;
  });

const DEFAULT_THROUGH = ['research', 'branch', 'reproduce', 'implement'];

test("a chat's runs stop where their lines say, and Carry on takes one further", async () => {
  const { app, key } = await chatWithRuns([
    { title: 'API part', brief: 'Change the API.', stopsAfter: 'implement' },
    { title: 'Web part', brief: 'Change the page.' },
  ]);

  const proposed = (await app.conversations.snapshot(key)).ticket;

  expect(proposed).toMatchObject({
    splitProposed: true,
    question: 'Proposed a split into 2 parts, waiting for you to start it.',
  });
  expect(needsOwner(proposed)).toBe(true);

  const [api, web] = (await app.split.startSplit(key))?.runs ?? [];

  if (!api || !web) throw new Error('No runs.');

  expect((await app.conversations.snapshot(key)).ticket.splitProposed).toBeUndefined();

  expect([api.stopsAfter, web.stopsAfter]).toEqual(['implement', 'validate']);
  expect(await item(app, api.key)).toMatchObject({ mode: 'auto', stagePlan: DEFAULT_THROUGH });
  expect((await settle(app, web.key)).messages[0]?.text).toContain("Don't publish it");

  const split = await handedBack(app, key);

  expect(split?.runs.map((run) => run.stoppedAt)).toEqual(['implement', 'validate']);
  expect((await app.conversations.snapshot(key)).ticket).toMatchObject({ kind: 'chat' });
  await eventually(async () =>
    (await app.conversations.snapshot(key)).messages.some(
      (message) => message.run?.key === api.key && message.run.state === 'handed-back',
    ),
  );

  await expect(app.split.carryOnRun(key, api.key, 'implement')).rejects.toThrow(
    'carries on to one of validate, review, publish, babysit',
  );

  await app.split.carryOnRun(key, 'API part', 'validate');

  await eventually(async () => (await app.split.readSplit(key))?.runs[0]?.stoppedAt === 'validate');
  expect(await item(app, api.key)).toMatchObject({
    status: 'completed',
    stage: 'validate',
    stagePlan: [...DEFAULT_THROUGH, 'validate'],
  });
  expect(
    (await app.conversations.snapshot(api.key)).messages.some((message) =>
      message.text.includes('carry on through Validate, from the Validate stage'),
    ),
  ).toBe(true);
});

test("a chat's run past Publish may open its own pull request, and only a handed-back staged run carries on", async () => {
  const { app, key } = await chatWithRuns([
    { title: 'API part', brief: 'Change the API.', stopsAfter: 'publish' },
    { title: 'Ask around', brief: 'Find out who uses it.', chat: true },
  ]);

  const [api, chat] = (await app.split.startSplit(key))?.runs ?? [];

  if (!api || !chat) throw new Error('No runs.');

  const kickoff = (await settle(app, api.key)).messages[0]?.text ?? '';

  expect(kickoff).toContain('open your own for your part');
  expect(kickoff).not.toContain("Don't publish it");
  expect(chat.stopsAfter).toBeUndefined();

  await expect(app.split.carryOnRun(key, api.key, 'babysit')).rejects.toThrow("hasn't handed back");
  await expect(app.split.carryOnRun(key, chat.key, 'babysit')).rejects.toThrow(
    'no stage to stop after',
  );
});

test("Combine stacks a chat's runs that handed back in one more run, in the order picked", async () => {
  const { app, key } = await chatWithRuns([
    { title: 'API part', brief: 'Change the API.', stopsAfter: 'implement' },
    { title: 'Web part', brief: 'Change the page.', stopsAfter: 'implement' },
  ]);

  const [api, web] = (await app.split.startSplit(key))?.runs ?? [];

  if (!api || !web) throw new Error('No runs.');

  await handedBack(app, key);

  // The scripted runs make no branches; these stand in for theirs.
  const id = await app.conversations.conversationId(key);

  const seed = (project?: string) =>
    app.harness.commit(async (tx) => {
      const split = await tx.doc(SplitDoc, id);

      split.runs.forEach((run, index) => {
        run.branch = `split-this-part-${index}`;
      });

      if (project && split.runs[1]) split.runs[1].project = project;
    }, context);

  const routes = mountRoutes('/api', createSplitRoutes(app));

  const combine = (body: unknown) =>
    routes.request(`/api/tickets/${key}/split/combine`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

  await seed('/elsewhere');
  expect((await combine({ runs: [api.key] })).status).toBe(400);
  await expect(app.split.combineRuns(key, { runs: [api.key, web.key] })).rejects.toThrow(
    'same project',
  );

  await seed(api.project);

  const response = await combine({ runs: [web.key, api.key] });

  expect(response.status).toBe(200);

  const combined = ((await response.json()) as { split?: Split }).split?.runs.at(-1);

  expect(combined).toMatchObject({
    title: 'Combine: Web part, API part',
    stopsAfter: 'validate',
    project: api.project,
  });

  expect((await app.split.combineRuns(key, { runs: [web.key, api.key] }))?.runs).toHaveLength(3);

  const stored = await item(app, combined?.key ?? '');

  expect(stored).toMatchObject({ runOf: { key }, stagePlan: [...DEFAULT_THROUGH, 'validate'] });
  expect(stored?.description).toContain('gh-stack');
  expect(stored?.description.indexOf('`split-this-part-1`')).toBeLessThan(
    stored?.description.indexOf('`split-this-part-0`') ?? 0,
  );
});

test("a VM ticket's parts, chats among them, and what Combine starts all run in a VM", async () => {
  const { app, key } = await chatWithRuns([
    { title: 'API part', brief: 'Change the API.', stopsAfter: 'implement' },
    { title: 'Web part', brief: 'Change the page.', stopsAfter: 'implement' },
    { title: 'Chat part', brief: 'Look around.', chat: true },
  ]);

  await app.workspaces.setWorkspaceRuntime(key, 'vm');

  const [api, web, chat] = (await app.split.startSplit(key))?.runs ?? [];

  if (!api || !web || !chat) throw new Error('No runs.');

  await handedBack(app, key);

  const id = await app.conversations.conversationId(key);

  await app.harness.commit(async (tx) => {
    (await tx.doc(SplitDoc, id)).runs.forEach((run, index) => {
      run.branch = `split-this-part-${index}`;
    });
  }, context);

  const combined = (await app.split.combineRuns(key, { runs: [api.key, web.key] }))?.runs.at(-1);

  const runtimes = await Promise.all(
    [api, web, chat, combined].map(
      async (run) => (await item(app, run?.key ?? ''))?.workspaceRuntime,
    ),
  );

  expect(runtimes).toEqual(['vm', 'vm', 'vm', 'vm']);
});

const NO_COUNCIL =
  "The nobody council named for this stage can't run: it isn’t one of the owner’s councils. Do the stage yourself.";

const toldWithCouncil = async (app: Application, key: string, text: string) =>
  (await app.conversations.snapshot(key)).messages.some(
    (message) => message.text.includes(text) && message.text.includes(NO_COUNCIL),
  );

test("a run's stage that begins again, by Carry on or more work, puts up its council like any stage", async () => {
  const { app, key } = await chatWithRuns([
    { title: 'API part', brief: 'Change the API.', stopsAfter: 'implement' },
  ]);

  const [api] = (await app.split.startSplit(key))?.runs ?? [];

  if (!api) throw new Error('No runs.');

  await handedBack(app, key);

  const { revision, settings } = await app.settings.snapshot();

  const stages = DEFAULT_WORKFLOW.stages.map((stage) =>
    stage.id === 'reproduce' || stage.id === 'validate' ? { ...stage, council: 'nobody' } : stage,
  );

  await app.settings.update({
    revision,
    settings: { ...settings, workflow: { ...DEFAULT_WORKFLOW, stages } },
  });

  await app.split.carryOnRun(key, 'API part', 'validate');
  await eventually(() => toldWithCouncil(app, api.key, 'carry on through Validate'));
  await handedBack(app, key);

  await app.conversations.message(key, 'Tell API part: Go on.', 'followUp', 'owner-1', []);
  await eventually(() => toldWithCouncil(app, api.key, 'Go on.'));
});

test('runs a chat started keep reporting after the chat takes on stages', async () => {
  const { app, key } = await chatWithRuns([
    { title: 'API part', brief: 'Change the API.', stopsAfter: 'implement' },
  ]);

  await app.split.startSplit(key);

  const id = await app.conversations.conversationId(key);

  await app.harness.commit(async (tx) => {
    const stored = (await tx.doc(ItemDoc, id)).item;

    if (stored) Object.assign(stored, { kind: 'coding', stage: 'research', status: 'waiting' });
  }, context);

  expect((await handedBack(app, key))?.runs[0]?.stoppedAt).toBe('implement');
});

test('a Carry on that stopped partway finishes on a retry, and the message goes in once', async () => {
  const { app, key } = await chatWithRuns([
    { title: 'API part', brief: 'Change the API.', stopsAfter: 'implement' },
  ]);

  const [api] = (await app.split.startSplit(key))?.runs ?? [];

  if (!api) throw new Error('No runs.');

  await handedBack(app, key);

  const plan = [...DEFAULT_THROUGH, 'validate'];
  const runId = await app.conversations.conversationId(api.key);
  const chatId = await app.conversations.conversationId(key);

  await app.harness.commit(async (tx) => {
    const stored = (await tx.doc(ItemDoc, runId)).item;
    const run = (await tx.doc(SplitDoc, chatId)).runs[0];

    if (stored) Object.assign(stored, { stage: 'validate', status: 'running', stagePlan: plan });

    if (run) run.carrying = { stage: 'validate', next: 'validate' };
  }, context);

  await app.split.carryOnRun(key, 'API part', 'validate');
  await eventually(async () => (await app.split.readSplit(key))?.runs[0]?.stoppedAt === 'validate');

  const told = (await app.conversations.snapshot(api.key)).messages.filter((message) =>
    message.text.includes('carry on through Validate'),
  );

  expect(told).toHaveLength(1);
  await expect(app.split.carryOnRun(key, 'API part', 'validate')).rejects.toThrow(
    'carries on to one of review',
  );
});

test('a run that comes to a chat from another instance does the stages runs do, with Orchestrator off', async () => {
  const { app, key } = await chatWithRuns([{ title: 'API part', brief: 'Change the API.' }]);
  const id = await app.conversations.conversationId(key);
  const project = (await app.conversations.snapshot(key)).ticket.repository;

  await app.harness.commit(async (tx) => {
    const split = await tx.doc(SplitDoc, id);

    split.mode = 'chat';
    split.runs.push({
      key: runKey(key, 'api-moved', false),
      line: 'api-moved',
      title: 'API part',
      brief: 'Change the API.',
      state: 'working',
      ...(project ? { project } : {}),
    });
    split.used.push('api-moved');
  }, context);

  await app.split.startSplit(key);

  expect(await item(app, runKey(key, 'api-moved', false))).toMatchObject({
    stagePlan: ['branch', 'reproduce', 'implement', 'validate'],
  });
});
