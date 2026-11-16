import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai/providers/faux';

import type { Application } from '@/server/runtime/application';
import { createFixtureModels, openFixtureApplication } from '@/server/runtime/application.fixture';
import { loadConfig } from '@/server/runtime/config.fixture';

import { BoardDoc, requireItem, type StoredItem, WorkspaceDoc } from './documents';

const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

type Transcript = { messages: { role: string; content: unknown; toolName?: string }[] };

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

const PR = { number: 12, url: 'https://github.com/example/site/pull/12' };

// The agent goes back once it hears "Go back", then waits; tool replies come back here.
const openApp = async (args: Parameters<typeof fauxToolCall>[1], tool = 'return_to_stage') => {
  const root = await mkdtemp(join(tmpdir(), 'visor-return-'));
  const { options, faux } = createFixtureModels();
  const replies: string[] = [];

  faux.setResponses(
    Array.from({ length: 30 }, () => (transcript: Transcript) => {
      const last = transcript.messages.at(-1);

      if (last?.role === 'toolResult') {
        replies.push(said(last));

        return fauxAssistantMessage('Waiting.');
      }

      return said(last).includes('Go back')
        ? fauxAssistantMessage(fauxToolCall(tool, args), { stopReason: 'toolUse' })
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

  return { app, replies, root };
};

const conversation = async (app: Application, key: string) => {
  const id = (await app.harness.snapshot(BoardDoc, app.root.id, BACKGROUND_CONTEXT))?.tickets[key];
  const found = id && (await app.harness.conversation(id, BACKGROUND_CONTEXT));

  if (!found) throw new Error(`Missing ${key}.`);

  return found;
};

// A ticket placed at a later stage, with the worktree and pull request earlier stages left.
const ticketAt = async (app: Application, root: string, change: Partial<StoredItem>) => {
  await app.jira.createTicket({ key: 'PROJ-1', summary: 'Ticket PROJ-1', description: 'Do it.' });

  const found = await conversation(app, 'PROJ-1');

  await found.waitForIdle(BACKGROUND_CONTEXT);
  await found.commit(async (tx) => {
    Object.assign(await requireItem(tx, found.id), {
      workspace: root,
      branch: 'PROJ-1-part-one',
      pullRequest: PR,
      status: 'waiting',
      ...change,
    });
  }, BACKGROUND_CONTEXT);

  return found;
};

const goBack = async (app: Application, key = 'PROJ-1') => {
  await app.conversations.message(key, 'Go back.', 'followUp', `request-${Date.now()}`);
  await (await conversation(app, key)).waitForIdle(BACKGROUND_CONTEXT);

  return (await app.conversations.snapshot(key)).ticket;
};

test('a finished part starts the next on a stacked branch, after the owner approves', async () => {
  const { app, root } = await openApp({
    stage: 'implement',
    reason: 'Part one is green; on to part two.',
    nextBranch: 'PROJ-1-part-two',
  });

  const found = await ticketAt(app, root, { stage: 'babysit', mode: 'manual' });

  const ticket = await goBack(app);

  // Preparing the workspace again keeps the new branch.
  expect((await app.harness.snapshot(WorkspaceDoc, found.id, BACKGROUND_CONTEXT))?.branch).toBe(
    'PROJ-1-part-two',
  );

  expect(ticket).toMatchObject({
    stage: 'implement',
    status: 'approval',
    branch: 'PROJ-1-part-two',
  });
  expect(ticket.pullRequest).toBeUndefined();
  expect(ticket.results.at(-1)).toMatchObject({
    stage: 'babysit',
    outcome: 'returned',
    returnedTo: 'implement',
    part: { branch: 'PROJ-1-part-one', pullRequest: PR },
  });

  // The call ends the turn, so its reply is read from the transcript.
  const reply = (await app.conversations.snapshot('PROJ-1')).messages.findLast(
    (message) => message.toolName === 'return_to_stage' && message.toolPhase === 'result',
  )?.text;

  expect(reply).toContain('approves going back to implement');
  expect(reply).toContain('gh-stack');
});

test('a completed ticket, through babysit, starts its next part', async () => {
  const { app, root } = await openApp({
    stage: 'implement',
    reason: 'Part one is through babysit; on to part two.',
    nextBranch: 'PROJ-1-part-two',
  });

  await ticketAt(app, root, { stage: 'babysit', status: 'completed', mode: 'auto' });

  expect(await goBack(app)).toMatchObject({ stage: 'implement', branch: 'PROJ-1-part-two' });
});

test('at a Manual pause the owner can send the work back, and approves going back', async () => {
  const { app, root } = await openApp({
    stage: 'implement',
    reason: 'The owner wants the empty state handled before publishing.',
  });

  await ticketAt(app, root, { stage: 'publish', status: 'approval', mode: 'manual' });

  expect(await goBack(app)).toMatchObject({ stage: 'implement', status: 'approval' });
});

test('rework goes straight back to implement in auto mode, with its instructions', async () => {
  const { app, replies, root } = await openApp({
    stage: 'implement',
    reason: 'The second acceptance criterion was missed.',
  });

  await ticketAt(app, root, { stage: 'review', mode: 'auto' });

  const ticket = await goBack(app);

  expect(ticket.stage).toBe('implement');
  expect(ticket.branch).toBe('PROJ-1-part-one');
  expect(ticket.pullRequest).toEqual(PR);
  expect(replies.at(-1)).toContain('Back to implement.');
  expect(replies.at(-1)).toContain('## Stage: implement');
});

test('going back is refused forward, and a next part before its pull request, off the ticket key or past a held push', async () => {
  const forward = await openApp({ stage: 'publish', reason: 'Skip ahead.' });

  await ticketAt(forward.app, forward.root, { stage: 'validate' });
  expect((await goBack(forward.app)).stage).toBe('validate');
  expect(forward.replies.at(-1)).toContain('Go back to a stage before validate');

  const early = await openApp({ stage: 'implement', reason: 'Next.', nextBranch: 'PROJ-1-two' });

  await ticketAt(early.app, early.root, { stage: 'publish', pullRequest: undefined });
  expect((await goBack(early.app)).stage).toBe('publish');
  expect(early.replies.at(-1)).toContain('Publish this part as a pull request');

  const unnamed = await openApp({ stage: 'implement', reason: 'Next.', nextBranch: 'part-two' });

  await ticketAt(unnamed.app, unnamed.root, { stage: 'babysit' });
  expect((await goBack(unnamed.app)).stage).toBe('babysit');
  expect(unnamed.replies.at(-1)).toContain("Name the next part's branch PROJ-1-<description>");

  const held = await openApp({ stage: 'implement', reason: 'Next.', nextBranch: 'PROJ-1-two' });

  await ticketAt(held.app, held.root, {
    stage: 'babysit',
    pushHold: { pull: PR.url, since: '2026-10-26T00:00:00.000Z' },
  });

  // Sent past the engine, as a turn the heartbeat started would be: the owner's own message
  // would release the hold.
  const found = await conversation(held.app, 'PROJ-1');

  await found.submit({ type: 'input', content: 'Go back.' }, BACKGROUND_CONTEXT);
  await found.waitForIdle(BACKGROUND_CONTEXT);

  const waiting = (await held.app.conversations.snapshot('PROJ-1')).ticket;

  expect(waiting).toMatchObject({ stage: 'babysit', pullRequest: PR });
  expect(waiting.pushHold).toBeDefined();
  expect(held.replies.at(-1)).toContain('waiting for the owner to approve its push');
});

test('Publish is recorded only once its pull request is linked', async () => {
  const report = { stage: 'publish', outcome: 'completed', summary: 'Opened the pull request.' };
  const unlinked = await openApp(report, 'stage_report');

  await ticketAt(unlinked.app, unlinked.root, { stage: 'publish', pullRequest: undefined });
  expect((await goBack(unlinked.app)).stage).toBe('publish');
  expect(unlinked.replies.at(-1)).toContain('`link`');

  const linked = await openApp(report, 'stage_report');

  await ticketAt(linked.app, linked.root, { stage: 'publish' });
  expect((await goBack(linked.app)).stage).toBe('babysit');
});
