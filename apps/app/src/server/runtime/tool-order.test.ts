import { afterEach, expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { fauxAssistantMessage } from '@earendil-works/pi-ai/providers/faux';
import { MemoryStorage } from '@earendil-works/pi-durable/storage/memory';
import { TOOL_NAMES } from '@visor/shared/tools/tool-catalog';

import {
  createFixtureModels,
  FIXTURE_OWNER,
  openFixtureApplication,
  settleChat,
} from './application.fixture';
import { loadConfig } from './config.fixture';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

it('offers the model code mode first and tool search last', async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-tool-order-'));
  const { options, faux } = createFixtureModels();

  const app = await openFixtureApplication({
    config: { ...loadConfig({ JIRA_WORKSPACE: root }), database: join(root, 'state.sqlite') },
    storage: new MemoryStorage(),
    modelOptions: options,
  });

  cleanups.push(async () => {
    await app.close();
    await rm(root, { recursive: true, force: true });
  });

  const offered: string[] = [];

  faux.setResponses([
    (transcript) => {
      offered.push(
        ...transcript.messages.flatMap((message) =>
          message.role === 'system' ? (message.toolsAdded ?? []).map(({ name }) => name) : [],
        ),
      );

      return fauxAssistantMessage('Done.');
    },
  ]);

  const chat = await app.chats.createChat({ content: 'Hello.', mode: 'folder' }, FIXTURE_OWNER);

  await settleChat(app, chat.key);

  expect(offered[0]).toBe(TOOL_NAMES.codemode);
  expect(offered.at(-1)).toBe(TOOL_NAMES.tool_search);
});
