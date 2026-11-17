import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { JsonObject, TranscriptContext } from '@earendil-works/pi-ai';
import { fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai/providers/faux';
import { AgentDoc, MemoryStorage } from '@earendil-works/pi-durable';
import type { Split } from '@visor/shared/orchestration';
import type { SettingsValues } from '@visor/shared/settings';
import { needsOwner } from '@visor/shared/types';
import { eventually } from '@visor/testing/eventually.fixture';

import { mountRoutes } from '@/lib/http/routes.fixture';
import type { Application } from '@/server/runtime/application';
import {
  createFixtureModels,
  FIXTURE_OWNER,
  openFixtureApplication,
  seedProjects,
} from '@/server/runtime/application.fixture';
import { loadConfig } from '@/server/runtime/config.fixture';
import { BoardDoc, ItemDoc } from '@/server/workflow/documents';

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

// A run reports each of its stages; the part named `asks` asks the owner first, once.
const runAgent = (transcript: TranscriptContext, asks?: string) => {
  const last = transcript.messages.findLast((message) => message.role !== 'system');
  const kickoff = textOf(transcript.messages.find((message) => message.role === 'user') ?? last!);

  if (
    last?.role === 'toolResult' &&
    last.toolName === 'stage_report' &&
    !textOf(last).includes('## Stage:')
  )
    return fauxAssistantMessage('Handed back.');

  if (last?.role === 'toolResult' && last.toolName === 'ask_question')
    return fauxAssistantMessage('Waiting for the answer.');

  const asked = transcript.messages.some(
    (message) => message.role === 'toolResult' && message.toolName === 'ask_question',
  );

  if (asks && kickoff.includes(asks) && !asked)
    return call('ask_question', {
      question: 'Which API version?',
      options: [{ label: 'v1' }, { label: 'v2' }],
    });

  const stage = currentStage(transcript);

  return stage
    ? call('stage_report', { stage, outcome: 'completed', summary: `Finished ${stage}.` })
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

  if (stage === 'run' && lastText.includes('You came back to this stage'))
    return loaded
      ? call('message_run', { run: 'API part', message: 'Cover the empty case too.' })
      : call('tool_search', { query: 'message run' });

  const returned = transcript.messages.some(
    (message) => message.role === 'toolResult' && message.toolName === 'return_to_stage',
  );

  if (stage === 'review' && !returned)
    return call('return_to_stage', { stage: 'run', reason: 'The API part misses the empty case.' });

  if (stage === 'publish') return fauxAssistantMessage('Stopping before publishing.');

  return stage
    ? call('stage_report', { stage, outcome: 'completed', summary: `Finished ${stage}.` })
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
    if (lastText.includes('message_run') && told)
      return call('message_run', { run: told[1] ?? '', message: told[2] ?? '' });

    if (lastText.includes('message_run') && loop)
      return call('message_run', { run: 'API part', message: 'Cover the empty case too.' });

    return call('propose_split', { lines: [...lines] });
  }

  if (
    last?.role === 'toolResult' &&
    ((last.toolName !== 'stage_report' && !(loop && last.toolName === 'return_to_stage')) ||
      lastText.includes('Not recorded'))
  )
    return fauxAssistantMessage('Waiting.');

  if (stage === 'research')
    return call('stage_report', {
      stage,
      outcome: 'completed',
      summary: 'Two parts.',
      split: true,
    });

  // A chat asked to split has no stage until it proposes.
  if (stage === 'split' || (!stage && lastText.startsWith('Split this')))
    return call('tool_search', { query: 'propose split' });

  // Loaded once, message_run stays loaded.
  const loaded = transcript.messages.some(
    (message) =>
      message.role === 'toolResult' &&
      message.toolName === 'tool_search' &&
      textOf(message).includes('message_run'),
  );

  if (lastText.startsWith('Tell ') && told && loaded)
    return call('message_run', { run: told[1] ?? '', message: told[2] ?? '' });

  if (lastText.startsWith('Tell ')) return call('tool_search', { query: 'message run' });

  const looped = loop && stage !== 'run' ? loopAgent(transcript, stage, loaded) : undefined;

  if (looped) return looped;

  if (loop && stage === 'run' && lastText.includes('You came back to this stage'))
    return loopAgent(transcript, stage, loaded) ?? fauxAssistantMessage('Waiting.');

  if (stage === 'run')
    return call('stage_report', { stage, outcome: 'completed', summary: 'Every part is in.' });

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
    runPollMs: 100,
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

test('with Orchestrator off, split is ignored and nothing offers to propose one', async () => {
  const { app } = await openSplitApp({ orchestrator: false });

  await app.jira.createTicket({ key: 'PROJ-1', summary: 'Two parts', description: '' });

  const { ticket } = await settle(app, 'PROJ-1');

  expect(ticket.lane).toBeUndefined();
  expect(ticket.stages.map((stage) => stage.id)).not.toContain('split');
  expect(ticket.stage).not.toBe('split');

  // A chat asked to split finds no tool for it, and stays a chat.
  const chat = await app.chats.createChat(
    { content: 'Split this.', mode: 'folder' },
    FIXTURE_OWNER,
  );

  const after = await settle(app, chat.key);

  expect(after.ticket.kind).toBe('chat');
  expect(after.split).toBeUndefined();
  expect(
    after.messages.some(
      (message) =>
        message.toolName === 'propose_split' && message.toolPhase === 'result' && message.error,
    ),
  ).toBe(true);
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

  // Auto mode and approval don't start it: only Start does.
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

  // The API part asks; its question reaches the orchestrator, which needs the owner for it.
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

  // The report says which run it came from, as the transcript shows it.
  expect(report).toMatchObject({
    agent: 'API part',
    run: { key: api.key, title: 'API part', state: 'waiting', waiting: 'question' },
  });

  // The page part hands back meanwhile, but the Run stage can't be reported while one waits.
  await eventually(
    async () =>
      (await app.split.readSplit('PROJ-1'))?.runs.find((run) => run.key === page.key)?.state ===
      'handed-back',
  );
  // Woken by the report, the orchestrator tried to report the Run stage and was told to wait.
  await eventually(async () =>
    (await app.conversations.snapshot('PROJ-1')).messages.some(
      (message) =>
        message.toolName === 'stage_report' &&
        message.toolPhase === 'result' &&
        message.text.includes('API part'),
    ),
  );
  expect((await app.conversations.snapshot('PROJ-1')).ticket.stage).toBe('run');

  await app.conversations.message('PROJ-1', 'Tell API part: Use v2.', 'followUp', 'owner-1', []);

  // The answer reaches the run, which finishes; then the Run stage reports.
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

  // A run that handed back and gets more work goes back to its first stage that changes files.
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

  // Through the owner's routes, as the Runs panel starts and stops.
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

  // Lines other than the ones proposed now, as after the agent proposed again, start nothing.
  expect(
    (await send('split/start', { lines: lines.map((line) => ({ ...line, id: `${line.id}-old` })) }))
      .status,
  ).not.toBe(200);
  expect((await app.split.readSplit('PROJ-1'))?.runs).toEqual([]);

  const split = await post('split/start', { lines });
  const [chat, research] = split?.runs ?? [];

  if (!chat || !research) throw new Error('No runs.');

  expect(chat.key).toStartWith('chat-');
  // It goes by its part's title, not the first line of its brief.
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

  // The owner stops a run; it stays stopped and no longer holds up the Run stage.
  const stopped = await post(`runs/${chat.key}/stop`);

  expect(stopped?.runs.find((run) => run.key === chat.key)?.state).toBe('stopped');
});

test('a project chat and a chat with no project take on the split lane when they propose', async () => {
  const { app, root } = await openSplitApp({ orchestrator: true });

  await seedProjects(app, [root]);

  const project = await app.chats.createChat(
    { content: 'Split this.', folder: root, mode: 'folder' },
    FIXTURE_OWNER,
  );

  const general = await app.chats.createChat(
    { content: 'Split this too.', mode: 'folder' },
    FIXTURE_OWNER,
  );

  const inProject = (await settle(app, project.key)).ticket;
  const plain = (await settle(app, general.key)).ticket;

  expect(inProject).toMatchObject({ kind: 'coding', lane: 'split', stage: 'split' });
  expect(inProject.stages.map((stage) => stage.id)).toEqual([
    'split',
    'run',
    'combine',
    'validate',
    'review',
    'publish',
    'babysit',
  ]);
  expect(plain).toMatchObject({ kind: 'general', lane: 'split', workflow: 'research-only' });
  expect(plain.stages.map((stage) => stage.id)).toEqual(['split', 'run', 'report']);

  // Its parts have no project either, so they follow its own workflow, which changes no files.
  const [part] = (await app.split.startSplit(general.key))?.runs ?? [];

  expect(await item(app, part?.key ?? '')).toMatchObject({
    kind: 'general',
    workflow: 'research-only',
    stagePlan: ['research'],
  });

  // A chat's generated key would make long branch names, so its runs' start from its title.
  const [run] = (await app.split.startSplit(project.key))?.runs ?? [];
  const stem = `split-this-${project.key.slice(5, 9)}`;

  expect((await item(app, run?.key ?? ''))?.runOf?.stem).toBe(stem);

  const id = (await app.harness.snapshot(BoardDoc, app.root.id, context))?.tickets[project.key];

  if (!id) throw new Error('The chat is gone.');

  expect((await app.harness.snapshot(SplitDoc, id, context))?.stem).toBe(stem);
});

test('a Start that stopped halfway starts the rest on retry, and tells the agent once', async () => {
  const { app } = await openSplitApp({ orchestrator: true });

  await app.jira.createTicket({ key: 'PROJ-1', summary: 'Two parts', description: '' });
  await settle(app, 'PROJ-1');

  // As a Start that crashed after moving the lines into the runs, before admitting any.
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

  for (const run of retried?.runs ?? [])
    expect(await item(app, run.key)).toMatchObject({ runOf: { key: 'PROJ-1' } });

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

test('a chat hears it can split only with Orchestrator on', async () => {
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

    // It hears it may propose a split, or suggest one first.
    return prompts.some(
      (prompt) => prompt.includes('`propose_split`') && prompt.includes('Split this into 3'),
    );
  };

  expect(await heard(true)).toBe(true);
  expect(await heard(false)).toBe(false);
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

  // Combine named the runs each time it began, and Run told it how to send a part back.
  expect(texts.filter((text) => text.includes('The runs, as they stand:'))).toHaveLength(2);
  expect(texts.some((text) => text.includes('API part') && text.includes('handed back'))).toBe(
    true,
  );
  expect(texts.some((text) => text.includes('You came back to this stage'))).toBe(true);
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

// A split with the API part waiting on its question.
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
        message.toolName === 'message_run' &&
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
