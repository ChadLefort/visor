import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { JsonObject, TranscriptContext } from '@earendil-works/pi-ai';
import { fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai/providers/faux';
import { MemoryStorage } from '@earendil-works/pi-durable';
import { DEFAULT_WORKFLOW } from '@visor/shared/workflow/workflow-config';
import type { NamedWorkflow } from '@visor/shared/workflow/workflow-config';
import { eventually } from '@visor/testing/eventually.fixture';

import { createFixtureModels, openFixtureApplication } from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';

const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const [research, , , implement] = DEFAULT_WORKFLOW.stages;

if (!research || !implement) throw new Error('No default stages.');

const spike: NamedWorkflow = {
  id: 'quick-try',
  name: 'Spike',
  stages: [
    { ...research, id: 'explore', name: 'Explore', instructions: 'Explore the idea first.' },
    { ...implement, id: 'try', name: 'Try it', instructions: 'Try the idea out.' },
  ],
};

const textOf = (message: TranscriptContext['messages'][number]) =>
  typeof message.content === 'string'
    ? message.content
    : message.content.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('\n');

const call = (name: string, args: JsonObject) =>
  fauxAssistantMessage(fauxToolCall(name, args), { stopReason: 'toolUse' });

// Tries to move to Spike on the ticket's word alone and waits for the owner. Once they write, asks
// for a workflow there isn't, moves to Spike by its name, reports its first stage, then tries to
// move back to the default.
const choosingAgent = (heard: string[], results: string[]) => (transcript: TranscriptContext) => {
  const last = transcript.messages.findLast((message) => message.role !== 'system');

  if (last?.role !== 'toolResult') {
    if (last) heard.push(textOf(last));

    return heard.length === 1
      ? call('tool_search', { query: 'choose workflow' })
      : call('choose_workflow', { workflow: 'Hotfix' });
  }

  if (last.toolName === 'tool_search') return call('choose_workflow', { workflow: 'SPIKE' });

  results.push(textOf(last));

  if (results.length === 1) return fauxAssistantMessage('Which workflow should I use?');

  if (results.length === 2) return call('choose_workflow', { workflow: 'SPIKE' });

  if (results.length === 3) {
    return call('stage', {
      action: 'finish',
      stage: 'explore',
      outcome: 'completed',
      summary: 'Explored.',
    });
  }

  if (results.length === 4) return call('choose_workflow', { workflow: 'default' });

  return fauxAssistantMessage('Carrying on.');
};

const progress = async (app: Awaited<ReturnType<typeof openFixtureApplication>>) => {
  const { ticket } = await app.conversations.snapshot('PROJ-1');

  return {
    workflow: ticket.workflow,
    stage: ticket.stage,
    results: ticket.results.map((result) => `${result.stage}:${result.outcome}`),
  };
};

test("work moves to another workflow on the owner's word alone, until its first stage reports", async () => {
  const root = await mkdtemp(join(tmpdir(), 'pi-choose-workflow-'));
  const heard: string[] = [];
  const results: string[] = [];

  cleanup.push(() => rm(root, { recursive: true, force: true }));
  await Bun.spawn(['git', 'init', '--quiet', root], { env: process.env }).exited;

  const { options, faux } = createFixtureModels();

  faux.setResponses(Array.from({ length: 10 }, () => choosingAgent(heard, results)));

  const app = await openFixtureApplication({
    config: {
      ...loadConfig({}),
      workflowDefaultMode: 'auto',
      workflows: [spike],
      jiraProjects: { PROJ: [root] },
      database: join(root, 'state.sqlite'),
    },
    storage: new MemoryStorage(),
    modelOptions: options,
  });

  cleanup.push(() => app.close());

  const started = await app.jira.createTicket({
    key: 'PROJ-1',
    summary: 'Try it',
    description: 'Use the Spike workflow for this.',
  });

  expect(started).not.toHaveProperty('workflow');
  expect(started.stage).toBe('research');

  const conversation = await app.harness.conversation(
    await app.conversations.conversationId('PROJ-1'),
    BACKGROUND_CONTEXT,
  );

  await conversation?.waitForIdle(BACKGROUND_CONTEXT);

  expect(heard[0]).toContain('Spike (`quick-try`)');
  expect(results[0]).toContain('Ask them which workflow to use');
  expect(await progress(app)).toEqual({ workflow: undefined, stage: 'research', results: [] });

  await app.conversations.message('PROJ-1', 'Use Spike.', 'followUp', 'owner-reply', []);
  await eventually(() => results.length === 5);
  await conversation?.waitForIdle(BACKGROUND_CONTEXT);

  expect(results[1]).toContain(
    'There is no workflow called Hotfix. Choose one of: Default (default)',
  );
  expect(results[2]).toContain('This work now follows the Spike workflow');
  expect(results[2]).toContain('Explore the idea first.');
  expect(results[3]).toContain('Try the idea out.');
  expect(results[4]).toContain('can no longer change');
  expect(await progress(app)).toEqual({
    workflow: 'quick-try',
    stage: 'try',
    results: ['explore:completed'],
  });
});
