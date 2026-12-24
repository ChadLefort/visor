import { afterEach, expect, it, setSystemTime } from 'bun:test';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { LiveDoc } from '@earendil-works/pi-durable';
import { claudeArtifactUrl } from '@visor/shared/chats/artifacts';
import type { ShellCommand } from '@visor/shared/terminal/shell-command';

import { recordClaudeArtifact } from '~/server/claude-artifacts/documents';
import { SHELL_ENTRY, ShellCommandDoc } from '~/server/conversation-shell/documents';
import { estimateActiveContext } from '~/server/models/agent';
import { loadConfig } from '~/server/runtime/config.fixture';
import { TRANSCRIPT_PAGE } from '~/server/runtime/snapshot/snapshot-messages';
import {
  openCountedApplication,
  seedChats,
  seedToolCalls,
  seedTurns,
} from '~/server/work-count.fixture';

const ARTIFACT_ID = '6f1c2a34-5b6d-4e7f-8a90-b1c2d3e4f506';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  setSystemTime();

  for (const close of cleanups.splice(0).reverse()) await close();
});

const reply = (text: string) => ({
  role: 'assistant' as const,
  content: [{ type: 'text' as const, text }],
  api: 'anthropic-messages' as const,
  provider: 'fixture',
  model: 'fixture',
  usage: {
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    totalTokens: 0,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
  },
  stopReason: 'stop' as const,
  timestamp: 1,
});

const openStreaming = async () => {
  const counted = await openCountedApplication({ config: loadConfig() });

  cleanups.push(counted.close);

  const [key = ''] = await seedChats(counted, 1);

  await seedTurns(counted, key, TRANSCRIPT_PAGE);

  const { app } = counted;
  const id = await app.conversations.conversationId(key);
  const { read: follow } = app.conversations.follow(key, id);

  const stream = async (text: string) => {
    await app.harness.commit(async (tx) => {
      (await tx.doc(LiveDoc, id)).generation = { attempt: 1, message: reply(text) };
    }, BACKGROUND_CONTEXT);

    return app.harness.snapshot(LiveDoc, id, BACKGROUND_CONTEXT);
  };

  // oxlint-disable-next-line visor/comments -- Pi Durable creates missing docs on first read
  // The first read stores the documents the conversation has none of yet, which the next one reads.
  await follow(await stream('Checking'));
  await follow(await stream('Checking'));

  return { counted, key, follow, stream };
};

it("streams a reply's text without reading the transcript again", async () => {
  const { counted, key, follow, stream } = await openStreaming();
  const live = await stream('Checking the chamber');
  const { result, work } = await counted.work(() => follow(live));

  expect(work.scans).toBe(0);
  expect(result.partial).toBe('Checking the chamber');
  expect(result).toEqual(await counted.app.conversations.snapshot(key));
});

it('reads the conversation again once more than its reply changes', async () => {
  const { counted, key, follow, stream } = await openStreaming();

  await counted.request('POST', `/api/tickets/${key}/todos`, { subject: 'Check the board' });

  const live = await stream('Checking the board');
  const { result, work } = await counted.work(() => follow(live));

  expect(work.scans).toBeGreaterThan(0);
  expect(result.todos?.map(({ subject }) => subject)).toContain('Check the board');
  expect(result).toEqual(await counted.app.conversations.snapshot(key));
});

const REFS = { imageRefs: true };

const openFollowed = async (turns: number) => {
  const counted = await openCountedApplication({ config: loadConfig() });

  cleanups.push(counted.close);

  const [key = ''] = await seedChats(counted, 1);

  await seedToolCalls(counted, key, turns, { tokens: 1000 });

  const { app } = counted;
  const id = await app.conversations.conversationId(key);
  const streams = [0, 1].map(() => app.conversations.follow(key, id, REFS));

  const readAll = async () => {
    const live = await app.harness.snapshot(LiveDoc, id, BACKGROUND_CONTEXT);

    return counted.work(() => Promise.all(streams.map(({ read }) => read(live))));
  };

  // oxlint-disable-next-line visor/comments -- Pi Durable creates missing docs on first read
  // The first read stores the documents the conversation has none of yet.
  await readAll();
  await readAll();

  return { counted, app, key, id, streams, readAll };
};

for (const turns of [300, 3000]) {
  it(`reads one new entry once for every stream of a chat of ${turns} turns`, async () => {
    const { counted, app, key, id, readAll } = await openFollowed(turns);

    await seedToolCalls(counted, key, 1, { tokens: 2000 });

    const { result, work } = await readAll();
    const conversation = await app.harness.conversation(id, BACKGROUND_CONTEXT);

    if (!conversation) throw new Error('Missing the conversation.');

    expect(work.storage.scanEntries).toBe(1);
    expect(work.rows).toBeLessThanOrEqual(4);
    expect(result[0]).toEqual(await app.conversations.snapshot(key, REFS));
    expect(result[1]).toEqual(result[0]);
    expect(result[0]?.agent.context.tokens).toBe(
      await estimateActiveContext(await conversation.context(BACKGROUND_CONTEXT)),
    );
  });
}

it('reads no entry again while a chat adds none, however old its last read is', async () => {
  const { counted, app, key, readAll } = await openFollowed(300);

  setSystemTime(new Date(Date.now() + 60_000));
  expect((await readAll()).work.storage.scanEntries).toBeUndefined();

  await counted.request('POST', `/api/tickets/${key}/todos`, { subject: 'Check the board' });

  const { result, work } = await readAll();

  expect(work.storage.scanEntries).toBeUndefined();
  expect(result[0]).toEqual(await app.conversations.snapshot(key, REFS));
});

it('keeps a page only while a stream follows the chat', async () => {
  const { counted, app, key, id, streams } = await openFollowed(300);

  for (const { release } of streams) release();

  const reopened = app.conversations.follow(key, id, REFS);
  const { work } = await counted.work(() => reopened.read(undefined));

  expect(work.rows).toBeGreaterThanOrEqual(TRANSCRIPT_PAGE);
});

it('shows a shell command as it ends and an artifact as it is retitled, without new entries', async () => {
  const { app, key, id, readAll } = await openFollowed(300);
  const requestId = crypto.randomUUID();

  const command: ShellCommand = {
    requestId,
    command: 'ls',
    shared: false,
    output: '',
    truncated: false,
    status: 'running',
    exitCode: null,
    startedAt: 0,
    durationMs: 0,
  };

  const artifact = { id: ARTIFACT_ID, title: 'Chamber plan', url: claudeArtifactUrl(ARTIFACT_ID) };

  await app.harness.commit(async (tx) => {
    await tx.appendEntry(id, { kind: SHELL_ENTRY, data: command });
    await tx.doc(ShellCommandDoc, id, requestId, command);
    await tx.appendEntry(id, {
      kind: 'fixture.result',
      model: [
        {
          role: 'toolResult',
          toolCallId: 'publish',
          toolName: 'bash',
          content: [{ type: 'text', text: `Published ${artifact.url}` }],
          isError: false,
          timestamp: 1,
        },
      ],
    });
  }, BACKGROUND_CONTEXT);

  const before = (await readAll()).result[0];

  expect(before?.messages.find(({ shell }) => shell)?.shell?.status).toBe('running');

  await app.harness.commit(async (tx) => {
    Object.assign(await tx.doc(ShellCommandDoc, id, requestId, command), {
      status: 'done',
      output: 'chamber',
    });
    await recordClaudeArtifact(tx, id, artifact);
  }, BACKGROUND_CONTEXT);

  const after = (await readAll()).result[0];

  expect(after?.messages.find(({ shell }) => shell)?.shell?.output).toBe('chamber');
  expect(after?.messages.at(-1)?.artifacts?.[0]?.title).toBe('Chamber plan');
  expect(after).toEqual(await app.conversations.snapshot(key, REFS));
});
