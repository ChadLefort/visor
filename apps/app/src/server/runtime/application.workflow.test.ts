import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { TranscriptContext } from '@earendil-works/pi-ai';
import { fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai/providers/faux';
import { AgentDoc, InboxDoc, MemoryStorage } from '@earendil-works/pi-durable';
import { RenameChatSchema } from '@visor/shared/chats';
import { parseRequest } from '@visor/shared/responses';
import { withSendNote } from '@visor/shared/send-notes';
import type { SettingsValues } from '@visor/shared/settings';
import type { Ticket } from '@visor/shared/types';
import {
  DEFAULT_WORKFLOW,
  type NamedWorkflow,
  RESEARCH_ONLY_WORKFLOW,
} from '@visor/shared/workflow-config';
import { eventually } from '@visor/testing/eventually.fixture';

import { normalizedLinks } from '@/server/chats/links';
import { JiraDoc } from '@/server/jira/jira';
import { LocalTasksDoc } from '@/server/local-tasks/documents';
import { BoardDoc, requireItem } from '@/server/workflow/documents';

import type { Application } from './application';
import { createFixtureModels, openFixtureApplication, seedProjects } from './application.fixture';
import { loadConfig } from './config.fixture';

const context = BACKGROUND_CONTEXT;
const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const textOf = (message: TranscriptContext['messages'][number]) =>
  typeof message.content === 'string'
    ? message.content
    : message.content.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('\n');

const currentStage = (transcript: TranscriptContext) => {
  for (const message of [...transcript.messages].reverse()) {
    const stage = textOf(message)
      .match(/## Stage: ([a-z][a-z0-9-]*)/g)
      ?.at(-1);

    if (stage) return stage.slice('## Stage: '.length);
  }

  throw new Error('No stage instructions in the transcript.');
};

type ScriptedBlock = {
  stage?: string;
  write?: string;
  skipStages?: string[];
  noChangeNeeded?: boolean;
  writeAfterReport?: string;
};

const toolUse = (calls: Parameters<typeof fauxAssistantMessage>[0]) =>
  fauxAssistantMessage(calls, { stopReason: 'toolUse' });

// What the scripted agent does before reporting: wait at a pause, try its early write, or link the
// pull request Publish needs.
const scriptedFirst = (transcript: TranscriptContext, block: ScriptedBlock) => {
  const last = transcript.messages.at(-1);
  const result = last?.role === 'toolResult' ? last : undefined;

  if (result?.toolName === 'stage_report' && !textOf(result).includes('## Stage:'))
    return fauxAssistantMessage('Waiting for the owner.');

  // Its write after the report was turned down; it waits for the owner like the report said.
  if (block.writeAfterReport && result?.toolName === 'write')
    return fauxAssistantMessage('Waiting for the owner.');

  if (block.write && !transcript.messages.some((message) => message.role === 'toolResult'))
    return toolUse(fauxToolCall('write', { path: block.write, content: 'too early' }));

  if (currentStage(transcript) === 'publish' && result?.toolName !== 'link')
    return toolUse(
      fauxToolCall('link', {
        kind: 'pull_request',
        target: 'https://github.com/example/site/pull/7',
      }),
    );

  return undefined;
};

/** A scripted agent that reports every stage it is given, blocking once where asked. */
const openScriptedApp = async (
  block: ScriptedBlock = {},
  settings: Partial<SettingsValues> = {},
) => {
  const root = await mkdtemp(join(tmpdir(), 'visor-workflow-'));
  const { options, faux } = createFixtureModels();
  let blocked = false;

  faux.setResponses(
    Array.from({ length: 200 }, () => (transcript: TranscriptContext) => {
      const first = scriptedFirst(transcript, block);

      if (first) return first;

      const stage = currentStage(transcript);
      const shouldBlock = stage === block.stage && !blocked;

      if (shouldBlock) blocked = true;

      const report = fauxToolCall('stage_report', {
        stage,
        outcome: 'completed',
        summary: `Finished ${stage}.`,
      });

      // Like a script that carries on after reporting its stage.
      if (block.writeAfterReport && stage === 'research')
        return toolUse([
          report,
          fauxToolCall('write', { path: block.writeAfterReport, content: 'too soon' }),
        ]);

      return toolUse(
        fauxToolCall('stage_report', {
          stage,
          outcome: shouldBlock ? 'blocked' : 'completed',
          summary:
            stage === 'publish'
              ? 'Opened the pull request, which follows https://github.com/example/site/pull/2.'
              : `Finished ${stage}.`,
          ...(shouldBlock ? { blockers: ['Which test command should I run?'] } : {}),
          ...(stage === 'research' && block.skipStages ? { skipStages: block.skipStages } : {}),
          ...(stage === 'research' && block.noChangeNeeded ? { noChangeNeeded: true } : {}),
        }),
      );
    }),
  );

  const config = {
    ...loadConfig({}),
    ...settings,
    jiraProjects: { PROJ: [root] },
    database: join(root, 'state.sqlite'),
  };

  const app = await openFixtureApplication({
    config,
    storage: new MemoryStorage(),
    modelOptions: options,
  });

  if (block.write) block.write = join(root, block.write);

  if (block.writeAfterReport) block.writeAfterReport = join(root, block.writeAfterReport);

  cleanup.push(async () => {
    await app.close();
    await rm(root, { recursive: true, force: true });
  });

  return { app, root };
};

const settle = async (app: Application, key: string): Promise<Ticket> => {
  const id = (await app.harness.snapshot(BoardDoc, app.root.id, context))?.tickets[key];
  const conversation = id && (await app.harness.conversation(id, context));

  await conversation?.waitForIdle(context);

  return (await app.conversations.snapshot(key)).ticket;
};

const start = (app: Application, key: string) =>
  app.jira.createTicket({ key, summary: `Ticket ${key}`, description: 'Fix the thing.' });

const stages = (ticket: Ticket) =>
  ticket.results.map((result) => `${result.stage}:${result.outcome}`);

const EVERY_STAGE_COMPLETED = [
  'research:completed',
  'branch:completed',
  'reproduce:completed',
  'implement:completed',
  'validate:completed',
  'review:completed',
  'publish:completed',
  'babysit:completed',
];

describe('stage workflow', () => {
  test('manual mode pauses after each stage until the owner approves', async () => {
    const { app } = await openScriptedApp();

    await start(app, 'PROJ-1');

    let ticket = await settle(app, 'PROJ-1');

    expect(ticket).toMatchObject({ status: 'approval', stage: 'branch' });

    await app.conversations.approve('PROJ-1');
    ticket = await settle(app, 'PROJ-1');

    expect(ticket).toMatchObject({ status: 'approval', stage: 'reproduce' });
    expect(stages(ticket)).toEqual(['research:completed', 'branch:completed']);

    const workflow = (await app.conversations.snapshot('PROJ-1')).messages.filter(
      (message) => message.source === 'workflow',
    );

    expect(workflow.map((message) => message.workflow)).toEqual([
      {
        stage: 'research',
        ticket: { key: 'PROJ-1', summary: 'Ticket PROJ-1', description: 'Fix the thing.' },
      },
      { stage: 'branch' },
    ]);
  });

  test("an approval whose instruction doesn't go in leaves the ticket waiting for it", async () => {
    const { app } = await openScriptedApp();

    await start(app, 'PROJ-1');
    expect(await settle(app, 'PROJ-1')).toMatchObject({ status: 'approval', stage: 'branch' });

    const id = await app.conversations.conversationId('PROJ-1');
    const conversation = await app.harness.conversation(id, context);

    const submit = spyOn(Object.getPrototypeOf(conversation), 'submit').mockRejectedValueOnce(
      new Error('Submit failed.'),
    );

    try {
      await expect(app.conversations.approve('PROJ-1')).rejects.toThrow('Submit failed.');
    } finally {
      submit.mockRestore();
    }

    expect((await app.conversations.snapshot('PROJ-1')).ticket.status).toBe('approval');

    await app.conversations.approve('PROJ-1');
    expect(await settle(app, 'PROJ-1')).toMatchObject({ status: 'approval', stage: 'reproduce' });
  });

  test('a stage whose id is as long as ids go is reported like any other', async () => {
    const long = 'accessibility-and-performance-review-cop';
    const [research, , , implement] = DEFAULT_WORKFLOW.stages;

    if (!research || !implement) throw new Error('No default stages.');

    const { app } = await openScriptedApp(
      {},
      {
        workflowDefaultMode: 'auto',
        workflow: {
          ...DEFAULT_WORKFLOW,
          stages: [research, { ...implement, id: long, name: 'Accessibility review' }],
        },
      },
    );

    expect(long).toHaveLength(40);

    await start(app, 'PROJ-1');

    const ticket = await settle(app, 'PROJ-1');

    expect(ticket.status).toBe('completed');
    expect(stages(ticket)).toEqual(['research:completed', `${long}:completed`]);
    expect(ticket.stages.map((stage) => stage.name)).toEqual(['Research', 'Accessibility review']);
  });

  test('when Research finds nothing to reproduce, Branch goes straight on to Implement', async () => {
    const { app } = await openScriptedApp({ skipStages: ['reproduce'] });

    await start(app, 'PROJ-1');
    expect(await settle(app, 'PROJ-1')).toMatchObject({ status: 'approval', stage: 'branch' });

    await app.conversations.approve('PROJ-1');

    const ticket = await settle(app, 'PROJ-1');

    expect(ticket).toMatchObject({ status: 'approval', stage: 'implement' });
    expect(stages(ticket)).toEqual(['research:completed', 'branch:completed', 'reproduce:skipped']);
    // The client still shows the stage the plan left out, by the name the workflow gives it.
    expect(ticket.stages.map((stage) => stage.name)).toEqual([
      'Research',
      'Branch',
      'Reproduce',
      'Implement',
      'Validate',
      'Review',
      'Publish',
      'Babysit',
    ]);
  });

  test('Research can finish without changes and records the remaining stages as skipped', async () => {
    const { app } = await openScriptedApp({ noChangeNeeded: true });

    await start(app, 'PROJ-1');

    const ticket = await settle(app, 'PROJ-1');

    expect(ticket).toMatchObject({ status: 'completed', stage: 'research' });
    expect(stages(ticket)).toEqual([
      'research:completed',
      'branch:skipped',
      'reproduce:skipped',
      'implement:skipped',
      'validate:skipped',
      'review:skipped',
      'publish:skipped',
      'babysit:skipped',
    ]);
  });

  test('a blocked stage continues in the same session after the owner replies', async () => {
    const { app } = await openScriptedApp({ stage: 'research' });

    await start(app, 'PROJ-2');

    let ticket = await settle(app, 'PROJ-2');

    expect(ticket).toMatchObject({
      status: 'blocked',
      stage: 'research',
      blocker: 'Which test command should I run?',
    });

    await app.conversations.message('PROJ-2', 'Use bun test.', 'followUp', 'reply-proj-2-0001');
    ticket = await settle(app, 'PROJ-2');

    expect(ticket).toMatchObject({ status: 'approval', stage: 'branch' });
    expect(ticket.blocker).toBeUndefined();
    expect(stages(ticket)).toEqual(['research:blocked', 'research:completed']);
  });

  test('auto mode runs every stage and records the pull request', async () => {
    const { app } = await openScriptedApp();

    await start(app, 'PROJ-3');
    await settle(app, 'PROJ-3');
    await app.conversations.setMode('PROJ-3', 'auto');

    const ticket = await settle(app, 'PROJ-3');

    expect(ticket.status).toBe('completed');
    expect(ticket.pullRequest).toEqual({
      number: 7,
      url: 'https://github.com/example/site/pull/7',
    });
    expect(stages(ticket)).toEqual(EVERY_STAGE_COMPLETED);
  });
});

describe('several workflows', () => {
  const [research, , , implement] = DEFAULT_WORKFLOW.stages;

  if (!research || !implement) throw new Error('No default stages.');

  const spike: NamedWorkflow = {
    id: 'spike',
    name: 'Spike',
    stages: [
      { ...research, id: 'explore', name: 'Explore', instructions: 'Explore the idea first.' },
      { ...implement, id: 'try', name: 'Try it', instructions: 'Try the idea out.' },
    ],
  };

  const texts = async (app: Application, key: string) =>
    (await app.conversations.snapshot(key)).messages.map((message) => message.text).join('\n');

  const followProject = (app: Application, path: string, workflow: string) =>
    app.projects.editProject({ path, name: 'Site', color: 'default', icon: 'auto', workflow });

  test("a Jira ticket follows its key's workflow, whatever its project's, through that workflow's stages", async () => {
    const { app, root } = await openScriptedApp(
      {},
      { workflowDefaultMode: 'auto', workflows: [spike], jiraWorkflows: { PROJ: 'spike' } },
    );

    await followProject(app, root, 'research-only');
    await start(app, 'PROJ-1');

    const ticket = await settle(app, 'PROJ-1');

    expect(ticket).toMatchObject({ workflow: 'spike', status: 'completed' });
    expect(stages(ticket)).toEqual(['explore:completed', 'try:completed']);
    expect(ticket.stages).toEqual([
      { id: 'explore', name: 'Explore' },
      { id: 'try', name: 'Try it' },
    ]);

    const said = await texts(app, 'PROJ-1');

    expect(said).toContain('Explore the idea first.');
    expect(said).toContain('Try the idea out.');
  });

  test("a Board task follows its project's workflow, and one stored without a workflow the default", async () => {
    const { app, root } = await openScriptedApp({}, { workflows: [spike] });

    await followProject(app, root, 'spike');

    const task = await app.localTasks.createLocalTask({
      title: 'Try the idea',
      body: 'See whether it works.',
      planning: 'backlog',
      repository: root,
    });

    expect(await app.localTasks.startLocalTask(task.id, { revision: 0 })).toMatchObject({
      workflow: 'spike',
      stage: 'explore',
    });
    expect(await settle(app, task.id)).toMatchObject({ status: 'approval', stage: 'try' });

    await start(app, 'PROJ-2');

    const plain = await settle(app, 'PROJ-2');

    expect(plain).not.toHaveProperty('workflow');
    expect(plain).toMatchObject({ status: 'approval', stage: 'branch' });
  });

  test("a chat's Board card runs its stages under the workflow of the chat's project", async () => {
    const root = await mkdtemp(join(tmpdir(), 'visor-chat-workflow-'));
    const { options, faux } = createFixtureModels();

    await Bun.spawn(['git', 'init', '--quiet', root]).exited;
    faux.setResponses(Array.from({ length: 4 }, () => fauxAssistantMessage('Noted.')));

    const app = await openFixtureApplication({
      config: { ...loadConfig({}), database: join(root, 'state.sqlite') },
      storage: new MemoryStorage(),
      modelOptions: options,
    });

    const owner = { id: 'owner', username: 'owner', name: 'Owner' };

    cleanup.push(async () => {
      await app.close();
      await rm(root, { recursive: true, force: true });
    });

    await seedProjects(app, [root]);
    await followProject(app, root, 'research-only');

    const chat = await app.chats.createChat(
      { content: 'Look into the footer.', folder: root, mode: 'folder' },
      owner,
    );

    await settle(app, chat.key);

    const card = await app.conversations.addChatToBoard(chat.key, owner);

    expect(await app.localTasks.startLocalTask(card.id, { revision: 0 }, owner)).toMatchObject({
      key: chat.key,
      workflow: 'research-only',
      stage: 'research',
      stages: [{ id: 'research', name: 'Research' }],
    });
    await settle(app, chat.key);
    expect(await texts(app, chat.key)).toContain(RESEARCH_ONLY_WORKFLOW.stages[0]?.instructions);
  });

  test('an item whose workflow was removed carries on under the default', async () => {
    const { app } = await openScriptedApp(
      {},
      { workflows: [spike], jiraWorkflows: { PROJ: 'spike' } },
    );

    await start(app, 'PROJ-1');
    expect(await settle(app, 'PROJ-1')).toMatchObject({ status: 'approval', stage: 'try' });

    const { revision, settings } = await app.settings.snapshot();

    await app.settings.update({ revision, settings: { ...settings, workflows: [] } });

    // The default has no such stage, so the agent is told to report it, and its plan ends there.
    await app.conversations.approve('PROJ-1');

    const ticket = await settle(app, 'PROJ-1');

    expect(ticket).toMatchObject({ workflow: 'spike', status: 'completed' });
    expect(ticket.stages.map((stage) => stage.id)).toEqual(['explore', 'try']);
    expect(await texts(app, 'PROJ-1')).toContain('This stage was removed from the workflow');
  });
});

describe('stage guards', () => {
  test('nothing changes after a stage report while the owner hasn’t approved', async () => {
    const { app, root } = await openScriptedApp({ writeAfterReport: 'notes.txt' });

    await start(app, 'PROJ-7');

    const ticket = await settle(app, 'PROJ-7');

    expect(ticket).toMatchObject({ status: 'approval', stage: 'branch' });
    expect(await Bun.file(join(root, 'notes.txt')).exists()).toBe(false);
  });

  test('research cannot write files even when the agent tries', async () => {
    const { app, root } = await openScriptedApp({ write: 'notes.txt' });

    await start(app, 'PROJ-6');

    const ticket = await settle(app, 'PROJ-6');

    const result = (await app.conversations.snapshot('PROJ-6')).messages.find(
      (message) => message.toolName === 'write' && message.toolPhase === 'result',
    );

    expect(result?.text).toContain('Research is read-only');
    expect(await Bun.file(join(root, 'notes.txt')).exists()).toBe(false);
    expect(ticket).toMatchObject({ status: 'approval', stage: 'branch' });
  });

  test('a task without a repository is read-only and ends with its research report', async () => {
    const { app, root } = await openScriptedApp({ write: 'notes.txt' });

    const task = await app.localTasks.createLocalTask({
      title: 'Plan the launch',
      body: 'Draft a plan.',
      planning: 'backlog',
    });

    await app.localTasks.startLocalTask(task.id, { revision: 0 });

    const ticket = await settle(app, task.id);

    const result = (await app.conversations.snapshot(task.id)).messages.find(
      (message) => message.toolName === 'write' && message.toolPhase === 'result',
    );

    expect(result?.text).toContain('no repository');
    expect(await Bun.file(join(root, 'notes.txt')).exists()).toBe(false);
    expect(ticket.status).toBe('completed');
    // A general task has only its first stage, so nothing after it shows as skipped.
    expect(stages(ticket)).toEqual(['research:completed']);
    expect(ticket.stages).toEqual([{ id: 'research', name: 'Research' }]);
  });
});

describe('ticket isolation', () => {
  test('two starts of one ticket at once make one item and one run', async () => {
    const { app } = await openScriptedApp();
    const [first, second] = await Promise.all([start(app, 'PROJ-7'), start(app, 'PROJ-7')]);

    expect(second.conversationId).toBe(first.conversationId);

    const ticket = await settle(app, 'PROJ-7');

    expect(stages(ticket)).toEqual(['research:completed']);
  });

  test('stopping one ticket leaves another ticket alone', async () => {
    const { app } = await openScriptedApp();

    await start(app, 'PROJ-4');
    await start(app, 'PROJ-5');
    await settle(app, 'PROJ-4');
    await settle(app, 'PROJ-5');
    await app.conversations.stop('PROJ-4');

    // Stop only ends the response; the ticket stays where it was, waiting on the owner.
    expect((await app.conversations.snapshot('PROJ-4')).ticket).toMatchObject({
      status: 'approval',
      stage: 'branch',
    });
    expect((await app.conversations.snapshot('PROJ-5')).ticket.status).toBe('approval');
  });
});

describe('project chats', () => {
  test('a project chat starts from the message and links the ticket and pull request', async () => {
    const root = await mkdtemp(join(tmpdir(), 'visor-chat-'));
    const { options, faux } = createFixtureModels();

    await Bun.spawn(['git', 'init', '--quiet', root]).exited;
    faux.setResponses([
      fauxAssistantMessage(
        fauxToolCall('link', { kind: 'ticket', target: 'PROJ-7', title: 'Fix login' }),
        {
          stopReason: 'toolUse',
        },
      ),
      fauxAssistantMessage(
        fauxToolCall('link', {
          kind: 'pull_request',
          target: 'https://github.com/example/site/pull/9',
        }),
        { stopReason: 'toolUse' },
      ),
      fauxAssistantMessage('Linked both.'),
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

    await seedProjects(app, [root]);

    const chat = await app.chats.createChat(
      { content: 'Look at PROJ-7 and open the fix.', mode: 'folder', folder: root },
      { id: 'owner', username: 'owner', name: 'Owner' },
    );

    const ticket = await settle(app, chat.key);
    const snapshot = await app.conversations.snapshot(chat.key);
    const dashboard = await app.dashboard();

    expect(ticket).toMatchObject({
      kind: 'chat',
      summary: 'Look at PROJ-7 and open the fix.',
      linkedTicket: { key: 'PROJ-7', summary: 'Fix login' },
      pullRequest: { number: 9, url: 'https://github.com/example/site/pull/9' },
    });
    expect(snapshot.messages.find((message) => message.role === 'user')?.text).toBe(
      'Look at PROJ-7 and open the fix.',
    );
    expect(dashboard.chats?.map((item) => item.key)).toEqual([chat.key]);
    expect(dashboard.tickets.some((item) => item.key === chat.key)).toBe(false);
  });
});

test('a general chat works in its own folder without development tools until it joins a project', async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-general-'));
  const { options, faux } = createFixtureModels();
  const results: string[] = [];

  await Bun.spawn(['git', 'init', '--quiet', root]).exited;

  // Each turn: where am I, then a tool this kind of chat shouldn't have.
  const turn = (forbidden: Parameters<typeof fauxToolCall>) => [
    fauxAssistantMessage(fauxToolCall('bash', { command: 'pwd' }), { stopReason: 'toolUse' }),
    fauxAssistantMessage(fauxToolCall(...forbidden), { stopReason: 'toolUse' }),
    fauxAssistantMessage('Done.'),
  ];

  faux.setResponses(
    [
      ...turn(['prepare_workspace', { branch: 'footer' }]),
      ...turn(['memory', { action: 'add', file: 'user', entry: 'Likes footers.' }]),
    ].map((response) => (transcript: TranscriptContext) => {
      const last = transcript.messages.at(-1);

      if (last?.role === 'toolResult') results.push(JSON.stringify(last.content));

      return response;
    }),
  );

  // The profile sits beside the project, as on a real machine: the sandbox hides it from commands.
  const config = {
    ...loadConfig({}),
    jiraProjects: { PROJ: [root] },
    database: join(root, '.visor', 'state.sqlite'),
  };

  const app = await openFixtureApplication({
    config,
    storage: new MemoryStorage(),
    modelOptions: options,
  });

  const owner = { id: 'owner', username: 'owner', name: 'Owner' };

  cleanup.push(async () => {
    await app.close();
    await rm(root, { recursive: true, force: true });
  });

  const chat = await app.chats.createChat(
    { content: 'Plan the footer change.', mode: 'folder' },
    owner,
  );

  await settle(app, chat.key);
  await seedProjects(app, [root]);
  await app.conversations.moveToProject(chat.key, { folder: root });
  await app.conversations.message(
    chat.key,
    'Remember that I like footers.',
    'followUp',
    'request-2',
  );
  await settle(app, chat.key);

  expect(results[0]).toContain(join(root, '.visor', 'chats'));
  expect(results[1]).toContain('Tool prepare_workspace is not available');
  expect(results[2]).toContain(root);
  expect(results[2]).not.toContain(join(root, 'chats'));
  expect(results[3]).toContain('Tool memory is not available');
});

describe('todos', () => {
  test('a stage report with the checklist still open is held back once to update it', async () => {
    const root = await mkdtemp(join(tmpdir(), 'visor-todos-'));
    const { options, faux } = createFixtureModels();
    const replies: string[] = [];

    const report = (transcript: TranscriptContext) => {
      const last = transcript.messages.at(-1);

      if (last?.role === 'toolResult') replies.push(textOf(last));

      return fauxAssistantMessage(
        fauxToolCall('stage_report', {
          stage: 'research',
          outcome: 'completed',
          summary: 'Found it.',
        }),
        { stopReason: 'toolUse' },
      );
    };

    faux.setResponses([
      fauxAssistantMessage(
        fauxToolCall('checklist', {
          items: [
            { id: 'read', subject: 'Read the code', status: 'completed' },
            { id: 'fix', subject: 'Write the fix', status: 'pending' },
          ],
        }),
        { stopReason: 'toolUse' },
      ),
      report,
      report,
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

    await start(app, 'PROJ-1');

    const ticket = await settle(app, 'PROJ-1');

    expect(replies[1]).toContain('Not recorded yet');
    expect(replies[1]).toContain('"Write the fix"');
    expect(replies[1]).not.toContain('"Read the code"');
    // Only the second report recorded the stage.
    expect(stages(ticket)).toEqual(['research:completed']);
  });

  test("a full checklist from the agent is turned away rather than dropping the owner's todos", async () => {
    const root = await mkdtemp(join(tmpdir(), 'visor-todos-'));
    const { options, faux } = createFixtureModels();
    const replies: string[] = [];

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

    const items = Array.from({ length: 50 }, (_, index) => ({
      id: `step-${index}`,
      subject: `Step ${index}`,
      status: 'pending',
    }));

    faux.setResponses([
      async () => {
        await app.conversations.addTodo('PROJ-1', 'Check the footer');

        return fauxAssistantMessage(fauxToolCall('checklist', { items }), {
          stopReason: 'toolUse',
        });
      },
      (transcript: TranscriptContext) => {
        const last = transcript.messages.at(-1);

        if (last) replies.push(textOf(last));

        return fauxAssistantMessage('Too many.');
      },
    ]);

    await start(app, 'PROJ-1');
    await settle(app, 'PROJ-1');

    expect(replies[0]).toContain('at most 49');
    expect((await app.conversations.snapshot('PROJ-1')).todos?.map((todo) => todo.subject)).toEqual(
      ['Check the footer'],
    );
  });
});

// A chat whose first reply runs a command that lasts until `finishTool`, or until it's interrupted,
// then answers with what it last saw.
const busyChat = async (prefix: string) => {
  const root = await mkdtemp(join(tmpdir(), prefix));
  const fifo = join(root, 'tool');
  const command = `cat '${fifo}' > /dev/null`;
  const { options, faux } = createFixtureModels();

  Bun.spawnSync(['mkfifo', fifo]);

  const seen: { messages: TranscriptContext['messages'] } = { messages: [] };

  faux.setResponses([
    fauxAssistantMessage([fauxToolCall('bash', { command })], {
      stopReason: 'toolUse',
    }),
    (transcript: TranscriptContext) => {
      seen.messages = transcript.messages.slice(-2);

      return fauxAssistantMessage('Looking at it now.');
    },
  ]);

  const config = {
    ...loadConfig({}),
    jiraProjects: { PROJ: [root] },
    database: join(root, '.visor', 'state.sqlite'),
  };

  const storage = new MemoryStorage();
  const app = await openFixtureApplication({ config, storage, modelOptions: options });

  cleanup.push(async () => {
    await app.close();
    await rm(root, { recursive: true, force: true });
  });

  const chat = await app.chats.createChat(
    { content: 'Watch the checks.', mode: 'folder' },
    { id: 'owner', username: 'owner', name: 'Owner' },
  );

  await eventually(async () => (await app.conversations.snapshot(chat.key)).tools.length > 0);

  return {
    app,
    chat,
    seen,
    storage,
    config,
    options,
    finishTool: () => writeFile(fifo, 'done\n'),
  };
};

describe('messages sent while the agent works', () => {
  test('one waits as pending and goes in at the next tool boundary', async () => {
    const { app, chat, seen, finishTool } = await busyChat('visor-pending-');

    const switched = { provider: 'fixture', modelId: 'fixture', thinkingLevel: 'high' as const };

    await app.conversations.message(chat.key, 'Look at this too.', 'steer', 'request-2', [], {
      switched,
    });
    expect((await app.conversations.snapshot(chat.key)).pending).toEqual([
      {
        id: expect.any(String),
        text: 'Look at this too.',
        images: 0,
        mode: 'steer',
        sendOutcome: { ids: [], switched },
      },
    ]);

    await finishTool();
    await settle(app, chat.key);

    expect(seen.messages.map((message) => message.role)).toEqual(['toolResult', 'user']);
    expect(textOf(seen.messages[1]!)).toContain('Look at this too.');
    expect((await app.conversations.snapshot(chat.key)).pending).toEqual([]);
    expect(
      (await app.conversations.snapshot(chat.key)).messages.find(
        (message) => message.text === 'Look at this too.',
      )?.sendOutcome,
    ).toEqual({ ids: [], switched });
    expect(textOf(seen.messages[1]!)).toContain('Switched this conversation');
  });

  test("a reply that doesn't go in keeps the push hold", async () => {
    const { app, chat } = await busyChat('visor-reply-hold-');
    const id = await app.conversations.conversationId(chat.key);
    const conversation = await app.harness.conversation(id, context);
    const hold = { pull: 'https://github.com/example/site/pull/9', since: '2026-10-28T00:00:00Z' };

    await conversation!.commit(async (tx) => {
      (await requireItem(tx, id)).pushHold = hold;
    }, context);

    const submit = spyOn(Object.getPrototypeOf(conversation), 'submit').mockRejectedValueOnce(
      new Error('Submit failed.'),
    );

    try {
      await expect(
        app.conversations.message(chat.key, 'Push it.', 'steer', 'owner-reply'),
      ).rejects.toThrow('Submit failed.');
    } finally {
      submit.mockRestore();
    }

    expect((await app.conversations.snapshot(chat.key)).ticket.pushHold).toEqual(hold);

    await app.conversations.message(chat.key, 'Push it.', 'steer', 'owner-reply');
    expect((await app.conversations.snapshot(chat.key)).ticket.pushHold).toBeUndefined();
  });

  test("Stop keeps every queued input that isn't the owner's as a write", async () => {
    const { app, chat } = await busyChat('visor-stop-inputs-');
    const id = await app.conversations.conversationId(chat.key);
    const conversation = await app.harness.conversation(id, context);

    await conversation!.submit(
      {
        type: 'input',
        content: 'A notice from the heartbeat.',
        requestId: 'internal-notice',
        whenBusy: 'followUp',
        entry: { kind: 'fixture.internal-notice' },
      },
      context,
    );
    await app.conversations.stop(chat.key);

    const placed = (await conversation!.context(context)).entries.filter(
      ({ kind }) => kind === 'fixture.internal-notice',
    );

    const queued = (await app.harness.snapshot(InboxDoc, id, context))?.items.filter(
      (item) => item.entry?.kind === 'fixture.internal-notice',
    );

    expect([...placed, ...(queued ?? [])]).toHaveLength(1);
  });

  test('withdrawing the reply that lifted a push hold puts the hold back', async () => {
    const { app, chat } = await busyChat('visor-withdraw-hold-');
    const id = await app.conversations.conversationId(chat.key);
    const conversation = await app.harness.conversation(id, context);
    const hold = { pull: 'https://github.com/example/site/pull/9', since: '2026-10-28T00:00:00Z' };

    await conversation!.commit(async (tx) => {
      (await requireItem(tx, id)).pushHold = hold;
    }, context);

    await app.conversations.message(chat.key, 'Push it.', 'steer', 'owner-reply');
    expect((await app.conversations.snapshot(chat.key)).ticket.pushHold).toBeUndefined();

    const [reply] = (await app.conversations.snapshot(chat.key)).pending;

    await app.conversations.withdraw(chat.key, reply!.id);
    expect((await app.conversations.snapshot(chat.key)).ticket.pushHold).toEqual(hold);
  });
});

describe('messages sent now', () => {
  test.each([false, true])(
    'normalizes each legacy send before combining (modern input: %s)',
    async (includeModern) => {
      const { app, chat, seen } = await busyChat('visor-combine-legacy-');
      const id = await app.conversations.conversationId(chat.key);
      const conversation = await app.harness.conversation(id, context);
      const switched = { provider: 'fixture', modelId: 'fixture', thinkingLevel: 'off' as const };
      const image = { type: 'image' as const, data: 'aGVsbG8=', mimeType: 'image/png' };

      const handOff = {
        id: 'legacy-first',
        instance: { name: 'Fixture', url: 'https://fixture.test' },
        status: 'failed' as const,
        error: 'Unavailable.',
      };

      await conversation!.submit(
        {
          type: 'input',
          content: withSendNote('First legacy input.', { switched, handOffs: [handOff] }),
          whenBusy: 'steer',
          requestId: 'legacy-first',
        },
        context,
      );

      const literal = 'My text\n\nPi did this as the message was sent:\n- [agent] quoted text';

      if (includeModern) await app.conversations.message(chat.key, literal, 'steer', 'modern');

      await conversation!.submit(
        {
          type: 'input',
          content: [
            {
              type: 'text',
              text: withSendNote('Second legacy input.', {
                handOffs: [{ ...handOff, id: 'legacy-second' }],
              }),
            },
            image,
          ],
          whenBusy: 'steer',
          requestId: 'legacy-second',
        },
        context,
      );

      const pending = (await app.conversations.snapshot(chat.key)).pending;

      expect(pending[0]?.sendOutcome).toEqual({ ids: ['legacy-first'], switched });
      expect(pending.at(-1)?.sendOutcome).toEqual({ ids: ['legacy-second'] });

      await app.conversations.sendAllNow(chat.key, pending.map((message) => message.id).reverse());
      await settle(app, chat.key);

      const combined = (await app.conversations.snapshot(chat.key)).messages.find(
        (message) => message.role === 'user' && message.text.startsWith('First legacy input.'),
      );

      expect(combined).toMatchObject({
        text: [
          'First legacy input.',
          ...(includeModern ? [literal] : []),
          'Second legacy input.',
        ].join('\n\n'),
        sendOutcome: { ids: ['legacy-first', 'legacy-second'], switched },
      });
      expect(textOf(seen.messages.at(-1)!)).toContain('- [legacy-first]');
      expect(textOf(seen.messages.at(-1)!)).toContain('- [legacy-second]');
      expect(seen.messages.at(-1)?.content).toContainEqual(image);
    },
  );

  test('interrupts a running tool and delivers the selected message only once, with its image', async () => {
    const { app, chat, seen } = await busyChat('visor-interrupt-');

    await app.conversations.message(chat.key, 'Answer this first.', 'steer', 'interrupt-reply', [
      { data: 'aGVsbG8=', mimeType: 'image/png' },
    ]);

    const [pending] = (await app.conversations.snapshot(chat.key)).pending;

    await app.conversations.sendNow(chat.key, pending!.id);
    await settle(app, chat.key);

    const snapshot = await app.conversations.snapshot(chat.key);

    expect(snapshot.pending).toEqual([]);
    expect(
      snapshot.messages.filter((message) => message.text === 'Answer this first.'),
    ).toHaveLength(1);
    expect(seen.messages.at(-1)).toMatchObject({
      role: 'user',
      content: [
        { type: 'text', text: 'Answer this first.' },
        { type: 'image', data: 'aGVsbG8=', mimeType: 'image/png' },
      ],
    });
    expect(seen.messages.some((message) => message.role === 'toolResult' && message.isError)).toBe(
      true,
    );
    await expect(app.conversations.sendNow(chat.key, pending!.id)).rejects.toThrow('already read');
  });

  test('sends all selected messages in their original order with one interruption', async () => {
    const { app, chat, seen } = await busyChat('visor-interrupt-all-');
    const abort = spyOn(app.harness, 'abortTask');
    const image = { data: 'aGVsbG8=', mimeType: 'image/png' as const };

    const handOff = {
      id: 'handoff-1',
      instance: { name: 'Fixture', url: 'https://fixture.test' },
      status: 'failed' as const,
      error: 'First line.\nSecond line.',
    };

    await app.conversations.message(chat.key, 'First question.', 'steer', 'first', [], {
      handOffs: [handOff],
    });
    await app.conversations.message(chat.key, 'Then this image.', 'steer', 'second', [image], {
      handOffs: [{ ...handOff, id: 'handoff-2', error: 'Unavailable.' }],
    });
    await app.conversations.message(chat.key, 'Finally, explain before editing.', 'steer', 'third');

    const pending = (await app.conversations.snapshot(chat.key)).pending;

    await app.conversations.sendAllNow(chat.key, pending.map((message) => message.id).reverse());
    await settle(app, chat.key);

    expect(abort).toHaveBeenCalledTimes(1);
    expect((await app.conversations.snapshot(chat.key)).pending).toEqual([]);

    const combined = (await app.conversations.snapshot(chat.key)).messages.find(
      (message) =>
        message.text === 'First question.\n\nThen this image.\n\nFinally, explain before editing.',
    );

    expect(combined?.sendOutcome).toEqual({ ids: ['handoff-1', 'handoff-2'] });
    expect(textOf(seen.messages.at(-1)!)).toContain('First line.\nSecond line.');
    expect(seen.messages.at(-1)?.content).toContainEqual({ type: 'image', ...image });
    expect(seen.messages.at(-1)?.role).toBe('user');
    await expect(
      app.conversations.sendAllNow(
        chat.key,
        pending.map((message) => message.id),
      ),
    ).rejects.toThrow('already read');
  });

  test('a stale bulk selection leaves the remaining messages and current work alone', async () => {
    const { app, chat } = await busyChat('visor-interrupt-all-stale-');

    await app.conversations.message(chat.key, 'First.', 'steer', 'first');
    await app.conversations.message(chat.key, 'Second.', 'steer', 'second');

    const pending = (await app.conversations.snapshot(chat.key)).pending;

    await app.conversations.withdraw(chat.key, pending[0]!.id);
    await expect(
      app.conversations.sendAllNow(
        chat.key,
        pending.map((message) => message.id),
      ),
    ).rejects.toThrow('already read');
    expect((await app.conversations.snapshot(chat.key)).pending).toEqual([pending[1]!]);
    expect((await app.conversations.snapshot(chat.key)).tools.length).toBeGreaterThan(0);
  });

  test('keeps other pending messages instead of withdrawing them', async () => {
    const { app, chat } = await busyChat('visor-interrupt-queue-');

    await app.conversations.message(chat.key, 'Keep this too.', 'steer', 'earlier');
    await app.conversations.message(chat.key, 'Answer me now.', 'steer', 'urgent');

    const pending = (await app.conversations.snapshot(chat.key)).pending;

    await app.conversations.sendNow(chat.key, pending[1]!.id);
    await settle(app, chat.key);

    const messages = (await app.conversations.snapshot(chat.key)).messages;

    expect(messages.filter((message) => message.text === 'Keep this too.')).toHaveLength(1);
    expect(messages.filter((message) => message.text === 'Answer me now.')).toHaveLength(1);
  });

  test('resumes delivery after a restart between interrupting and sending', async () => {
    const { app, chat, storage, config, options } = await busyChat('visor-interrupt-restart-');

    const stopped = Promise.withResolvers<void>();
    const abortTask = app.harness.abortTask.bind(app.harness);
    const keepStorage = spyOn(storage, 'close').mockResolvedValue(undefined);

    spyOn(app.harness, 'abortTask').mockImplementation(async (id, context) => {
      await abortTask(id, context);
      await app.harness.waitForTask(id, context);
      stopped.resolve();

      await new Promise<void>((_resolve, reject) => {
        context.abortSignal!.addEventListener('abort', () => reject(new Error('Fixture closed')), {
          once: true,
        });
      });

      return 'terminal';
    });

    const switched = { provider: 'fixture', modelId: 'fixture', thinkingLevel: 'high' as const };

    await app.conversations.message(
      chat.key,
      'Keep my interruption.',
      'steer',
      'restart-reply',
      [],
      {
        switched,
      },
    );

    const [pending] = (await app.conversations.snapshot(chat.key)).pending;
    const sending = app.conversations.sendNow(chat.key, pending!.id).catch(() => undefined);

    await stopped.promise;
    await app.close();
    await sending;
    keepStorage.mockRestore();

    const reopened = await openFixtureApplication({ config, storage, modelOptions: options });

    cleanup.push(() => reopened.close());
    reopened.harness.resume();

    const tasks = (await reopened.harness.inspect(context)).tasks;

    for (const task of tasks.filter((task) => task.record.kind === 'durable.send-now'))
      await reopened.harness.waitForTask(task.record.id, context);

    await settle(reopened, chat.key);

    expect(
      (await reopened.conversations.snapshot(chat.key)).messages.filter(
        (message) => message.text === 'Keep my interruption.',
      ),
    ).toHaveLength(1);
    expect(
      (await reopened.conversations.snapshot(chat.key)).messages.find(
        (message) => message.text === 'Keep my interruption.',
      )?.sendOutcome,
    ).toEqual({ ids: [], switched });
  });

  test('does not interrupt for a withdrawn message', async () => {
    const { app, chat } = await busyChat('visor-interrupt-stale-');

    await app.conversations.message(chat.key, 'Never mind.', 'steer', 'withdraw-first');

    const [pending] = (await app.conversations.snapshot(chat.key)).pending;

    await app.conversations.withdraw(chat.key, pending!.id);
    await expect(app.conversations.sendNow(chat.key, pending!.id)).rejects.toThrow('already read');
    expect((await app.conversations.snapshot(chat.key)).tools.length).toBeGreaterThan(0);
  });
});

describe('messages taken back', () => {
  test('preserves a literal send-note suffix when cancelling an ordinary send', async () => {
    const { app, chat } = await busyChat('visor-restore-literal-');
    const content = 'My text\n\nPi did this as the message was sent:\n- [agent] quoted text';

    await app.conversations.message(chat.key, content, 'steer', 'restore-literal');

    const [pending] = (await app.conversations.snapshot(chat.key)).pending;

    expect(await app.conversations.withdraw(chat.key, pending!.id)).toEqual({
      content,
      images: [],
    });
  });

  test('returns the unread text and images for restoring the composer', async () => {
    const { app, chat } = await busyChat('visor-restore-');
    const images = [{ data: 'aGVsbG8=', mimeType: 'image/png' as const }];

    await app.conversations.message(
      chat.key,
      'Edit this message.',
      'steer',
      'restore-reply',
      images,
      {
        switched: { provider: 'fixture', modelId: 'fixture', thinkingLevel: 'off' },
      },
    );

    const [pending] = (await app.conversations.snapshot(chat.key)).pending;

    expect(await app.conversations.withdraw(chat.key, pending!.id)).toEqual({
      content: 'Edit this message.',
      images,
    });
    expect((await app.conversations.snapshot(chat.key)).pending).toEqual([]);
    expect((await app.conversations.snapshot(chat.key)).tools.length).toBeGreaterThan(0);
    await expect(app.conversations.withdraw(chat.key, pending!.id)).rejects.toThrow('already read');
  });

  test('one withdrawn before then never reaches the agent', async () => {
    const { app, chat, seen, finishTool } = await busyChat('visor-withdraw-');

    await app.conversations.message(chat.key, 'Never mind.', 'steer', 'request-2');

    const [pending] = (await app.conversations.snapshot(chat.key)).pending;

    await app.conversations.withdraw(chat.key, pending!.id);
    expect((await app.conversations.snapshot(chat.key)).pending).toEqual([]);

    await finishTool();
    await settle(app, chat.key);

    expect(seen.messages.at(-1)?.role).toBe('toolResult');
    expect(seen.messages.some((message) => textOf(message).includes('Never mind.'))).toBe(false);
    await expect(app.conversations.withdraw(chat.key, pending!.id)).rejects.toThrow('already read');
  });
});

describe('links', () => {
  test('a chat starts linked to an issue, and the owner links and unlinks a pull request', async () => {
    const root = await mkdtemp(join(tmpdir(), 'visor-links-'));
    const { options, faux } = createFixtureModels();

    const requests: string[] = [];

    faux.setResponses([
      (transcript: TranscriptContext) => {
        requests.push(
          transcript.messages.filter(({ role }) => role === 'user').map(textOf)[0] ?? '',
        );

        return fauxAssistantMessage('Reading it.');
      },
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

    const chat = await app.chats.createChat(
      { content: 'What is left here?', mode: 'folder', links: { linkedTicket: { key: 'PROJ-7' } } },
      { id: 'owner', username: 'owner', name: 'Owner' },
    );

    await settle(app, chat.key);
    expect(chat).toMatchObject({ summary: 'What is left here?', linkedTicket: { key: 'PROJ-7' } });
    // The agent reads the link right after the message, which shows as the owner wrote it.
    expect(
      (await app.conversations.snapshot(chat.key)).messages.find(
        (message) => message.role === 'user',
      )?.text,
    ).toBe('What is left here?');
    expect(requests).toEqual([
      'What is left here?\n\nThis chat is about Jira PROJ-7. Read it with the jira CLI when you need details.',
    ]);

    const url = 'https://github.com/example/site/pull/9';

    expect(
      await app.conversations.link(chat.key, normalizedLinks({ pullRequest: { number: 9, url } })),
    ).toMatchObject({
      linkedTicket: { key: 'PROJ-7' },
      pullRequest: { number: 9, url },
    });
    expect(
      await app.conversations.link(chat.key, normalizedLinks({ linkedTicket: null })),
    ).not.toHaveProperty('linkedTicket');
  });
});

describe('rename', () => {
  test('the owner renames a chat everywhere it shows, without moving it up its list', async () => {
    const root = await mkdtemp(join(tmpdir(), 'visor-rename-'));
    const { options, faux } = createFixtureModels();

    faux.setResponses([fauxAssistantMessage('Noted.')]);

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

    const chat = await app.chats.createChat(
      { content: 'Plan the footer change.', mode: 'folder' },
      { id: 'owner', username: 'owner', name: 'Owner' },
    );

    const { updatedAt } = await settle(app, chat.key);
    const { title } = parseRequest(RenameChatSchema, { title: '  Footer  ' });

    expect(await app.conversations.rename(chat.key, title)).toMatchObject({
      summary: 'Footer',
      updatedAt,
    });
    expect((await app.dashboard()).chats?.find((item) => item.key === chat.key)?.summary).toBe(
      'Footer',
    );
    expect((await app.conversations.snapshot(chat.key)).ticket.summary).toBe('Footer');
    expect(() => parseRequest(RenameChatSchema, { title: '   ' })).toThrow();
    expect(() => parseRequest(RenameChatSchema, { title: 'x'.repeat(121) })).toThrow();

    const ticket = await start(app, 'PROJ-9');

    await expect(app.conversations.rename(ticket.key, 'Mine')).rejects.toThrow('Only a chat');
  });
});

describe('flow', () => {
  test('a chat moves into a project, onto the board, starts its stages and continues as a chat', async () => {
    const root = await mkdtemp(join(tmpdir(), 'visor-flow-'));
    const { options, faux } = createFixtureModels();

    await Bun.spawn(['git', 'init', '--quiet', root]).exited;
    faux.setResponses(Array.from({ length: 6 }, () => fauxAssistantMessage('Noted.')));

    const config = { ...loadConfig({}), database: join(root, 'state.sqlite') };

    const app = await openFixtureApplication({
      config,
      storage: new MemoryStorage(),
      modelOptions: options,
    });

    const owner = { id: 'owner', username: 'owner', name: 'Owner' };

    cleanup.push(async () => {
      await app.close();
      await rm(root, { recursive: true, force: true });
    });

    const chat = await app.chats.createChat(
      { content: 'Plan the footer change.', mode: 'folder' },
      owner,
    );

    await settle(app, chat.key);
    await expect(app.conversations.moveToProject(chat.key, { folder: root })).rejects.toThrow(
      'projects',
    );
    await seedProjects(app, [root]);
    expect(await app.conversations.moveToProject(chat.key, { folder: root })).toMatchObject({
      kind: 'chat',
      repository: root,
    });

    await app.conversations.link(chat.key, { linkedTicket: { key: 'PROJ-7' } });

    const card = await app.conversations.addChatToBoard(chat.key, owner);

    expect(card).toMatchObject({
      title: 'Plan the footer change.',
      repository: root,
      planning: 'backlog',
      chat: chat.key,
    });
    // Adding it again gives the same card.
    expect(await app.conversations.addChatToBoard(chat.key, owner)).toMatchObject({ id: card.id });

    // The card runs its stages in the chat's conversation, keeping its turns and links.
    expect(await app.localTasks.startLocalTask(card.id, { revision: 0 }, owner)).toMatchObject({
      key: chat.key,
      conversationId: chat.conversationId,
      kind: 'coding',
      stage: 'research',
      repository: root,
      linkedTicket: { key: 'PROJ-7' },
    });
    await settle(app, chat.key);

    const texts = (await app.conversations.snapshot(chat.key)).messages.map((entry) => entry.text);

    expect(texts.findIndex((text) => text.includes('Plan the footer change.'))).toBeLessThan(
      texts.findIndex((text) => text.includes('continues the conversation above')),
    );
    expect(texts.some((text) => text.includes('## Stage: research'))).toBe(true);

    const board = await app.dashboard();

    expect(board.chats).toEqual([]);
    expect(board.tickets.map((item) => item.key)).toEqual([chat.key]);
    expect(board.localTasks).toMatchObject([{ id: card.id, ticketKey: chat.key }]);
    await expect(
      app.localTasks.startLocalTask(card.id, { revision: 1 }, owner),
    ).resolves.toMatchObject({
      key: chat.key,
    });

    expect(await app.conversations.continueAsChat(chat.key)).toMatchObject({
      kind: 'chat',
      repository: root,
    });

    const dashboard = await app.dashboard();

    expect(dashboard.chats?.map((item) => item.key)).toEqual([chat.key]);
    expect(dashboard.tickets).toEqual([]);
    expect(dashboard.localTasks).toEqual([]);

    // Jira still lists it as assigned, but it's this chat now, so the Board doesn't offer it again.
    await app.root.commit(async (tx) => {
      (await tx.doc(JiraDoc, app.root.id)).candidates = [
        { key: chat.key, summary: 'Already a chat' },
        { key: 'PROJ-8', summary: 'New work' },
      ];
    }, BACKGROUND_CONTEXT);
    expect((await app.dashboard()).jira.candidates?.map((item) => item.key)).toEqual(['PROJ-8']);
  });
});

test('switching the repository before the worktree exists moves the agent there too', async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-repository-'));
  const { options, faux } = createFixtureModels();
  const [first, second] = [join(root, 'first'), join(root, 'second')];

  await Bun.spawn(['git', 'init', '--quiet', first]).exited;
  await Bun.spawn(['git', 'init', '--quiet', second]).exited;
  faux.setResponses(Array.from({ length: 4 }, () => fauxAssistantMessage('Noted.')));

  const config = {
    ...loadConfig({}),
    jiraProjects: { PROJ: [first] },
    database: join(root, 'state.sqlite'),
  };

  const app = await openFixtureApplication({
    config,
    storage: new MemoryStorage(),
    modelOptions: options,
  });

  await seedProjects(app, [second]);

  cleanup.push(async () => {
    await app.close();
    await rm(root, { recursive: true, force: true });
  });

  await start(app, 'PROJ-11');
  await settle(app, 'PROJ-11');
  await app.workspaces.setRepository('PROJ-11', { path: second });

  expect((await settle(app, 'PROJ-11')).repository).toBe(second);

  const id = (await app.harness.snapshot(BoardDoc, app.root.id, context))?.tickets['PROJ-11'];

  expect(id && (await app.harness.snapshot(AgentDoc, id, context))?.cwd).toBe(second);
});

test('a stale delete leaves a started card and its conversation alone', async () => {
  const { app } = await openScriptedApp();

  const task = await app.localTasks.createLocalTask({
    title: 'Plan it',
    body: 'Draft.',
    planning: 'backlog',
  });

  await app.localTasks.startLocalTask(task.id, { revision: 0 });
  await settle(app, task.id);
  await expect(app.localTasks.deleteLocalTask(task.id, { revision: 0 })).rejects.toThrow();
  expect((await app.dashboard()).localTasks).toMatchObject([{ id: task.id }]);
  expect((await app.conversations.snapshot(task.id)).ticket.key).toBe(task.id);

  await app.localTasks.deleteLocalTask(task.id, { revision: 1 });

  const dashboard = await app.dashboard();

  expect(dashboard.localTasks).toEqual([]);
  expect(dashboard.tickets).toEqual([]);
});

test("a card whose conversation can't be removed stays to delete again", async () => {
  const { app } = await openScriptedApp();

  const task = await app.localTasks.createLocalTask({
    title: 'Plan it',
    body: 'Draft.',
    planning: 'backlog',
  });

  await app.localTasks.startLocalTask(task.id, { revision: 0 });
  await settle(app, task.id);

  const conversation = await app.harness.conversation(
    await app.conversations.conversationId(task.id),
    context,
  );

  const abort = spyOn(Object.getPrototypeOf(conversation), 'abort').mockRejectedValueOnce(
    new Error('Abort failed.'),
  );

  try {
    await expect(app.localTasks.deleteLocalTask(task.id, { revision: 1 })).rejects.toThrow(
      'Abort failed.',
    );
  } finally {
    abort.mockRestore();
  }

  expect((await app.dashboard()).localTasks).toMatchObject([{ id: task.id }]);

  await app.localTasks.deleteLocalTask(task.id, { revision: 1 });

  const dashboard = await app.dashboard();

  expect(dashboard.localTasks).toEqual([]);
  expect(dashboard.tickets).toEqual([]);
});

test('a card edited while it starts still records its run', async () => {
  const { app } = await openScriptedApp();

  const task = await app.localTasks.createLocalTask({
    title: 'Plan it',
    body: 'Draft.',
    planning: 'backlog',
  });

  const lookup = app.harness.conversation.bind(app.harness);

  // An edit that passed its check before the conversation existed lands while the run starts.
  const started = spyOn(app.harness, 'conversation').mockImplementationOnce(async (...args) => {
    await app.root.commit(async (tx) => {
      const stored = (await tx.doc(LocalTasksDoc, app.root.id)).tasks[task.id];

      if (stored) stored.revision++;
    }, context);

    return lookup(...args);
  });

  try {
    expect(await app.localTasks.startLocalTask(task.id, { revision: 0 })).toMatchObject({
      key: task.id,
    });
  } finally {
    started.mockRestore();
  }

  expect((await app.dashboard()).localTasks).toMatchObject([{ id: task.id, ticketKey: task.id }]);
});

test('a card continued as a chat and its board entry never disagree', async () => {
  const { app } = await openScriptedApp();

  const task = await app.localTasks.createLocalTask({
    title: 'Plan it',
    body: 'Draft.',
    planning: 'backlog',
  });

  await app.localTasks.startLocalTask(task.id, { revision: 0 });
  await settle(app, task.id);

  const commit = spyOn(app.root, 'commit').mockRejectedValueOnce(new Error('Commit failed.'));

  const converted = await app.conversations.continueAsChat(task.id).then(
    () => true,
    () => false,
  );

  commit.mockRestore();

  const dashboard = await app.dashboard();

  expect(!dashboard.localTasks?.length).toBe(converted);
  expect(dashboard.chats?.some((item) => item.key === task.id)).toBe(converted);
});

describe('general flow', () => {
  test("a general chat's card runs read-only in its conversation, in the chat's repository", async () => {
    const root = await mkdtemp(join(tmpdir(), 'visor-flow-'));
    const { options, faux } = createFixtureModels();

    await Bun.spawn(['git', 'init', '--quiet', root]).exited;
    faux.setResponses(Array.from({ length: 6 }, () => fauxAssistantMessage('Noted.')));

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

    const owner = { id: 'owner', username: 'owner', name: 'Owner' };

    cleanup.push(async () => {
      await app.close();
      await rm(root, { recursive: true, force: true });
    });

    const chat = await app.chats.createChat(
      { content: 'Compare the plans.', mode: 'folder' },
      owner,
    );

    await settle(app, chat.key);

    const card = await app.conversations.addChatToBoard(chat.key, owner);
    const draft = { title: card.title, body: card.body, planning: 'backlog' } as const;

    await app.localTasks.editLocalTask(card.id, { ...draft, repository: root, revision: 0 });
    await expect(app.localTasks.startLocalTask(card.id, { revision: 1 }, owner)).rejects.toThrow(
      "chat's",
    );
    await app.localTasks.editLocalTask(card.id, { ...draft, revision: 1 });
    expect(await app.localTasks.startLocalTask(card.id, { revision: 2 }, owner)).toMatchObject({
      key: chat.key,
      kind: 'general',
    });
    expect((await settle(app, chat.key)).repository).toBeUndefined();
  });
});

describe('projects', () => {
  test('projects list repositories once and can be removed', async () => {
    const root = await realpath(await mkdtemp(join(tmpdir(), 'visor-projects-')));
    const site = join(root, 'site');

    await Bun.spawn(['git', 'init', '--quiet', site]).exited;

    const config = { ...loadConfig({}), database: join(root, 'profile', 'state.sqlite') };
    const app = await openFixtureApplication({ config, storage: new MemoryStorage() });

    cleanup.push(async () => {
      await app.close();
      await rm(root, { recursive: true, force: true });
    });

    await app.projects.addProject({ path: site });
    await app.projects.addProject({ path: site });

    expect((await app.dashboard()).projects?.map((project) => project.path)).toEqual([site]);
    await expect(app.projects.addProject({ path: join(root, 'missing') })).rejects.toThrow();

    await app.projects.removeProject({ path: site });

    expect((await app.dashboard()).projects).toEqual([]);
  });

  test("the Code view stops reading an item's worktree as soon as the item goes", async () => {
    const root = await mkdtemp(join(tmpdir(), 'visor-code-folders-'));
    const worktree = join(root, 'worktree');

    await mkdir(worktree);

    const config = {
      ...loadConfig({ JIRA_WORKSPACE: root }),
      database: join(root, 'state.sqlite'),
    };

    const app = await openFixtureApplication({
      config,
      storage: new MemoryStorage(),
      modelOptions: createFixtureModels().options,
    });

    const owner = { id: 'owner', username: 'owner', name: 'Owner' };

    cleanup.push(async () => {
      await app.close();
      await rm(root, { recursive: true, force: true });
    });

    const chat = await app.chats.createChat(
      { content: 'Look at the worktree.', mode: 'folder' },
      owner,
    );

    await settle(app, chat.key);
    await expect(app.code.editorConfig(worktree, 'index.ts')).rejects.toThrow('Choose a project');

    const id = await app.conversations.conversationId(chat.key);

    await app.harness.commit(async (tx) => {
      (await requireItem(tx, id)).workspace = worktree;
    }, context);

    expect(await app.code.editorConfig(worktree, 'index.ts')).toBeDefined();

    await app.chats.remove(chat.key);
    await expect(app.code.editorConfig(worktree, 'index.ts')).rejects.toThrow('Choose a project');
  });
});
