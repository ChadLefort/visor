import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { fauxAssistantMessage } from '@earendil-works/pi-ai/providers/faux';
import { CompactionEntry } from '@earendil-works/pi-durable';
import { MemoryStorage } from '@earendil-works/pi-durable/storage/memory';
import type { ShellCommand } from '@visor/shared/terminal/shell-command';

import { SHELL_ENTRY } from '~/server/conversation-shell/documents';
import { createChatSearch } from '~/server/conversations/search';
import { createFixtureModels, openFixtureApplication } from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';
import { BoardDoc } from '~/server/workflow/documents';

const OWNER = { id: 'owner', username: 'owner', name: 'Owner' };
const context = BACKGROUND_CONTEXT;
const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const command = (text: string, shared: boolean): ShellCommand => ({
  command: text,
  shared,
  requestId: crypto.randomUUID(),
  output: '',
  truncated: false,
  status: 'done',
  exitCode: 0,
  startedAt: 0,
  durationMs: 0,
});

test('chat search leaves out shell commands the owner kept from the agent', async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-search-'));
  const { options, faux } = createFixtureModels();

  faux.setResponses([fauxAssistantMessage('Sure.')]);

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

  const chat = await app.chats.createChat({ content: 'Deploy the site.', mode: 'folder' }, OWNER);
  const id = (await app.harness.snapshot(BoardDoc, app.root.id, context))?.tickets[chat.key];

  if (!id) throw new Error('Missing fixture chat.');

  await (await app.harness.conversation(id, context))?.waitForIdle(context);
  await app.harness.commit(async (tx) => {
    await tx.appendEntry(id, { kind: SHELL_ENTRY, data: command('deploy --dry-run', true) });
    await tx.appendEntry(id, { kind: SHELL_ENTRY, data: command('deploy --token=hunter2', false) });
  }, context);

  const search = createChatSearch(
    () => app.harness,
    () => app.root,
  );

  const [match] = await search('deploy', app.root.id, context);

  expect(match?.snippet).toContain('Owner: deploy --dry-run');
  expect(match?.snippet).not.toContain('hunter2');
  expect(await search('hunter2', app.root.id, context)).toEqual([]);
});

test('chat search leaves out compaction summaries and compaction system rows', async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-search-'));
  const { options, faux } = createFixtureModels();

  faux.setResponses([fauxAssistantMessage('Sure.')]);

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

  const chat = await app.chats.createChat({ content: 'Deploy the site.', mode: 'folder' }, OWNER);
  const id = (await app.harness.snapshot(BoardDoc, app.root.id, context))?.tickets[chat.key];

  if (!id) throw new Error('Missing fixture chat.');

  await (await app.harness.conversation(id, context))?.waitForIdle(context);
  await app.harness.commit(async (tx) => {
    const head = await tx.latestEntryId(id);

    if (!head) throw new Error('Missing entry in fixture chat.');

    await tx.appendEntry(CompactionEntry, id, {
      head,
      data: { reason: 'threshold' },
      model: [
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: 'The conversation history before this point was compacted into the following summary:\n\n<summary>\nsecret-compaction-marker\n</summary>',
            },
          ],
          timestamp: 1,
        },
      ],
    });
  }, context);

  const search = createChatSearch(
    () => app.harness,
    () => app.root,
  );

  expect(await search('secret-compaction-marker', app.root.id, context)).toEqual([]);
  expect(await search('Conversation compacted', app.root.id, context)).toEqual([]);
});
