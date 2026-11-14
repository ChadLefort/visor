import { afterEach, expect, spyOn, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { MemoryStorage } from '@earendil-works/pi-durable';
import { withFiles } from '@visor/shared/uploads';

import { profilePaths } from '@/server/database/profile-paths';
import {
  createFixtureModels,
  FIXTURE_OWNER,
  openFixtureApplication,
} from '@/server/runtime/application.fixture';
import { loadConfig } from '@/server/runtime/config.fixture';
import { createUploads } from '@/server/uploads/uploads';

const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const chatWithFile = async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-browser-actions-'));
  const config = { ...loadConfig({ JIRA_WORKSPACE: root }), database: join(root, 'state.sqlite') };

  const app = await openFixtureApplication({
    config,
    storage: new MemoryStorage(),
    modelOptions: createFixtureModels().options,
  });

  cleanup.push(async () => {
    await app.close();
    await rm(root, { recursive: true, force: true });
  });

  const uploads = createUploads(profilePaths(config.database).uploads);

  const file = await uploads.save({
    name: 'notes.txt',
    data: Buffer.from('hi').toString('base64'),
  });

  const chat = await app.chats.createChat(
    { content: withFiles('Read this.', [file]), mode: 'folder' },
    FIXTURE_OWNER,
  );

  const id = await app.conversations.conversationId(chat.key);

  await (await app.harness.conversation(id, BACKGROUND_CONTEXT))?.waitForIdle(BACKGROUND_CONTEXT);

  return { app, uploads, file, key: chat.key };
};

test('removing a chat removes the files its messages carried', async () => {
  const { app, uploads, file, key } = await chatWithFile();

  await app.chats.remove(key);
  expect(uploads.file(file.id)).toBeUndefined();
  await expect(app.conversations.conversationId(key)).rejects.toThrow();
});

test('a chat whose transcript cannot be read is still removed', async () => {
  const { app, key } = await chatWithFile();
  const commit = spyOn(app.harness, 'commit').mockRejectedValueOnce(new Error('Read failed'));

  await app.chats.remove(key);
  commit.mockRestore();
  await expect(app.conversations.conversationId(key)).rejects.toThrow();
});
