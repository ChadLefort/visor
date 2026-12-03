import { afterEach, expect, spyOn, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { MemoryStorage } from '@earendil-works/pi-durable';
import { withFiles } from '@visor/shared/composer/uploads';

import { profilePaths } from '~/server/database/profile-paths';
import {
  createFixtureModels,
  FIXTURE_OWNER,
  openFixtureApplication,
} from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';
import { createUploads } from '~/server/uploads/uploads';

import { runsChoice } from './remove';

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
    body: 'hi',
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

const here = { key: 'chat-here', title: 'Note from this Mac', live: false };
const studio = { key: 'chat-studio', title: 'Note from Studio', live: false, instance: 'Studio' };

test('finished runs are named, with their instance, and go unless the owner unticks them', () => {
  expect(runsChoice([here, studio])).toEqual({
    label: 'Remove its 2 runs too',
    description:
      'Note from this Mac and Note from Studio (on Studio) leave their lists as well. Their files, worktrees and branches stay on disk.',
    off: 'Left off, its runs stay as conversations of their own.',
    ticked: true,
  });
});

test('one run reads in the singular', () => {
  expect(runsChoice([studio])).toMatchObject({
    label: 'Remove its run too',
    description:
      'Note from Studio (on Studio) leaves its list as well. Its files, worktree and branch stay on disk.',
  });
});

test('a run still working leaves the box off and says ticking it stops that run', () => {
  const choice = runsChoice([{ ...here, live: true }, studio]);

  expect(choice.ticked).toBe(false);
  expect(choice.description).toEndWith(' 1 run is still working and stops.');
  expect(
    runsChoice([
      { ...here, live: true },
      { ...studio, live: true },
    ]).description,
  ).toEndWith(' 2 runs are still working and stop.');
});

test('past two runs, the rest are counted', () => {
  const runs = ['A', 'B', 'C', 'D'].map((title) => ({ key: title, title, live: false }));

  expect(runsChoice(runs).description).toStartWith('A, B, and 2 more leave their lists as well.');
});
